-- Echipe (schema minimă din plan) + ce îi trebuie icebreaker-ului (PA-03).
-- match_user, nume și culori random (BE-06) vin peste această schemă.

-- ─── helper-e pentru RLS (security definer, ca să nu intre în buclă) ────
create or replace function public.my_age_group()
returns public.age_group
language sql stable security definer set search_path = ''
as $$ select age_group from public.profiles where id = auth.uid() $$;

create or replace function public.my_festival()
returns text
language sql stable security definer set search_path = ''
as $$ select festival_id from public.profiles where id = auth.uid() $$;

-- ─── echipe ──────────────────────────────────────────────────────────────
create table public.teams (
  id           uuid primary key default gen_random_uuid(),
  festival_id  text not null references public.festivals (id),
  queue_id     text not null,
  age_group    public.age_group not null,
  name         text not null,
  color        text not null,
  score        integer not null default 0,
  icebreaker   text,
  created_at   timestamptz not null default now()
);

create index teams_queue_group_idx on public.teams (queue_id, age_group);

create table public.team_members (
  user_id    uuid primary key references public.profiles (id) on update cascade on delete cascade,
  team_id    uuid not null references public.teams (id) on delete cascade,
  joined_at  timestamptz not null default now()
);

create index team_members_team_idx on public.team_members (team_id);

create or replace function public.my_team()
returns uuid
language sql stable security definer set search_path = ''
as $$ select team_id from public.team_members where user_id = auth.uid() $$;

-- ─── RLS ─────────────────────────────────────────────────────────────────
alter table public.teams enable row level security;
alter table public.team_members enable row level security;

create policy "teams same group" on public.teams for select
  using (festival_id = public.my_festival() and age_group = public.my_age_group());

create policy "team members of my team" on public.team_members for select
  using (team_id = public.my_team());

-- profilurile colegilor de echipă devin vizibile (înlocuiește "profile self")
drop policy "profile self" on public.profiles;
create policy "profile self or teammate" on public.profiles for select
  using (id = auth.uid() or id in (select user_id from public.team_members where team_id = public.my_team()));

-- clientul doar citește; toate scrierile trec prin Edge Functions / RPC
revoke all on public.teams, public.team_members from anon, authenticated;
grant select on public.teams, public.team_members to authenticated;

-- ─── artiștii comuni ai unei echipe ──────────────────────────────────────
-- Cei pe care îi au cel puțin doi membri (exemplul din plan: Ian, Nane, Azteca, Travis Scott, Oscar).
create or replace function public.team_common_artists(p_team uuid)
returns text[]
language sql stable set search_path = ''
as $$
  select coalesce(array_agg(artist order by n desc, artist), '{}')
  from (
    select a as artist, count(distinct p.id) as n
    from public.team_members tm
    join public.profiles p on p.id = tm.user_id
    cross join lateral unnest(p.artists) as a
    where tm.team_id = p_team
    group by a
    having count(distinct p.id) >= 2
  ) s
$$;

revoke execute on function public.team_common_artists(uuid) from public, anon, authenticated;
grant execute on function public.team_common_artists(uuid) to service_role;
