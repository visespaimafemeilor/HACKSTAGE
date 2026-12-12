-- Teste pentru 20261212220000_privacy_hardening.sql: poziții, avatare private, friend_code.
-- Rulare (cu Supabase local pornit):
--   docker exec -i supabase_db_queueup psql -U postgres -d postgres -q -v ON_ERROR_STOP=1 < supabase/tests/privacy.sql
-- Pică la prima verificare greșită. Totul într-o tranzacție care se anulează la final.
begin;

-- f1 Ana (16_17), f2 Radu (16_17, ghost), f3 Mara (16_17)        -> echipa T1 (16_17)
-- f4 Tudor (14_15), f5 Ioana (14_15)                              -> echipa T2 (14_15)
-- f6 Maria (18_plus), fără echipă
insert into auth.users (id, aud, role, raw_app_meta_data)
select ('00000000-0000-0000-0000-0000000000' || x)::uuid, 'authenticated', 'authenticated', '{"provider":"anonymous"}'
from unnest(array['f1','f2','f3','f4','f5','f6']) x;
insert into public.profiles (id, display_name, age_group, festival_id, artists, is_ghost) values
  ('00000000-0000-0000-0000-0000000000f1', 'Ana',   '16_17',   'nibiru', array['Ian','Inna','Nane'], false),
  ('00000000-0000-0000-0000-0000000000f2', 'Radu',  '16_17',   'nibiru', array['Ian','Inna','Nane'], true),
  ('00000000-0000-0000-0000-0000000000f3', 'Mara',  '16_17',   'nibiru', array['Ian','Inna','Nane'], false),
  ('00000000-0000-0000-0000-0000000000f4', 'Tudor', '14_15',   'nibiru', array['Ian','Inna','Nane'], false),
  ('00000000-0000-0000-0000-0000000000f5', 'Ioana', '14_15',   'nibiru', array['Ian','Inna','Nane'], false),
  ('00000000-0000-0000-0000-0000000000f6', 'Maria', '18_plus', 'nibiru', array['Ian','Inna','Nane'], false);
insert into public.positions (user_id, queue_id, x, y)
select ('00000000-0000-0000-0000-0000000000' || x)::uuid, 'acces-rapid-nord', 95, 310
from unnest(array['f1','f2','f3','f4','f5','f6']) x;
insert into public.teams (id, festival_id, queue_id, age_group, name, color) values
  ('00000000-0000-0000-0000-0000000000a1', 'nibiru', 'acces-rapid-nord', '16_17', 'T1', '#E4572E'),
  ('00000000-0000-0000-0000-0000000000a2', 'nibiru', 'acces-rapid-nord', '14_15', 'T2', '#29B6F6');
insert into public.team_members (user_id, team_id) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000000a1'),
  ('00000000-0000-0000-0000-0000000000f4', '00000000-0000-0000-0000-0000000000a2'),
  ('00000000-0000-0000-0000-0000000000f5', '00000000-0000-0000-0000-0000000000a2');

-- câte o poză pentru Ana și pentru Maria (inserate ca postgres, ca de Storage)
insert into storage.objects (bucket_id, name) values
  ('avatars', '00000000-0000-0000-0000-0000000000f1/11111111-1111-1111-1111-111111111111.jpg'),
  ('avatars', '00000000-0000-0000-0000-0000000000f6/66666666-6666-6666-6666-666666666666.jpg');

/** Rulează p_sql ca utilizatorul p_user (rolul authenticated) și întoarce un singur text. */
create function pg_temp.as_user(p_user text, p_sql text) returns text
language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || p_user, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  execute p_sql into r;
  perform set_config('role', 'postgres', true);
  return r;
exception when others then
  perform set_config('role', 'postgres', true);
  return 'ERR ' || SQLERRM;
end $$;

create function pg_temp.expect(p_what text, p_got text, p_want text) returns void
language plpgsql as $$
begin
  if p_got is distinct from p_want then
    raise exception 'FAIL %: am primit %, trebuia %', p_what, p_got, p_want;
  end if;
  raise notice 'ok  %', p_what;
end $$;

-- numele celor ale căror poziții le vede, citind DIRECT din tabel (ocolind teammate_positions)
create function pg_temp.positions_seen(p_user text) returns text
language sql as $$
  select pg_temp.as_user(p_user, $q$
    select coalesce(string_agg(p.display_name, ',' order by p.display_name), '')
    from public.positions po join public.profiles p on p.id = po.user_id
    where po.user_id::text like '00000000-0000-0000-0000-0000000000f%'
  $q$)
$$;

-- ─── 1. positions ────────────────────────────────────────────────────────
-- (join-ul pe profiles e filtrat și de RLS-ul pe profiles; număr separat doar pe positions)
create function pg_temp.positions_count(p_user text) returns text
language sql as $$
  select pg_temp.as_user(p_user, $q$
    select count(*)::text from public.positions where user_id::text like '00000000-0000-0000-0000-0000000000f%'
  $q$)
$$;

select pg_temp.expect('Ana (16_17) vede pe ea și pe Mara, nu pe Radu (ghost)', pg_temp.positions_seen('f1'), 'Ana,Mara');
select pg_temp.expect('Ana: 2 poziții în tabel', pg_temp.positions_count('f1'), '2');
select pg_temp.expect('Radu (ghost) își vede poziția și pe a colegilor', pg_temp.positions_count('f2'), '3');
select pg_temp.expect('Tudor (14_15) își vede doar poziția lui, nu pe Ioana', pg_temp.positions_count('f4'), '1');
select pg_temp.expect('Maria (fără echipă) își vede doar poziția', pg_temp.positions_count('f6'), '1');
select pg_temp.expect('teammate_positions pentru Ana dă tot ce dă tabelul',
  pg_temp.as_user('f1', $q$select string_agg(display_name, ',' order by display_name) from public.teammate_positions()
                          where user_id::text like '00000000-0000-0000-0000-0000000000f%'$q$),
  'Ana,Mara');

-- ─── 2. avatare ──────────────────────────────────────────────────────────
select pg_temp.expect('bucket-ul avatars e privat',
  (select public::text from storage.buckets where id = 'avatars'), 'false');
select pg_temp.expect('Mara (aceeași grupă) vede poza Anei, nu pe a Mariei (18+)',
  pg_temp.as_user('f3', $q$select string_agg(split_part(name, '/', 1), ',') from storage.objects
                          where bucket_id = 'avatars' and name like '00000000-0000-0000-0000-0000000000f%'$q$),
  '00000000-0000-0000-0000-0000000000f1');
select pg_temp.expect('Tudor (14_15) nu vede pozele din alte grupe',
  pg_temp.as_user('f4', $q$select count(*)::text from storage.objects
                          where bucket_id = 'avatars' and name like '00000000-0000-0000-0000-0000000000f%'$q$),
  '0');
select pg_temp.expect('Maria își vede doar poza ei',
  pg_temp.as_user('f6', $q$select string_agg(split_part(name, '/', 1), ',') from storage.objects
                          where bucket_id = 'avatars' and name like '00000000-0000-0000-0000-0000000000f%'$q$),
  '00000000-0000-0000-0000-0000000000f6');

-- ─── 3. friend_code ──────────────────────────────────────────────────────
select pg_temp.expect('clientul nu poate calcula codul altcuiva',
  left(pg_temp.as_user('f1', $q$select public.friend_code('00000000-0000-0000-0000-0000000000f3')$q$), 4), 'ERR ');
select pg_temp.expect('clientul își ia propriul cod prin my_friend_code',
  pg_temp.as_user('f1', $q$select public.my_friend_code()$q$),
  public.friend_code('00000000-0000-0000-0000-0000000000f1'));
select pg_temp.expect('add_friend cu codul Marei merge în continuare',
  pg_temp.as_user('f1', format($q$select public.add_friend(%L)->>'display_name'$q$,
                               public.friend_code('00000000-0000-0000-0000-0000000000f3'))),
  'Mara');

\echo 'privacy.sql: toate testele au trecut'
rollback;
