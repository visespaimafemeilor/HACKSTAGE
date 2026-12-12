-- Teste pentru chatul de echipă (20261212235000_team_chat.sql). Totul într-o tranzacție cu rollback.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/team_chat.sql
--
-- Acoperă: doar membrii citesc, cine iese nu mai vede, 14–15 doar mesaje rapide, 16–17 fără linkuri și
-- telefoane, filtrul de cuvinte, limita de ritm, clientul nu poate scrie direct, anon refuzat.

\set QUIET on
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
  values (p_id, p_name, p_group, 'nibiru', '{Ian,Nane,Oscar}');
  return p_id;
end $$;

create function pg_temp.team(p_name text, p_group public.age_group, p_members uuid[]) returns uuid language plpgsql as $$
declare t uuid;
begin
  insert into public.teams (festival_id, queue_id, age_group, name, color) values ('nibiru', 'pizza-vibe', p_group, p_name, '#E4572E') returning id into t;
  insert into public.team_members (user_id, team_id) select unnest(p_members), t;
  return t;
end $$;

-- rulează ca utilizatorul dat; întoarce eroarea (message: detail) sau 'OK'
create function pg_temp.send_as(p_user uuid, p_body text, p_preset text default null) returns text language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  perform public.send_team_message(p_body, p_preset);
  perform set_config('role', 'postgres', true);
  return 'OK';
exception when others then
  perform set_config('role', 'postgres', true);
  return sqlerrm;
end $$;

create function pg_temp.read_as(p_user uuid) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  r := public.get_team_messages();
  perform set_config('role', 'postgres', true);
  return r;
end $$;

-- câte rânduri vede direct din tabel (RLS), ca utilizatorul dat
create function pg_temp.visible_rows(p_user uuid) returns integer language plpgsql as $$
declare n integer;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  select count(*) into n from public.team_messages;
  perform set_config('role', 'postgres', true);
  return n;
end $$;

grant execute on all functions in schema pg_temp to authenticated;

select pg_temp.person('c0000000-0000-4000-8000-000000000001', 'Ana',  '18_plus');
select pg_temp.person('c0000000-0000-4000-8000-000000000002', 'Bia',  '18_plus');
select pg_temp.person('c0000000-0000-4000-8000-000000000003', 'Străin', '18_plus');
select pg_temp.person('c0000000-0000-4000-8000-000000000004', 'Teo',  '16_17');
select pg_temp.person('c0000000-0000-4000-8000-000000000005', 'Ilie', '16_17');
select pg_temp.person('c0000000-0000-4000-8000-000000000006', 'Kid',  '14_15');
select pg_temp.person('c0000000-0000-4000-8000-000000000007', 'Kid 2', '14_15');
select pg_temp.person('c0000000-0000-4000-8000-000000000008', 'Fără echipă', '18_plus');

create temp table ids (name text primary key, id uuid);
insert into ids values
  ('adults', pg_temp.team('Adulții', '18_plus', '{c0000000-0000-4000-8000-000000000001,c0000000-0000-4000-8000-000000000002}')),
  ('other',  pg_temp.team('Alții',   '18_plus', '{c0000000-0000-4000-8000-000000000003}')),
  ('teens',  pg_temp.team('Teens',   '16_17',   '{c0000000-0000-4000-8000-000000000004,c0000000-0000-4000-8000-000000000005}')),
  ('kids',   pg_temp.team('Kids',    '14_15',   '{c0000000-0000-4000-8000-000000000006,c0000000-0000-4000-8000-000000000007}'));

-- ═══ 1. trimitere și citire în echipă ═══════════════════════════════════
select pg_temp.assert(pg_temp.send_as('c0000000-0000-4000-8000-000000000001', '  Salut,   unde sunteți? ') = 'OK', 'Ana scrie în chat');
select pg_temp.assert(
  (select m->>'body' = 'Salut, unde sunteți?' and (m->>'is_me')::boolean is false and m->>'display_name' = 'Ana'
     from jsonb_array_elements(pg_temp.read_as('c0000000-0000-4000-8000-000000000002')) m),
  'Bia vede mesajul Anei, cu spațiile curățate și numele autoarei');
select pg_temp.assert(pg_temp.send_as('c0000000-0000-4000-8000-000000000002', null, 'meet_stage') = 'OK', 'Bia trimite un mesaj rapid');
select pg_temp.assert(
  (select array_agg(m->>'body' order by m->>'created_at') from jsonb_array_elements(pg_temp.read_as('c0000000-0000-4000-8000-000000000001')) m)
    = array['Salut, unde sunteți?', 'Ne vedem la scenă'],
  'Ana vede ambele mesaje, în ordine');

-- ═══ 2. cine nu e în echipă nu vede ═════════════════════════════════════
select pg_temp.assert(jsonb_array_length(pg_temp.read_as('c0000000-0000-4000-8000-000000000003')) = 0, 'altă echipă: get_team_messages gol');
select pg_temp.assert(pg_temp.visible_rows('c0000000-0000-4000-8000-000000000003') = 0, 'altă echipă: RLS nu arată niciun rând');
select pg_temp.assert(pg_temp.visible_rows('c0000000-0000-4000-8000-000000000001') = 2, 'membrul vede rândurile echipei lui prin RLS');
select pg_temp.assert(pg_temp.send_as('c0000000-0000-4000-8000-000000000008', 'hei') like 'FORBIDDEN%', 'fără echipă: nu poate scrie');
delete from public.team_members where user_id = 'c0000000-0000-4000-8000-000000000002';
select pg_temp.assert(pg_temp.visible_rows('c0000000-0000-4000-8000-000000000002') = 0, 'cine iese din echipă nu mai vede mesajele');

-- ═══ 3. 14–15: doar mesaje rapide ═══════════════════════════════════════
select pg_temp.assert(pg_temp.send_as('c0000000-0000-4000-8000-000000000006', 'sunt la poarta 2') like 'FORBIDDEN%', '14–15: text liber refuzat');
select pg_temp.assert(pg_temp.send_as('c0000000-0000-4000-8000-000000000006', null, 'where') = 'OK', '14–15: mesaj rapid acceptat');
select pg_temp.assert(pg_temp.send_as('c0000000-0000-4000-8000-000000000006', null, 'nu-exista') like 'BAD_INPUT%', 'mesaj rapid necunoscut refuzat');

-- ═══ 4. 16–17: fără linkuri și telefoane; filtrul de cuvinte ════════════
select pg_temp.assert(pg_temp.send_as('c0000000-0000-4000-8000-000000000004', 'intra pe www.site.ro') like 'BAD_INPUT%', '16–17: link refuzat');
select pg_temp.assert(pg_temp.send_as('c0000000-0000-4000-8000-000000000004', 'suna-ma 0722 123 456') like 'BAD_INPUT%', '16–17: telefon refuzat');
select pg_temp.assert(pg_temp.send_as('c0000000-0000-4000-8000-000000000004', 'esti un idiot') = 'OK', '16–17: text liber acceptat');
select pg_temp.assert(
  (select body = 'esti un ***' from public.team_messages where user_id = 'c0000000-0000-4000-8000-000000000004'),
  'cuvintele urâte sunt înlocuite cu ***');
select pg_temp.assert(pg_temp.send_as('c0000000-0000-4000-8000-000000000001', 'vezi www.nibiru.ro') = 'OK', '18+: linkurile sunt permise');
select pg_temp.assert(pg_temp.send_as('c0000000-0000-4000-8000-000000000001', repeat('a', 301)) like 'BAD_INPUT%', 'peste 300 de caractere refuzat');
select pg_temp.assert(pg_temp.send_as('c0000000-0000-4000-8000-000000000001', '   ') like 'BAD_INPUT%', 'mesaj gol refuzat');

-- ═══ 5. ritmul: cel mult 8 mesaje în 30 de secunde ══════════════════════
do $$
declare i int;
begin
  for i in 1 .. 5 loop
    perform pg_temp.assert(pg_temp.send_as('c0000000-0000-4000-8000-000000000005', 'mesaj ' || i) = 'OK', 'ritm: mesajul ' || i);
  end loop;
  for i in 6 .. 8 loop
    perform pg_temp.send_as('c0000000-0000-4000-8000-000000000005', 'mesaj ' || i);
  end loop;
end $$;
select pg_temp.assert(pg_temp.send_as('c0000000-0000-4000-8000-000000000005', 'al nouălea') like 'BAD_INPUT%', 'ritm: al 9-lea mesaj în 30 s e refuzat');

-- ═══ 6. 24 de ore ═══════════════════════════════════════════════════════
update public.team_messages set created_at = now() - interval '25 hours'
 where user_id = 'c0000000-0000-4000-8000-000000000001' and body = 'Salut, unde sunteți?';
select pg_temp.assert(
  not exists (select 1 from jsonb_array_elements(pg_temp.read_as('c0000000-0000-4000-8000-000000000001')) m where m->>'body' = 'Salut, unde sunteți?'),
  'mesajele mai vechi de 24 de ore nu se mai văd');

-- ═══ 7. drepturi ════════════════════════════════════════════════════════
do $$
begin
  perform set_config('request.jwt.claims', '{"sub":"c0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
  set local role authenticated;
  begin
    insert into public.team_messages (team_id, user_id, body)
    values ((select id from ids where name = 'adults'), 'c0000000-0000-4000-8000-000000000001', 'direct');
    raise exception 'FAIL: clientul a scris direct în team_messages';
  exception when insufficient_privilege then null;
  end;
  reset role;
end $$;
select pg_temp.assert(true, 'clientul nu poate scrie direct în tabel');
select pg_temp.assert(not has_function_privilege('anon', 'public.send_team_message(text, text)', 'execute'), 'anon nu poate trimite');
select pg_temp.assert(not has_function_privilege('anon', 'public.get_team_messages()', 'execute'), 'anon nu poate citi');
select pg_temp.assert(
  exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'team_messages'),
  'team_messages e în publicația realtime');

rollback;
