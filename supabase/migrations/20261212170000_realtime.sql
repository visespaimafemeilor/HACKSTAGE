-- Realtime (RT-06, livrarea evenimentelor): ce îi trebuie clientului ca să asculte Postgres Changes pe
-- teams, team_members și battles fără să primească ceva din altă grupă sau din altă echipă.
--
-- Depinde de 20261212160000_rls.sql (RLS + publicația supabase_realtime).
--
-- Cum ascultă clientul (src/lib/realtime.ts):
--   * DOAR insert și update. Supabase NU aplică RLS și nici filtrele pe evenimentele DELETE: un abonat la
--     delete pe team_members ar primi cheia primară (user_id) a oricui iese din orice echipă, din orice
--     grupă. Așa că nimeni nu se abonează la delete;
--   * ieșirile din echipă ajung totuși live: triggerul de mai jos atinge teams.updated_at la orice
--     schimbare în team_members, deci echipa primește un UPDATE pe propriul rând (filtrat pe id și trecut
--     prin RLS-ul „teams same group”);
--   * la fiecare eveniment clientul re-citește datele prin api (forma din src/types.ts), deci nu are
--     nevoie de rândul vechi.
--
-- Replica identity: rămâne DEFAULT pe toate trei. FULL ar fi necesar doar ca să primești rândul vechi la
-- update/delete, iar cu RLS activ Supabase trimite oricum doar cheia primară din rândul vechi. Clientul nu
-- folosește rândul vechi (re-citește), deci FULL ar însemna doar WAL mai mare.

-- ═══ 1. publicația (idempotent; o adaugă și migrația RLS) ═══════════════
do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise notice 'publicația supabase_realtime nu există, sar peste realtime';
    return;
  end if;
  foreach t in array array['teams', 'team_members', 'battles'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end
$$;

-- ═══ 2. teams.updated_at: echipa „se schimbă” când cineva intră sau iese ═
alter table public.teams add column if not exists updated_at timestamptz not null default now();

create or replace function public.touch_team_on_members()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.teams set updated_at = now()
   where id in (
     case when tg_op in ('INSERT', 'UPDATE') then new.team_id end,
     case when tg_op in ('UPDATE', 'DELETE') then old.team_id end
   );
  return null;
end
$$;

revoke execute on function public.touch_team_on_members() from public, anon, authenticated;

drop trigger if exists touch_team_on_members on public.team_members;
create trigger touch_team_on_members
  after insert or update or delete on public.team_members
  for each row execute function public.touch_team_on_members();

-- ═══ 3. get_my_team: echipa mea în forma Team (ca match_queue) ══════════
-- Re-citirea pe care o face useTeam la fiecare eveniment. Doar echipa celui care întreabă: team_json e
-- security definer, dar primește my_team() / auth.uid(), deci nu poate fi folosit pentru altă echipă.
create or replace function public.get_my_team()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select case when public.my_team() is null then null
              else public.team_json(public.my_team(), auth.uid()) end
$$;

revoke execute on function public.get_my_team() from public, anon;
grant execute on function public.get_my_team() to authenticated;
