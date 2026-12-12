-- Teste pentru profilul colegilor și cererile de prietenie (20261212235100_teammate_profiles.sql).
-- Totul într-o tranzacție cu rollback.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/teammate_profiles.sql
--
-- Acoperă: profilul se vede doar în echipa ta, fără vârstă și cod de prieten; cererea merge doar către
-- colegi; prietenia apare doar la acceptare; cereri reciproce = prieteni; refuzul nu se anunță și nu se
-- poate insista; prietenia (și profilul, ca prieten) rămâne după ieșirea din echipă; clientul nu atinge tabelul direct; anon refuzat.

\set QUIET on
begin;

create function pg_temp.assert(ok boolean, what text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'FAIL: %', what; end if;
  raise notice 'ok  %', what;
end $$;

create function pg_temp.person(p_id uuid, p_name text, p_group public.age_group, p_artists text[]) returns uuid language plpgsql as $$
begin
  insert into auth.users (instance_id, id, aud, role, is_anonymous, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', p_id, 'authenticated', 'authenticated', true,
          '{"provider":"anonymous","test":true}', '{}', now(), now());
  insert into public.profiles (id, display_name, age_group, festival_id, artists, genres, interests)
  values (p_id, p_name, p_group, 'nibiru', p_artists, '{pop,trap}', '{gaming}');
  return p_id;
end $$;

create function pg_temp.team(p_name text, p_members uuid[]) returns uuid language plpgsql as $$
declare t uuid;
begin
  insert into public.teams (festival_id, queue_id, age_group, name, color)
  values ('nibiru', 'pizza-vibe', '18_plus', p_name, '#E4572E') returning id into t;
  insert into public.team_members (user_id, team_id) select unnest(p_members), t;
  return t;
end $$;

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

select pg_temp.person('d0000000-0000-4000-8000-000000000001', 'Ana', '18_plus', '{Ian,Nane,Oscar}');
select pg_temp.person('d0000000-0000-4000-8000-000000000002', 'Bia', '18_plus', '{Nane,Oscar,Irina Rimes}');
select pg_temp.person('d0000000-0000-4000-8000-000000000003', 'Cris', '18_plus', '{Ian,Delia,Smiley}');
select pg_temp.person('d0000000-0000-4000-8000-000000000004', 'Străin', '18_plus', '{Ian,Delia,Smiley}');
select pg_temp.person('d0000000-0000-4000-8000-000000000005', 'Dan', '18_plus', '{Ian,Delia,Smiley}');

\set ana '''d0000000-0000-4000-8000-000000000001'''
\set bia '''d0000000-0000-4000-8000-000000000002'''
\set cris '''d0000000-0000-4000-8000-000000000003'''
\set strain '''d0000000-0000-4000-8000-000000000004'''
\set dan '''d0000000-0000-4000-8000-000000000005'''

select pg_temp.team('Crew', array[:ana, :bia, :cris, :dan]::uuid[]);
select pg_temp.team('Alta', array[:strain]::uuid[]);

-- ─── profilul ───────────────────────────────────────────────────────────
create temp table r as select pg_temp.as_user(:ana, format('public.get_teammate_profile(%L)', :bia))::jsonb as p;
select pg_temp.assert((select p->>'display_name' from r) = 'Bia', 'Ana vede profilul Biei');
select pg_temp.assert((select p->'common_artists' from r) = '["Nane","Oscar"]'::jsonb, 'artiștii comuni, în ordinea Biei');
select pg_temp.assert((select p->'genres' from r) = '["pop","trap"]'::jsonb, 'răspunsurile „despre tine” apar');
select pg_temp.assert((select p->>'friend_status' from r) = 'none', 'încă nu sunt prieteni');
select pg_temp.assert((select not (p ? 'age_group') and not (p ? 'festival_id') and not (p ? 'is_ghost') from r),
  'profilul nu arată vârsta, festivalul sau ghost mode');

select pg_temp.assert(pg_temp.as_user(:ana, format('public.get_teammate_profile(%L)', :strain)) = 'FORBIDDEN',
  'profilul cuiva din altă echipă: FORBIDDEN');
select pg_temp.assert(pg_temp.as_user(:ana, format('public.get_teammate_profile(%L)', :ana)) = 'BAD_INPUT',
  'propriul profil prin funcția de colegi: BAD_INPUT');
select pg_temp.assert(pg_temp.as_user(:strain, format('public.get_teammate_profile(%L)', :ana)) = 'FORBIDDEN',
  'Străinul nu vede profilul Anei');

-- ─── cerere + acceptare ──────────────────────────────────────────────────
select pg_temp.assert(pg_temp.as_user(:ana, format('public.send_friend_request(%L)', :bia)) = 'sent', 'Ana trimite cerere Biei');
select pg_temp.assert(pg_temp.as_user(:ana, format('public.send_friend_request(%L)', :bia)) = 'sent', 'a doua oară: tot sent, fără dublură');
select pg_temp.assert((select count(*) from public.friend_requests where from_user = :ana) = 1, 'o singură cerere');
select pg_temp.assert(pg_temp.as_user(:ana, 'public.get_friends()')::jsonb = '[]'::jsonb, 'prietenia nu apare înainte de acceptare');
select pg_temp.assert(pg_temp.as_user(:ana, format('public.get_teammate_profile(%L)', :bia))::jsonb->>'friend_status' = 'sent',
  'Ana vede „Cerere trimisă”');
select pg_temp.assert(pg_temp.as_user(:bia, format('public.get_teammate_profile(%L)', :ana))::jsonb->>'friend_status' = 'received',
  'Bia vede că a primit cerere');
select pg_temp.assert(pg_temp.as_user(:bia, 'public.get_friend_requests()')::jsonb->0->>'display_name' = 'Ana',
  'Bia are cererea Anei în listă');
select pg_temp.assert(pg_temp.as_user(:strain, format('public.send_friend_request(%L)', :ana)) = 'FORBIDDEN',
  'Străinul nu poate trimite cerere cuiva din altă echipă');

select pg_temp.assert(pg_temp.as_user(:bia, format('public.respond_friend_request(%L, true)', :ana)) = 'friends', 'Bia acceptă');
select pg_temp.assert(pg_temp.as_user(:ana, 'public.get_friends()')::jsonb->0->>'display_name' = 'Bia', 'Ana o are pe Bia la prieteni');
select pg_temp.assert(pg_temp.as_user(:bia, 'public.get_friends()')::jsonb->0->>'display_name' = 'Ana', 'și invers');
select pg_temp.assert(pg_temp.as_user(:bia, 'public.get_friend_requests()')::jsonb = '[]'::jsonb, 'cererea a dispărut');
select pg_temp.assert(pg_temp.as_user(:bia, format('public.respond_friend_request(%L, true)', :ana)) = 'BAD_INPUT',
  'a doua acceptare: cererea nu mai există');

-- ─── cereri reciproce ────────────────────────────────────────────────────
select pg_temp.as_user(:cris, format('public.send_friend_request(%L)', :ana));
select pg_temp.assert(pg_temp.as_user(:ana, format('public.send_friend_request(%L)', :cris)) = 'friends',
  'Ana trimite cerere lui Cris, care îi trimisese deja: prieteni direct');

-- ─── refuz în tăcere ─────────────────────────────────────────────────────
select pg_temp.as_user(:dan, format('public.send_friend_request(%L)', :ana));
select pg_temp.assert(pg_temp.as_user(:ana, format('public.respond_friend_request(%L, false)', :dan)) = 'none', 'Ana refuză');
select pg_temp.assert(pg_temp.as_user(:dan, format('public.get_teammate_profile(%L)', :ana))::jsonb->>'friend_status' = 'sent',
  'Dan nu află că a fost refuzat');
select pg_temp.assert(pg_temp.as_user(:dan, format('public.send_friend_request(%L)', :ana)) = 'sent', 'Dan nu poate retrimite');
select pg_temp.assert(pg_temp.as_user(:ana, 'public.get_friend_requests()')::jsonb = '[]'::jsonb, 'Ana nu mai vede cererea refuzată');
select pg_temp.assert(pg_temp.as_user(:ana, format('public.get_teammate_profile(%L)', :dan))::jsonb->>'friend_status' = 'none',
  'pentru Ana, Dan e „none” după refuz');
select pg_temp.assert(pg_temp.as_user(:ana, format('public.send_friend_request(%L)', :dan)) = 'friends',
  'Ana se răzgândește și îi trimite ea: prieteni');

-- ─── după ieșirea din echipă ─────────────────────────────────────────────
delete from public.team_members where user_id = :bia;
select pg_temp.assert(pg_temp.as_user(:ana, 'public.get_friends()')::jsonb @> '[{"display_name":"Bia"}]'::jsonb,
  'prietenia rămâne după ce Bia iese din echipă');
select pg_temp.assert(pg_temp.as_user(:ana, format('public.get_teammate_profile(%L)', :bia))::jsonb->>'friend_status' = 'friends',
  'profilul Biei se vede în continuare, ca prietenă');
select pg_temp.as_user(:ana, format('public.remove_friend(%L)', :bia));
select pg_temp.assert(pg_temp.as_user(:ana, 'public.get_friends()')::jsonb @> '[{"display_name":"Bia"}]'::jsonb = false,
  'remove_friend o scoate');
select pg_temp.assert(pg_temp.as_user(:ana, format('public.get_teammate_profile(%L)', :bia)) = 'FORBIDDEN',
  'fără echipă comună și fără prietenie, profilul nu se mai vede');

-- ─── acces direct și anon ────────────────────────────────────────────────
select pg_temp.assert(pg_temp.as_user(:ana, '(select count(*) from public.friend_requests)') like '%permission denied%',
  'clientul nu citește tabelul direct');
select pg_temp.assert(not has_function_privilege('authenticated', 'public.friend_status(uuid, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.require_teammate(uuid)', 'execute'),
  'helper-ele (friend_status, require_teammate) nu sunt expuse clientului');
set local role anon;
do $$ begin
  perform public.get_friend_requests();
  raise exception 'FAIL: anon a putut citi cererile';
exception when insufficient_privilege then raise notice 'ok  anon refuzat';
end $$;
reset role;

rollback;
