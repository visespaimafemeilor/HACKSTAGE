-- Teste pentru 20261213000400_battle_games.sql: cine provoacă alege jocul (trivia sau emoji),
-- pe echipe și la 1 vs 1; battle-ul primește doar întrebări din jocul ales.
-- Rulare (cu Supabase local pornit și seed-ul de întrebări încărcat):
--   docker exec -i supabase_db_queueup psql -U postgres -d postgres -q -v ON_ERROR_STOP=1 < supabase/tests/battle_games.sql
-- Pică la prima verificare greșită. Rollback la final.
begin;

-- Echipa A: Ana. Echipa B: Ioana. Fără echipă, pentru 1 vs 1: Vlad și Maria. Toți 16_17, Nibiru.
insert into auth.users (id, aud, role)
select ('00000000-0000-0000-0000-0000000000' || x)::uuid, 'authenticated', 'authenticated'
from unnest(array['a1','b1','d1','d2']) x;
insert into public.profiles (id, display_name, age_group, festival_id, artists)
select ('00000000-0000-0000-0000-0000000000' || x)::uuid, n, '16_17', 'nibiru', array['Ian','Inna','Nane']
from unnest(array['a1','b1','d1','d2'], array['Ana','Ioana','Vlad','Maria']) as t(x, n);
insert into public.teams (id, festival_id, queue_id, age_group, name, color) values
  ('10000000-0000-0000-0000-00000000000a', 'nibiru', 'q', '16_17', 'Echipa A', '#111'),
  ('10000000-0000-0000-0000-00000000000b', 'nibiru', 'q', '16_17', 'Echipa B', '#222');
insert into public.team_members (user_id, team_id) values
  ('00000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-00000000000a'),
  ('00000000-0000-0000-0000-0000000000b1', '10000000-0000-0000-0000-00000000000b');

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

/** Jocurile întrebărilor alese pentru un battle, distincte, separate prin virgulă. */
create function pg_temp.round_games(p_battle uuid) returns text
language sql as $$
  select string_agg(distinct q.game, ',') from public.battle_rounds r join public.questions q on q.id = r.question_id
  where r.battle_id = p_battle
$$;

-- ═══ 1. jocurile există și nu se văd din client ══════════════════════════
select pg_temp.expect('jocurile: trivia, emoji și face (Ghicește artistul, 20261213010000_battle_faces.sql)',
  (select string_agg(id, ',' order by id) from public.battle_games), 'emoji,face,trivia');
select pg_temp.expect('destule întrebări emoji pentru 10 runde',
  ((select count(*) from public.questions where game = 'emoji') >= 10)::text, 'true');
select pg_temp.expect('battle_games nu se citește din client',
  pg_temp.call('a1', $$select to_jsonb(count(*)) from public.battle_games$$)->>'error', 'permission denied for table battle_games');

-- ═══ 2. pe echipe ════════════════════════════════════════════════════════
select pg_temp.expect('joc necunoscut: refuzat',
  pg_temp.call('a1', $$select public.battle_challenge('10000000-0000-0000-0000-00000000000b', 5, 15, 'sah')$$)->>'error', 'BAD_INPUT');

create temp table t1 as
  select pg_temp.call('a1', $$select public.battle_challenge('10000000-0000-0000-0000-00000000000b', 10, 15, 'emoji')$$) as j;
select pg_temp.expect('echipe, emoji: battle_json are game', (select j->>'game' from t1), 'emoji');
select pg_temp.expect('echipe, emoji: 10 runde, toate emoji',
  (select count(*)::text || ' ' || pg_temp.round_games((j->>'id')::uuid)
   from t1, public.battle_rounds r where r.battle_id = (j->>'id')::uuid group by j), '10 emoji');
select pg_temp.expect('provocarea primită arată jocul',
  pg_temp.call('b1', $$select public.open_battles()$$)->0->>'game', 'emoji');
-- nu mai așteaptă: o declin, ca echipele să fie libere
select pg_temp.call('b1', format($$select public.battle_respond(%L, false)$$, (select j->>'id' from t1)));

create temp table t2 as
  select pg_temp.call('a1', $$select public.battle_challenge('10000000-0000-0000-0000-00000000000b')$$) as j;
select pg_temp.expect('fără joc: trivia', (select j->>'game' from t2), 'trivia');
select pg_temp.expect('fără joc: întrebări doar de trivia', (select pg_temp.round_games((j->>'id')::uuid) from t2), 'trivia');
select pg_temp.call('b1', format($$select public.battle_respond(%L, false)$$, (select j->>'id' from t2)));

-- ═══ 3. 1 vs 1 ═══════════════════════════════════════════════════════════
select pg_temp.expect('1 vs 1, joc necunoscut: refuzat',
  pg_temp.call('d1', $$select public.battle_challenge_player('00000000-0000-0000-0000-0000000000d2', 5, 15, 'sah')$$)->>'error', 'BAD_INPUT');
create temp table t3 as
  select pg_temp.call('d1', $$select public.battle_challenge_player('00000000-0000-0000-0000-0000000000d2', 3, 10, 'emoji')$$) as j;
select pg_temp.expect('1 vs 1, emoji: game, mode, 3×10 s',
  (select (j->>'game') || ' ' || (j->>'mode') || ' ' || (j->>'total_q') || '×' || (j->>'q_seconds') from t3), 'emoji solo 3×10');
select pg_temp.expect('1 vs 1, emoji: întrebări doar emoji', (select pg_temp.round_games((j->>'id')::uuid) from t3), 'emoji');

-- se joacă la fel: Maria acceptă, prima întrebare e un rând de emoji (fără variantele corecte la client)
create temp table q as
  select pg_temp.call('d2', format($$select public.battle_respond(%L, true)$$, (select j->>'id' from t3))) as accepted;
select pg_temp.expect('1 vs 1, emoji: acceptat, activ', (select accepted->>'status' from q), 'active');
select pg_temp.expect('rândul battles din Realtime are game',
  (select game from public.battles where id = (select (j->>'id')::uuid from t3)), 'emoji');

rollback;
