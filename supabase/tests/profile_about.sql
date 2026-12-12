-- Teste pentru 20261212233000_profile_about.sql: răspunsurile „despre tine” și match_score.
-- Totul într-o tranzacție cu rollback. Orice aserțiune picată oprește scriptul cu eroare.
--
--   psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -X -v ON_ERROR_STOP=1 -f supabase/tests/profile_about.sql

\set QUIET on
begin;

create function pg_temp.assert(ok boolean, what text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'FAIL: %', what; end if;
  raise notice 'ok  %', what;
end $$;

-- codul de eroare (message) al unui apel, sau 'OK'
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'OK';
exception when others then
  return sqlerrm;
end $$;

create function pg_temp.user(p_id uuid) returns uuid language plpgsql as $$
begin
  insert into auth.users (instance_id, id, aud, role, is_anonymous, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', p_id, 'authenticated', 'authenticated', true,
          '{"provider":"anonymous","test":true}', '{}', now(), now());
  return p_id;
end $$;

select pg_temp.user('b0000000-0000-4000-8000-000000000001');
select pg_temp.user('b0000000-0000-4000-8000-000000000002');
select pg_temp.user('b0000000-0000-4000-8000-000000000003');

-- ═══ 1. claim_ticket cu răspunsuri ══════════════════════════════════════
select public.claim_ticket(
  'b0000000-0000-4000-8000-000000000001', 'test-about-1', 'nibiru', '2000-01-01', 'Ana', '{Ian,Nane,Azteca}',
  '{"genres":["trap","pop","trap"],"interests":["gaming"],"languages":["ro","en"],"looking_for":["friends"],
    "festival_vibe":"dance","social_style":"small-group","play_style":"casual"}');

select pg_temp.assert(
  (select genres = '{trap,pop}' and interests = '{gaming}' and languages = '{ro,en}' and looking_for = '{friends}'
          and festival_vibe = 'dance' and social_style = 'small-group' and play_style = 'casual'
     from public.profiles where id = 'b0000000-0000-4000-8000-000000000001'),
  'claim_ticket salvează răspunsurile, fără duplicate');

-- aplicație veche (fără p_about): profil nou cu liste goale
select public.claim_ticket(
  'b0000000-0000-4000-8000-000000000002', 'test-about-2', 'nibiru', '2000-01-01', 'Radu', '{Ian,Nane,Oscar}');
select pg_temp.assert(
  (select genres = '{}' and festival_vibe is null from public.profiles where id = 'b0000000-0000-4000-8000-000000000002'),
  'fără p_about: listele goale, alegerile null');

-- același bilet din nou, fără p_about: răspunsurile rămân
select public.claim_ticket(
  'b0000000-0000-4000-8000-000000000001', 'test-about-1', 'nibiru', '2000-01-01', 'Ana B', '{Ian,Nane,Azteca}');
select pg_temp.assert(
  (select display_name = 'Ana B' and genres = '{trap,pop}' from public.profiles where id = 'b0000000-0000-4000-8000-000000000001'),
  'reclaim fără p_about păstrează răspunsurile');

select pg_temp.assert(pg_temp.err($q$select public.claim_ticket('b0000000-0000-4000-8000-000000000003', 'test-about-3',
  'nibiru', '2000-01-01', 'Mara', '{Ian,Nane,Oscar}', '{"interests":["betting"]}')$q$) = 'BAD_INPUT',
  'valoare necunoscută -> BAD_INPUT');
select pg_temp.assert(pg_temp.err($q$select public.claim_ticket('b0000000-0000-4000-8000-000000000003', 'test-about-3',
  'nibiru', '2000-01-01', 'Mara', '{Ian,Nane,Oscar}', '{"looking_for":["friends","squad","concerts","battles"]}')$q$) = 'BAD_INPUT',
  'peste maxim -> BAD_INPUT');
select pg_temp.assert(pg_temp.err($q$select public.claim_ticket('b0000000-0000-4000-8000-000000000003', 'test-about-3',
  'nibiru', '2000-01-01', 'Mara', '{Ian,Nane,Oscar}', '{"genres":"pop"}')$q$) = 'BAD_INPUT',
  'listă care nu e array -> BAD_INPUT');
select pg_temp.assert(pg_temp.err($q$select public.claim_ticket('b0000000-0000-4000-8000-000000000003', 'test-about-3',
  'nibiru', '2000-01-01', 'Mara', '{Ian,Nane,Oscar}', '{"play_style":"tryhard"}')$q$) = 'BAD_INPUT',
  'alegere simplă necunoscută -> BAD_INPUT');
select pg_temp.assert(pg_temp.err($q$select public.claim_ticket('b0000000-0000-4000-8000-000000000003', 'test-about-3',
  'nibiru', '2000-01-01', 'Mara', '{Ian,Nane,Oscar}', '[1,2]')$q$) = 'BAD_INPUT',
  'p_about care nu e obiect -> BAD_INPUT');

-- ═══ 2. update din client ═══════════════════════════════════════════════
set local role authenticated;
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000002","role":"authenticated"}';

update public.profiles set interests = '{gaming,anime}', play_style = 'competitive'
 where id = 'b0000000-0000-4000-8000-000000000002';
select pg_temp.assert(
  (select interests = '{gaming,anime}' and play_style = 'competitive' from public.profiles
    where id = 'b0000000-0000-4000-8000-000000000002'),
  'clientul își poate schimba răspunsurile');

select pg_temp.assert(pg_temp.err($q$update public.profiles set genres = '{pop,pop}'
  where id = 'b0000000-0000-4000-8000-000000000002'$q$) like '%profiles_genres_ok%', 'duplicate -> constrângere');
select pg_temp.assert(pg_temp.err($q$update public.profiles set interests = '{gaming,sports,dance,anime,movies,art,photo}'
  where id = 'b0000000-0000-4000-8000-000000000002'$q$) like '%profiles_interests_ok%', 'peste 6 interese -> constrângere');
select pg_temp.assert(pg_temp.err($q$update public.profiles set languages = '{klingon}'
  where id = 'b0000000-0000-4000-8000-000000000002'$q$) like '%profiles_languages_ok%', 'limbă necunoscută -> constrângere');
select pg_temp.assert(pg_temp.err($q$update public.profiles set social_style = 'loud'
  where id = 'b0000000-0000-4000-8000-000000000002'$q$) like '%profiles_social_style_ok%', 'stil necunoscut -> constrângere');
select pg_temp.assert(pg_temp.err($q$update public.profiles set genres = null
  where id = 'b0000000-0000-4000-8000-000000000002'$q$) <> 'OK', 'null pe listă -> refuzat');
select pg_temp.assert(pg_temp.err($q$select public.match_score(p, p) from public.profiles p limit 1$q$) like '%permission denied%',
  'match_score nu e apelabil din client');

reset role;

-- ═══ 3. match_score ═════════════════════════════════════════════════════
create function pg_temp.p(p_artists text[], p_genres text[] default '{}', p_interests text[] default '{}',
                          p_languages text[] default '{}', p_social text default null)
returns public.profiles language sql as $$
  select jsonb_populate_record(null::public.profiles, jsonb_build_object(
    'id', gen_random_uuid(), 'display_name', 'X', 'age_group', '18_plus', 'festival_id', 'nibiru',
    'artists', p_artists, 'is_ghost', false, 'genres', p_genres, 'interests', p_interests,
    'languages', p_languages, 'looking_for', '{}'::text[], 'social_style', p_social))
$$;

select pg_temp.assert(
  abs(public.match_score(
    jsonb_populate_record(null::public.profiles, '{"artists":["a"],"genres":["pop"],"interests":["gaming"],"languages":["ro"],
      "looking_for":["friends"],"festival_vibe":"dance","social_style":"depends","play_style":"casual"}'),
    jsonb_populate_record(null::public.profiles, '{"artists":["a"],"genres":["pop"],"interests":["gaming"],"languages":["ro"],
      "looking_for":["friends"],"festival_vibe":"dance","social_style":"depends","play_style":"casual"}')) - 1) < 1e-9,
  'match_score: identici, toate răspunsurile = 1');

select pg_temp.assert(
  public.match_score(pg_temp.p('{Ian,Nane,Azteca}'), pg_temp.p('{Ian,Nane,Azteca,Oscar}'))
  > public.match_score(pg_temp.p('{Ian,"Travis Scott"}'), pg_temp.p('{Ian,Nane,Azteca,Oscar}')),
  'match_score: fără răspunsuri, ordinea după artiști');

select pg_temp.assert(
  public.match_score(pg_temp.p('{a,b}', '{}', '{gaming,anime}'), pg_temp.p('{a,b}', '{}', '{gaming,anime}'))
  > public.match_score(pg_temp.p('{a,b}', '{}', '{books}'), pg_temp.p('{a,b}', '{}', '{gaming,anime}')),
  'match_score: interesele comune urcă scorul');

select pg_temp.assert(
  public.match_score(pg_temp.p('{a}', '{}', '{}', '{ro,en}'), pg_temp.p('{a}', '{}', '{}', '{ro}'))
  > public.match_score(pg_temp.p('{a}', '{}', '{}', '{}'), pg_temp.p('{a}', '{}', '{}', '{ro}'))
  and public.match_score(pg_temp.p('{a}', '{}', '{}', '{}'), pg_temp.p('{a}', '{}', '{}', '{ro}'))
  > public.match_score(pg_temp.p('{a}', '{}', '{}', '{hu}'), pg_temp.p('{a}', '{}', '{}', '{ro}')),
  'match_score: limbă comună > necunoscută > fără limbă comună');

select pg_temp.assert(
  public.match_score(pg_temp.p('{a}', p_social => 'depends'), pg_temp.p('{a}', p_social => 'small-group'))
  > public.match_score(pg_temp.p('{a}', p_social => 'big-group'), pg_temp.p('{a}', p_social => 'small-group')),
  'match_score: stilul social vecin > extrema opusă');

rollback;
