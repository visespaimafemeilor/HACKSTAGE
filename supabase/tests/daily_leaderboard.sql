-- Teste pentru clasamentul zilei (20261212230000_daily_leaderboard.sql).
-- Rulare (cu Supabase local pornit):
--   docker exec -i supabase_db_queueup psql -U postgres -d postgres -q < supabase/tests/daily_leaderboard.sql
-- Totul într-o tranzacție anulată la final. Fiecare verificare scrie „ok” sau „EȘUAT”.
begin;

-- Ziua testată: 2027-08-13, la ora României (vara, UTC+3): de la 2027-08-12 21:00Z la 2027-08-13 21:00Z.
--   e1 Ana    16_17 nibiru       (cea care întreabă)
--   e2 Radu   18+   nibiru       aceleași puncte și corecte ca Ana, dar a terminat mai devreme
--   e3 Tudor  14_15 nibiru       cel mai mare scor (grupele se amestecă)
--   e4 Bot    16_17 nibiru, bot  scor uriaș, dar nu apare
--   e5 Ioana  16_17 beach-please alt festival
--   e6 Dan    14_15 nibiru       a jucat, dar 0 puncte: apare, ultimul
--   e7 Mara   18+   nibiru       un răspuns la 23:30 pe 12 (nu contează) și unul la 00:30 pe 13 (contează)
--   e8 Lia    16_17 beach-please adversara Ioanei
--   e9 Fără profil
insert into auth.users (id, aud, role, raw_app_meta_data)
select ('00000000-0000-0000-0000-0000000000' || x)::uuid, 'authenticated', 'authenticated',
       case when x = 'e4' then '{"provider":"anonymous","bot":true}' else '{"provider":"anonymous"}' end::jsonb
from unnest(array['e1','e2','e3','e4','e5','e6','e7','e8','e9']) x;

insert into public.profiles (id, display_name, age_group, festival_id, artists)
select ('00000000-0000-0000-0000-0000000000' || x)::uuid, n, g::public.age_group, f, array['Ian','Inna','Nane']
from (values
  ('e1', 'Ana',   '16_17',   'nibiru'),
  ('e2', 'Radu',  '18_plus', 'nibiru'),
  ('e3', 'Tudor', '14_15',   'nibiru'),
  ('e4', 'Bot',   '16_17',   'nibiru'),
  ('e5', 'Ioana', '16_17',   'beach-please'),
  ('e6', 'Dan',   '14_15',   'nibiru'),
  ('e7', 'Mara',  '18_plus', 'nibiru'),
  ('e8', 'Lia',   '16_17',   'beach-please')
) v(x, n, g, f);

create function pg_temp.u(x text) returns uuid language sql as $$ select ('00000000-0000-0000-0000-0000000000' || x)::uuid $$;

-- battle 1 vs 1 terminat între doi oameni (constrângerea battles_sides cere jucătorii)
create function pg_temp.battle(p_fest text, p_group text, a text, b text) returns uuid
language sql as $$
  insert into public.battles (festival_id, age_group, mode, player_a, player_b, status, current_q)
  values (p_fest, p_group::public.age_group, 'solo', pg_temp.u(a), pg_temp.u(b), 'finished', 5)
  returning id
$$;

create function pg_temp.answer(p_battle uuid, p_idx int, p_user text, p_points int, p_at timestamptz) returns void
language sql as $$
  insert into public.battle_answers (battle_id, idx, user_id, team_id, choice, points, answered_at)
  values (p_battle, p_idx, pg_temp.u(p_user), null, 0, p_points, p_at)
$$;

-- clasamentul, rulat ca utilizatorul dat
create function pg_temp.lb(p_user text, p_day date default '2027-08-13') returns jsonb
language plpgsql as $$
declare r jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p_user), 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  select coalesce(jsonb_agg(to_jsonb(d) order by d.rank), '[]') into r from public.daily_leaderboard(p_day) d;
  perform set_config('role', 'postgres', true);
  return r;
end $$;

create function pg_temp.check(p_name text, p_ok boolean, p_got text default null) returns void
language plpgsql as $$
begin
  if coalesce(p_ok, false) then raise notice '  ok   %', p_name;
  else raise notice 'EȘUAT %  (am primit: %)', p_name, coalesce(p_got, 'null');
  end if;
end $$;

do $$
declare b1 uuid; b2 uuid; b3 uuid; b4 uuid;
begin
  b1 := pg_temp.battle('nibiru', '16_17', 'e1', 'e2');
  perform pg_temp.answer(b1, 0, 'e1', 900, '2027-08-13 10:00Z');
  perform pg_temp.answer(b1, 1, 'e1', 0,   '2027-08-13 10:01Z');
  perform pg_temp.answer(b1, 2, 'e1', 700, '2027-08-13 10:02Z');
  perform pg_temp.answer(b1, 0, 'e2', 800, '2027-08-13 10:00Z');
  perform pg_temp.answer(b1, 1, 'e2', 800, '2027-08-13 10:01Z');

  b2 := pg_temp.battle('nibiru', '14_15', 'e3', 'e6');
  perform pg_temp.answer(b2, 0, 'e3', 1000, '2027-08-13 12:00Z');
  perform pg_temp.answer(b2, 1, 'e3', 1000, '2027-08-13 12:01Z');
  perform pg_temp.answer(b2, 2, 'e3', 1000, '2027-08-13 12:02Z');
  perform pg_temp.answer(b2, 0, 'e6', 0,    '2027-08-13 12:00Z');

  b3 := pg_temp.battle('nibiru', '18_plus', 'e7', 'e4');
  perform pg_temp.answer(b3, 0, 'e7', 900, '2027-08-12 20:30Z');  -- 23:30 pe 12, la București
  perform pg_temp.answer(b3, 1, 'e7', 500, '2027-08-12 21:30Z');  -- 00:30 pe 13
  perform pg_temp.answer(b3, 0, 'e4', 5000, '2027-08-13 09:00Z');

  b4 := pg_temp.battle('beach-please', '16_17', 'e5', 'e8');
  perform pg_temp.answer(b4, 0, 'e5', 1000, '2027-08-13 11:00Z');
  perform pg_temp.answer(b4, 0, 'e8', 600,  '2027-08-13 11:00Z');
end $$;

\echo '=== clasamentul zilei, văzut de Ana (nibiru) ==='
select pg_temp.check('ordinea: Tudor, Radu, Ana, Mara, Dan',
  (select string_agg(e ->> 'name', ',' order by (e ->> 'rank')::int) from jsonb_array_elements(pg_temp.lb('e1')) e) = 'Tudor,Radu,Ana,Mara,Dan',
  (select string_agg(e ->> 'name', ',' order by (e ->> 'rank')::int) from jsonb_array_elements(pg_temp.lb('e1')) e));
select pg_temp.check('locurile sunt 1..5, unice',
  (select array_agg((e ->> 'rank')::int order by (e ->> 'rank')::int) from jsonb_array_elements(pg_temp.lb('e1')) e) = array[1,2,3,4,5]);
select pg_temp.check('punctele: Tudor 3000, Radu 1600, Ana 1600, Mara 500, Dan 0',
  (select array_agg((e ->> 'points')::int order by (e ->> 'rank')::int) from jsonb_array_elements(pg_temp.lb('e1')) e) = array[3000,1600,1600,500,0]);
select pg_temp.check('egalitate Radu–Ana (1600, 2 corecte): Radu e înainte, a terminat mai devreme',
  (select e ->> 'name' from jsonb_array_elements(pg_temp.lb('e1')) e where (e ->> 'rank')::int = 2) = 'Radu');
select pg_temp.check('Ana: 2 corecte, 1 battle, is_me',
  (select (e ->> 'correct')::int = 2 and (e ->> 'battles')::int = 1 and (e ->> 'is_me')::boolean
   from jsonb_array_elements(pg_temp.lb('e1')) e where e ->> 'name' = 'Ana'));
select pg_temp.check('doar Ana are is_me',
  (select count(*) from jsonb_array_elements(pg_temp.lb('e1')) e where (e ->> 'is_me')::boolean) = 1);
select pg_temp.check('botul nu apare',
  not exists (select 1 from jsonb_array_elements(pg_temp.lb('e1')) e where e ->> 'name' = 'Bot'));
select pg_temp.check('Beach, Please! nu apare la Nibiru',
  not exists (select 1 from jsonb_array_elements(pg_temp.lb('e1')) e where e ->> 'name' in ('Ioana', 'Lia')));
select pg_temp.check('Mara: doar răspunsul de la 00:30 pe 13 (500), nu cel de la 23:30 pe 12',
  (select (e ->> 'points')::int from jsonb_array_elements(pg_temp.lb('e1')) e where e ->> 'name' = 'Mara') = 500);
select pg_temp.check('fără poză, grupă sau poziție în rânduri',
  (select bool_and(not (e ? 'avatar_path') and not (e ? 'age_group') and not (e ? 'x')) from jsonb_array_elements(pg_temp.lb('e1')) e));

\echo '=== alte zile, alte festivaluri, fără cont ==='
select pg_temp.check('ziua de 12: doar Mara, cu 900',
  (select string_agg((e ->> 'name') || ':' || (e ->> 'points'), ',') from jsonb_array_elements(pg_temp.lb('e1', '2027-08-12')) e) = 'Mara:900',
  (select string_agg((e ->> 'name') || ':' || (e ->> 'points'), ',') from jsonb_array_elements(pg_temp.lb('e1', '2027-08-12')) e));
select pg_temp.check('o zi fără jocuri: listă goală', jsonb_array_length(pg_temp.lb('e1', '2027-08-20')) = 0);
select pg_temp.check('Tudor (14–15) vede același clasament ca Ana', pg_temp.lb('e3') - 0 is not null
  and (select string_agg(e ->> 'name', ',' order by (e ->> 'rank')::int) from jsonb_array_elements(pg_temp.lb('e3')) e) = 'Tudor,Radu,Ana,Mara,Dan');
select pg_temp.check('Ioana (Beach) vede doar Beach: Ioana, Lia',
  (select string_agg(e ->> 'name', ',' order by (e ->> 'rank')::int) from jsonb_array_elements(pg_temp.lb('e5')) e) = 'Ioana,Lia');
select pg_temp.check('fără profil: listă goală', jsonb_array_length(pg_temp.lb('e9')) = 0);
select pg_temp.check('anon nu are acces', not has_function_privilege('anon', 'public.daily_leaderboard(date)', 'execute'));
select pg_temp.check('authenticated are acces', has_function_privilege('authenticated', 'public.daily_leaderboard(date)', 'execute'));

\echo '=== primii 50 și rândul tău ==='
-- 55 de jucători noi, toți cu mai multe puncte decât Ana: ea ajunge pe locul 58
insert into auth.users (id, aud, role)
select ('00000000-0000-0000-0000-00000000f' || lpad(g::text, 3, '0'))::uuid, 'authenticated', 'authenticated' from generate_series(1, 55) g;
insert into public.profiles (id, display_name, age_group, festival_id, artists)
select ('00000000-0000-0000-0000-00000000f' || lpad(g::text, 3, '0'))::uuid, 'Jucător ' || g, '18_plus', 'nibiru', array['Ian','Inna','Nane']
from generate_series(1, 55) g;
do $$
declare b uuid;
begin
  b := pg_temp.battle('nibiru', '18_plus', 'e2', 'e7');
  insert into public.battle_answers (battle_id, idx, user_id, team_id, choice, points, answered_at)
  select b, 0, ('00000000-0000-0000-0000-00000000f' || lpad(g::text, 3, '0'))::uuid, null, 0, 2000 + g, '2027-08-13 15:00Z'
  from generate_series(1, 55) g;
end $$;
select pg_temp.check('Ana vede 51 de rânduri: primii 50 și pe ea', jsonb_array_length(pg_temp.lb('e1')) = 51,
  jsonb_array_length(pg_temp.lb('e1'))::text);
select pg_temp.check('ultimul rând e Ana, pe locul 58',
  (select (e ->> 'name') || ':' || (e ->> 'rank') from jsonb_array_elements(pg_temp.lb('e1')) e order by (e ->> 'rank')::int desc limit 1) = 'Ana:58');
select pg_temp.check('Radu (locul 57) nu apare la Ana',
  not exists (select 1 from jsonb_array_elements(pg_temp.lb('e1')) e where e ->> 'name' = 'Radu'));
select pg_temp.check('primii doi: Tudor (3000), apoi Jucător 55 (2055)',
  (select string_agg(e ->> 'name', ',' order by (e ->> 'rank')::int) from jsonb_array_elements(pg_temp.lb('e1')) e where (e ->> 'rank')::int <= 2) = 'Tudor,Jucător 55');

rollback;
