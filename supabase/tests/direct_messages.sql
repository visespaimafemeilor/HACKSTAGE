-- Teste pentru mesajele private între prieteni (20261212235200_direct_messages.sql).
-- Totul într-o tranzacție cu rollback.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/direct_messages.sql
--
-- Acoperă: doar prietenii își scriu; citesc doar cei doi; necitite + marcare la citire; 14–15 doar mesaje
-- rapide; 16–17 fără linkuri/telefoane; filtrul de cuvinte; limita de ritm; după ștergerea prieteniei nu se
-- mai vede nimic; raportarea unui prieten; clientul nu scrie direct; anon refuzat.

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

create function pg_temp.befriend(a uuid, b uuid) returns void language sql as $$
  insert into public.friends (user_id, friend_id) values (a, b), (b, a)
$$;

-- rulează o expresie SQL ca utilizatorul dat; întoarce rezultatul ca text sau eroarea (sqlerrm)
create function pg_temp.as_user(p_user uuid, p_sql text) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  execute 'select (' || p_sql || ')::text' into r;
  perform set_config('role', 'postgres', true);
  return coalesce(r, 'null');
exception when others then
  perform set_config('role', 'postgres', true);
  return sqlerrm;
end $$;

grant execute on all functions in schema pg_temp to authenticated;

select pg_temp.person('e0000000-0000-4000-8000-000000000001', 'Ana', '18_plus');
select pg_temp.person('e0000000-0000-4000-8000-000000000002', 'Bia', '18_plus');
select pg_temp.person('e0000000-0000-4000-8000-000000000003', 'Străin', '18_plus');
select pg_temp.person('e0000000-0000-4000-8000-000000000004', 'Teo', '16_17');
select pg_temp.person('e0000000-0000-4000-8000-000000000005', 'Ilie', '16_17');
select pg_temp.person('e0000000-0000-4000-8000-000000000006', 'Kid', '14_15');
select pg_temp.person('e0000000-0000-4000-8000-000000000007', 'Kid 2', '14_15');

\set ana '''e0000000-0000-4000-8000-000000000001'''
\set bia '''e0000000-0000-4000-8000-000000000002'''
\set strain '''e0000000-0000-4000-8000-000000000003'''
\set teo '''e0000000-0000-4000-8000-000000000004'''
\set ilie '''e0000000-0000-4000-8000-000000000005'''
\set kid '''e0000000-0000-4000-8000-000000000006'''
\set kid2 '''e0000000-0000-4000-8000-000000000007'''

select pg_temp.befriend(:ana, :bia);
select pg_temp.befriend(:teo, :ilie);
select pg_temp.befriend(:kid, :kid2);

-- ─── trimitere și citire ─────────────────────────────────────────────────
select pg_temp.assert(
  pg_temp.as_user(:ana, format('public.send_direct_message(%L, %L)', :bia, 'Salut, ne vedem la scenă?'))::jsonb->>'body'
    = 'Salut, ne vedem la scenă?', 'Ana îi scrie Biei');
select pg_temp.assert(pg_temp.as_user(:ana, format('public.send_direct_message(%L, %L)', :strain, 'hei')) = 'FORBIDDEN',
  'Ana nu poate scrie cuiva care nu e prieten');
select pg_temp.assert(pg_temp.as_user(:bia, 'public.get_friends()')::jsonb->0->>'unread' = '1', 'Bia are 1 mesaj necitit');
create temp table r as select pg_temp.as_user(:bia, format('public.get_direct_messages(%L)', :ana))::jsonb as m;
select pg_temp.assert((select jsonb_array_length(m) = 1 and m->0->>'display_name' = 'Ana' and (m->0->>'is_me')::boolean = false from r),
  'Bia vede mesajul Anei');
select pg_temp.assert(pg_temp.as_user(:bia, 'public.get_friends()')::jsonb->0->>'unread' = '0', 'după citire, 0 necitite');
select pg_temp.assert(pg_temp.as_user(:ana, format('public.get_direct_messages(%L)', :bia))::jsonb->0->>'is_me' = 'true',
  'Ana își vede mesajul ca al ei');
select pg_temp.assert(pg_temp.as_user(:strain, format('public.get_direct_messages(%L)', :ana)) = 'FORBIDDEN',
  'Străinul nu poate citi conversația');
select pg_temp.assert(pg_temp.as_user(:strain, '(select count(*) from public.direct_messages)') = '0',
  'Străinul nu vede mesajele nici direct din tabel');
select pg_temp.assert(pg_temp.as_user(:bia, '(select count(*) from public.direct_messages)') = '1',
  'Bia vede mesajul prin RLS (pentru live)');

-- ─── reguli pe vârste și conținut ────────────────────────────────────────
select pg_temp.assert(pg_temp.as_user(:kid, format('public.send_direct_message(%L, %L)', :kid2, 'salut')) = 'FORBIDDEN',
  '14–15: text liber refuzat');
select pg_temp.assert(
  pg_temp.as_user(:kid, format('public.send_direct_message(%L, null, %L)', :kid2, 'five_min'))::jsonb->>'body' = 'Ajung în 5 minute',
  '14–15: mesaj rapid trimis');
select pg_temp.assert(pg_temp.as_user(:teo, format('public.send_direct_message(%L, %L)', :ilie, 'sună-mă la 0722 123 456')) = 'BAD_INPUT',
  '16–17: număr de telefon refuzat');
select pg_temp.assert(pg_temp.as_user(:teo, format('public.send_direct_message(%L, %L)', :ilie, 'vezi www.exemplu.ro')) = 'BAD_INPUT',
  '16–17: link refuzat');
select pg_temp.assert(pg_temp.as_user(:ana, format('public.send_direct_message(%L, %L)', :bia, 'esti idiot')) ::jsonb->>'body' = 'esti ***',
  'filtrul de cuvinte');
select pg_temp.assert(pg_temp.as_user(:ana, format('public.send_direct_message(%L, null, %L)', :bia, 'nu-exista')) = 'BAD_INPUT',
  'mesaj rapid necunoscut refuzat');

-- ─── limita de ritm ──────────────────────────────────────────────────────
do $$ begin
  for i in 1..6 loop
    perform pg_temp.as_user('e0000000-0000-4000-8000-000000000001', format('public.send_direct_message(%L, %L)', 'e0000000-0000-4000-8000-000000000002', 'm' || i));
  end loop;
end $$;
select pg_temp.assert(pg_temp.as_user(:ana, format('public.send_direct_message(%L, %L)', :bia, 'încă unul')) = 'BAD_INPUT',
  'al nouălea mesaj în 30 de secunde e refuzat');

-- ─── raportare ───────────────────────────────────────────────────────────
do $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'e0000000-0000-4000-8000-000000000002', 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.reports (reported_user, reason) values ('e0000000-0000-4000-8000-000000000001', 'Mesaj privat: test');
  reset role;
  raise notice 'ok  Bia își poate raporta prietena (fără echipă comună)';
end $$;
do $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'e0000000-0000-4000-8000-000000000003', 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.reports (reported_user, reason) values ('e0000000-0000-4000-8000-000000000001', 'nu am voie');
  reset role;
  raise exception 'FAIL: Străinul a putut raporta pe cineva necunoscut';
exception when insufficient_privilege then
  reset role;
  raise notice 'ok  Străinul nu poate raporta pe cineva care nu-i e coleg sau prieten';
end $$;

-- ─── după ștergerea prieteniei ───────────────────────────────────────────
select pg_temp.as_user(:bia, format('public.remove_friend(%L)', :ana));
select pg_temp.assert(pg_temp.as_user(:bia, format('public.get_direct_messages(%L)', :ana)) = 'FORBIDDEN',
  'după ștergere, conversația nu se mai vede');
select pg_temp.assert(pg_temp.as_user(:bia, '(select count(*) from public.direct_messages)') = '0',
  'nici direct din tabel');
select pg_temp.assert(pg_temp.as_user(:ana, format('public.send_direct_message(%L, %L)', :bia, 'mai ești?')) = 'FORBIDDEN',
  'și nu se mai poate scrie');

-- ─── acces direct și anon ────────────────────────────────────────────────
select pg_temp.assert(not has_table_privilege('authenticated', 'public.direct_messages', 'insert')
  and not has_table_privilege('authenticated', 'public.direct_messages', 'update')
  and not has_table_privilege('authenticated', 'public.direct_messages', 'delete'),
  'clientul nu scrie, nu modifică și nu șterge direct în tabel');
select pg_temp.assert(not has_function_privilege('authenticated', 'public.require_friend(uuid)', 'execute'),
  'require_friend nu e expus clientului');
set local role anon;
do $$ begin
  perform public.get_direct_messages('e0000000-0000-4000-8000-000000000001');
  raise exception 'FAIL: anon a putut citi';
exception when insufficient_privilege then raise notice 'ok  anon refuzat';
end $$;
reset role;

rollback;
