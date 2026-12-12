-- Teste pentru prieteni și echipele de prieteni (20261212210300_friends.sql).
-- Rulare (cu Supabase local pornit):
--   docker exec -i supabase_db_queueup psql -U postgres -d postgres -q < supabase/tests/friends.sql
-- Totul e într-o tranzacție cu rollback.
begin;

-- Ana, Radu, Mara, Dan, Ioana, Vlad, Tudor: 18+, Nibiru. Kira: 16_17, Nibiru. Bea: 18+, Beach.
insert into auth.users (id, aud, role)
select ('00000000-0000-0000-0000-0000000000' || x)::uuid, 'authenticated', 'authenticated'
from unnest(array['a1','b1','c1','d1','e1','f1','01','02','03']) x;
insert into public.profiles (id, display_name, age_group, festival_id, artists) values
  ('00000000-0000-0000-0000-0000000000a1', 'Ana',   '18_plus', 'nibiru',       array['Ian','Inna','Nane']),
  ('00000000-0000-0000-0000-0000000000b1', 'Radu',  '18_plus', 'nibiru',       array['Ian','Inna','Nane']),
  ('00000000-0000-0000-0000-0000000000c1', 'Mara',  '18_plus', 'nibiru',       array['Ian','Inna','Nane']),
  ('00000000-0000-0000-0000-0000000000d1', 'Dan',   '18_plus', 'nibiru',       array['Ian','Inna','Nane']),
  ('00000000-0000-0000-0000-0000000000e1', 'Ioana', '18_plus', 'nibiru',       array['Ian','Inna','Nane']),
  ('00000000-0000-0000-0000-0000000000f1', 'Vlad',  '18_plus', 'nibiru',       array['Ian','Inna','Nane']),
  ('00000000-0000-0000-0000-000000000001', 'Tudor', '18_plus', 'nibiru',       array['Ian','Inna','Nane']),
  ('00000000-0000-0000-0000-000000000002', 'Kira',  '16_17',   'nibiru',       array['Ian','Inna','Nane']),
  ('00000000-0000-0000-0000-000000000003', 'Bea',   '18_plus', 'beach-please', array['Ian','Inna','Nane']);

create function pg_temp.as_user(p_user text, p_sql text) returns text
language plpgsql as $$
declare r jsonb; d text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  execute p_sql into r;
  perform set_config('role', 'postgres', true);
  return 'OK ' || coalesce(r::text, '');
exception when others then
  get stacked diagnostics d = pg_exception_detail;
  perform set_config('role', 'postgres', true);
  return SQLERRM || ' (' || coalesce(d, '') || ')';
end $$;

create function pg_temp.code(p text) returns text language sql as $$ select public.friend_code(('00000000-0000-0000-0000-0000000000' || p)::uuid) $$;

\set A '''00000000-0000-0000-0000-0000000000a1'''
\set B '''00000000-0000-0000-0000-0000000000b1'''
\set K '''00000000-0000-0000-0000-000000000002'''

\echo '--- coduri: același cod ca friend_code(); alt festival / altă grupă -> FORBIDDEN'
select pg_temp.as_user(:A, 'select to_jsonb(public.my_friend_code())') = 'OK "' || pg_temp.code('a1') || '"' as cod_propriu;
select pg_temp.as_user(:A, format('select public.add_friend(%L)', pg_temp.code('02'))) like 'FORBIDDEN%' as minor_forbidden,
       pg_temp.as_user(:A, format('select public.add_friend(%L)', pg_temp.code('03'))) like 'FORBIDDEN%' as beach_forbidden,
       pg_temp.as_user(:A, format('select public.add_friend(%L)', pg_temp.code('a1'))) like 'BAD_INPUT%' as propriul_cod,
       pg_temp.as_user(:A, $$select public.add_friend('xx')$$) like 'BAD_INPUT%' as cod_invalid;

\echo '--- Ana le trimite cereri celor 6 din grupa ei (cod scris cu litere mici, fără cratimă)'
select pg_temp.as_user(:A, format('select public.add_friend(%L)', lower(replace(pg_temp.code(x), '-', '')))) like 'OK %"status": "sent"%' as cerere_trimisa
from unnest(array['b1','c1','d1','e1','f1','01']) x;
select jsonb_array_length(substr(pg_temp.as_user(:A, 'select public.get_friends()'), 4)::jsonb) = 0 as inca_nu_sunt_prieteni,
       pg_temp.as_user(:B, 'select public.get_friend_requests()') like '%"display_name": "Ana"%' as radu_vede_cererea,
       pg_temp.as_user(:A, format('select public.add_friend(%L)', pg_temp.code('b1'))) like 'OK %"status": "sent"%' as a_doua_oara_tot_sent;

\echo '--- toți acceptă; prietenia e reciprocă'
select pg_temp.as_user('00000000-0000-0000-0000-0000000000' || x, format('select to_jsonb(public.respond_friend_request(%L, true))', :A)) = 'OK "friends"' as accepta
from unnest(array['b1','c1','d1','e1','f1','01']) x;
select jsonb_array_length(substr(pg_temp.as_user(:A, 'select public.get_friends()'), 4)::jsonb) = 6 as ana_are_6,
       jsonb_array_length(substr(pg_temp.as_user(:B, 'select public.get_friends()'), 4)::jsonb) = 1 as reciproc,
       pg_temp.as_user(:B, 'select public.get_friend_requests()') = 'OK []' as cererea_a_disparut;

\echo '--- echipă de prieteni: invitații, max 6 cu tot cu invitațiile'
select pg_temp.as_user(:A, $$select public.create_team('  Gașca   lui Ana ')$$) like 'OK %"origin": "friends"%' as creata;
select pg_temp.as_user(:A, $$select public.create_team('Alta')$$) like 'ALREADY_IN_TEAM%' as a_doua_echipa;
select pg_temp.as_user(:A, format('select public.invite_to_team(%L)', ('00000000-0000-0000-0000-0000000000' || x)::uuid)) like 'OK %' as invitat
from unnest(array['b1','c1','d1','e1','f1']) x;
select pg_temp.as_user(:A, $$select public.invite_to_team('00000000-0000-0000-0000-000000000001')$$) like 'TEAM_FULL%' as al_saptelea_team_full,
       pg_temp.as_user(:A, $$select public.invite_to_team('00000000-0000-0000-0000-0000000000b1')$$) like 'BAD_INPUT%' as invitat_de_doua_ori,
       pg_temp.as_user(:A, $$select public.invite_to_team('00000000-0000-0000-0000-000000000002')$$) like 'FORBIDDEN%' as minor_neprieten;

\echo '--- Radu vede invitația și o acceptă; Mara refuză; invitații pending în team_json'
select pg_temp.as_user(:B, 'select public.get_invites()') like '%"from_name": "Ana"%' as radu_vede_invitatia;
select pg_temp.as_user(:B, $$select public.respond_invite((select id from public.teams where name = 'Gașca lui Ana'), true)$$) like 'OK %Radu%' as radu_intra;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1', $$select public.respond_invite((select id from public.teams where name = 'Gașca lui Ana'), false)$$) = 'OK ' as mara_refuza;
select (select count(*) from public.team_members tm join public.teams t on t.id = tm.team_id where t.name = 'Gașca lui Ana') = 2 as doi_membri,
       (select count(*) from public.team_invites i join public.teams t on t.id = i.team_id where t.name = 'Gașca lui Ana') = 3 as trei_invitatii;
select pg_temp.as_user(:A, 'select public.get_my_team()') like '%"pending_invites": [{%' as pending_in_team_json;

\echo '--- matching-ul nu bagă străini într-o echipă de prieteni'
update public.teams set queue_id = 'q-test' where name = 'Gașca lui Ana';
insert into public.queues (id, festival_id, name, type, polygon, anchor, capacity, service_rate_per_min)
values ('q-test', 'nibiru', 'Coadă test', 'food', '[[0,0],[10,0],[10,10]]'::jsonb, '[5,5]'::jsonb, 10, 1)
on conflict (id) do nothing;
insert into public.positions (user_id, queue_id, x, y) values ('00000000-0000-0000-0000-000000000001', 'q-test', 5, 5);
select pg_temp.as_user('00000000-0000-0000-0000-000000000001', $$select public.match_queue('Numele lui Tudor')$$) = 'OK ' as tudor_nu_intra_la_prieteni;

\echo '--- cerere după cod: refuz în tăcere, cereri reciproce = prieteni'
-- Kira (16_17) și două fete noi din aceeași grupă: Lia și Sara
insert into auth.users (id, aud, role)
select ('00000000-0000-0000-0000-0000000000' || x)::uuid, 'authenticated', 'authenticated' from unnest(array['04','05']) x;
insert into public.profiles (id, display_name, age_group, festival_id, artists) values
  ('00000000-0000-0000-0000-000000000004', 'Lia',  '16_17', 'nibiru', array['Ian','Inna','Nane']),
  ('00000000-0000-0000-0000-000000000005', 'Sara', '16_17', 'nibiru', array['Ian','Inna','Nane']);
-- Kira -> Lia; Lia refuză
select pg_temp.as_user(:K, format('select public.add_friend(%L)', pg_temp.code('04'))) = 'OK {"status": "sent", "display_name": "Lia"}' as kira_trimite;
select pg_temp.as_user('00000000-0000-0000-0000-000000000004', format('select to_jsonb(public.respond_friend_request(%L, false))', :K)) = 'OK "none"' as lia_refuza;
select pg_temp.as_user('00000000-0000-0000-0000-000000000004', 'select public.get_friend_requests()') = 'OK []' as lia_nu_mai_vede_cererea,
       pg_temp.as_user(:K, format('select public.add_friend(%L)', pg_temp.code('04'))) like 'OK %"status": "sent"%' as kira_nu_afla_de_refuz,
       pg_temp.as_user('00000000-0000-0000-0000-000000000004', 'select public.get_friend_requests()') = 'OK []' as insistenta_nu_reapare,
       jsonb_array_length(substr(pg_temp.as_user(:K, 'select public.get_friends()'), 4)::jsonb) = 0 as kira_fara_prieteni;
-- Lia se răzgândește și îi trimite ea cerere Kirei -> prietene direct
select pg_temp.as_user('00000000-0000-0000-0000-000000000004', format('select public.add_friend(%L)', pg_temp.code('02'))) like 'OK %"status": "friends"%' as lia_se_razgandeste;
-- Sara -> Kira, apoi Kira -> Sara (fără să accepte): prietene direct
select pg_temp.as_user('00000000-0000-0000-0000-000000000005', format('select public.add_friend(%L)', pg_temp.code('02'))) like 'OK %"status": "sent"%' as sara_trimite,
       pg_temp.as_user(:K, format('select public.add_friend(%L)', pg_temp.code('05'))) like 'OK %"status": "friends"%' as reciproc_prietene;
select jsonb_array_length(substr(pg_temp.as_user(:K, 'select public.get_friends()'), 4)::jsonb) = 2 as kira_are_2,
       pg_temp.as_user(:K, 'select public.get_friend_requests()') = 'OK []' as kira_fara_cereri;
-- invitație în echipă doar către prieteni, nu către cineva cu cererea în așteptare
select pg_temp.as_user(:A, format('select public.add_friend(%L)', pg_temp.code('01'))) like 'OK %"status": "friends"%' as deja_prieteni;

\echo '--- clientul nu atinge tabelele direct'
select has_table_privilege('authenticated', 'public.friends', 'select') = false as friends_fara_select,
       has_table_privilege('authenticated', 'public.team_invites', 'insert') = false as invites_fara_insert,
       has_table_privilege('authenticated', 'public.team_match_proposals', 'select') = false as proposals_fara_select,
       has_table_privilege('authenticated', 'public.team_match_proposal_members', 'insert') = false as proposal_members_fara_insert;

rollback;
