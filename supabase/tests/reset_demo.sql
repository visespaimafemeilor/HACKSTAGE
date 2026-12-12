-- Test pentru reset_demo() (BE-07). Presupune seed-ul încărcat (supabase db reset îl încarcă).
-- Rulare (cu Supabase local pornit):
--   docker exec -i supabase_db_queueup psql -U postgres -d postgres -q < supabase/tests/reset_demo.sql
-- Totul e într-o tranzacție cu rollback.
begin;

\echo '--- prin API (PostgREST) e activ pg_safeupdate: niciun DELETE fără WHERE în reset_demo()'
select prosrc !~* 'delete\s+from\s+[a-z_.]+\s*;' as fara_delete_fara_where
from pg_proc where oid = 'public.reset_demo()'::regprocedure;

\echo '--- starea din seed'
select (select count(*) from public.profiles) as boti, (select count(*) from public.teams) as echipe,
       (select count(*) from public.positions) as pe_harta;

-- un om real: profil, bilet, poziție, echipă nouă cu un bot liber, battle, raportare
insert into auth.users (id, aud, role) values ('00000000-0000-0000-0000-0000000000a1', 'authenticated', 'authenticated');
insert into public.profiles (id, display_name, age_group, festival_id, artists)
values ('00000000-0000-0000-0000-0000000000a1', 'Ana', '18_plus', 'nibiru', array['Ian','Inna','Nane']);
insert into public.tickets (tid, festival_id, profile_id) values ('NB-TEST', 'nibiru', '00000000-0000-0000-0000-0000000000a1');
insert into public.positions (user_id, queue_id, x, y)
values ('00000000-0000-0000-0000-0000000000a1', 'burger-factory', 700, 548);
insert into public.teams (id, festival_id, queue_id, age_group, name, color, score)
values ('10000000-0000-0000-0000-00000000000a', 'nibiru', 'burger-factory', '18_plus', 'Echipă reală', '#111111', 700);
insert into public.team_members (user_id, team_id) values
  ('00000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-00000000000a'),
  ((select p.id from public.profiles p where p.age_group = '18_plus' and public.is_bot(p.id)
      and not exists (select 1 from public.team_members x where x.user_id = p.id) limit 1),
   '10000000-0000-0000-0000-00000000000a');
-- un bot din seed mutat din echipa lui (ca după un leave_team + match)
delete from public.team_members where user_id = (select user_id from public.demo_seed_members order by user_id limit 1);
update public.teams set score = 1234 where id = (select team_id from public.demo_seed_members order by team_id limit 1);
insert into public.battles (mode, festival_id, age_group, team_a, team_b)
values ('team', 'nibiru', '18_plus', '10000000-0000-0000-0000-00000000000a',
        (select team_id from public.demo_seed_members s join public.teams t on t.id = s.team_id where t.age_group = '18_plus' limit 1));
insert into public.reports (reporter, reported_user, team_id, reason)
values ('00000000-0000-0000-0000-0000000000a1', (select user_id from public.demo_seed_members limit 1), null, 'test');

\echo '--- clientul nu poate apela reset_demo'
select has_function_privilege('authenticated', 'public.reset_demo()', 'execute') = false as authenticated_fara_drept,
       has_function_privilege('anon', 'public.reset_demo()', 'execute') = false as anon_fara_drept,
       has_function_privilege('service_role', 'public.reset_demo()', 'execute') as service_role_are_drept;

\echo '--- reset'
select public.reset_demo() as rezultat;

select
  not exists (select 1 from auth.users where id = '00000000-0000-0000-0000-0000000000a1')       as om_real_sters,
  not exists (select 1 from public.tickets where tid = 'NB-TEST')                                as bilet_eliberat,
  not exists (select 1 from public.teams where id = '10000000-0000-0000-0000-00000000000a')      as echipa_reala_stearsa,
  (select count(*) from public.battles) = 0                                                      as fara_battles,
  (select count(*) from public.reports) = 0                                                      as fara_raportari,
  (select count(*) from public.teams where score <> 0) = 0                                       as scoruri_zero,
  not exists (select 1 from public.demo_seed_members s
              where not exists (select 1 from public.team_members tm where tm.user_id = s.user_id and tm.team_id = s.team_id))
                                                                                                 as echipe_ca_in_seed,
  (select count(*) from public.team_members) = (select count(*) from public.demo_seed_members)   as fara_membri_in_plus,
  (select count(*) from public.positions) >= 40                                                  as peste_40_pe_harta,
  (select count(*) from public.teams) >= 5                                                       as peste_5_echipe;

rollback;
