-- Refuzul unei propuneri de echipă e ținut minte 30 de minute: match_queue nu-ți mai propune
-- echipa refuzată și nici oamenii dintr-o propunere refuzată (de tine sau de ei). Altfel cine refuză
-- primea imediat aceeași echipă la următoarea căutare și nu o putea evita.
-- Restul funcției e identic cu 20261212210500_match_acceptance.sql.

create index if not exists team_match_members_user_status_idx
  on public.team_match_proposal_members (user_id, status);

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
     -- o echipă refuzată nu-ți mai e propusă 30 de minute
     and not exists (
       select 1
         from public.team_match_proposals dp
         join public.team_match_proposal_members dm on dm.proposal_id = dp.id
        where dp.target_team_id = t.id and dm.user_id = me.id and dm.status = 'declined'
          and dp.created_at > now() - interval '30 minutes'
     )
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
