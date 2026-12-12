-- Teste pentru 20261213010000_battle_faces.sql: „Ghicește artistul” (battles.game = 'face'), cu quiz-ul
-- neschimbat ca joc implicit.
-- Rulare (cu Supabase local pornit și seed-ul încărcat, ca la celelalte teste battle_*):
--   docker exec -i supabase_db_queueup psql -U postgres -d postgres -q -v ON_ERROR_STOP=1 < supabase/tests/battle_faces.sql
-- Pică la prima verificare greșită. Rollback la final.
begin;

-- Echipa A: Ana (om). Echipa B: Ioana (om). 1 vs 1: Vlad și Maria. Toți 16_17, Nibiru.
insert into auth.users (id, aud, role, raw_app_meta_data)
select ('00000000-0000-0000-0000-0000000000' || x)::uuid, 'authenticated', 'authenticated', '{}'::jsonb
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

/** Ce tipuri de întrebări are battle-ul, ex. „face” sau „quiz”. */
create function pg_temp.kinds(p_battle uuid) returns text
language sql as $$
  select string_agg(distinct q.kind, ',') from public.battle_rounds r join public.questions q on q.id = r.question_id
  where r.battle_id = p_battle
$$;

/** Execută p_sql ca postgres; întoarce codul erorii (sqlstate) sau 'ok'. */
create function pg_temp.err(p_sql text) returns text
language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return SQLSTATE;
end $$;

-- ═══ 1. datele: întrebările cu poze din seed ═════════════════════════════
select pg_temp.expect('seed-ul are întrebări cu poze pentru Nibiru (cel puțin 10, cât permite un battle)',
  ((select count(*) from public.questions where festival_id = 'nibiru' and kind = 'face') >= 10)::text, 'true');
select pg_temp.expect('întrebările de până acum au rămas quiz, fără poză',
  (select count(*)::text from public.questions where kind = 'quiz' and image is not null), '0');
select pg_temp.expect('fiecare poză e <festival>/<id>.webp, fără numele artistului',
  (select count(*)::text from public.questions
   where kind = 'face' and (image <> festival_id || '/' || split_part(id, ':', 2) || '.webp' or position(artist_id in image) > 0)), '0');

select pg_temp.expect('o întrebare face fără poză e refuzată',
  pg_temp.err($$insert into public.questions (id, festival_id, text, options, correct, kind)
               values ('t:x1', 'nibiru', 'x', array['a','b','c','d'], 0, 'face')$$), '23514');
select pg_temp.expect('o întrebare quiz cu poză e refuzată',
  pg_temp.err($$insert into public.questions (id, festival_id, text, options, correct, kind, image)
               values ('t:x2', 'nibiru', 'x', array['a','b','c','d'], 0, 'quiz', 'nibiru/f999.webp')$$), '23514');
select pg_temp.expect('o poză cu numele artistului în cale e refuzată',
  pg_temp.err($$insert into public.questions (id, festival_id, text, options, correct, kind, image, artist_id)
               values ('t:x3', 'nibiru', 'x', array['a','b','c','d'], 0, 'face', 'nibiru/inna.webp', 'inna')$$), '23514');

-- ═══ 2. setările: jocul ales ═════════════════════════════════════════════
select pg_temp.expect('joc necunoscut: BAD_INPUT',
  pg_temp.call('a1', $$select public.battle_challenge('10000000-0000-0000-0000-00000000000b', 5, 15, 'poze')$$)->>'error', 'BAD_INPUT');

-- fără poze pentru festival: battle-ul cu poze nu poate porni (întrebările generale sunt toate quiz)
create temp table saved_faces as select * from public.questions where kind = 'face';
delete from public.questions where kind = 'face';
select pg_temp.expect('fără poze în bancă: BAD_INPUT',
  pg_temp.call('a1', $$select public.battle_challenge('10000000-0000-0000-0000-00000000000b', 5, 15, 'face')$$)->>'error', 'BAD_INPUT');
insert into public.questions select * from saved_faces;

-- ═══ 3. quiz: implicit, exact ca înainte ═════════════════════════════════
create temp table quiz as
  select (pg_temp.call('d1', $$select public.battle_challenge_player('00000000-0000-0000-0000-0000000000d2', 3, 10)$$)) as j;
select pg_temp.expect('fără joc ales: quiz', (select j->>'game' from quiz), 'quiz');
select pg_temp.expect('quiz: doar întrebări quiz', pg_temp.kinds((select (j->>'id')::uuid from quiz)), 'quiz');
select pg_temp.call('d2', format($$select public.battle_respond(%L, true)$$, (select j->>'id' from quiz)));
create temp table quiz_q as
  select pg_temp.call('d1', format($$select public.battle_question(%L)$$, (select j->>'id' from quiz))) as q;
select pg_temp.expect('quiz: battle_question are kind quiz și image null',
  (select (q->>'kind') || '/' || coalesce(q->>'image', 'null') from quiz_q), 'quiz/null');
select pg_temp.expect('quiz: battle_question nu trimite correct', (select (q ? 'correct')::text from quiz_q), 'false');
-- îl închidem, ca Vlad și Maria să poată juca încă un battle
update public.battles set status = 'finished', q_ends_at = null where id = (select (j->>'id')::uuid from quiz);

-- ═══ 4. poze, pe echipe ══════════════════════════════════════════════════
create temp table face as
  select (pg_temp.call('a1', $$select public.battle_challenge('10000000-0000-0000-0000-00000000000b', 10, 15, 'face')$$)) as j;
select pg_temp.expect('battle_json are game = face', (select j->>'game' from face), 'face');
create temp table ft as select (j->>'id')::uuid as id from face;
select pg_temp.expect('10 runde, toate cu poze',
  (select count(*)::text || ' ' || pg_temp.kinds((select id from ft)) from public.battle_rounds where battle_id = (select id from ft)), '10 face');

select pg_temp.expect('open_battles îi arată Ioanei că e un battle cu poze',
  (select x->>'game' from jsonb_array_elements(pg_temp.call('b1', 'select public.open_battles()')) x
   where (x->>'id')::uuid = (select id from ft)), 'face');

select pg_temp.call('b1', format($$select public.battle_respond(%L, true)$$, (select id from ft)));
create temp table face_q as
  select pg_temp.call('a1', format($$select public.battle_question(%L)$$, (select id from ft))) as q;
select pg_temp.expect('poze: kind face și calea pozei din bucket',
  (select (q->>'kind') || ' ' || ((q->>'image') ~ '^nibiru/f[0-9]{3}\.webp$')::text from face_q), 'face true');
select pg_temp.expect('poze: battle_question nu trimite correct', (select (q ? 'correct')::text from face_q), 'false');
select pg_temp.expect('poze: calea pozei nu conține numele artistului',
  (select (position(qq.artist_id in (select q->>'image' from face_q)) = 0)::text
   from public.battle_rounds r join public.questions qq on qq.id = r.question_id
   where r.battle_id = (select id from ft) and r.idx = 0), 'true');
select pg_temp.expect('poze: răspunsul corect e numele artistului din lineup (artist_id)',
  (select bool_and(exists (select 1 from public.lineup l
                            where l.artist_id = qq.artist_id and l.artist_name = qq.options[qq.correct + 1]))::text
   from public.battle_rounds r join public.questions qq on qq.id = r.question_id
   where r.battle_id = (select id from ft)), 'true');
select pg_temp.expect('un battle cu alt joc decât quiz / face e refuzat de tabel',
  pg_temp.err(format($$update public.battles set game = 'poze' where id = %L$$, (select id from ft))), '23514');

-- punctajul e același ca la quiz: corect cu 5 s rămase din 15 = 500 + 500 × 5/15 = 667
update public.battles set q_ends_at = now() + interval '5 seconds' where id = (select id from ft);
select pg_temp.call('a1', format($$select public.submit_answer(%L, 0, %s)$$, (select id from ft),
  (select qq.correct from public.battle_rounds r join public.questions qq on qq.id = r.question_id
   where r.battle_id = (select id from ft) and r.idx = 0)));
select pg_temp.expect('poze: răspunsul corect e punctat ca la quiz',
  (select points::text from public.battle_answers where battle_id = (select id from ft) and user_id = '00000000-0000-0000-0000-0000000000a1'), '667');

select pg_temp.expect('proiectorul vede jocul battle-ului',
  (select game from public.public_live_battles('nibiru', '16_17') where id = (select id from ft)), 'face');

-- ═══ 5. poze, 1 vs 1 ═════════════════════════════════════════════════════
select pg_temp.expect('1 vs 1 cu poze',
  pg_temp.call('d1', $$select public.battle_challenge_player('00000000-0000-0000-0000-0000000000d2', 3, 10, 'face')$$)->>'game', 'face');

-- ═══ 6. bucket-ul artist-faces ═══════════════════════════════════════════
select pg_temp.expect('bucket public, doar WebP, max 40 KB',
  (select public::text || ' ' || array_to_string(allowed_mime_types, ',') || ' ' || file_size_limit::text
   from storage.buckets where id = 'artist-faces'), 'true image/webp 40960');
select pg_temp.expect('fără politici pentru clienți pe bucket (scrie doar service role)',
  (select count(*)::text from pg_policies where schemaname = 'storage' and tablename = 'objects'
     and (coalesce(qual, '') || coalesce(with_check, '')) like '%artist-faces%'), '0');

create function pg_temp.upload_as_user() returns text
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000a1', 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  insert into storage.objects (bucket_id, name, owner) values ('artist-faces', 'nibiru/f001.webp', auth.uid());
  perform set_config('role', 'postgres', true);
  return 'ok';
exception when others then
  perform set_config('role', 'postgres', true);
  return 'refuzat';
end $$;
select pg_temp.expect('un utilizator logat nu poate urca poze', pg_temp.upload_as_user(), 'refuzat');

-- ═══ 7. drepturi ═════════════════════════════════════════════════════════
select pg_temp.expect('provocările cu joc sunt accesibile clientului logat, nu și anon',
  (has_function_privilege('authenticated', 'public.battle_challenge(uuid, integer, integer, text)', 'execute')
   and has_function_privilege('authenticated', 'public.battle_challenge_player(uuid, integer, integer, text)', 'execute')
   and not has_function_privilege('anon', 'public.battle_challenge(uuid, integer, integer, text)', 'execute')
   and not has_function_privilege('anon', 'public.battle_challenge_player(uuid, integer, integer, text)', 'execute'))::text,
  'true');
select pg_temp.expect('helper-ele rămân interne',
  (has_function_privilege('authenticated', 'public.battle_check_settings(integer, integer, text)', 'execute')
   or has_function_privilege('authenticated', 'public.battle_pick_rounds(uuid, text, integer)', 'execute'))::text,
  'false');
select pg_temp.expect('clientul tot nu poate citi questions (nici kind, nici image, nici correct)',
  (pg_temp.call('a1', $$select to_jsonb(count(*)) from public.questions$$))::text, '0');

\echo 'battle_faces.sql: toate testele au trecut'
rollback;
