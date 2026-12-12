-- Teste pentru public_leaderboard / public_live_battles (proiector, RT-07).
-- Rulare (cu Supabase local pornit):
--   docker exec -i supabase_db_queueup psql -U postgres -d postgres -q < supabase/tests/public_leaderboard.sql
-- Totul e într-o tranzacție cu rollback.
begin;

insert into auth.users (id, aud, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000b1', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c1', 'authenticated', 'authenticated');
insert into public.profiles (id, display_name, age_group, festival_id, artists) values
  ('00000000-0000-0000-0000-0000000000a1', 'Ana',  '18_plus', 'nibiru', array['Ian','Inna','Nane']),
  ('00000000-0000-0000-0000-0000000000b1', 'Radu', '18_plus', 'nibiru', array['Ian','Inna','Nane']),
  ('00000000-0000-0000-0000-0000000000c1', 'Mara', '16_17',   'nibiru', array['Ian','Inna','Nane']);
insert into public.teams (id, festival_id, queue_id, age_group, name, color, score) values
  ('10000000-0000-0000-0000-00000000000a', 'nibiru', 'q', '18_plus', 'T Alfa',  '#111111', 900),
  ('10000000-0000-0000-0000-00000000000b', 'nibiru', 'q', '18_plus', 'T Beta',  '#222222', 1500),
  ('10000000-0000-0000-0000-00000000000c', 'nibiru', 'q', '16_17',   'T Gamma', '#333333', 5000),
  ('10000000-0000-0000-0000-00000000000e', 'nibiru', 'q', '18_plus', 'T Goală', '#444444', 9999);
insert into public.team_members (user_id, team_id) values
  ('00000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-00000000000a'),
  ('00000000-0000-0000-0000-0000000000b1', '10000000-0000-0000-0000-00000000000b'),
  ('00000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-00000000000c');
insert into public.battles (mode, festival_id, age_group, team_a, team_b, status, q_ends_at, score_a, score_b, current_q)
values ('team', 'nibiru', '18_plus', '10000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000b',
        'active', now() + interval '10 seconds', 375, 200, 1);

-- ca proiectorul: fără login (anon), fără claims
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

\echo '--- anon vede doar echipele grupei cerute, cu membri, după scor; doar 4 coloane'
-- (seed-ul are și echipele boților, cu scor 0: ne uităm doar la echipele de test, „T …”)
select string_agg(name || '=' || score, ', ' order by score desc) = 'T Beta=1500, T Alfa=900' as doar_18_plus_cu_membri
from public.public_leaderboard('nibiru', '18_plus') where name like 'T %';
select (select name from public.public_leaderboard('nibiru', '18_plus') limit 1) = 'T Beta' as primul_dupa_scor;
select count(*) = 1 as grupa_16_17 from public.public_leaderboard('nibiru', '16_17') where name like 'T %';
select count(*) = 0 as grupa_necunoscuta from public.public_leaderboard('nibiru', 'altceva');
select count(*) = 0 as alt_festival from public.public_leaderboard('beach-please', '18_plus');

\echo '--- battle-ul activ, cu scorurile lui; nimic pentru altă grupă'
select a_name = 'T Alfa' and a_score = 375 and b_name = 'T Beta' and b_score = 200 as battle_live
from public.public_live_battles('nibiru', '18_plus');
select count(*) = 0 as nimic_16_17 from public.public_live_battles('nibiru', '16_17');

\echo '--- RLS rămâne la fel: anon nu citește direct teams / battles (eroare de drepturi sau 0 rânduri)'
create function pg_temp.try_count(p_sql text) returns text language plpgsql as $$
declare n bigint;
begin
  execute p_sql into n;
  return n::text;
exception when others then
  return 'refuzat';
end $$;
select pg_temp.try_count('select count(*) from public.teams')   in ('0', 'refuzat') as teams_invizibil,
       pg_temp.try_count('select count(*) from public.battles') in ('0', 'refuzat') as battles_invizibil;

reset role;
rollback;
