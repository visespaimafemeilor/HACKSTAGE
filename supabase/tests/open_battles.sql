-- Teste pentru open_battles() (ChallengeModal, RT-03).
-- Rulare (cu Supabase local pornit):
--   docker exec -i supabase_db_queueup psql -U postgres -d postgres -q < supabase/tests/open_battles.sql
-- Totul e într-o tranzacție cu rollback: nu lasă date în bază.
begin;

insert into auth.users (id, aud, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000a2', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000b1', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c1', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e1', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000f1', 'authenticated', 'authenticated');
insert into public.profiles (id, display_name, age_group, festival_id, artists) values
  ('00000000-0000-0000-0000-0000000000a1', 'Ana',   '16_17',   'nibiru', array['Ian','Inna','Nane']),
  ('00000000-0000-0000-0000-0000000000a2', 'Mara',  '16_17',   'nibiru', array['Ian','Inna','Nane']),
  ('00000000-0000-0000-0000-0000000000b1', 'Radu',  '16_17',   'nibiru', array['Ian','Inna','Nane']),
  ('00000000-0000-0000-0000-0000000000c1', 'Vlad',  '18_plus', 'nibiru', array['Ian','Inna','Nane']),
  ('00000000-0000-0000-0000-0000000000e1', 'Dan',   '16_17',   'nibiru', array['Ian','Inna','Nane']),
  ('00000000-0000-0000-0000-0000000000f1', 'Ioana', '16_17',   'nibiru', array['Ian','Inna','Nane']);
insert into public.teams (id, festival_id, queue_id, age_group, name, color) values
  ('10000000-0000-0000-0000-00000000000a', 'nibiru', 'q', '16_17',   'Echipa A', '#111111'),
  ('10000000-0000-0000-0000-00000000000b', 'nibiru', 'q', '16_17',   'Echipa B', '#222222'),
  ('10000000-0000-0000-0000-00000000000c', 'nibiru', 'q', '18_plus', 'Echipa C', '#333333');
insert into public.team_members (user_id, team_id) values
  ('00000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-00000000000a'),
  ('00000000-0000-0000-0000-0000000000a2', '10000000-0000-0000-0000-00000000000a'),
  ('00000000-0000-0000-0000-0000000000b1', '10000000-0000-0000-0000-00000000000b'),
  ('00000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-00000000000c');
-- Dan (e1) și Ioana (f1) n-au echipă (1 vs 1)

create function pg_temp.as_user(p_user text, p_sql text) returns jsonb
language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  execute p_sql into r;
  perform set_config('role', 'postgres', true);
  return r;
exception when others then
  perform set_config('role', 'postgres', true);
  return jsonb_build_object('error', SQLERRM);
end $$;

\set A  '''00000000-0000-0000-0000-0000000000a1'''
\set A2 '''00000000-0000-0000-0000-0000000000a2'''
\set B  '''00000000-0000-0000-0000-0000000000b1'''
\set C  '''00000000-0000-0000-0000-0000000000c1'''
\set E  '''00000000-0000-0000-0000-0000000000e1'''
\set F  '''00000000-0000-0000-0000-0000000000f1'''

\echo '--- A provoacă B; B vede provocarea, cu numele și culoarea echipei A'
select pg_temp.as_user(:A, $$select public.battle_challenge('10000000-0000-0000-0000-00000000000b')$$) ->> 'status' as status_provocare;
select
  (r -> 0 ->> 'my_side') = 'b'                                  as b_e_provocat,
  (r -> 0 -> 'opponent' ->> 'name') = 'Echipa A'                as nume_adversar,
  (r -> 0 -> 'opponent' ->> 'color') = '#111111'                as culoare_adversar,
  (r -> 0 -> 'opponent' ->> 'size')::int = 2                    as membri_adversar,
  (r -> 0 ->> 'expires_at')::timestamptz between now() + interval '59 seconds' and now() + interval '61 seconds' as expira_in_60s,
  not (r -> 0 -> 'opponent' ? 'members')                        as fara_membri
from (select pg_temp.as_user(:B, 'select public.open_battles()') as r) x;

\echo '--- A (și colegul A2) văd provocarea din partea a; C (18+) nu vede nimic; FORBIDDEN la provocare peste grupă'
select (pg_temp.as_user(:A,  'select public.open_battles()') -> 0 ->> 'my_side') = 'a' as a_vede_partea_a,
       (pg_temp.as_user(:A2, 'select public.open_battles()') -> 0 ->> 'my_side') = 'a' as coleg_vede_partea_a,
       jsonb_array_length(pg_temp.as_user(:C, 'select public.open_battles()')) = 0     as c_nu_vede,
       pg_temp.as_user(:C, $$select public.battle_challenge('10000000-0000-0000-0000-00000000000b')$$) ->> 'error' = 'FORBIDDEN' as c_forbidden;

\echo '--- B acceptă: battle-ul devine activ, fără expires_at, pentru ambele echipe'
select pg_temp.as_user(:B, $$select public.battle_respond((select id from public.battles where team_b = '10000000-0000-0000-0000-00000000000b'), true)$$) ->> 'status' as dupa_accept;
select (pg_temp.as_user(:A2, 'select public.open_battles()') -> 0 ->> 'status') = 'active' as coleg_a_vede_activ,
       (pg_temp.as_user(:A2, 'select public.open_battles()') -> 0 -> 'expires_at') = 'null'::jsonb as fara_expirare;

\echo '--- 1 vs 1: Dan provoacă Ioana; Ioana îl vede pe Dan ca adversar'
select pg_temp.as_user(:E, $$select public.battle_challenge_player('00000000-0000-0000-0000-0000000000f1')$$) ->> 'mode' as mod;
select (r -> 0 ->> 'mode') = 'solo' as e_solo,
       (r -> 0 ->> 'my_side') = 'b' as ioana_e_provocata,
       (r -> 0 -> 'opponent' ->> 'name') = 'Dan' as adversar_dan
from (select pg_temp.as_user(:F, 'select public.open_battles()') as r) x;

\echo '--- o provocare veche de peste 60 s expiră: dispare și trece în declined'
update public.battles set created_at = now() - interval '61 seconds' where mode = 'solo';
select jsonb_array_length(pg_temp.as_user(:F, 'select public.open_battles()')) = 0 as expirata_dispare;
-- instrucțiune separată: aceeași instrucțiune ar vedea starea dinaintea update-ului din open_battles()
select (select status from public.battles where mode = 'solo') = 'declined' as status_declined;

\echo '--- anon nu are acces'
set local role anon;
select has_function_privilege('anon', 'public.open_battles()', 'execute') = false as anon_fara_drept;
reset role;

rollback;
