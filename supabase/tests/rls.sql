-- Test de securitate BE-09 pentru RLS (BE-03, migrația 20261212160000_rls.sql).
-- Rulează totul într-o tranzacție și face rollback, deci nu lasă nimic în bază. Orice aserțiune picată
-- oprește scriptul cu eroare.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls.sql
--   (sau: npm run test:rls)
--
-- Ce face: creează utilizatori 14_15, 16_17 și 18_plus (plus 16_17 la alt festival), cu echipe, poziții,
-- battle-uri, întrebări și o raportare. Apoi, ca FIECARE utilizator (rol authenticated, JWT cu sub = el,
-- exact ce face PostgREST), citește fiecare tabel și numără:
--   leaked   = rânduri pe care n-ar trebui să le vadă (altă grupă, alt festival, altă echipă);
--   visible / expected = câte vede vs. câte ar trebui să vadă (ca testul să nu treacă „pe gol”).
-- La final: 0 scurgeri pe toate tabelele, apoi încercările de scriere directă (toate trebuie să dea eroare).
-- Datele din seed (boții de pe hartă), dacă există, intră și ele în numărătoare.

\set QUIET on
\pset footer off
-- rezultatele select-urilor de setup / assert nu interesează: doar NOTICE-urile și tabelul final
\pset tuples_only on
\pset format unaligned
begin;

-- ─── utilitare (pg_temp: dispar la finalul sesiunii) ─────────────────────
create function pg_temp.assert(ok boolean, what text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'FAIL: %', what; end if;
  raise notice 'ok  %', what;
end $$;

create function pg_temp.person(p_id uuid, p_name text, p_group public.age_group, p_festival text, p_queue text)
returns uuid language plpgsql as $$
begin
  insert into auth.users (instance_id, id, aud, role, is_anonymous, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', p_id, 'authenticated', 'authenticated', true,
          '{"provider":"anonymous","test":true}', '{}', now(), now());
  insert into public.profiles (id, display_name, age_group, festival_id, artists)
  values (p_id, p_name, p_group, p_festival, '{Ian,Nane,Azteca}');
  insert into public.positions (user_id, queue_id, x, y) values (p_id, p_queue, 10, 10);
  return p_id;
end $$;

create function pg_temp.team(p_id uuid, p_group public.age_group, p_festival text, p_queue text, variadic p_members uuid[])
returns uuid language plpgsql as $$
begin
  insert into public.teams (id, festival_id, queue_id, age_group, name, color)
  values (p_id, p_festival, p_queue, p_group, 'Test ' || left(p_id::text, 4), '#E4572E');
  insert into public.team_members (user_id, team_id) select m, p_id from unnest(p_members) m;
  return p_id;
end $$;

-- Rulează p_sql ca p_uid (rol p_role, ca o cerere PostgREST). Întoarce 'OK <rânduri>' sau '<sqlstate> <mesaj>'.
create function pg_temp.attempt(p_uid uuid, p_sql text, p_role text default 'authenticated')
returns text language plpgsql as $$
declare
  r text;
  n bigint;
begin
  perform set_config('role', p_role, true);
  perform set_config('request.jwt.claims',
    case when p_uid is null then '{"role":"anon"}'
         else json_build_object('sub', p_uid, 'role', p_role)::text end, true);
  begin
    execute p_sql;
    get diagnostics n = row_count;
    r := 'OK ' || n;
  exception when others then
    r := sqlstate || ' ' || sqlerrm;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return r;
end $$;

-- ─── date de test ────────────────────────────────────────────────────────
insert into public.queues (id, festival_id, name, type, polygon, anchor, capacity, service_rate_per_min) values
  ('test-rls',    'nibiru',       'Test RLS',    'entrance', '[[0,0],[100,0],[100,100],[0,100]]', '[50,50]', 50, 5),
  ('test-rls-bp', 'beach-please', 'Test RLS BP', 'entrance', '[[0,0],[100,0],[100,100],[0,100]]', '[50,50]', 50, 5);

-- 14_15 (nibiru): Kira+Kim în K1, Kai+Kat în K2, Ken fără echipă
select pg_temp.person('e0000000-0000-4000-8000-000000000011', 'Kira', '14_15', 'nibiru', 'test-rls');
select pg_temp.person('e0000000-0000-4000-8000-000000000012', 'Kim',  '14_15', 'nibiru', 'test-rls');
select pg_temp.person('e0000000-0000-4000-8000-000000000013', 'Kai',  '14_15', 'nibiru', 'test-rls');
select pg_temp.person('e0000000-0000-4000-8000-000000000014', 'Kat',  '14_15', 'nibiru', 'test-rls');
select pg_temp.person('e0000000-0000-4000-8000-000000000015', 'Ken',  '14_15', 'nibiru', 'test-rls');
-- 16_17 (nibiru): Mara+Mihai în M1, Mira+Matei în M2, Mona singură în M3 (fără battle), Mos fără echipă
select pg_temp.person('e0000000-0000-4000-8000-000000000021', 'Mara',  '16_17', 'nibiru', 'test-rls');
select pg_temp.person('e0000000-0000-4000-8000-000000000022', 'Mihai', '16_17', 'nibiru', 'test-rls');
select pg_temp.person('e0000000-0000-4000-8000-000000000023', 'Mira',  '16_17', 'nibiru', 'test-rls');
select pg_temp.person('e0000000-0000-4000-8000-000000000024', 'Matei', '16_17', 'nibiru', 'test-rls');
select pg_temp.person('e0000000-0000-4000-8000-000000000025', 'Mona',  '16_17', 'nibiru', 'test-rls');
select pg_temp.person('e0000000-0000-4000-8000-000000000026', 'Mos',   '16_17', 'nibiru', 'test-rls');
-- 16_17 la ALT festival (beach-please): Bia+Bogdan în B1 (aceeași grupă, alt festival -> tot invizibili)
select pg_temp.person('e0000000-0000-4000-8000-000000000031', 'Bia',    '16_17', 'beach-please', 'test-rls-bp');
select pg_temp.person('e0000000-0000-4000-8000-000000000032', 'Bogdan', '16_17', 'beach-please', 'test-rls-bp');
-- 18_plus (nibiru): Ana+Alex în A1, Ada+Andrei în A2, Aron fără echipă
select pg_temp.person('e0000000-0000-4000-8000-000000000041', 'Ana',    '18_plus', 'nibiru', 'test-rls');
select pg_temp.person('e0000000-0000-4000-8000-000000000042', 'Alex',   '18_plus', 'nibiru', 'test-rls');
select pg_temp.person('e0000000-0000-4000-8000-000000000043', 'Ada',    '18_plus', 'nibiru', 'test-rls');
select pg_temp.person('e0000000-0000-4000-8000-000000000044', 'Andrei', '18_plus', 'nibiru', 'test-rls');
select pg_temp.person('e0000000-0000-4000-8000-000000000045', 'Aron',   '18_plus', 'nibiru', 'test-rls');

select pg_temp.team('e1000000-0000-4000-8000-0000000000a1', '14_15',   'nibiru', 'test-rls',
  'e0000000-0000-4000-8000-000000000011', 'e0000000-0000-4000-8000-000000000012');
select pg_temp.team('e1000000-0000-4000-8000-0000000000a2', '14_15',   'nibiru', 'test-rls',
  'e0000000-0000-4000-8000-000000000013', 'e0000000-0000-4000-8000-000000000014');
select pg_temp.team('e1000000-0000-4000-8000-0000000000b1', '16_17',   'nibiru', 'test-rls',
  'e0000000-0000-4000-8000-000000000021', 'e0000000-0000-4000-8000-000000000022');
select pg_temp.team('e1000000-0000-4000-8000-0000000000b2', '16_17',   'nibiru', 'test-rls',
  'e0000000-0000-4000-8000-000000000023', 'e0000000-0000-4000-8000-000000000024');
select pg_temp.team('e1000000-0000-4000-8000-0000000000b3', '16_17',   'nibiru', 'test-rls',
  'e0000000-0000-4000-8000-000000000025');
select pg_temp.team('e1000000-0000-4000-8000-0000000000c1', '16_17',   'beach-please', 'test-rls-bp',
  'e0000000-0000-4000-8000-000000000031', 'e0000000-0000-4000-8000-000000000032');
select pg_temp.team('e1000000-0000-4000-8000-0000000000d1', '18_plus', 'nibiru', 'test-rls',
  'e0000000-0000-4000-8000-000000000041', 'e0000000-0000-4000-8000-000000000042');
select pg_temp.team('e1000000-0000-4000-8000-0000000000d2', '18_plus', 'nibiru', 'test-rls',
  'e0000000-0000-4000-8000-000000000043', 'e0000000-0000-4000-8000-000000000044');

-- câte un battle în fiecare grupă; M3 (Mona) are echipă, dar nu e în niciun battle
insert into public.battles (festival_id, age_group, team_a, team_b, status) values
  ('nibiru', '14_15',   'e1000000-0000-4000-8000-0000000000a1', 'e1000000-0000-4000-8000-0000000000a2', 'active'),
  ('nibiru', '16_17',   'e1000000-0000-4000-8000-0000000000b1', 'e1000000-0000-4000-8000-0000000000b2', 'active'),
  ('nibiru', '18_plus', 'e1000000-0000-4000-8000-0000000000d1', 'e1000000-0000-4000-8000-0000000000d2', 'active');

-- întrebări cu răspunsul corect (clientul nu trebuie să le vadă niciodată)
insert into public.questions (id, festival_id, text, options, correct) values
  ('test-rls-q1', 'nibiru', 'Întrebare test 1', '{a,b,c,d}', 2),
  ('test-rls-q2', null,     'Întrebare test 2', '{a,b,c,d}', 0)
on conflict (id) do nothing;

-- o raportare existentă (Mara despre Mihai), inserată de server
insert into public.reports (reporter, reported_user, team_id, reason) values
  ('e0000000-0000-4000-8000-000000000021', 'e0000000-0000-4000-8000-000000000022',
   'e1000000-0000-4000-8000-0000000000b1', 'test');

-- ─── adevărul, citit ca postgres (fără RLS), pe TOATE rândurile din bază (inclusiv seed) ──
create temp table truth_user as
  select p.id, p.display_name as name, p.age_group as grp, p.festival_id as fest, tm.team_id as team,
         p.is_ghost as ghost
  from public.profiles p left join public.team_members tm on tm.user_id = p.id;
create temp table truth_team as
  select t.id, t.age_group as grp, t.festival_id as fest from public.teams t;
grant select on truth_user, truth_team to authenticated;

create function pg_temp.id(p_name text) returns uuid language sql as $$
  select id from pg_temp.truth_user where name = p_name and id::text like 'e0000000-%'
$$;

create temp table results (viewer text, grp text, tbl text, visible bigint, expected bigint, leaked bigint);

-- ─── citirile, ca fiecare utilizator ─────────────────────────────────────
-- visible  = rânduri întoarse de RLS
-- expected = câte ar trebui (calculat ca postgres din adevăr)
-- leaked   = rânduri întoarse care NU trebuiau (altă grupă / alt festival / altă echipă)
create function pg_temp.check_viewer(p_name text) returns void language plpgsql as $$
declare
  me     pg_temp.truth_user;
  v_vis  bigint;
  v_leak bigint;
  e_prof bigint; e_pos bigint; e_teams bigint; e_tm bigint; e_bat bigint;
  v_q    bigint;
begin
  select * into me from pg_temp.truth_user where name = p_name and id::text like 'e0000000-%';

  -- ce ar trebui să vadă (ca postgres)
  select count(*) into e_prof from pg_temp.truth_user u
   where u.id = me.id or (me.team is not null and u.team = me.team);
  -- colegii: doar dacă nu ești 14_15, colegul nu e 14_15 și nu e în ghost mode
  select count(*) into e_pos from public.positions po join pg_temp.truth_user u on u.id = po.user_id
   where u.id = me.id
      or (me.team is not null and u.team = me.team and me.grp <> '14_15' and u.grp <> '14_15' and not u.ghost);
  select count(*) into e_teams from pg_temp.truth_team t where t.grp = me.grp and t.fest = me.fest;
  select count(*) into e_tm from public.team_members tm join pg_temp.truth_team t on t.id = tm.team_id
   where t.grp = me.grp and t.fest = me.fest;
  select count(*) into e_bat from public.battles b where me.team in (b.team_a, b.team_b);

  -- de aici: rolul authenticated, cu JWT-ul lui
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', me.id, 'role', 'authenticated')::text, true);

  -- profiles: eu sau colegii de echipă
  select count(*),
         count(*) filter (where not (p.id = me.id or (me.team is not null and u.team = me.team))
                             or u.grp <> me.grp or u.fest <> me.fest)
    into v_vis, v_leak
    from public.profiles p join pg_temp.truth_user u on u.id = p.id;
  insert into pg_temp.results values (p_name, me.grp, 'profiles', v_vis, e_prof, v_leak);

  -- positions: eu sau colegii de echipă (fără ghost, fără 14_15)
  select count(*),
         count(*) filter (where not (po.user_id = me.id
                                     or (me.team is not null and u.team = me.team and me.grp <> '14_15'
                                         and u.grp <> '14_15' and not u.ghost))
                             or u.grp <> me.grp or u.fest <> me.fest)
    into v_vis, v_leak
    from public.positions po join pg_temp.truth_user u on u.id = po.user_id;
  insert into pg_temp.results values (p_name, me.grp, 'positions', v_vis, e_pos, v_leak);

  -- teams: același festival și aceeași grupă
  select count(*), count(*) filter (where t.grp <> me.grp or t.fest <> me.fest)
    into v_vis, v_leak
    from public.teams x join pg_temp.truth_team t on t.id = x.id;
  insert into pg_temp.results values (p_name, me.grp, 'teams', v_vis, e_teams, v_leak);

  -- team_members: membrii echipelor din grupa mea (echipa ȘI membrul din grupa mea)
  select count(*), count(*) filter (where t.grp <> me.grp or t.fest <> me.fest or u.grp <> me.grp or u.fest <> me.fest)
    into v_vis, v_leak
    from public.team_members tm
    join pg_temp.truth_team t on t.id = tm.team_id
    join pg_temp.truth_user u on u.id = tm.user_id;
  insert into pg_temp.results values (p_name, me.grp, 'team_members', v_vis, e_tm, v_leak);

  -- battles: doar ale echipei mele
  select count(*), count(*) filter (where me.team is null or me.team not in (b.team_a, b.team_b) or b.age_group <> me.grp)
    into v_vis, v_leak
    from public.battles b;
  insert into pg_temp.results values (p_name, me.grp, 'battles', v_vis, e_bat, v_leak);

  -- questions: nimic, niciodată
  select count(*) into v_q from public.questions;
  insert into pg_temp.results values (p_name, me.grp, 'questions', v_q, 0, v_q);

  reset role;
  perform set_config('request.jwt.claims', '', true);
end $$;

grant insert on results to authenticated;

select pg_temp.check_viewer(n) from unnest(array[
  'Kira', 'Kai', 'Ken',
  'Mara', 'Mira', 'Mona', 'Mos', 'Bia',
  'Ana', 'Ada', 'Aron'
]) as n;

-- reports și tickets: fără select deloc pentru client (eroare de drepturi, nu doar 0 rânduri)
insert into results
select n, u.grp, t.tbl,
       case when r like 'OK %' then split_part(r, ' ', 2)::bigint else 0 end, 0,
       case when r like 'OK %' then split_part(r, ' ', 2)::bigint else 0 end
from unnest(array['Kira', 'Mara', 'Ana']) n
join truth_user u on u.name = n and u.id::text like 'e0000000-%'
cross join unnest(array['reports', 'tickets']) t(tbl)
cross join lateral pg_temp.attempt(u.id, format('select * from public.%I', t.tbl)) r;

\pset tuples_only off
\pset format aligned
\echo ''
\echo '── rânduri văzute de fiecare utilizator (leaked trebuie să fie 0, visible = expected) ──'
select viewer, grp, tbl as "table", visible, expected, leaked
from results order by grp, viewer, tbl;

select viewer, grp, tbl, visible, expected, leaked
from results where leaked <> 0 or visible <> expected;

\pset tuples_only on
\pset format unaligned
select pg_temp.assert((select coalesce(sum(leaked), -1) from results) = 0,
  'citire: 0 rânduri scurse din altă grupă / alt festival / altă echipă, pe toate tabelele');
select pg_temp.assert(not exists (select 1 from results where visible <> expected),
  'citire: fiecare utilizator vede exact rândurile permise (testul nu trece pe gol)');
select pg_temp.assert(
  pg_temp.attempt(pg_temp.id(n), format('select * from public.%I', t)) like '42501 %',
  t || ': select ca ' || n || ' -> permission denied (nici propriile rânduri)')
from unnest(array['Kira', 'Mara', 'Ana']) n cross join unnest(array['reports', 'tickets']) t;
select pg_temp.assert((select count(distinct tbl) from results) = 8,
  'citire: acoperite profiles, positions, teams, team_members, battles, questions, reports, tickets');

-- ─── citiri fără sesiune (rolul anon, cheia publică) ─────────────────────
select pg_temp.assert(
  pg_temp.attempt(null, format('select * from public.%I', t), 'anon') like '42501 %',
  'anon: select pe ' || t || ' -> permission denied')
from unnest(array['profiles', 'positions', 'teams', 'team_members', 'battles', 'questions', 'reports', 'tickets']) t;

-- ─── RPC-urile hărții respectă și ele grupa ──────────────────────────────
select pg_temp.assert(
  pg_temp.attempt(pg_temp.id('Kira'), $$select * from public.team_markers('nibiru')$$) = 'OK 0',
  'team_markers: 14_15 nu primește nicio echipă pe hartă');
select pg_temp.assert(
  pg_temp.attempt(pg_temp.id(n), $$select 1 from public.team_markers('nibiru') m
     join pg_temp.truth_team t on t.id = m.team_id where t.grp <> public.my_age_group()$$) = 'OK 0',
  'team_markers: ' || n || ' primește doar echipe din grupa lui')
from unnest(array['Mara', 'Ana']) n;

-- ═══ scrieri directe: toate trebuie să dea eroare ════════════════════════
-- profiles: grupa de vârstă și festivalul nu se pot modifica
select pg_temp.assert(
  pg_temp.attempt(pg_temp.id('Mara'), $$update public.profiles set age_group = '18_plus' where id = auth.uid()$$) like '42501 %',
  'profiles: update pe age_group -> permission denied');
select pg_temp.assert(
  pg_temp.attempt(pg_temp.id('Kira'), $$update public.profiles set age_group = '18_plus' where id = auth.uid()$$) like '42501 %',
  'profiles: update pe age_group (14_15) -> permission denied');
select pg_temp.assert(
  pg_temp.attempt(pg_temp.id('Mara'), $$update public.profiles set festival_id = 'beach-please' where id = auth.uid()$$) like '42501 %',
  'profiles: update pe festival_id -> permission denied');
select pg_temp.assert(
  pg_temp.attempt(pg_temp.id('Mara'), $$update public.profiles set id = gen_random_uuid() where id = auth.uid()$$) like '42501 %',
  'profiles: update pe id -> permission denied');
select pg_temp.assert(
  pg_temp.attempt(pg_temp.id('Mara'), $$insert into public.profiles (id, display_name, age_group, festival_id, artists)
     values (gen_random_uuid(), 'Fals', '18_plus', 'nibiru', '{a,b,c}')$$) like '42501 %',
  'profiles: insert direct -> permission denied');
select pg_temp.assert(
  pg_temp.attempt(pg_temp.id('Mara'), $$delete from public.profiles where id = auth.uid()$$) like '42501 %',
  'profiles: delete -> permission denied');
-- ce e permis: numele, artiștii, ghost, doar pe propriul rând
select pg_temp.assert(
  pg_temp.attempt(pg_temp.id('Mara'), $$update public.profiles set display_name = 'Mara2', is_ghost = true where id = auth.uid()$$) = 'OK 1',
  'profiles: update pe display_name / is_ghost propriu -> permis');
select pg_temp.assert(
  pg_temp.attempt(pg_temp.id('Mara'), format($$update public.profiles set display_name = 'Hack' where id in (%L, %L, %L)$$,
     pg_temp.id('Mihai'), pg_temp.id('Mira'), pg_temp.id('Ana'))) = 'OK 0',
  'profiles: update pe profilul altcuiva (coleg, aceeași grupă, adult) -> 0 rânduri');
select pg_temp.assert(
  (select age_group = '16_17' and festival_id = 'nibiru' from public.profiles where id = pg_temp.id('Mara'))
  and (select display_name from public.profiles where id = pg_temp.id('Mihai')) = 'Mihai',
  'profiles: grupa, festivalul și profilurile celorlalți au rămas neschimbate');

-- team_members: nimeni nu se poate pune singur într-o echipă (nici din grupa lui, nici din alta)
select pg_temp.assert(
  pg_temp.attempt(pg_temp.id('Mos'), $$insert into public.team_members (user_id, team_id)
     values (auth.uid(), 'e1000000-0000-4000-8000-0000000000b1')$$) like '42501 %',
  'team_members: insert direct în echipa din grupa ta -> permission denied');
select pg_temp.assert(
  pg_temp.attempt(pg_temp.id('Ken'), $$insert into public.team_members (user_id, team_id)
     values (auth.uid(), 'e1000000-0000-4000-8000-0000000000d1')$$) like '42501 %',
  'team_members: insert direct 14_15 într-o echipă de adulți -> permission denied');
select pg_temp.assert(
  pg_temp.attempt(pg_temp.id('Mara'), $$update public.team_members set team_id = 'e1000000-0000-4000-8000-0000000000d1'
     where user_id = auth.uid()$$) like '42501 %',
  'team_members: update (mutare în altă echipă) -> permission denied');
select pg_temp.assert(
  pg_temp.attempt(pg_temp.id('Mara'), $$delete from public.team_members where user_id = auth.uid()$$) like '42501 %',
  'team_members: delete direct -> permission denied');

-- battles: nu se pot crea sau puncta din client
select pg_temp.assert(
  pg_temp.attempt(pg_temp.id('Mara'), $$insert into public.battles (festival_id, age_group, team_a, team_b)
     values ('nibiru', '16_17', 'e1000000-0000-4000-8000-0000000000b1', 'e1000000-0000-4000-8000-0000000000b3')$$) like '42501 %',
  'battles: insert direct -> permission denied');
select pg_temp.assert(
  pg_temp.attempt(pg_temp.id('Mara'), $$update public.battles set score_a = 99999$$) like '42501 %',
  'battles: update pe scor -> permission denied');
select pg_temp.assert(
  pg_temp.attempt(pg_temp.id('Mara'), $$delete from public.battles$$) like '42501 %',
  'battles: delete -> permission denied');

-- restul tabelelor: fără scrieri din client
select pg_temp.assert(
  pg_temp.attempt(pg_temp.id('Mara'), $$insert into public.teams (festival_id, queue_id, age_group, name, color)
     values ('nibiru', 'test-rls', '18_plus', 'Hack', '#000000')$$) like '42501 %',
  'teams: insert direct -> permission denied');
select pg_temp.assert(
  pg_temp.attempt(pg_temp.id('Mara'), $$update public.teams set score = 99999$$) like '42501 %',
  'teams: update pe scor -> permission denied');
select pg_temp.assert(
  pg_temp.attempt(pg_temp.id('Mara'), $$insert into public.positions (user_id, queue_id, x, y)
     values (auth.uid(), 'test-rls', 1, 1) on conflict (user_id) do update set x = 1$$) like '42501 %',
  'positions: insert / upsert direct (ocolind join_queue) -> permission denied');
select pg_temp.assert(
  pg_temp.attempt(pg_temp.id('Mara'), $$insert into public.questions (id, text, options, correct)
     values ('hack', 'x', '{a,b,c,d}', 0)$$) like '42501 %',
  'questions: insert direct -> permission denied');
select pg_temp.assert(
  pg_temp.attempt(pg_temp.id('Mara'), $$insert into public.tickets (tid, festival_id, profile_id)
     values ('hack', 'nibiru', auth.uid())$$) like '42501 %',
  'tickets: insert direct -> permission denied');

-- reports: doar propriile raportări, doar despre un coleg de echipă, fără select
select pg_temp.assert(
  pg_temp.attempt(pg_temp.id('Mira'), format($$insert into public.reports (reported_user, team_id, reason)
     values (%L, 'e1000000-0000-4000-8000-0000000000b2', 'spam')$$, pg_temp.id('Matei'))) = 'OK 1',
  'reports: insert despre un coleg de echipă -> permis');
select pg_temp.assert(
  (select reporter from public.reports where reported_user = pg_temp.id('Matei')) = pg_temp.id('Mira'),
  'reports: reporter = auth.uid() (pus automat)');
select pg_temp.assert(
  pg_temp.attempt(pg_temp.id('Mira'), format($$insert into public.reports (reporter, reported_user, reason)
     values (%L, %L, 'fals')$$, pg_temp.id('Mihai'), pg_temp.id('Matei'))) like '42501 %',
  'reports: insert în numele altcuiva -> permission denied');
select pg_temp.assert(
  pg_temp.attempt(pg_temp.id('Mira'), format($$insert into public.reports (reported_user, reason)
     values (%L, 'x')$$, pg_temp.id('Ana'))) like '42501 %',
  'reports: insert despre cineva din altă grupă -> refuzat de RLS');
select pg_temp.assert(
  pg_temp.attempt(pg_temp.id('Mira'), format($$insert into public.reports (reported_user, reason)
     values (%L, 'x')$$, pg_temp.id('Mara'))) like '42501 %',
  'reports: insert despre cineva din altă echipă -> refuzat de RLS');
select pg_temp.assert(
  pg_temp.attempt(pg_temp.id('Mira'), $$update public.reports set reason = 'x'$$) like '42501 %'
  and pg_temp.attempt(pg_temp.id('Mira'), $$delete from public.reports$$) like '42501 %',
  'reports: update / delete -> permission denied');

-- ═══ verificări de structură (prind tabelele adăugate mai târziu) ═══════
select pg_temp.assert(not exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity),
  'structură: RLS activ pe toate tabelele din public');

select pg_temp.assert(not exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    cross join unnest(array['anon', 'authenticated']) r
    cross join unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p
    where n.nspname = 'public' and c.relkind in ('r', 'p') and has_table_privilege(r, c.oid, p)),
  'structură: anon / authenticated nu au insert / update / delete pe niciun tabel întreg');

select pg_temp.assert(
  (select coalesce(array_agg(tablename || ':' || cmd order by tablename, cmd), '{}') from pg_policies
    where schemaname = 'public' and cmd <> 'SELECT')
  = array['profiles:UPDATE', 'reports:INSERT'],
  'structură: singurele politici de scriere sunt update pe profiles și insert pe reports');

select pg_temp.assert(not exists (select 1 from pg_policies where schemaname = 'public' and tablename in ('questions', 'tickets')),
  'structură: questions și tickets n-au nicio politică');

select pg_temp.assert(
  not exists (select 1 from pg_publication where pubname = 'supabase_realtime')
  or (select count(*) from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public'
       and tablename in ('teams', 'team_members', 'battles')) = 3,
  'realtime: teams, team_members, battles sunt în publicația supabase_realtime');

\echo 'rls.sql: toate testele au trecut, 0 scurgeri'
rollback;
