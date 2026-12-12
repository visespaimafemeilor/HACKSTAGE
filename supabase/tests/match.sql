-- Teste pentru BE-06 (match_user / match_queue). Rulează totul într-o tranzacție și face rollback,
-- deci nu lasă nimic în bază. Orice aserțiune picată oprește scriptul cu eroare.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/match.sql
--   (sau: npm run test:match, care rulează și testul de concurență)
--
-- Acoperă: exemplul cu Ana din plan, 16_17 și 18_plus niciodată împreună, maximum 6 membri,
-- erorile NOT_IN_QUEUE / ALREADY_IN_TEAM, drepturile (match_user nu e apelabil din client), jaccard.
-- Apelurile simultane sunt în scripts/test-match.mjs (au nevoie de conexiuni separate).

\set QUIET on
begin;

-- ─── utilitare de test (pg_temp: dispar la finalul sesiunii) ─────────────
create function pg_temp.assert(ok boolean, what text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'FAIL: %', what; end if;
  raise notice 'ok  %', what;
end $$;

-- utilizator anonim + profil (+ poziție în coadă dacă p_queue nu e null)
create function pg_temp.person(p_id uuid, p_name text, p_group public.age_group, p_artists text[], p_queue text)
returns uuid language plpgsql as $$
begin
  insert into auth.users (instance_id, id, aud, role, is_anonymous, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', p_id, 'authenticated', 'authenticated', true,
          '{"provider":"anonymous","test":true}', '{}', now(), now());
  insert into public.profiles (id, display_name, age_group, festival_id, artists)
  values (p_id, p_name, p_group, 'nibiru', p_artists);
  if p_queue is not null then
    insert into public.positions (user_id, queue_id, x, y) values (p_id, p_queue, 10, 10);
  end if;
  return p_id;
end $$;

-- eroarea (message) aruncată de match_user, sau 'OK'
create function pg_temp.match_error(p_user uuid) returns text language plpgsql as $$
begin
  perform public.match_user(p_user);
  return 'OK';
exception when others then
  return sqlerrm;
end $$;

-- cozi de test (nu se ating de cele din seed)
insert into public.queues (id, festival_id, name, type, polygon, anchor, capacity, service_rate_per_min) values
  ('test-poarta-2',  'nibiru', 'Test Poarta 2',  'entrance', '[[0,0],[100,0],[100,100],[0,100]]', '[50,50]', 50, 5),
  ('test-mixt',      'nibiru', 'Test mixt',      'entrance', '[[0,0],[100,0],[100,100],[0,100]]', '[50,50]', 50, 5),
  ('test-plina',     'nibiru', 'Test plină',     'entrance', '[[0,0],[100,0],[100,100],[0,100]]', '[50,50]', 50, 5),
  ('test-alta',      'nibiru', 'Test altă coadă','entrance', '[[0,0],[100,0],[100,100],[0,100]]', '[50,50]', 50, 5);

-- ═══ 1. jaccard ══════════════════════════════════════════════════════════
select pg_temp.assert(public.jaccard('{}', '{}') = 0, 'jaccard: ambele goale = 0');
select pg_temp.assert(public.jaccard(null, null) = 0, 'jaccard: null = 0');
select pg_temp.assert(public.jaccard('{a,b}', '{b,c}') = 1.0 / 3, 'jaccard: {a,b} vs {b,c} = 1/3');
select pg_temp.assert(public.jaccard('{a,a,b}', '{a,b}') = 1, 'jaccard: duplicatele nu contează');
select pg_temp.assert(public.jaccard('{a}', '{}') = 0, 'jaccard: o parte goală = 0');
select pg_temp.assert(
  public.jaccard('{Ian,"Bogdan DLP","Travis Scott",Azteca,Nane}', '{Ian,Nane,Azteca,Oscar}') = 0.5,
  'jaccard: Ana vs Radu = 0.50 (exemplul din plan)');

-- ═══ 2. exemplul cu Ana (planul, secțiunea 4) ═══════════════════════════
-- Dan are în plan doar 2 artiști, dar profilul cere minimum 3: i-am adăugat „Golan”, pe care nu-l
-- mai are nimeni, deci scorurile și artiștii comuni rămân cei din plan.
select pg_temp.person('a0000000-0000-4000-8000-000000000001', 'Ana',  '16_17',   '{Ian,"Bogdan DLP","Travis Scott",Azteca,Nane}', 'test-poarta-2');
select pg_temp.person('a0000000-0000-4000-8000-000000000002', 'Radu', '16_17',   '{Ian,Nane,Azteca,Oscar}',                     'test-poarta-2');
select pg_temp.person('a0000000-0000-4000-8000-000000000003', 'Mara', '16_17',   '{"Travis Scott","Playboi Carti",Ian}',         'test-poarta-2');
select pg_temp.person('a0000000-0000-4000-8000-000000000004', 'Dan',  '16_17',   '{"Satra B.E.N.Z.",Oscar,Golan}',               'test-poarta-2');
select pg_temp.person('a0000000-0000-4000-8000-000000000005', 'Vlad', '18_plus', '{Ian,Nane,Azteca,"Travis Scott"}',             'test-poarta-2');
-- cineva compatibil, dar din altă coadă: nu trebuie să intre
select pg_temp.person('a0000000-0000-4000-8000-000000000006', 'Ioana', '16_17',  '{Ian,"Bogdan DLP","Travis Scott",Azteca,Nane}', 'test-alta');
-- cineva compatibil din aceeași coadă, dar ghost: nu trebuie să intre
select pg_temp.person('a0000000-0000-4000-8000-000000000007', 'Ghost', '16_17',  '{Ian,"Bogdan DLP","Travis Scott",Azteca,Nane}', 'test-poarta-2');
update public.profiles set is_ghost = true where id = 'a0000000-0000-4000-8000-000000000007';

-- Ana cere o propunere: nimeni nu ajunge în team_members până când toți acceptă.
create temp table ana_proposal (t jsonb);
grant insert on ana_proposal to authenticated;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
insert into ana_proposal select public.match_queue('Neon Crew');
reset role;

select pg_temp.assert((select t is not null from ana_proposal), 'Ana: match_queue întoarce o propunere');
select pg_temp.assert(
  (select t->>'team_name' = 'Neon Crew' and
          array(select m->>'display_name' from jsonb_array_elements(t->'members') as members(m) order by m->>'display_name')
            = array['Ana', 'Dan', 'Mara', 'Radu']
   from ana_proposal),
  'Ana: propunerea păstrează numele ales și toți candidații compatibili');
select pg_temp.assert(
  not exists (select 1 from public.team_members where user_id in (
    'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002',
    'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000004')),
  'Ana: nimeni nu intră înainte de acceptarea tuturor');
select pg_temp.assert(
  not exists (select 1 from public.team_members where user_id in ('a0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000007')),
  'Ana: omul din altă coadă și cel în ghost mode nu sunt propuși');

do $$
declare candidate record;
begin
  for candidate in
    select user_id from public.team_match_proposal_members
     where proposal_id = ((select t->>'id' from ana_proposal))::uuid
     order by user_id
  loop
    perform set_config('request.jwt.claims', json_build_object('sub', candidate.user_id, 'role', 'authenticated')::text, true);
    perform public.respond_match_proposal(((select t->>'id' from ana_proposal))::uuid, true);
    if exists (
      select 1 from public.team_match_proposal_members
       where proposal_id = ((select t->>'id' from ana_proposal))::uuid and status <> 'accepted'
    ) then
      perform pg_temp.assert(
        not exists (select 1 from public.team_members where user_id in (
          'a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002',
          'a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000004')),
        'Ana: acceptarea parțială nu adaugă membri');
    end if;
  end loop;
end $$;

create temp table ana_team (t jsonb);
insert into ana_team
select public.team_json(tm.team_id, 'a0000000-0000-4000-8000-000000000001')
  from public.team_members tm where tm.user_id = 'a0000000-0000-4000-8000-000000000001';
select pg_temp.assert(
  (select array(select jsonb_array_elements_text(t->'common_artists') order by 1) from ana_team)
    = array['Azteca', 'Ian', 'Nane', 'Oscar', 'Travis Scott'],
  'Ana: artiștii comuni = Ian, Nane, Azteca, Travis Scott, Oscar');
select pg_temp.assert(
  (select t->>'queue_id' = 'test-poarta-2' and t->>'age_group' = '16_17' and (t->>'score')::int = 0
          and t->'icebreaker' = 'null'::jsonb and t->>'origin' = 'matching' and t->'pending_invites' = '[]'::jsonb
          and t->>'name' = 'Neon Crew'
          and t->>'color' ~ '^#[0-9A-F]{6}$' and length(t->>'name') > 0
          and (t->>'id')::uuid is not null
   from ana_team),
  'Ana: acceptarea tuturor creează Team cu numele ales');
select pg_temp.assert(
  (select array(select jsonb_object_keys(t->'members'->0) order by 1) from ana_team) = array['display_name', 'user_id'],
  'Ana: members[] = {user_id, display_name}, fără alte câmpuri');

create temp table renamed_team (t jsonb);
grant insert on renamed_team to authenticated;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
insert into renamed_team select public.rename_team('Neon Stars');
reset role;
select pg_temp.assert(
  (select t->>'name' = 'Neon Stars' from renamed_team),
  'Ana: un membru poate redenumi echipa');

select pg_temp.person('a0000000-0000-4000-8000-000000000009', 'Decliner', '16_17', '{Ian,Nane,Azteca}', 'test-poarta-2');
grant select on ana_team to authenticated;
create temp table declined_proposal (t jsonb);
grant insert, select on declined_proposal to authenticated;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000009","role":"authenticated"}';
insert into declined_proposal select public.request_join_team((select (t->>'id')::uuid from ana_team));
select public.respond_match_proposal((select (t->>'id')::uuid from declined_proposal), false);
reset role;
select pg_temp.assert(
  not exists (select 1 from public.team_members where user_id = 'a0000000-0000-4000-8000-000000000009'),
  'Refuzul: utilizatorul nu este adăugat în echipă');

-- a doua apăsare: ALREADY_IN_TEAM
select pg_temp.assert(pg_temp.match_error('a0000000-0000-4000-8000-000000000001') = 'ALREADY_IN_TEAM', 'Ana: al doilea apel -> ALREADY_IN_TEAM');
-- Radu a fost adus în echipă de Ana: tot ALREADY_IN_TEAM
select pg_temp.assert(pg_temp.match_error('a0000000-0000-4000-8000-000000000002') = 'ALREADY_IN_TEAM', 'Radu (adus de Ana) -> ALREADY_IN_TEAM');
-- Vlad: echipa Anei are loc, dar e din altă grupă; nu mai e niciun 18_plus în coadă -> null
select pg_temp.assert(
  (select public.match_user('a0000000-0000-4000-8000-000000000005')) is null,
  'Vlad: niciun 18_plus în coadă -> null, nu intră în echipa Anei');
select pg_temp.assert(
  not exists (select 1 from public.teams where queue_id = 'test-poarta-2' and age_group = '18_plus'),
  'Vlad: nu rămâne nicio echipă goală după null');
-- ghost -> FORBIDDEN
select pg_temp.assert(pg_temp.match_error('a0000000-0000-4000-8000-000000000007') = 'FORBIDDEN', 'ghost -> FORBIDDEN');
-- fără poziție -> NOT_IN_QUEUE
select pg_temp.person('a0000000-0000-4000-8000-000000000008', 'Fără Coadă', '16_17', '{Ian,Nane,Azteca}', null);
select pg_temp.assert(pg_temp.match_error('a0000000-0000-4000-8000-000000000008') = 'NOT_IN_QUEUE', 'fără poziție -> NOT_IN_QUEUE');
-- Ioana e singură în coada ei: nimeni compatibil -> null
select pg_temp.assert((select public.match_user('a0000000-0000-4000-8000-000000000006')) is null, 'singur în coadă -> null');

-- ═══ 3. 16_17 și 18_plus nu ajung niciodată în aceeași echipă ════════════
-- 12 de 16_17 și 12 de 18_plus, cu artiști identici (scor maxim între grupe), amestecați în coadă;
-- toți apasă „Găsește echipă”, alternând grupele.
do $$
declare i int; g public.age_group;
begin
  for i in 1 .. 24 loop
    g := case when i % 2 = 0 then '16_17' else '18_plus' end;
    perform pg_temp.person(('b0000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
                           'Mixt ' || i, g, '{Ian,Nane,Azteca,"Travis Scott"}', 'test-mixt');
  end loop;
  for i in 1 .. 24 loop
    perform pg_temp.match_error(('b0000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid);
  end loop;
end $$;

select pg_temp.assert(
  (select count(*) from public.team_members tm join public.teams t on t.id = tm.team_id where t.queue_id = 'test-mixt') = 24,
  'mixt: toți 24 au primit echipă');
select pg_temp.assert(
  not exists (
    select 1 from public.team_members tm
    join public.profiles p on p.id = tm.user_id
    group by tm.team_id having count(distinct p.age_group) > 1),
  'mixt: nicio echipă (din toată baza) nu are două grupe de vârstă');
select pg_temp.assert(
  not exists (
    select 1 from public.team_members tm
    join public.teams t on t.id = tm.team_id
    join public.profiles p on p.id = tm.user_id
    where p.age_group <> t.age_group),
  'mixt: fiecare membru are grupa echipei');

-- plasa de siguranță: chiar și o scriere directă e refuzată
do $$
declare v_team uuid; v_adult uuid;
begin
  select tm.team_id into v_team from public.team_members tm join public.teams t on t.id = tm.team_id
   where t.queue_id = 'test-mixt' and t.age_group = '16_17' limit 1;
  v_adult := pg_temp.person('b0000000-0000-4000-8000-000000000999', 'Adult Nou', '18_plus', '{Ian,Nane,Azteca}', 'test-mixt');
  begin
    insert into public.team_members (user_id, team_id) values (v_adult, v_team);
    raise exception 'FAIL: un 18_plus a fost inserat direct într-o echipă 16_17';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  raise notice 'ok  mixt: inserarea directă a unui adult într-o echipă de minori -> FORBIDDEN';
end $$;

-- ═══ 4. echipa nu depășește niciodată 6 membri ═══════════════════════════
-- 23 de oameni în aceeași coadă și grupă, toți apasă pe rând
do $$
declare i int;
begin
  for i in 1 .. 23 loop
    perform pg_temp.person(('c0000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
                           'Plin ' || i, '18_plus', array['Ian', 'Nane', 'Azteca', 'Artist ' || (i % 3)], 'test-plina');
  end loop;
  for i in 1 .. 23 loop
    perform pg_temp.match_error(('c0000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid);
  end loop;
end $$;

select pg_temp.assert(
  (select max(n) from (select count(*) as n from public.team_members group by team_id) s) <= 6,
  'plină: nicio echipă din bază nu are peste 6 membri');
select pg_temp.assert(
  (select count(*) from public.team_members tm join public.teams t on t.id = tm.team_id where t.queue_id = 'test-plina') = 23,
  'plină: toți 23 au primit echipă');
select pg_temp.assert(
  (select count(*) from (select t.id from public.teams t join public.team_members tm on tm.team_id = t.id
                         where t.queue_id = 'test-plina' group by t.id having count(*) < 6) s) <= 1,
  'plină: echipele se umplu înainte să se creeze una nouă (cel mult una cu loc)');

do $$
declare v_team uuid; v_extra uuid;
begin
  select tm.team_id into v_team from public.team_members tm join public.teams t on t.id = tm.team_id
   where t.queue_id = 'test-plina' group by tm.team_id having count(*) = 6 limit 1;
  v_extra := pg_temp.person('c0000000-0000-4000-8000-000000000999', 'Al Șaptelea', '18_plus', '{Ian,Nane,Azteca}', 'test-plina');
  begin
    insert into public.team_members (user_id, team_id) values (v_extra, v_team);
    raise exception 'FAIL: al 7-lea membru a fost inserat';
  exception when others then
    if sqlerrm <> 'TEAM_FULL' then raise; end if;
  end;
  raise notice 'ok  plină: inserarea directă a celui de-al 7-lea membru -> TEAM_FULL';
end $$;

-- ═══ 5. drepturi ═════════════════════════════════════════════════════════
do $$
begin
  set local role authenticated;
  perform set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-000000000008","role":"authenticated"}', true);
  begin
    perform public.match_user('a0000000-0000-4000-8000-000000000008');
    raise exception 'FAIL: authenticated a putut apela match_user direct';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.team_json('00000000-0000-0000-0000-000000000000', null);
    raise exception 'FAIL: authenticated a putut apela team_json';
  exception when insufficient_privilege then null;
  end;
  set local role anon;
  begin
    perform public.match_queue('Team Test');
    raise exception 'FAIL: anon a putut apela match_queue';
  exception when insufficient_privilege then null;
  end;
  reset role;
  raise notice 'ok  drepturi: match_user / team_json închise pentru client, match_queue închis pentru anon';
end $$;

select pg_temp.assert(
  has_function_privilege('authenticated', 'public.match_queue(text)', 'execute'),
  'drepturi: authenticated poate apela match_queue');
select pg_temp.assert(
  has_function_privilege('authenticated', 'public.get_match_proposals()', 'execute')
  and has_function_privilege('authenticated', 'public.respond_match_proposal(uuid, boolean)', 'execute')
  and has_function_privilege('authenticated', 'public.rename_team(text)', 'execute')
  and not has_table_privilege('authenticated', 'public.team_match_proposal_members', 'select'),
  'drepturi: API-ul propunerilor e expus fără acces direct la tabel');

\echo 'match.sql: toate testele au trecut'
rollback;
