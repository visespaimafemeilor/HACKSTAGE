-- Teste pentru 1 vs 1 și jucătorii solo de pe hartă (20261212200400_battle_solo.sql).
-- Rulare (cu Supabase local pornit):
--   docker exec -i supabase_db_queueup psql -U postgres -d postgres -q < supabase/tests/battle_solo.sql
-- Totul într-o tranzacție care se anulează la final: în bază nu rămâne nimic.
-- Într-o tranzacție now() e fix, așa că simulăm trecerea timpului mutând created_at / q_ends_at.
begin;

-- Oameni de test (id ...0000cN). Toți stau la acces-rapid-nord (anchor [100, 316]), fiecare în alt punct.
--   c1 Ana     16_17 nibiru, fără echipă         (cea care întreabă)
--   c2 Radu    16_17 nibiru, în echipa A
--   c3 Bot Ion 16_17 nibiru, fără echipă, bot
--   c4 Maria   18+   nibiru, fără echipă
--   c5 Ghost   16_17 nibiru, fără echipă, ghost
--   c6 Tudor   14_15 nibiru, fără echipă
--   c7 Ioana   16_17 beach-please, fără echipă
--   c8 Dan     16_17 nibiru, fără echipă, alți artiști, fără poziție (n-a intrat la nicio coadă)
--   c9 Vlad    16_17 nibiru, în echipa A
insert into auth.users (id, aud, role, raw_app_meta_data)
select ('00000000-0000-0000-0000-0000000000' || x)::uuid, 'authenticated', 'authenticated',
       case when x = 'c3' then '{"provider":"anonymous","bot":true}' else '{"provider":"anonymous"}' end::jsonb
from unnest(array['c1','c2','c3','c4','c5','c6','c7','c8','c9']) x;

insert into public.profiles (id, display_name, age_group, festival_id, artists, is_ghost)
select ('00000000-0000-0000-0000-0000000000' || x)::uuid, n, g::public.age_group, f, a, gh
from (values
  ('c1', 'Ana',     '16_17',   'nibiru',       array['Ian','Inna','Nane'],       false),
  ('c2', 'Radu',    '16_17',   'nibiru',       array['Ian','Inna','Nane'],       false),
  ('c3', 'Bot Ion', '16_17',   'nibiru',       array['Ian','Inna','Azteca'],     false),
  ('c4', 'Maria',   '18_plus', 'nibiru',       array['Ian','Inna','Nane'],       false),
  ('c5', 'Ghost',   '16_17',   'nibiru',       array['Ian','Inna','Nane'],       true),
  ('c6', 'Tudor',   '14_15',   'nibiru',       array['Ian','Inna','Nane'],       false),
  ('c7', 'Ioana',   '16_17',   'beach-please', array['Ian','Inna','Nane'],       false),
  ('c8', 'Dan',     '16_17',   'nibiru',       array['Azteca','Bvcovia','Lino'], false),
  ('c9', 'Vlad',    '16_17',   'nibiru',       array['Ian','Inna','Nane'],       false)
) as t(x, n, g, f, a, gh);

insert into public.teams (id, festival_id, queue_id, age_group, name, color) values
  ('20000000-0000-0000-0000-00000000000a', 'nibiru', 'acces-rapid-nord', '16_17', 'Echipa A', '#111');
insert into public.team_members (user_id, team_id)
select ('00000000-0000-0000-0000-0000000000' || x)::uuid, '20000000-0000-0000-0000-00000000000a'
from unnest(array['c2','c9']) x;

insert into public.positions (user_id, queue_id, x, y)
select ('00000000-0000-0000-0000-0000000000' || x)::uuid, 'acces-rapid-nord', 90 + n, 300 + n
from unnest(array['c1','c2','c3','c4','c5','c6','c9']) with ordinality as t(x, n);

create function pg_temp.call(p_user text, p_sql text) returns text
language plpgsql as $$
declare r jsonb; d text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || p_user, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  execute p_sql into r;
  perform set_config('role', 'postgres', true);
  return 'OK ' || coalesce(r::text, '');
exception when others then
  get stacked diagnostics d = pg_exception_detail;
  perform set_config('role', 'postgres', true);
  return SQLERRM || ' (' || coalesce(d, '') || ')';
end $$;

-- player_markers ca listă de rânduri, rulată ca un utilizator
create function pg_temp.markers(p_user text, p_festival text default 'nibiru') returns jsonb
language plpgsql as $$
declare r jsonb;
begin
  -- player_markers rulează ca utilizatorul; numele le căutăm ca admin (RLS: fiecare își vede doar profilul)
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || p_user, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  select coalesce(jsonb_agg(to_jsonb(m)), '[]') into r from public.player_markers(p_festival) m;
  perform set_config('role', 'postgres', true);
  select coalesce(jsonb_agg(m - 'user_id' || jsonb_build_object('cine', p.display_name)), '[]') into r
  from jsonb_array_elements(r) m join public.profiles p on p.id = (m ->> 'user_id')::uuid
  where p.id::text like '00000000-0000-0000-0000-0000000000c%';  -- doar oamenii de test, nu boții din seed
  return r;
end $$;

create function pg_temp.u(x text) returns uuid language sql as $$ select ('00000000-0000-0000-0000-0000000000' || x)::uuid $$;

\echo '=== HARTĂ: player_markers ==='
\echo '--- Ana (16_17) vede: Bot Ion. Nu pe ea, nu pe cei din echipă, 18+, ghost, 14–15, Beach sau fără poziție'
select pg_temp.markers('c1') as ana_vede;
\echo '--- poziția e anchor-ul cozii (100, 316), nu punctul exact; apare cu numele ales (fără poză: null)'
select bool_and(x = 100 and y = 316) as la_anchor, bool_and(name = 'Bot Ion') as nume_ales,
       bool_and(avatar_path is null) as fara_poza
from (select (m ->> 'x')::int x, (m ->> 'y')::int y, m ->> 'name' name, m ->> 'avatar_path' avatar_path
      from jsonb_array_elements(pg_temp.markers('c1')) m) s;
\echo '--- artiști comuni Ana–Bot Ion: Ian, Inna = 2'
select (pg_temp.markers('c1') -> 0 ->> 'common')::int as comuni;
\echo '--- Radu (în echipă) vede și el jucătorii solo din grupa lui (îi poate provoca)'
select jsonb_array_length(pg_temp.markers('c2')) as radu_vede;
\echo '--- Tudor (14_15) nu vede nimic; Maria (18+) nu vede pe nimeni de 16_17; alt festival cerut = gol'
select jsonb_array_length(pg_temp.markers('c6')) as tudor, pg_temp.markers('c4') as maria,
       jsonb_array_length(pg_temp.markers('c1', 'beach-please')) as ana_cere_beach;
\echo '--- anonim: fără drept'
set local role anon;
select has_function_privilege('anon', 'public.player_markers(text)', 'execute') as anon_poate;
reset role;

\echo '=== 1 vs 1: reguli ==='
select pg_temp.call('c1', format($$select public.battle_challenge_player(%L)$$, pg_temp.u('c1'))) as pe_ea_insasi;
select pg_temp.call('c1', format($$select public.battle_challenge_player(%L)$$, pg_temp.u('c4'))) as grupa_18;
select pg_temp.call('c1', format($$select public.battle_challenge_player(%L)$$, pg_temp.u('c6'))) as copil_14;
select pg_temp.call('c1', format($$select public.battle_challenge_player(%L)$$, pg_temp.u('c5'))) as ghost;
select pg_temp.call('c1', format($$select public.battle_challenge_player(%L)$$, pg_temp.u('c7'))) as alt_festival;
select pg_temp.call('c1', $$select public.battle_challenge_player('00000000-0000-0000-0000-00000000dead')$$) as nu_exista;
select pg_temp.call('c6', format($$select public.battle_challenge_player(%L)$$, pg_temp.u('c1'))) as tudor_provoaca;

\echo '--- Radu (cu echipă) o provoacă pe Ana (fără echipă): merge, mode solo, team_a/team_b = jucători'
select pg_temp.call('c2', format($$select public.battle_challenge_player(%L)$$, pg_temp.u('c1'))) like 'OK %"mode": "solo"%' as radu_provoaca;
create temp table s as select id as b from public.battles where mode = 'solo' and player_a = pg_temp.u('c2');
select team_a is null and team_b is null as fara_echipe, player_a = pg_temp.u('c2') as a_e_radu, player_b = pg_temp.u('c1') as b_e_ana
from public.battles where id = (select b from s);

\echo '--- cât timp Radu e în 1 vs 1: nici el, nici echipa lui, nici Ana nu pot începe alt battle'
select pg_temp.call('c9', format($$select public.battle_challenge_player(%L)$$, pg_temp.u('c2'))) as vlad_il_provoaca_pe_radu;
select pg_temp.call('c3', format($$select public.battle_challenge_player(%L)$$, pg_temp.u('c1'))) as botul_o_provoaca_pe_ana;

\echo '--- cine vede battle-ul: Radu și Ana da; Vlad (coechipierul lui Radu) și Dan nu'
select pg_temp.call('c2', format($$select to_jsonb(count(*)) from public.battles where id = %L$$, (select b from s))) as radu,
       pg_temp.call('c1', format($$select to_jsonb(count(*)) from public.battles where id = %L$$, (select b from s))) as ana,
       pg_temp.call('c9', format($$select to_jsonb(count(*)) from public.battles where id = %L$$, (select b from s))) as vlad,
       pg_temp.call('c8', format($$select to_jsonb(count(*)) from public.battles where id = %L$$, (select b from s))) as dan;
select pg_temp.call('c9', format($$select public.battle_next(%L)$$, (select b from s))) as vlad_cere_next;

\echo '--- doar Ana (cea provocată) poate accepta'
select pg_temp.call('c2', format($$select public.battle_respond(%L, true)$$, (select b from s))) as radu_accepta;
select pg_temp.call('c1', format($$select public.battle_respond(%L, true)$$, (select b from s))) like 'OK %"active"%' as ana_accepta;

\echo '=== 1 vs 1: joc ==='
-- runda 0 a început acum 5 s: Radu răspunde corect (833), Ana greșit (0)
update public.battles set q_ends_at = now() + interval '10 seconds' where id = (select b from s);
create temp table c as
select r.idx, q.correct from public.battle_rounds r join public.questions q on q.id = r.question_id
where r.battle_id = (select b from s);
select pg_temp.call('c2', format($$select public.submit_answer(%L, 0, %s)$$, (select b from s), (select correct from c where idx = 0))) as radu,
       pg_temp.call('c1', format($$select public.submit_answer(%L, 0, %s)$$, (select b from s), ((select correct from c where idx = 0) + 1) % 4)) as ana;
select user_id = pg_temp.u('c2') as e_radu, team_id, points from public.battle_answers where battle_id = (select b from s) order by points desc;

\echo '--- runda se încheie: scorul e al jucătorului (833 – 0), nu media echipei lui Radu'
update public.battles set q_ends_at = now() - interval '1 second' where id = (select b from s);
select pg_temp.call('c1', format($$select public.battle_next(%L)$$, (select b from s))) is not null as _;
select current_q, score_a, score_b from public.battles where id = (select b from s);

\echo '--- restul rundelor expiră: battle-ul se termină, câștigă Radu, scorul echipei A nu se schimbă'
create temp table score_inainte as select score from public.teams where id = '20000000-0000-0000-0000-00000000000a';
update public.battles set q_ends_at = now() - interval '5 minutes' where id = (select b from s);
select pg_temp.call('c1', format($$select public.battle_next(%L)$$, (select b from s))) as final_vazut_de_ana;
select status, winner is null as winner_echipa_gol, winner_player = pg_temp.u('c2') as castiga_radu from public.battles where id = (select b from s);
select (select score from public.teams where id = '20000000-0000-0000-0000-00000000000a') = (select score from score_inainte) as scor_echipa_neschimbat;

\echo '=== 1 vs 1 cu un bot: acceptă singur și răspunde ==='
select pg_temp.call('c1', format($$select public.battle_challenge_player(%L)$$, pg_temp.u('c3'))) like 'OK %' as ana_provoaca_botul;
create temp table sb as select id as b from public.battles where mode = 'solo' and player_b = pg_temp.u('c3');
update public.battles set created_at = now() - interval '1 second' where id = (select b from sb);
select pg_temp.call('c1', format($$select public.battle_next(%L)$$, (select b from sb))) like '%"pending"%' as dupa_1s_inca_asteapta;
update public.battles set created_at = now() - interval '3 seconds' where id = (select b from sb);
select pg_temp.call('c1', format($$select public.battle_next(%L)$$, (select b from sb))) like '%"active"%' as dupa_3s_a_acceptat;
update public.battles set q_ends_at = now() - interval '5 minutes' where id = (select b from sb);
select pg_temp.call('c1', format($$select public.battle_next(%L)$$, (select b from sb))) is not null as _;
select status, score_a as ana, score_b > 0 as botul_a_punctat,
       (select count(*) from public.battle_answers where battle_id = (select b from sb) and user_id = pg_temp.u('c3')) as raspunsuri_bot
from public.battles where id = (select b from sb);

\echo '=== battle-urile pe echipe merg ca înainte ==='
-- echipa B: doar boți (Bot Ion intră în ea)
insert into public.teams (id, festival_id, queue_id, age_group, name, color) values
  ('20000000-0000-0000-0000-00000000000b', 'nibiru', 'acces-rapid-nord', '16_17', 'Echipa B (bot)', '#222');
insert into public.team_members (user_id, team_id) values (pg_temp.u('c3'), '20000000-0000-0000-0000-00000000000b');
select pg_temp.call('c2', $$select public.battle_challenge('20000000-0000-0000-0000-00000000000b')$$) like 'OK %"mode": "team"%' as radu_provoaca_echipa;
select pg_temp.call('c9', $$select public.battle_challenge_player('00000000-0000-0000-0000-0000000000c1')$$) as vlad_ocupat_cu_echipa;

\echo '--- helper-ele interne nu sunt accesibile clientului'
select has_function_privilege('authenticated', 'public.battle_busy(uuid[], uuid[])', 'execute') as busy,
       has_function_privilege('authenticated', 'public.battle_my_side(public.battles)', 'execute') as my_side,
       has_function_privilege('authenticated', 'public.battle_pick_rounds(uuid, text, integer, text)', 'execute') as pick,
       has_function_privilege('authenticated', 'public.battle_challenge_player(uuid, integer, integer, text)', 'execute') as challenge_player;

rollback;
