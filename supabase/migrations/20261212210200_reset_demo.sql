-- reset-demo (BE-07): readuce baza la starea din seed, între două demo-uri, cu un singur apel.
--
-- reset_demo() șterge tot ce au creat oamenii reali și lasă doar lumea din seed:
--   - toți utilizatorii care nu sunt boți (auth.users fără app_metadata.bot): în cascadă profilurile,
--     biletele revendicate, pozițiile, apartenența la echipe, raportările lor;
--   - toate battle-urile (cu rundele și răspunsurile) și toate raportările;
--   - echipele care nu sunt din seed (formate de match_user cu boți liberi, echipele de prieteni);
--   - readuce echipele boților exact ca în seed (demo_seed_members) și pune scorurile pe 0.
-- Cozile, întrebările, boții și pozițiile lor nu se schimbă în timpul demo-ului, deci rămân.
-- Pozele de profil sunt fișiere în Storage: le șterge scripts/reset-demo.ts prin API-ul de Storage
-- (Supabase nu permite ștergerea directă din storage.objects).
--
-- Rulare: npm run reset-demo (cere confirmare dacă ținta nu e localhost). Doar service_role.
--
-- demo_seed_members: snapshot-ul echipelor de boți, scris de supabase/seeds/map.sql
-- (scripts/gen-map-seed.ts). Invizibil pentru client.

create table if not exists public.demo_seed_members (
  user_id  uuid primary key references public.profiles (id) on update cascade on delete cascade,
  team_id  uuid not null references public.teams (id) on delete cascade
);
alter table public.demo_seed_members enable row level security;
revoke all on public.demo_seed_members from anon, authenticated;

create or replace function public.reset_demo()
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_users   integer;
  v_battles integer;
  v_teams   integer;
begin
  if (select count(*) from public.demo_seed_members) = 0 then
    raise exception using message = 'BAD_INPUT',
      detail = 'Seed-ul nu e încărcat (demo_seed_members e gol). Rulează întâi supabase/seeds/map.sql.';
  end if;

  delete from public.battles;
  get diagnostics v_battles = row_count;
  delete from public.reports;

  -- oamenii reali (și utilizatorii anonimi care n-au terminat onboarding-ul)
  delete from auth.users u where coalesce((u.raw_app_meta_data ->> 'bot')::boolean, false) = false;
  get diagnostics v_users = row_count;

  -- echipele care nu sunt din seed
  delete from public.teams t
  where not exists (select 1 from public.demo_seed_members s where s.team_id = t.id);
  get diagnostics v_teams = row_count;

  -- echipele boților exact ca în seed
  delete from public.team_members tm
  where not exists (select 1 from public.demo_seed_members s where s.user_id = tm.user_id and s.team_id = tm.team_id);
  insert into public.team_members (user_id, team_id)
  select s.user_id, s.team_id from public.demo_seed_members s
  on conflict (user_id) do update set team_id = excluded.team_id;

  update public.teams set score = 0 where score <> 0;

  return jsonb_build_object(
    'deleted_users', v_users,
    'deleted_battles', v_battles,
    'deleted_teams', v_teams,
    'bots', (select count(*) from public.profiles),
    'teams', (select count(*) from public.teams),
    'on_map', (select count(*) from public.positions)
  );
end $$;

revoke execute on function public.reset_demo() from public, anon, authenticated;
grant execute on function public.reset_demo() to service_role;
