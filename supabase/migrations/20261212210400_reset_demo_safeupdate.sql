-- BE-07 (reparație): prin API (PostgREST) e activ pg_safeupdate, care refuză
-- DELETE fără WHERE ("DELETE requires a WHERE clause"). reset_demo() apelat din
-- scripts/reset-demo.ts pica din cauza asta; testul SQL trecea pentru că rula ca postgres.
-- Aceeași funcție, cu „where true” explicit.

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

  delete from public.battles where true;
  get diagnostics v_battles = row_count;
  delete from public.reports where true;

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
