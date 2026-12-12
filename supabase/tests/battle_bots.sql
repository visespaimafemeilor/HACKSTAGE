-- Teste pentru echipa de boți (RT-08): un battle întreg cu o singură echipă reală.
-- Rulare (cu Supabase local pornit):
--   docker exec -i supabase_db_queueup psql -U postgres -d postgres -q < supabase/tests/battle_bots.sql
-- Într-o tranzacție now() e fix, așa că simulăm trecerea timpului mutând created_at / q_ends_at.
begin;

-- Echipa A: Ana (om real) + 2 boți (echipă mixtă, ca la hartă). Echipa B: 3 boți. Toți 16_17, Nibiru.
insert into auth.users (id, aud, role, raw_app_meta_data)
select ('00000000-0000-0000-0000-0000000000' || x)::uuid, 'authenticated', 'authenticated',
       case when x = 'a1' then '{"provider":"anonymous"}' else '{"provider":"anonymous","bot":true}' end::jsonb
from unnest(array['a1','a2','a3','b1','b2','b3']) x;
insert into public.profiles (id, display_name, age_group, festival_id, artists)
select ('00000000-0000-0000-0000-0000000000' || x)::uuid, n, '16_17', 'nibiru', array['Ian','Inna','Nane']
from unnest(array['a1','a2','a3','b1','b2','b3'], array['Ana','Bot Victor','Bot Ema','Bot Rares','Bot Sara','Bot Luca']) as t(x, n);
insert into public.teams (id, festival_id, queue_id, age_group, name, color) values
  ('10000000-0000-0000-0000-00000000000a', 'nibiru', 'q', '16_17', 'Cometa Roz (Ana + 2 boți)', '#111'),
  ('10000000-0000-0000-0000-00000000000b', 'nibiru', 'q', '16_17', 'Stelele (doar boți)',       '#222');
insert into public.team_members (user_id, team_id)
select ('00000000-0000-0000-0000-0000000000' || x)::uuid, ('10000000-0000-0000-0000-00000000000' || left(x, 1))::uuid
from unnest(array['a1','a2','a3','b1','b2','b3']) x;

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

\echo '--- cine e echipă de boți'
select public.team_is_bot('10000000-0000-0000-0000-00000000000a') as a_e_de_boti,
       public.team_is_bot('10000000-0000-0000-0000-00000000000b') as b_e_de_boti;

\echo '--- Ana provoacă echipa de boți'
select pg_temp.call('a1', $$select public.battle_challenge('10000000-0000-0000-0000-00000000000b')$$) is not null as _;
create temp table t as select id as b from public.battles;
select status as imediat_dupa from public.battles;

\echo '--- după 1 s: încă așteaptă; după 3 s: boții au acceptat'
update public.battles set created_at = now() - interval '1 second';
select (pg_temp.call('a1', format($$select public.battle_next(%L)$$, (select b from t))))::text like '%"pending"%' as inca_pending;
update public.battles set created_at = now() - interval '3 seconds';
select pg_temp.call('a1', format($$select public.battle_next(%L)$$, (select b from t))) is not null as _;
select status, current_q, round(extract(epoch from q_ends_at - now()), 1) as sec_pana_la_final_runda_0
from public.battles;  -- 2,5 s acceptare + 3 s intro + 15 s − 3 s trecute = 17,5

\echo '--- runda 0: Ana răspunde corect după 5 s (833 de puncte)'
update public.battles set q_ends_at = now() + interval '10 seconds';
select pg_temp.call('a1', format($$select public.submit_answer(%L, 0, %s)$$, (select b from t),
  (select q.correct from public.battle_rounds r join public.questions q on q.id = r.question_id where r.battle_id = (select b from t) and r.idx = 0))) as ana;
\echo '--- (și o confirmare: jucătoarea nu poate citi singură răspunsurile corecte)'
select pg_temp.call('a1', $$select to_jsonb(count(*)) from public.battle_rounds$$) as ana_citeste_raspunsurile;

\echo '--- telefonul Anei recuperează tot battle-ul dintr-un apel; boții răspund la toate rundele'
update public.battles set q_ends_at = now() - interval '2 minutes';
select pg_temp.call('a1', format($$select public.battle_next(%L)$$, (select b from t))) is not null as _;
select status, current_q, score_a, score_b,
       case when winner = team_a then 'Ana' when winner = team_b then 'boții' else 'egal' end as castigator
from public.battles;

select count(*) filter (where p.display_name like 'Bot%') as raspunsuri_boti,       -- 5 boți × 5 runde = 25
       count(*) filter (where p.display_name = 'Ana') as raspunsuri_ana,
       round(100.0 * count(*) filter (where a.points > 0 and p.display_name like 'Bot%')
             / nullif(count(*) filter (where p.display_name like 'Bot%'), 0)) as procent_corecte_boti,
       min(a.points) filter (where a.points > 0) as min_puncte_corect,
       max(a.points) as max_puncte
from public.battle_answers a join public.profiles p on p.id = a.user_id;

\echo '--- același calcul a doua oară dă aceleași răspunsuri (determinist)'
create temp table before as select user_id, idx, choice, points from public.battle_answers;
select public.battle_bot_answers((select b from t), 0, now(), now());  -- on conflict: nu schimbă nimic
select count(*) as diferente from public.battle_answers a join before x using (user_id, idx) where a.points <> x.points or a.choice <> x.choice;

\echo '--- clientul nu poate apela helper-ele boților'
select pg_temp.call('a1', $$select to_jsonb(public.is_bot(auth.uid()))$$) as is_bot_direct;

rollback;
