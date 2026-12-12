-- Teste pentru 20261212230100_battle_settings.sql: setările alese la provocare și runda care se termină
-- când au răspuns toți.
-- Rulare (cu Supabase local pornit):
--   docker exec -i supabase_db_queueup psql -U postgres -d postgres -q -v ON_ERROR_STOP=1 < supabase/tests/battle_settings.sql
-- Pică la prima verificare greșită. Într-o tranzacție now() e fix, așa că simulăm trecerea timpului
-- mutând q_ends_at. Rollback la final.
begin;

-- Echipa A: Ana, Radu (oameni). Echipa B: Ioana (om) + Bot Ion (bot). Echipa C: Sara (om), pentru alt battle.
-- Doi jucători fără echipă pentru 1 vs 1: Vlad și Maria. Toți 16_17, Nibiru.
insert into auth.users (id, aud, role, raw_app_meta_data)
select ('00000000-0000-0000-0000-0000000000' || x)::uuid, 'authenticated', 'authenticated',
       case when x = 'b2' then '{"bot": true}' else '{}' end::jsonb
from unnest(array['a1','a2','b1','b2','c1','d1','d2']) x;
insert into public.profiles (id, display_name, age_group, festival_id, artists)
select ('00000000-0000-0000-0000-0000000000' || x)::uuid, n, '16_17', 'nibiru', array['Ian','Inna','Nane']
from unnest(array['a1','a2','b1','b2','c1','d1','d2'], array['Ana','Radu','Ioana','Bot Ion','Sara','Vlad','Maria']) as t(x, n);
insert into public.teams (id, festival_id, queue_id, age_group, name, color) values
  ('10000000-0000-0000-0000-00000000000a', 'nibiru', 'q', '16_17', 'Echipa A', '#111'),
  ('10000000-0000-0000-0000-00000000000b', 'nibiru', 'q', '16_17', 'Echipa B', '#222'),
  ('10000000-0000-0000-0000-00000000000c', 'nibiru', 'q', '16_17', 'Echipa C', '#333');
insert into public.team_members (user_id, team_id)
select ('00000000-0000-0000-0000-0000000000' || x)::uuid, ('10000000-0000-0000-0000-00000000000' || left(x, 1))::uuid
from unnest(array['a1','a2','b1','b2','c1']) x;

/** Rulează p_sql ca utilizatorul p_user; întoarce jsonb-ul rezultat sau {"error": "COD"}. */
create function pg_temp.call(p_user text, p_sql text) returns jsonb
language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || p_user, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  execute p_sql into r;
  perform set_config('role', 'postgres', true);
  return coalesce(r, 'null'::jsonb);
exception when others then
  perform set_config('role', 'postgres', true);
  return jsonb_build_object('error', SQLERRM);
end $$;

create function pg_temp.expect(p_what text, p_got text, p_want text) returns void
language plpgsql as $$
begin
  if p_got is distinct from p_want then
    raise exception 'FAIL %: am primit %, trebuia %', p_what, p_got, p_want;
  end if;
  raise notice 'ok  %', p_what;
end $$;

/** Răspunsul corect la runda idx a battle-ului. */
create function pg_temp.correct(p_battle uuid, p_idx int) returns int
language sql as $$
  select q.correct::int from public.battle_rounds r join public.questions q on q.id = r.question_id
  where r.battle_id = p_battle and r.idx = p_idx
$$;

/** Mută runda curentă astfel încât să fi trecut p_elapsed secunde din ea. */
create function pg_temp.at_second(p_battle uuid, p_elapsed int) returns void
language sql as $$
  update public.battles set q_ends_at = now() + make_interval(secs => q_seconds - p_elapsed) where id = p_battle
$$;

-- ═══ 1. setările ═════════════════════════════════════════════════════════
select pg_temp.expect('2 întrebări: refuzat',
  pg_temp.call('a1', $$select public.battle_challenge('10000000-0000-0000-0000-00000000000b', 2, 15)$$)->>'error', 'BAD_INPUT');
select pg_temp.expect('11 întrebări: refuzat',
  pg_temp.call('a1', $$select public.battle_challenge('10000000-0000-0000-0000-00000000000b', 11, 15)$$)->>'error', 'BAD_INPUT');
select pg_temp.expect('4 secunde: refuzat',
  pg_temp.call('a1', $$select public.battle_challenge('10000000-0000-0000-0000-00000000000b', 5, 4)$$)->>'error', 'BAD_INPUT');
select pg_temp.expect('31 de secunde: refuzat',
  pg_temp.call('a1', $$select public.battle_challenge('10000000-0000-0000-0000-00000000000b', 5, 31)$$)->>'error', 'BAD_INPUT');
select pg_temp.expect('1 vs 1 cu 20 de întrebări: refuzat',
  pg_temp.call('d1', $$select public.battle_challenge_player('00000000-0000-0000-0000-0000000000d2', 20, 15)$$)->>'error', 'BAD_INPUT');

-- Ana provoacă echipa B cu 7 întrebări × 20 s
create temp table t as
  select (pg_temp.call('a1', $$select public.battle_challenge('10000000-0000-0000-0000-00000000000b', 7, 20)$$)) as j;
select pg_temp.expect('battle_json are q_seconds și total_q alese',
  (select (j->>'total_q') || '×' || (j->>'q_seconds') from t), '7×20');
create temp table bt as select (j->>'id')::uuid as id from t;
select pg_temp.expect('7 întrebări alese din bancă',
  (select count(*)::text from public.battle_rounds where battle_id = (select id from bt)), '7');

-- fără setări: 5 × 15, ca înainte (1 vs 1 între Vlad și Maria)
create temp table solo as
  select (pg_temp.call('d1', $$select public.battle_challenge_player('00000000-0000-0000-0000-0000000000d2')$$)) as j;
select pg_temp.expect('fără setări: 5 întrebări × 15 s',
  (select (j->>'total_q') || '×' || (j->>'q_seconds') from solo), '5×15');

-- ═══ 2. accept + punctaj după durata aleasă ══════════════════════════════
select pg_temp.call('b1', format($$select public.battle_respond(%L, true)$$, (select id from bt)));
select pg_temp.expect('după accept: intro 3 s + 20 s',
  (select extract(epoch from q_ends_at - now())::int::text from public.battles where id = (select id from bt)), '23');

select pg_temp.expect('în intro: răspunsul e refuzat',
  pg_temp.call('a1', format($$select public.submit_answer(%L, 0, 0)$$, (select id from bt)))->>'error', 'BAD_INPUT');

-- Ana răspunde corect cu 10 s rămase din 20: 500 + 500 × 10/20 = 750
select pg_temp.at_second((select id from bt), 10);
select pg_temp.call('a1', format($$select public.submit_answer(%L, 0, %s)$$, (select id from bt), pg_temp.correct((select id from bt), 0)));
select pg_temp.expect('corect cu 10 s rămase din 20 = 750 de puncte',
  (select points::text from public.battle_answers where battle_id = (select id from bt) and user_id = '00000000-0000-0000-0000-0000000000a1'), '750');

-- ═══ 3. runda se termină când au răspuns toți oamenii ════════════════════
select pg_temp.call('a1', format($$select public.battle_next(%L)$$, (select id from bt)));
select pg_temp.expect('doar Ana a răspuns: runda continuă',
  (select current_q::text from public.battles where id = (select id from bt)), '0');

select pg_temp.call('a2', format($$select public.submit_answer(%L, 0, %s)$$, (select id from bt), (pg_temp.correct((select id from bt), 0) + 1) % 4));  -- greșit
select pg_temp.call('a2', format($$select public.battle_next(%L)$$, (select id from bt)));
select pg_temp.expect('echipa A completă, Ioana încă nu: runda continuă',
  (select current_q::text from public.battles where id = (select id from bt)), '0');

-- Ioana răspunde: toți oamenii au răspuns (botul nu contează), deci runda se încheie acum
select pg_temp.call('b1', format($$select public.submit_answer(%L, 0, %s)$$, (select id from bt), pg_temp.correct((select id from bt), 0)));
select pg_temp.call('b1', format($$select public.battle_next(%L)$$, (select id from bt)));
select pg_temp.expect('toți au răspuns: trece la întrebarea 2 fără să aștepte timpul',
  (select current_q::text from public.battles where id = (select id from bt)), '1');
select pg_temp.expect('reveal pentru runda 1',
  (select last_reveal->>'idx' from public.battles where id = (select id from bt)), '0');
select pg_temp.expect('runda 2 pornește după reveal (3 s) + 20 s, socotit de acum',
  (select extract(epoch from q_ends_at - now())::int::text from public.battles where id = (select id from bt)), '23');
select pg_temp.expect('botul a răspuns, cel târziu acum',
  (select (count(*) = 1 and bool_and(answered_at <= now()))::text from public.battle_answers
    where battle_id = (select id from bt) and idx = 0 and user_id = '00000000-0000-0000-0000-0000000000b2'), 'true');
select pg_temp.expect('scorul rundei 1 a intrat (A: (750 + 0) / 2 = 375)',
  (select score_a::text from public.battles where id = (select id from bt)), '375');

-- idempotent: încă un apel nu mai avansează nimic
select pg_temp.call('a1', format($$select public.battle_next(%L)$$, (select id from bt)));
select pg_temp.expect('al doilea battle_next nu mai sare o rundă',
  (select current_q::text from public.battles where id = (select id from bt)), '1');

-- răspunsul întârziat la runda 1 nu mai e primit
select pg_temp.expect('răspuns la runda deja încheiată: refuzat',
  pg_temp.call('a1', format($$select public.submit_answer(%L, 0, 0)$$, (select id from bt)))->>'error', 'BAD_INPUT');

-- fără toate răspunsurile, runda merge până la final, ca înainte
select pg_temp.at_second((select id from bt), 5);
select pg_temp.call('a1', format($$select public.submit_answer(%L, 1, 0)$$, (select id from bt)));
select pg_temp.call('a1', format($$select public.battle_next(%L)$$, (select id from bt)));
select pg_temp.expect('runda 2: doar Ana a răspuns, încă e timp -> nu avansează',
  (select current_q::text from public.battles where id = (select id from bt)), '1');
update public.battles set q_ends_at = now() - interval '1 second' where id = (select id from bt);
select pg_temp.call('a1', format($$select public.battle_next(%L)$$, (select id from bt)));
select pg_temp.expect('timpul a expirat -> avansează',
  (select current_q::text from public.battles where id = (select id from bt)), '2');

-- ═══ 4. 1 vs 1: ambii răspund -> runda se încheie ════════════════════════
create temp table sb as select (j->>'id')::uuid as id from solo;
select pg_temp.call('d2', format($$select public.battle_respond(%L, true)$$, (select id from sb)));
select pg_temp.at_second((select id from sb), 4);
select pg_temp.call('d1', format($$select public.submit_answer(%L, 0, 0)$$, (select id from sb)));
select pg_temp.call('d1', format($$select public.battle_next(%L)$$, (select id from sb)));
select pg_temp.expect('1 vs 1: doar Vlad a răspuns -> runda continuă',
  (select current_q::text from public.battles where id = (select id from sb)), '0');
select pg_temp.call('d2', format($$select public.submit_answer(%L, 0, 1)$$, (select id from sb)));
select pg_temp.call('d2', format($$select public.battle_next(%L)$$, (select id from sb)));
select pg_temp.expect('1 vs 1: au răspuns amândoi -> întrebarea 2',
  (select current_q::text from public.battles where id = (select id from sb)), '1');

-- ═══ 5. drepturi ═════════════════════════════════════════════════════════
select pg_temp.expect('helper-ele noi nu sunt accesibile clientului',
  (has_function_privilege('authenticated', 'public.battle_round_done(public.battles)', 'execute')
   or has_function_privilege('authenticated', 'public.battle_check_settings(integer, integer)', 'execute')
   or has_function_privilege('authenticated', 'public.battle_bot_answers(uuid, integer, timestamptz, timestamptz)', 'execute'))::text,
  'false');
select pg_temp.expect('provocările cu setări sunt accesibile clientului',
  (has_function_privilege('authenticated', 'public.battle_challenge(uuid, integer, integer, text)', 'execute')
   and has_function_privilege('authenticated', 'public.battle_challenge_player(uuid, integer, integer, text)', 'execute')
   and not has_function_privilege('anon', 'public.battle_challenge(uuid, integer, integer, text)', 'execute'))::text,
  'true');

\echo 'battle_settings.sql: toate testele au trecut'
rollback;
