-- Teste pentru 1 vs 1 cu prietenii (20261213000200_battle_friends.sql).
-- Rulare (cu Supabase local pornit):
--   docker exec -i supabase_db_queueup psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q < supabase/tests/battle_friends.sql
-- Totul într-o tranzacție care se anulează la final. Fiecare verificare dă eroare dacă pică.
begin;

-- d1 Ana    16_17 nibiru, fără echipă, prietenă cu d2, d3
-- d2 Ghost  16_17 nibiru, ghost, prieten cu Ana
-- d3 Radu   16_17 nibiru, în echipa F, fără poziție pe hartă, prieten cu Ana
-- d4 Străin 16_17 nibiru, ghost, NU e prieten cu Ana
-- d5 Mic    14_15 nibiru, prieten cu d6;  d6 Mica 14_15 nibiru
-- d7 Maria  18+   nibiru, prietenă cu Ana (alt grup: nu se poate)
insert into auth.users (id, aud, role, raw_app_meta_data)
select ('00000000-0000-0000-0000-0000000000' || x)::uuid, 'authenticated', 'authenticated', '{"provider":"anonymous"}'::jsonb
from unnest(array['d1','d2','d3','d4','d5','d6','d7']) x;

insert into public.profiles (id, display_name, age_group, festival_id, artists, is_ghost)
select ('00000000-0000-0000-0000-0000000000' || x)::uuid, n, g::public.age_group, 'nibiru', array['Ian','Inna','Nane'], gh
from (values
  ('d1', 'Ana',    '16_17',   false),
  ('d2', 'Ghost',  '16_17',   true),
  ('d3', 'Radu',   '16_17',   false),
  ('d4', 'Străin', '16_17',   true),
  ('d5', 'Mic',    '14_15',   false),
  ('d6', 'Mica',   '14_15',   false),
  ('d7', 'Maria',  '18_plus', false)
) as t(x, n, g, gh);

insert into public.teams (id, festival_id, queue_id, age_group, name, color) values
  ('20000000-0000-0000-0000-0000000000f1', 'nibiru', 'acces-rapid-nord', '16_17', 'Echipa F', '#222');
insert into public.team_members (user_id, team_id) values
  ('00000000-0000-0000-0000-0000000000d3', '20000000-0000-0000-0000-0000000000f1');

create function pg_temp.u(x text) returns uuid language sql as $$ select ('00000000-0000-0000-0000-0000000000' || x)::uuid $$;

insert into public.friends (user_id, friend_id)
select pg_temp.u(a), pg_temp.u(b) from (values ('d1','d2'),('d1','d3'),('d5','d6'),('d1','d7')) p(a, b)
union all
select pg_temp.u(b), pg_temp.u(a) from (values ('d1','d2'),('d1','d3'),('d5','d6'),('d1','d7')) p(a, b);

create function pg_temp.call(p_user text, p_sql text) returns text
language plpgsql as $$
declare r jsonb; d text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p_user), 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  execute p_sql into r;
  perform set_config('role', 'postgres', true);
  return 'OK';
exception when others then
  get stacked diagnostics d = pg_exception_detail;
  perform set_config('role', 'postgres', true);
  return SQLERRM;
end $$;

create function pg_temp.challenge(p_from text, p_to text) returns text language sql as $$
  select pg_temp.call(p_from, format($q$select public.battle_challenge_player(%L)$q$, pg_temp.u(p_to)))
$$;

create function pg_temp.expect(p_label text, p_got text, p_want text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then
    raise exception 'EȘUAT: % (am primit %, voiam %)', p_label, p_got, p_want;
  end if;
  raise notice 'ok: %', p_label;
end $$;

-- după fiecare provocare reușită ștergem battle-ul, ca următoarea să nu dea „deja într-un battle”
create function pg_temp.clear() returns void language sql as $$ delete from public.battles where player_a = pg_temp.u('d1') $$;

select pg_temp.expect('Ana își provoacă prietenul în ghost mode', pg_temp.challenge('d1', 'd2'), 'OK');
select pg_temp.clear();
select pg_temp.expect('Ana își provoacă prietenul care are echipă și nu e pe hartă', pg_temp.challenge('d1', 'd3'), 'OK');
select pg_temp.clear();
select pg_temp.expect('un necunoscut în ghost mode rămâne de neprovocat', pg_temp.challenge('d1', 'd4'), 'FORBIDDEN');
select pg_temp.expect('prieten din altă grupă de vârstă: tot nu', pg_temp.challenge('d1', 'd7'), 'FORBIDDEN');
select pg_temp.expect('14–15: nici între prieteni nu există 1 vs 1', pg_temp.challenge('d5', 'd6'), 'FORBIDDEN');
select pg_temp.expect('ghost-ul își poate provoca prietena', pg_temp.challenge('d2', 'd1'), 'OK');
select pg_temp.expect('cât timp sunt în battle, Ana nu mai poate fi provocată', pg_temp.challenge('d3', 'd1'), 'BAD_INPUT');
select pg_temp.expect('anonimul nu are acces',
  has_function_privilege('anon', 'public.battle_challenge_player(uuid, integer, integer, text)', 'execute')::text, 'false');

rollback;
