-- Teste pentru poza de profil și numele jucătorilor solo (20261212200500_avatars.sql).
-- Rulare (cu Supabase local pornit):
--   docker exec -i supabase_db_queueup psql -U postgres -d postgres -q < supabase/tests/avatars.sql
-- Totul într-o tranzacție care se anulează la final.
begin;

-- d1 Ana (16_17, fără echipă, la o coadă), d2 Radu (16_17, cel care se uită pe hartă), d3 Maria (18+)
insert into auth.users (id, aud, role, raw_app_meta_data)
select ('00000000-0000-0000-0000-0000000000' || x)::uuid, 'authenticated', 'authenticated', '{"provider":"anonymous"}'
from unnest(array['d1','d2','d3']) x;
insert into public.profiles (id, display_name, age_group, festival_id, artists)
values ('00000000-0000-0000-0000-0000000000d1', 'Ana Stelară', '16_17', 'nibiru', array['Ian','Inna','Nane']),
       ('00000000-0000-0000-0000-0000000000d2', 'Radu', '16_17', 'nibiru', array['Ian','Inna','Nane']),
       ('00000000-0000-0000-0000-0000000000d3', 'Maria', '18_plus', 'nibiru', array['Ian','Inna','Nane']);
insert into public.positions (user_id, queue_id, x, y) values
  ('00000000-0000-0000-0000-0000000000d1', 'acces-rapid-nord', 95, 310),
  ('00000000-0000-0000-0000-0000000000d3', 'acces-rapid-nord', 96, 311);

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

create temp table p as select
  '00000000-0000-0000-0000-0000000000d1/11111111-1111-1111-1111-111111111111.jpg'::text as ana,
  '00000000-0000-0000-0000-0000000000d1/22222222-2222-2222-2222-222222222222.jpg'::text as ana2,
  '00000000-0000-0000-0000-0000000000d2/33333333-3333-3333-3333-333333333333.jpg'::text as radu;

\echo '=== storage: fiecare scrie doar în folderul lui ==='
select pg_temp.call('d1', format($$insert into storage.objects (bucket_id, name, owner_id) values ('avatars', %L, auth.uid()::text) returning to_jsonb(name)$$, (select ana from p))) like 'OK %' as ana_in_folderul_ei;
select pg_temp.call('d1', format($$insert into storage.objects (bucket_id, name, owner_id) values ('avatars', %L, auth.uid()::text) returning to_jsonb(name)$$, (select radu from p))) as ana_in_folderul_lui_radu;
select pg_temp.call('d2', $$select to_jsonb(count(*)) from storage.objects where bucket_id = 'avatars'$$) as radu_vede_pozele_din_grupa;  -- bucket privat: Radu (16_17) vede poza Anei (16_17)
select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'avatars';

\echo '=== set_avatar ==='
select pg_temp.call('d1', format($$select to_jsonb(public.set_avatar(%L))$$, (select radu from p))) as poza_lui_radu;
select pg_temp.call('d1', $$select to_jsonb(public.set_avatar('https://evil.example/x.jpg'))$$) as link_oarecare;
select pg_temp.call('d1', format($$select to_jsonb(public.set_avatar(%L))$$, (select ana2 from p))) as neincarcata;
select pg_temp.call('d1', format($$select to_jsonb(public.set_avatar(%L))$$, (select ana from p))) as ana_isi_pune_poza;
select avatar_path = (select ana from p) as salvata from public.profiles where id = '00000000-0000-0000-0000-0000000000d1';
\echo '--- schimbarea pozei întoarce calea veche, ca s-o șteargă clientul'
insert into storage.objects (bucket_id, name) select 'avatars', ana2 from p;
select pg_temp.call('d1', format($$select to_jsonb(public.set_avatar(%L))$$, (select ana2 from p))) = 'OK "' || (select ana from p) || '"' as intoarce_vechea;

\echo '--- direct din client nu se poate scrie avatar_path (nici la tine, nici la altul)'
select pg_temp.call('d1', $$update public.profiles set avatar_path = '00000000-0000-0000-0000-0000000000d1/44444444-4444-4444-4444-444444444444.jpg' where id = auth.uid() returning to_jsonb(id)$$) as update_direct;

\echo '=== hartă: Radu o vede pe Ana cu numele și poza ei; Maria (18+) nu apare ==='
select pg_temp.call('d2', $$select jsonb_agg(jsonb_build_object('name', name, 'poza', avatar_path)) from public.player_markers('nibiru') where user_id::text like '00000000-0000-0000-0000-0000000000d%'$$) as radu_vede;

\echo '=== clear_avatar ==='
select pg_temp.call('d1', $$select to_jsonb(public.clear_avatar())$$) = 'OK "' || (select ana2 from p) || '"' as intoarce_calea;
select avatar_path is null as stearsa from public.profiles where id = '00000000-0000-0000-0000-0000000000d1';
select pg_temp.call('d2', $$select jsonb_agg(avatar_path) from public.player_markers('nibiru') where user_id = '00000000-0000-0000-0000-0000000000d1'$$) as pe_harta_fara_poza;

\echo '--- anonim: fără drept'
select has_function_privilege('anon', 'public.set_avatar(text)', 'execute') as anon_set,
       has_function_privilege('anon', 'public.clear_avatar()', 'execute') as anon_clear;

rollback;
