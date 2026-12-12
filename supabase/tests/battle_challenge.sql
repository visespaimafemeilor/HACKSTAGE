-- Teste pentru battle_challenge / battle_respond / battle_question (RT-04).
-- Rulare (cu Supabase local pornit):
--   docker exec -i supabase_db_queueup psql -U postgres -d postgres -q < supabase/tests/battle_challenge.sql
-- Totul e într-o tranzacție cu rollback: nu lasă date în bază.
begin;

-- ─── date de test: 5 utilizatori, 4 echipe ───
insert into auth.users (id, aud, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000b1', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c1', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000d1', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e1', 'authenticated', 'authenticated');
insert into public.profiles (id, display_name, age_group, festival_id, artists) values
  ('00000000-0000-0000-0000-0000000000a1', 'Ana',  '16_17',   'nibiru',       array['Ian','Inna','Nane']),
  ('00000000-0000-0000-0000-0000000000b1', 'Radu', '16_17',   'nibiru',       array['Ian','Inna','Nane']),
  ('00000000-0000-0000-0000-0000000000c1', 'Vlad', '18_plus', 'nibiru',       array['Ian','Inna','Nane']),
  ('00000000-0000-0000-0000-0000000000d1', 'Ioana','16_17',   'beach-please', array['Ian','Inna','Nane']),
  ('00000000-0000-0000-0000-0000000000e1', 'Dan',  '16_17',   'nibiru',       array['Ian','Inna','Nane']);
insert into public.teams (id, festival_id, queue_id, age_group, name, color) values
  ('10000000-0000-0000-0000-00000000000a', 'nibiru',       'q', '16_17',   'A (16-17, Nibiru)', '#111'),
  ('10000000-0000-0000-0000-00000000000b', 'nibiru',       'q', '16_17',   'B (16-17, Nibiru)', '#222'),
  ('10000000-0000-0000-0000-00000000000c', 'nibiru',       'q', '18_plus', 'C (18+, Nibiru)',   '#333'),
  ('10000000-0000-0000-0000-00000000000d', 'beach-please', 'q', '16_17',   'D (16-17, Beach)',  '#444');
insert into public.team_members (user_id, team_id) values
  ('00000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-00000000000a'),
  ('00000000-0000-0000-0000-0000000000b1', '10000000-0000-0000-0000-00000000000b'),
  ('00000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-00000000000c'),
  ('00000000-0000-0000-0000-0000000000d1', '10000000-0000-0000-0000-00000000000d');
-- Dan (e1) nu are echipă

-- ─── utilitar: rulează un apel ca un anumit utilizator și spune ce a ieșit ───
create function pg_temp.as_user(p_user text, p_sql text) returns text
language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', case when p_user = '' then '{"role":"authenticated"}' else json_build_object('sub', p_user, 'role', 'authenticated')::text end, true);
  perform set_config('role', 'authenticated', true);
  execute p_sql into r;
  perform set_config('role', 'postgres', true);
  return 'OK ' || coalesce(r::text, '');
exception when others then
  perform set_config('role', 'postgres', true);
  return SQLERRM;
end $$;

create function pg_temp.err(p_user text, p_sql text) returns text
language plpgsql as $$
declare r jsonb; d text;
begin
  perform set_config('request.jwt.claims', case when p_user = '' then '{"role":"authenticated"}' else json_build_object('sub', p_user, 'role', 'authenticated')::text end, true);
  perform set_config('role', 'authenticated', true);
  execute p_sql into r;
  perform set_config('role', 'postgres', true);
  return 'OK';
exception when others then
  get stacked diagnostics d = pg_exception_detail;
  perform set_config('role', 'postgres', true);
  return SQLERRM || ' (' || coalesce(d, '') || ')';
end $$;

\set A '''00000000-0000-0000-0000-0000000000a1'''
\set B '''00000000-0000-0000-0000-0000000000b1'''
\set C '''00000000-0000-0000-0000-0000000000c1'''
\set D '''00000000-0000-0000-0000-0000000000d1'''
\set E '''00000000-0000-0000-0000-0000000000e1'''

\echo '--- regula de vârstă / festival'
select '16-17 provoacă 18+'            as test, pg_temp.err(:A, $$select public.battle_challenge('10000000-0000-0000-0000-00000000000c')$$) as rezultat
union all select '16-17 Nibiru provoacă Beach', pg_temp.err(:A, $$select public.battle_challenge('10000000-0000-0000-0000-00000000000d')$$)
union all select 'echipă inexistentă',          pg_temp.err(:A, $$select public.battle_challenge(gen_random_uuid())$$)
union all select 'fără echipă',                 pg_temp.err(:E, $$select public.battle_challenge('10000000-0000-0000-0000-00000000000b')$$)
union all select 'propria echipă',              pg_temp.err(:A, $$select public.battle_challenge('10000000-0000-0000-0000-00000000000a')$$)
union all select 'neautentificat',              pg_temp.err('', $$select public.battle_challenge('10000000-0000-0000-0000-00000000000b')$$);

\echo '--- provocare corectă: A provoacă B'
select pg_temp.as_user(:A, $$select public.battle_challenge('10000000-0000-0000-0000-00000000000b')$$) as rezultat;
select id as battle into temp t_battle from public.battles where team_a = '10000000-0000-0000-0000-00000000000a';
select count(*) as runde, count(distinct question_id) as intrebari_diferite,
       bool_and(q.festival_id = 'nibiru') as toate_din_nibiru
from public.battle_rounds r join public.questions q on q.id = r.question_id where r.battle_id = (select battle from t_battle);

\echo '--- ocupat și cine are voie să răspundă'
select 'B provoacă A (deja în battle)' as test, pg_temp.err(:B, $$select public.battle_challenge('10000000-0000-0000-0000-00000000000a')$$) as rezultat
union all select 'A acceptă propria provocare', pg_temp.err(:A, format($$select public.battle_respond(%L, true)$$, (select battle from t_battle)))
union all select 'Vlad (18+) se uită la battle', pg_temp.err(:C, format($$select public.battle_question(%L)$$, (select battle from t_battle)))
union all select 'întrebare înainte de accept', pg_temp.err(:A, format($$select public.battle_question(%L)$$, (select battle from t_battle)));

\echo '--- B acceptă (de două ori: al doilea apel nu schimbă nimic)'
select pg_temp.err(:B, format($$select public.battle_respond(%L, true)$$, (select battle from t_battle))) as b_accepta;
select status, current_q, round(extract(epoch from q_ends_at - now())) as sec_pana_la_final_runda_0 from public.battles where id = (select battle from t_battle);
select 'B acceptă iar' as test, pg_temp.err(:B, format($$select public.battle_respond(%L, true)$$, (select battle from t_battle))) as rezultat
union all select 'B refuză după accept', pg_temp.err(:B, format($$select public.battle_respond(%L, false)$$, (select battle from t_battle)));

\echo '--- întrebarea curentă, văzută de Ana: fără câmpul correct'
select pg_temp.as_user(:A, format($$select public.battle_question(%L)$$, (select battle from t_battle))) as rezultat;

\echo '--- clientul nu poate apela helper-ele interne'
select 'battle_json direct' as test, pg_temp.err(:A, $$select public.battle_json(b) from public.battles b limit 1$$) as rezultat
union all select 'battle_for_me direct', pg_temp.err(:A, format($$select to_jsonb(public.battle_for_me(%L))$$, (select battle from t_battle)));

\echo '--- refuz: Ana provoacă din nou după ce B refuză'
update public.battles set status = 'finished' where id = (select battle from t_battle);
select pg_temp.as_user(:A, $$select public.battle_challenge('10000000-0000-0000-0000-00000000000b')$$) is not null as _;
select 'B refuză' as test, pg_temp.err(:B, $$select public.battle_respond((select id from public.battles where status = 'pending'), false)$$) as rezultat;
select status, count(*) from public.battles group by status order by status;

rollback;
