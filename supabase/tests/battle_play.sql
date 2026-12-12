-- Teste pentru submit_answer / battle_next (RT-05), inclusiv exemplul lucrat din plan (§5).
-- Rulare (cu Supabase local pornit):
--   docker exec -i supabase_db_queueup psql -U postgres -d postgres -q < supabase/tests/battle_play.sql
-- Într-o tranzacție, now() e fix, așa că simulăm trecerea timpului mutând q_ends_at. Rollback la final.
begin;

-- Echipa lui Ana (4 membri: Ana, Radu, Mara, Dan) contra echipei lui Ioana (3 membri). Toți 16_17, Nibiru.
insert into auth.users (id, aud, role)
select ('00000000-0000-0000-0000-0000000000' || x)::uuid, 'authenticated', 'authenticated'
from unnest(array['a1','a2','a3','a4','b1','b2','b3','c1']) x;
insert into public.profiles (id, display_name, age_group, festival_id, artists)
select ('00000000-0000-0000-0000-0000000000' || x)::uuid, n, '16_17', 'nibiru', array['Ian','Inna','Nane']
from unnest(array['a1','a2','a3','a4','b1','b2','b3','c1'], array['Ana','Radu','Mara','Dan','Ioana','Vlad','Sara','Străin']) as t(x, n);
insert into public.teams (id, festival_id, queue_id, age_group, name, color) values
  ('10000000-0000-0000-0000-00000000000a', 'nibiru', 'q', '16_17', 'Basul Rebel', '#111'),
  ('10000000-0000-0000-0000-00000000000b', 'nibiru', 'q', '16_17', 'Cometa Roz',  '#222'),
  ('10000000-0000-0000-0000-00000000000c', 'nibiru', 'q', '16_17', 'Altă echipă', '#333');
insert into public.team_members (user_id, team_id)
select ('00000000-0000-0000-0000-0000000000' || x)::uuid, ('10000000-0000-0000-0000-00000000000' || left(x, 1))::uuid
from unnest(array['a1','a2','a3','a4','b1','b2','b3','c1']) x;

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

-- battle-ul: Ana provoacă, Ioana acceptă
select pg_temp.call('a1', $$select public.battle_challenge('10000000-0000-0000-0000-00000000000b')$$) is not null as _;
create temp table t as select id as b, (select q.correct from public.battle_rounds r join public.questions q on q.id = r.question_id where r.battle_id = battles.id and r.idx = 0) as ok0
from public.battles;
select pg_temp.call('b1', format($$select public.battle_respond(%L, true)$$, (select b from t))) is not null as _;

\echo '--- în intro (runda n-a început): răspunsul e refuzat'
select pg_temp.call('a1', format($$select public.submit_answer(%L, 0, 0)$$, (select b from t))) as ana_in_intro;

\echo '--- exemplul din plan: Ana corect după 6 s, Radu corect după 9 s, Mara greșit, Dan nu răspunde'
update public.battles set q_ends_at = now() + interval '9 seconds' where id = (select b from t);  -- au trecut 6 s din 15
select pg_temp.call('a1', format($$select public.submit_answer(%L, 0, %s)$$, (select b from t), (select ok0 from t))) as ana;
update public.battles set q_ends_at = now() + interval '6 seconds' where id = (select b from t);  -- au trecut 9 s
select pg_temp.call('a2', format($$select public.submit_answer(%L, 0, %s)$$, (select b from t), (select ok0 from t))) as radu;
select pg_temp.call('a3', format($$select public.submit_answer(%L, 0, %s)$$, (select b from t), ((select ok0 from t) + 1) % 4)) as mara_gresit;
-- echipa lui Ioana: Ioana corect cu 15 s rămase (1000), restul nu răspund → 1000 / 3 = 333
update public.battles set q_ends_at = now() + interval '15 seconds' where id = (select b from t);
select pg_temp.call('b1', format($$select public.submit_answer(%L, 0, %s)$$, (select b from t), (select ok0 from t))) as ioana;

\echo '--- trișat: Ana încearcă să schimbe răspunsul, un străin încearcă să răspundă, variantă 7'
select 'Ana a doua oară' as test, pg_temp.call('a1', format($$select public.submit_answer(%L, 0, 0)$$, (select b from t))) as rezultat
union all select 'străin', pg_temp.call('c1', format($$select public.submit_answer(%L, 0, 0)$$, (select b from t)))
union all select 'variantă 7', pg_temp.call('a4', format($$select public.submit_answer(%L, 0, 7)$$, (select b from t)))
union all select 'runda 3 dinainte', pg_temp.call('a4', format($$select public.submit_answer(%L, 3, 0)$$, (select b from t)));

select p.display_name, a.choice, a.points from public.battle_answers a join public.profiles p on p.id = a.user_id order by a.points desc, p.display_name;

\echo '--- battle_next înainte de final: nu schimbă nimic'
select pg_temp.call('a1', format($$select public.battle_next(%L)$$, (select b from t)))::text like '%"current_q": 0%' as inca_runda_0;

\echo '--- runda expiră: battle_next o punctează (Ana: 375, Ioana: 333) și pornește runda 1'
update public.battles set q_ends_at = now() - interval '1 second' where id = (select b from t);
select pg_temp.call('b2', format($$select public.battle_next(%L)$$, (select b from t))) as dupa_battle_next;
select current_q, score_a, score_b, last_reveal, round(extract(epoch from q_ends_at - now())) as sec_pana_la_final_runda_1
from public.battles where id = (select b from t);

\echo '--- răspuns la runda 0 după ce s-a încheiat: refuzat'
select pg_temp.call('a4', format($$select public.submit_answer(%L, 0, 0)$$, (select b from t))) as dan_prea_tarziu;

\echo '--- telefoanele au stat închise: toate cele 4 runde rămase sunt recuperate dintr-un apel'
update public.battles set q_ends_at = now() - interval '2 minutes' where id = (select b from t);
select pg_temp.call('a1', format($$select public.battle_next(%L)$$, (select b from t))) is not null as _;
select status, current_q, score_a, score_b, winner = team_a as a_castigat, q_ends_at from public.battles where id = (select b from t);
select name, score from public.teams where id in ('10000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000b') order by name;

\echo '--- battle_next pe un battle terminat: scorul nu se mai adaugă a doua oară'
select pg_temp.call('a1', format($$select public.battle_next(%L)$$, (select b from t))) is not null as _;
select name, score from public.teams where id in ('10000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000b') order by name;

rollback;
