-- Test pentru RT-06 (migrația 20261212180000_realtime.sql). Tranzacție + rollback, nu lasă nimic în bază.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/realtime.sql
--
-- Ce se poate verifica în SQL: publicația, replica identity, că orice intrare / ieșire din echipă produce
-- un UPDATE pe rândul echipei (evenimentul pe care îl ascultă clientul) și get_my_team.
-- Că serverul Realtime trece evenimentele prin RLS nu se vede din SQL: se bazează pe politicile testate
-- în rls.sql (Realtime rulează select-ul politicii ca abonatul) și se verifică pe două browsere.

\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

create function pg_temp.assert(ok boolean, what text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'FAIL: %', what; end if;
  raise notice 'ok  %', what;
end $$;

create function pg_temp.person(p_id uuid, p_name text, p_group public.age_group) returns uuid language plpgsql as $$
begin
  insert into auth.users (instance_id, id, aud, role, is_anonymous, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', p_id, 'authenticated', 'authenticated', true,
          '{"provider":"anonymous","test":true}', '{}', now(), now());
  insert into public.profiles (id, display_name, age_group, festival_id, artists)
  values (p_id, p_name, p_group, 'nibiru', '{Ian,Nane,Azteca}');
  return p_id;
end $$;

-- rulează p_sql ca p_uid și întoarce rezultatul (text) sau eroarea
create function pg_temp.as_user(p_uid uuid, p_sql text, p_role text default 'authenticated') returns text language plpgsql as $$
declare r text;
begin
  perform set_config('role', p_role, true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', p_role)::text, true);
  begin
    execute p_sql into r;
    r := coalesce(r, 'NULL');
  exception when others then
    r := sqlstate || ' ' || sqlerrm;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return r;
end $$;

-- ═══ 1. publicația și replica identity ═══════════════════════════════════
select pg_temp.assert(
  (select count(*) from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public'
     and tablename in ('teams', 'team_members', 'battles')) = 3,
  'publicație: teams, team_members, battles sunt în supabase_realtime');

select pg_temp.assert(
  (select bool_and(relreplident = 'd') from pg_class
    where oid in ('public.teams'::regclass, 'public.team_members'::regclass, 'public.battles'::regclass)),
  'replica identity: DEFAULT pe toate trei (clientul re-citește, nu folosește rândul vechi)');

-- ═══ 2. intrare / ieșire din echipă -> UPDATE pe rândul echipei ══════════
select pg_temp.person('f0000000-0000-4000-8000-000000000001', 'Ana',  '16_17');
select pg_temp.person('f0000000-0000-4000-8000-000000000002', 'Radu', '16_17');
select pg_temp.person('f0000000-0000-4000-8000-000000000003', 'Vlad', '18_plus');
select pg_temp.person('f0000000-0000-4000-8000-000000000004', 'Mara', '16_17');
insert into public.teams (id, festival_id, queue_id, age_group, name, color) values
  ('f1000000-0000-4000-8000-000000000001', 'nibiru', 'q', '16_17',   'Test RT',  '#E4572E'),
  ('f1000000-0000-4000-8000-000000000002', 'nibiru', 'q', '18_plus', 'Test RT2', '#E4572E');

-- jurnal al UPDATE-urilor pe teams (exact ce ar ajunge în WAL -> Realtime)
create temp table team_updates (team_id uuid);
create function pg_temp.log_team_update() returns trigger language plpgsql as $$
begin
  insert into pg_temp.team_updates values (new.id);
  return null;
end $$;
create trigger zz_log_team_update after update on public.teams for each row execute function pg_temp.log_team_update();

insert into public.team_members (user_id, team_id) values
  ('f0000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000001');
select pg_temp.assert(
  (select count(*) from team_updates where team_id = 'f1000000-0000-4000-8000-000000000001') = 1,
  'trigger: un membru nou -> un UPDATE pe echipa lui');

insert into public.team_members (user_id, team_id) values
  ('f0000000-0000-4000-8000-000000000002', 'f1000000-0000-4000-8000-000000000001');
delete from team_updates;
delete from public.team_members where user_id = 'f0000000-0000-4000-8000-000000000002';
select pg_temp.assert(
  (select count(*) from team_updates where team_id = 'f1000000-0000-4000-8000-000000000001') = 1,
  'trigger: cineva iese -> UPDATE pe echipă (ieșirile ajung live fără abonare la DELETE)');

select pg_temp.assert(
  not exists (select 1 from team_updates where team_id <> 'f1000000-0000-4000-8000-000000000001'),
  'trigger: nicio altă echipă nu primește UPDATE');

select pg_temp.assert(
  not has_function_privilege('authenticated', 'public.touch_team_on_members()', 'execute'),
  'trigger: funcția nu e apelabilă din client');

-- ═══ 3. get_my_team ══════════════════════════════════════════════════════
select pg_temp.assert(
  pg_temp.as_user('f0000000-0000-4000-8000-000000000001', $$select public.get_my_team() ->> 'id'$$)
    = 'f1000000-0000-4000-8000-000000000001',
  'get_my_team: membrul primește echipa lui');
select pg_temp.assert(
  pg_temp.as_user('f0000000-0000-4000-8000-000000000001',
    $$select jsonb_array_length(public.get_my_team() -> 'members')::text$$) = '1',
  'get_my_team: membrii sunt în forma Team (members[])');
select pg_temp.assert(
  pg_temp.as_user('f0000000-0000-4000-8000-000000000004', $$select public.get_my_team()::text$$) = 'NULL',
  'get_my_team: cine n-are echipă primește null');
select pg_temp.assert(
  pg_temp.as_user('f0000000-0000-4000-8000-000000000003', $$select public.get_my_team()::text$$) = 'NULL',
  'get_my_team: un adult fără echipă nu vede echipa de 16_17');
select pg_temp.assert(
  pg_temp.as_user(null, $$select public.get_my_team()::text$$, 'anon') like '42501 %',
  'get_my_team: anon -> permission denied');

-- ═══ 4. ce citesc hook-urile prin RLS (aceleași politici pe care le aplică Realtime) ══
insert into public.team_members (user_id, team_id) values
  ('f0000000-0000-4000-8000-000000000003', 'f1000000-0000-4000-8000-000000000002');
select pg_temp.assert(
  pg_temp.as_user('f0000000-0000-4000-8000-000000000001',
    $$select count(*)::text from public.teams where id = 'f1000000-0000-4000-8000-000000000002'$$) = '0',
  'clasament: 16_17 nu vede echipa de 18_plus (deci nici evenimentele ei)');

\echo 'realtime.sql: toate testele au trecut'
rollback;
