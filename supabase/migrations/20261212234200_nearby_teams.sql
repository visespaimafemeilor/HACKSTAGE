-- „Găsește echipă” arată acum echipele din jur, iar tu alegi în care ceri să intri.
-- Înainte, match_queue alegea singur o singură echipă, doar din aceeași coadă și doar dintre cele
-- formate prin potrivire, deci echipa unei prietene (făcută „cu prietenii” sau la altă coadă) nu
-- apărea niciodată.
--
--   nearby_teams()            echipele din festivalul și grupa ta, cu loc liber: întâi cele de la coada
--                             ta, apoi cele mai apropiate (distanța lipsește la 14–15, ca pe hartă)
--   request_join_team(team)   cererea de a intra într-o echipă aleasă: aceeași propunere ca înainte,
--                             intri după ce accepți
--   match_queue(name)         doar echipă nouă cu oameni din coada ta (ramura cu echipă existentă
--                             s-a mutat în request_join_team); restul e identic cu 20261212233000.
--
-- Echipele în care cineva are ghost mode nu apar: ghost mode înseamnă „nu ești pus cu necunoscuți”.

-- ─── echipele din jur ───────────────────────────────────────────────────
create or replace function public.nearby_teams()
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me  public.profiles := public.require_me();
  my  public.positions;
begin
  select * into my from public.positions where user_id = me.id;
  return coalesce((
    select jsonb_agg(to_jsonb(x) - 'score' order by x.same_queue desc, x.distance nulls last, x.score desc, x.team_id)
      from (
        select
          t.id as team_id,
          t.name,
          t.color,
          t.queue_id,
          q.name as queue_name,
          coalesce(t.queue_id = my.queue_id, false) as same_queue,
          count(*)::integer as size,
          case when me.age_group = '14_15' or my.user_id is null or avg(po.x) is null then null
               else round(sqrt(power(avg(po.x) - my.x, 2) + power(avg(po.y) - my.y, 2)))::integer
          end as distance,
          coalesce((
            select array_agg(a order by a)
              from unnest(me.artists) a
             where exists (
               select 1 from public.team_members tm2 join public.profiles p2 on p2.id = tm2.user_id
                where tm2.team_id = t.id and a = any (p2.artists))
          ), '{}') as common_artists,
          avg(public.match_score(member, me)) as score
        from public.teams t
        join public.team_members tm on tm.team_id = t.id
        join public.profiles member on member.id = tm.user_id
        left join public.positions po on po.user_id = member.id
        left join public.queues q on q.id = t.queue_id
        where t.festival_id = me.festival_id and t.age_group = me.age_group
        group by t.id, t.name, t.color, t.queue_id, q.name
        having bool_and(member.age_group = me.age_group)
           and bool_and(not member.is_ghost)
           and bool_and(member.id <> me.id)
           and count(*) +
               (select count(*) from public.team_invites i where i.team_id = t.id) +
               (select count(*) from public.team_match_proposals mp
                  join public.team_match_proposal_members m on m.proposal_id = mp.id
                 where mp.target_team_id = t.id and mp.status = 'pending' and m.active) < 6
        order by coalesce(t.queue_id = my.queue_id, false) desc, 8 nulls last, score desc
        limit 12
      ) x
  ), '[]'::jsonb);
end $$;

-- ─── cererea de a intra într-o echipă aleasă ─────────────────────────────
create or replace function public.request_join_team(p_team uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me        public.profiles := public.require_me();
  my_q      text;
  proposal  uuid;
  pending_target uuid;
  t         public.teams;
  taken     integer;
begin
  perform public.lock_team_group(me.festival_id, me.age_group);
  perform public.expire_match_proposals(me.festival_id, me.age_group);

  select queue_id into my_q from public.positions where user_id = me.id;
  if my_q is null then
    raise exception using message = 'NOT_IN_QUEUE', detail = 'Intră mai întâi într-o coadă de pe hartă.';
  end if;

  select p.id, p.target_team_id into proposal, pending_target
    from public.team_match_proposals p
    join public.team_match_proposal_members m on m.proposal_id = p.id
   where p.status = 'pending' and m.user_id = me.id and m.active
   order by p.created_at desc
   limit 1;
  if proposal is not null then
    if pending_target is distinct from p_team then
      raise exception using message = 'BAD_INPUT', detail = 'Ai deja o propunere în așteptare. Răspunde-i întâi.';
    end if;
    return public.team_match_proposal_json(proposal);
  end if;
  if exists (select 1 from public.team_members where user_id = me.id) then
    raise exception using message = 'ALREADY_IN_TEAM', detail = 'Ești deja într-o echipă.';
  end if;
  if me.is_ghost then
    raise exception using message = 'FORBIDDEN', detail = 'Ești în ghost mode. Dezactivează-l ca să intri într-o echipă.';
  end if;

  select * into t from public.teams where id = p_team;
  if t.id is null or t.festival_id <> me.festival_id or t.age_group <> me.age_group
     or exists (
       select 1 from public.team_members tm join public.profiles p on p.id = tm.user_id
        where tm.team_id = t.id and (p.age_group <> me.age_group or p.is_ghost))
  then
    raise exception using message = 'FORBIDDEN', detail = 'Echipa nu mai e disponibilă.';
  end if;

  select (select count(*) from public.team_members where team_id = t.id) +
         (select count(*) from public.team_invites i where i.team_id = t.id) +
         (select count(*) from public.team_match_proposals mp
            join public.team_match_proposal_members m on m.proposal_id = mp.id
           where mp.target_team_id = t.id and mp.status = 'pending' and m.active)
    into taken;
  if taken >= 6 then
    raise exception using message = 'TEAM_FULL', detail = 'Echipa e deja plină.';
  end if;

  insert into public.team_match_proposals
    (created_by, target_team_id, festival_id, queue_id, age_group, team_name, color)
  values (me.id, t.id, me.festival_id, my_q, me.age_group, t.name, t.color)
  returning id into proposal;
  insert into public.team_match_proposal_members (proposal_id, user_id, status, active)
  select proposal, tm.user_id, 'accepted', false
    from public.team_members tm where tm.team_id = t.id;
  insert into public.team_match_proposal_members (proposal_id, user_id, status, active)
  values (proposal, me.id, 'pending', true);
  return public.team_match_proposal_json(proposal);
end $$;

-- ─── match_queue: doar echipă nouă ───────────────────────────────────────
create or replace function public.match_queue(p_name text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me        public.profiles := public.require_me();
  my_q      text;
  clean     text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  proposal  uuid;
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


  select coalesce(array_agg(c.id order by c.score desc, c.updated_at, c.id), '{}'::uuid[])
    into partners
    from (
      select p.id, public.match_score(p, me) as score, po.updated_at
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
         -- nici oamenii dintr-o propunere refuzată (de tine sau de ei) în ultimele 30 de minute
         and not exists (
           select 1
             from public.team_match_proposals dp
             join public.team_match_proposal_members d_me on d_me.proposal_id = dp.id and d_me.user_id = me.id
             join public.team_match_proposal_members d_p on d_p.proposal_id = dp.id and d_p.user_id = p.id
            where dp.target_team_id is null
              and dp.created_at > now() - interval '30 minutes'
              and (d_me.status = 'declined' or d_p.status = 'declined')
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

-- ─── respond_match_proposal: echipa aleasă poate fi la altă coadă ─────────
-- Singura schimbare față de 20261212210500_match_acceptance.sql: la intrarea într-o echipă existentă nu mai
-- cerem ca echipa să fie la coada din propunere (o alegi din lista echipelor din jur).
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
            and t.age_group = me.age_group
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

revoke execute on function public.nearby_teams() from public, anon;
grant execute on function public.nearby_teams() to authenticated;
revoke execute on function public.request_join_team(uuid) from public, anon;
grant execute on function public.request_join_team(uuid) to authenticated;
