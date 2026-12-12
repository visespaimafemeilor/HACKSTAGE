-- Match proposals keep every candidate out of team_members until each pending member accepts.
-- Team membership operations are serialized per festival and age group so proposals and invitations
-- reserve seats consistently.

create table public.team_match_proposals (
  id            uuid primary key default gen_random_uuid(),
  created_by    uuid not null references public.profiles (id) on update cascade on delete cascade,
  target_team_id uuid references public.teams (id) on delete cascade,
  festival_id   text not null references public.festivals (id),
  queue_id      text not null,
  age_group     public.age_group not null,
  team_name     text not null,
  color         text not null,
  status        text not null default 'pending' check (status in ('pending', 'completed', 'cancelled')),
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null default now() + interval '10 minutes'
);

create table public.team_match_proposal_members (
  proposal_id uuid not null references public.team_match_proposals (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on update cascade on delete cascade,
  status      text not null check (status in ('pending', 'accepted', 'declined')),
  active      boolean not null default true,
  primary key (proposal_id, user_id)
);

create unique index team_match_member_active_user_idx
  on public.team_match_proposal_members (user_id) where active;
create index team_match_members_proposal_idx
  on public.team_match_proposal_members (proposal_id, active);

alter table public.team_match_proposals enable row level security;
alter table public.team_match_proposal_members enable row level security;
revoke all on public.team_match_proposals, public.team_match_proposal_members from anon, authenticated;

create or replace function public.lock_team_group(p_festival text, p_age public.age_group)
returns void
language sql volatile security definer set search_path = ''
as $$ select pg_advisory_xact_lock(hashtext('team:' || p_festival || ':' || p_age::text)) $$;

create or replace function public.cancel_match_proposal(p_proposal uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  update public.team_match_proposal_members set active = false where proposal_id = p_proposal and active;
  update public.team_match_proposals set status = 'cancelled' where id = p_proposal and status = 'pending';
end $$;

create or replace function public.expire_match_proposals(p_festival text, p_age public.age_group)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
  update public.team_match_proposal_members m
     set active = false
    from public.team_match_proposals p
   where p.id = m.proposal_id and p.festival_id = p_festival and p.age_group = p_age
     and p.status = 'pending' and p.expires_at <= now() and m.active;
  update public.team_match_proposals
     set status = 'cancelled'
   where festival_id = p_festival and age_group = p_age and status = 'pending' and expires_at <= now();
  delete from public.team_match_proposals
   where festival_id = p_festival and age_group = p_age
     and status <> 'pending' and created_at < now() - interval '1 day';
end $$;

create or replace function public.cancel_user_match_proposals(p_user uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare proposal record;
begin
  for proposal in
    select p.id
      from public.team_match_proposals p
      join public.team_match_proposal_members m on m.proposal_id = p.id
     where p.status = 'pending' and m.user_id = p_user and m.active
  loop
    perform public.cancel_match_proposal(proposal.id);
  end loop;
end $$;

create or replace function public.team_match_proposal_json(p_proposal uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.id,
    'team_name', p.team_name,
    'color', p.color,
    'queue_id', p.queue_id,
    'age_group', p.age_group,
    'created_by', p.created_by,
    'created_by_name', creator.display_name,
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
               'user_id', member.id,
               'display_name', member.display_name,
               'status', pm.status
             ) order by (member.id = p.created_by) desc, pm.status, member.display_name, member.id)
        from public.team_match_proposal_members pm
        join public.profiles member on member.id = pm.user_id
       where pm.proposal_id = p.id
    ), '[]'::jsonb)
  )
    from public.team_match_proposals p
    join public.profiles creator on creator.id = p.created_by
   where p.id = p_proposal
$$;

drop function public.match_queue();

create or replace function public.match_queue(p_name text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me        public.profiles := public.require_me();
  my_q      text;
  clean     text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  proposal  uuid;
  target    uuid;
  partners  uuid[];
  partner   uuid;
begin
  if char_length(clean) not between 3 and 24 then
    raise exception using message = 'BAD_INPUT', detail = 'Numele echipei trebuie să aibă între 3 și 24 de caractere.';
  end if;
  perform public.lock_team_group(me.festival_id, me.age_group);
  perform public.expire_match_proposals(me.festival_id, me.age_group);

  select queue_id into my_q from public.positions where user_id = me.id;
  if my_q is null then
    raise exception using message = 'NOT_IN_QUEUE', detail = 'Intră mai întâi într-o coadă de pe hartă.';
  end if;
  perform pg_advisory_xact_lock(hashtext('queue:' || my_q));

  select p.id into proposal
    from public.team_match_proposals p
    join public.team_match_proposal_members m on m.proposal_id = p.id
   where p.status = 'pending' and m.user_id = me.id and m.active
   order by p.created_at desc
   limit 1;
  if proposal is not null then
    return public.team_match_proposal_json(proposal);
  end if;
  if exists (select 1 from public.team_members where user_id = me.id) then
    raise exception using message = 'ALREADY_IN_TEAM', detail = 'Ești deja într-o echipă.';
  end if;
  if me.is_ghost then
    raise exception using message = 'FORBIDDEN', detail = 'Ești în ghost mode. Dezactivează-l ca să intri într-o echipă.';
  end if;

  select t.id into target
    from public.teams t
    join public.team_members tm on tm.team_id = t.id
    join public.profiles member on member.id = tm.user_id
   where t.queue_id = my_q and t.festival_id = me.festival_id and t.age_group = me.age_group
     and t.origin = 'matching'
   group by t.id, t.created_at
  having count(*) +
         (select count(*) from public.team_invites i where i.team_id = t.id) +
         (select count(*) from public.team_match_proposals mp
           join public.team_match_proposal_members m on m.proposal_id = mp.id
          where mp.target_team_id = t.id and mp.status = 'pending' and m.active) < 6
     and bool_and(member.age_group = me.age_group)
   order by avg(public.jaccard(member.artists, me.artists)) desc, count(*) desc, t.created_at, t.id
   limit 1;

  if target is not null then
    insert into public.team_match_proposals
      (created_by, target_team_id, festival_id, queue_id, age_group, team_name, color)
    select me.id, target, me.festival_id, my_q, me.age_group, t.name, t.color
      from public.teams t where t.id = target
    returning id into proposal;
    insert into public.team_match_proposal_members (proposal_id, user_id, status, active)
    select proposal, tm.user_id, 'accepted', false
      from public.team_members tm where tm.team_id = target;
    insert into public.team_match_proposal_members (proposal_id, user_id, status, active)
    values (proposal, me.id, 'pending', true);
    return public.team_match_proposal_json(proposal);
  end if;

  select coalesce(array_agg(c.id order by c.score desc, c.updated_at, c.id), '{}'::uuid[])
    into partners
    from (
      select p.id, public.jaccard(p.artists, me.artists) as score, po.updated_at
        from public.profiles p
        join public.positions po on po.user_id = p.id
       where po.queue_id = my_q
         and p.festival_id = me.festival_id
         and p.age_group = me.age_group
         and p.id <> me.id
         and not p.is_ghost
         and not exists (select 1 from public.team_members tm where tm.user_id = p.id)
         and not exists (
           select 1
             from public.team_match_proposal_members pm
             join public.team_match_proposals mp on mp.id = pm.proposal_id
            where pm.user_id = p.id and pm.active and mp.status = 'pending'
         )
       order by score desc, po.updated_at, p.id
       limit 4
    ) c;
  if cardinality(partners) = 0 then return null; end if;

  insert into public.team_match_proposals
    (created_by, festival_id, queue_id, age_group, team_name, color)
  values (me.id, me.festival_id, my_q, me.age_group, clean, public.random_color())
  returning id into proposal;
  insert into public.team_match_proposal_members (proposal_id, user_id, status, active)
  values (proposal, me.id, 'pending', true);
  foreach partner in array partners loop
    insert into public.team_match_proposal_members (proposal_id, user_id, status, active)
    values (proposal, partner, 'pending', true);
  end loop;
  return public.team_match_proposal_json(proposal);
end $$;

create or replace function public.get_match_proposals()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(public.team_match_proposal_json(p.id) order by p.created_at), '[]'::jsonb)
    from public.team_match_proposals p
    join public.team_match_proposal_members m on m.proposal_id = p.id
   where p.status = 'pending' and p.expires_at > now()
     and m.user_id = (public.require_me()).id and m.active
$$;

create or replace function public.respond_match_proposal(p_proposal uuid, p_accept boolean)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me       public.profiles := public.require_me();
  proposal public.team_match_proposals;
  member_status text;
  v_team_id uuid;
  team_size integer;
begin
  perform public.lock_team_group(me.festival_id, me.age_group);
  perform public.expire_match_proposals(me.festival_id, me.age_group);
  select * into proposal
    from public.team_match_proposals
   where id = p_proposal and status = 'pending'
   for update;
  if proposal.id is null or proposal.expires_at <= now() then
    raise exception using message = 'BAD_INPUT', detail = 'Propunerea nu mai este disponibilă.';
  end if;
  select status into member_status
    from public.team_match_proposal_members
   where proposal_id = p_proposal and user_id = me.id and active
   for update;
  if member_status is null then
    raise exception using message = 'BAD_INPUT', detail = 'Propunerea nu mai este disponibilă pentru tine.';
  end if;

  if not p_accept then
    update public.team_match_proposal_members
       set status = case when user_id = me.id then 'declined' else status end,
           active = false
     where proposal_id = p_proposal;
    update public.team_match_proposals set status = 'cancelled' where id = p_proposal;
    return null;
  end if;
  if member_status = 'accepted' then return null; end if;
  if me.is_ghost then
    raise exception using message = 'FORBIDDEN', detail = 'Ești în ghost mode. Dezactivează-l ca să intri într-o echipă.';
  end if;
  if me.festival_id <> proposal.festival_id or me.age_group <> proposal.age_group then
    perform public.cancel_match_proposal(p_proposal);
    return null;
  end if;
  if exists (select 1 from public.team_members where user_id = me.id) then
    perform public.cancel_match_proposal(p_proposal);
    raise exception using message = 'ALREADY_IN_TEAM', detail = 'Ieși mai întâi din echipa ta ca să accepți această propunere.';
  end if;
  if not exists (
    select 1 from public.positions
     where user_id = me.id and queue_id = proposal.queue_id
  ) then
    perform public.cancel_match_proposal(p_proposal);
    return null;
  end if;

  update public.team_match_proposal_members
     set status = 'accepted'
   where proposal_id = p_proposal and user_id = me.id;

  if proposal.target_team_id is not null then
    select * into strict proposal
      from public.team_match_proposals
     where id = p_proposal
     for update;
    select count(*) into team_size from public.team_members where team_id = proposal.target_team_id;
    if team_size +
       (select count(*) from public.team_invites where team_id = proposal.target_team_id) +
       (select count(*) from public.team_match_proposals mp
         join public.team_match_proposal_members pm on pm.proposal_id = mp.id
        where mp.target_team_id = proposal.target_team_id and mp.status = 'pending'
          and pm.active and mp.id <> p_proposal) >= 6
       or not exists (
         select 1 from public.teams t
          where t.id = proposal.target_team_id and t.festival_id = me.festival_id
            and t.age_group = me.age_group and t.queue_id = proposal.queue_id
       ) then
      perform public.cancel_match_proposal(p_proposal);
      return null;
    end if;
    insert into public.team_members (user_id, team_id) values (me.id, proposal.target_team_id);
    delete from public.team_invites where user_id = me.id;
    update public.team_match_proposal_members set active = false where proposal_id = p_proposal;
    update public.team_match_proposals set status = 'completed' where id = p_proposal;
    return public.team_json(proposal.target_team_id, me.id);
  end if;

  if exists (
    select 1 from public.team_match_proposal_members
     where proposal_id = p_proposal and status <> 'accepted'
  ) then
    return null;
  end if;
  if exists (
    select 1
      from public.team_match_proposal_members pm
      join public.profiles p on p.id = pm.user_id
      left join public.positions po on po.user_id = pm.user_id
     where pm.proposal_id = p_proposal
       and (p.festival_id <> proposal.festival_id or p.age_group <> proposal.age_group
            or p.is_ghost or po.queue_id is distinct from proposal.queue_id
            or exists (select 1 from public.team_members tm where tm.user_id = pm.user_id))
  ) then
    perform public.cancel_match_proposal(p_proposal);
    return null;
  end if;

  insert into public.teams (festival_id, queue_id, age_group, name, color)
  values (proposal.festival_id, proposal.queue_id, proposal.age_group, proposal.team_name, proposal.color)
  returning id into v_team_id;
  insert into public.team_members (user_id, team_id)
  select pm.user_id, v_team_id
    from public.team_match_proposal_members pm
   where pm.proposal_id = p_proposal;
  delete from public.team_invites
   where user_id in (select user_id from public.team_match_proposal_members where proposal_id = p_proposal);
  update public.team_match_proposal_members set active = false where proposal_id = p_proposal;
  update public.team_match_proposals set status = 'completed' where id = p_proposal;
  return public.team_json(v_team_id, me.id);
end $$;

create or replace function public.rename_team(p_name text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me public.profiles := public.require_me();
  clean text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  team_id uuid := public.my_team();
begin
  perform public.lock_team_group(me.festival_id, me.age_group);
  if team_id is null then
    raise exception using message = 'FORBIDDEN', detail = 'Nu ești într-o echipă.';
  end if;
  if char_length(clean) not between 3 and 24 then
    raise exception using message = 'BAD_INPUT', detail = 'Numele echipei trebuie să aibă între 3 și 24 de caractere.';
  end if;
  update public.teams set name = clean where id = team_id;
  update public.team_match_proposals
     set team_name = clean
   where target_team_id = team_id and status = 'pending';
  return public.team_json(team_id, me.id);
end $$;

create or replace function public.create_team(p_name text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me    public.profiles := public.require_me();
  clean text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  q     text;
  t_id  uuid;
begin
  perform public.lock_team_group(me.festival_id, me.age_group);
  if exists (select 1 from public.team_members where user_id = me.id) then
    raise exception using message = 'ALREADY_IN_TEAM', detail = 'Ești deja într-o echipă.';
  end if;
  if char_length(clean) not between 3 and 24 then
    raise exception using message = 'BAD_INPUT', detail = 'Numele echipei trebuie să aibă între 3 și 24 de caractere.';
  end if;
  perform public.cancel_user_match_proposals(me.id);
  select queue_id into q from public.positions where user_id = me.id;
  insert into public.teams (festival_id, queue_id, age_group, name, color, origin)
  values (me.festival_id, coalesce(q, 'fara-coada'), me.age_group, clean, public.random_color(), 'friends')
  returning id into t_id;
  insert into public.team_members (user_id, team_id) values (me.id, t_id);
  delete from public.team_invites where user_id = me.id;
  return public.team_json(t_id, me.id);
end $$;

create or replace function public.invite_to_team(p_user uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me    public.profiles := public.require_me();
  my_t  uuid := public.my_team();
  t     public.teams;
  other public.profiles;
  used  integer;
begin
  perform public.lock_team_group(me.festival_id, me.age_group);
  if my_t is null then
    raise exception using message = 'FORBIDDEN', detail = 'Creează mai întâi o echipă sau intră într-una.';
  end if;
  if not exists (select 1 from public.friends where user_id = me.id and friend_id = p_user) then
    raise exception using message = 'FORBIDDEN', detail = 'Poți invita doar oameni din lista ta de prieteni.';
  end if;
  select * into other from public.profiles where id = p_user;
  select * into t from public.teams where id = my_t for update;
  if other.id is null or other.festival_id <> t.festival_id or other.age_group <> t.age_group then
    raise exception using message = 'FORBIDDEN', detail = 'Poți invita doar prieteni din grupa ta de vârstă.';
  end if;
  if exists (select 1 from public.team_members where user_id = p_user and team_id = my_t) then
    raise exception using message = 'BAD_INPUT', detail = other.display_name || ' e deja în echipă.';
  end if;
  if exists (select 1 from public.team_invites where team_id = my_t and user_id = p_user) then
    raise exception using message = 'BAD_INPUT', detail = 'L-ai invitat deja pe ' || other.display_name || '.';
  end if;
  if exists (select 1 from public.team_members where user_id = p_user) then
    raise exception using message = 'BAD_INPUT', detail = other.display_name || ' e deja în altă echipă.';
  end if;
  select (select count(*) from public.team_members where team_id = my_t)
       + (select count(*) from public.team_invites where team_id = my_t)
       + (select count(*) from public.team_match_proposals p
            join public.team_match_proposal_members m on m.proposal_id = p.id
           where p.target_team_id = my_t and p.status = 'pending' and m.active)
    into used;
  if used >= 6 then
    raise exception using message = 'TEAM_FULL', detail = 'Echipa are deja 6 locuri ocupate (membri și invitații).';
  end if;
  insert into public.team_invites (team_id, user_id, invited_by) values (my_t, p_user, me.id);
  return public.team_json(my_t, me.id);
end $$;

create or replace function public.respond_invite(p_team uuid, p_accept boolean)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me public.profiles := public.require_me();
  t  public.teams;
  used integer;
begin
  perform public.lock_team_group(me.festival_id, me.age_group);
  select * into t from public.teams where id = p_team for update;
  delete from public.team_invites where team_id = p_team and user_id = me.id;
  if not found then
    raise exception using message = 'BAD_INPUT', detail = 'Invitația nu mai există.';
  end if;
  if not p_accept then return null; end if;
  if exists (select 1 from public.team_members where user_id = me.id) then
    raise exception using message = 'ALREADY_IN_TEAM', detail = 'Ieși mai întâi din echipa ta ca să intri în alta.';
  end if;
  if t.id is null or t.festival_id <> me.festival_id or t.age_group <> me.age_group then
    raise exception using message = 'FORBIDDEN', detail = 'Poți intra doar în echipe din grupa ta de vârstă.';
  end if;
  perform public.cancel_user_match_proposals(me.id);
  select (select count(*) from public.team_members where team_id = p_team)
       + (select count(*) from public.team_invites where team_id = p_team)
       + (select count(*) from public.team_match_proposals p
            join public.team_match_proposal_members m on m.proposal_id = p.id
           where p.target_team_id = p_team and p.status = 'pending' and m.active)
    into used;
  if used >= 6 then
    raise exception using message = 'TEAM_FULL', detail = 'Echipa s-a umplut între timp.';
  end if;
  insert into public.team_members (user_id, team_id) values (me.id, p_team);
  delete from public.team_invites where user_id = me.id;
  return public.team_json(p_team, me.id);
end $$;

create or replace function public.leave_team()
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  me public.profiles := public.require_me();
  v_team uuid;
begin
  perform public.lock_team_group(me.festival_id, me.age_group);
  select team_id into v_team from public.team_members where user_id = me.id;
  if v_team is null then return; end if;
  delete from public.team_members where user_id = me.id;
  if not exists (select 1 from public.team_members where team_id = v_team) then
    delete from public.teams where id = v_team;
  end if;
end $$;

revoke execute on function public.lock_team_group(text, public.age_group) from public, anon, authenticated;
revoke execute on function public.cancel_match_proposal(uuid) from public, anon, authenticated;
revoke execute on function public.expire_match_proposals(text, public.age_group) from public, anon, authenticated;
revoke execute on function public.cancel_user_match_proposals(uuid) from public, anon, authenticated;
revoke execute on function public.team_match_proposal_json(uuid) from public, anon, authenticated;
revoke execute on function public.match_queue(text) from public, anon;
revoke execute on function public.get_match_proposals() from public, anon;
revoke execute on function public.respond_match_proposal(uuid, boolean) from public, anon;
revoke execute on function public.rename_team(text) from public, anon;
revoke execute on function public.create_team(text) from public, anon;
revoke execute on function public.invite_to_team(uuid) from public, anon;
revoke execute on function public.respond_invite(uuid, boolean) from public, anon;
revoke execute on function public.leave_team() from public, anon;

grant execute on function public.match_queue(text) to authenticated;
grant execute on function public.get_match_proposals() to authenticated;
grant execute on function public.respond_match_proposal(uuid, boolean) to authenticated;
grant execute on function public.rename_team(text) to authenticated;
grant execute on function public.create_team(text) to authenticated;
grant execute on function public.invite_to_team(uuid) to authenticated;
grant execute on function public.respond_invite(uuid, boolean) to authenticated;
grant execute on function public.leave_team() to authenticated;
