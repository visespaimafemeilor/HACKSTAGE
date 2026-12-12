-- RLS (BE-03): helper-e, row level security pe toate tabelele, drepturi și publicația realtime.
-- ("0002_rls" din planul de taskuri; numele cu timestamp e ca să ruleze DUPĂ migrațiile care creează
-- tabelele. Cu "0002_" ar rula prima, înaintea tabelelor, și db push ar pica.)
--
-- Regula de bază: clientul (rolul authenticated, cu sesiune anonimă) doar CITEȘTE, prin RLS.
-- Toate scrierile trec prin Edge Functions (service_role) sau RPC-uri security definer
-- (claim_ticket, join_queue, match_queue). Excepții, ambele cerute de plan:
--   * profiles: update doar pe display_name, artists, is_ghost, doar pe propriul rând;
--   * reports: insert pentru propriile raportări, fără select.
-- Utilizatorii din grupe de vârstă diferite (14_15, 16_17, 18_plus) nu se văd niciodată.
--
-- Ce exista deja și se refolosește (nu se redefinește aici):
--   20261212091012_profiles_tickets  festivals, profiles ("profile self update", grant pe 3 coloane), tickets
--   20261212092857_teams_icebreaker  my_age_group(), my_festival(), my_team(), teams + "teams same group",
--                                    "profile self or teammate"
--   20261212140000_map               queues ("queues readable"), positions + "pos self or teammate"
--   20261212150000_match             team_members_guard (trigger: grupa membrului = grupa echipei, max 6)
-- Testul care verifică totul cap-coadă: supabase/tests/rls.sql.

-- ═══ 1. helper-e ═════════════════════════════════════════════════════════
-- Definițiile sunt identice cu cele din teams_icebreaker; le repet doar ca migrația să fie completă și
-- să le fixez drepturile. security definer + stable: rulează ca owner (fără RLS), deci o politică pe
-- team_members care citește team_members nu mai intră în buclă, iar Postgres le poate evalua o dată
-- pe interogare. Toate se bazează pe auth.uid(): fără sesiune întorc null, deci nicio politică nu trece.
create or replace function public.my_age_group()
returns public.age_group
language sql stable security definer set search_path = ''
as $$ select age_group from public.profiles where id = auth.uid() $$;

create or replace function public.my_festival()
returns text
language sql stable security definer set search_path = ''
as $$ select festival_id from public.profiles where id = auth.uid() $$;

create or replace function public.my_team()
returns uuid
language sql stable security definer set search_path = ''
as $$ select team_id from public.team_members where user_id = auth.uid() $$;

revoke execute on function public.my_age_group() from public, anon;
revoke execute on function public.my_festival() from public, anon;
revoke execute on function public.my_team() from public, anon;
grant execute on function public.my_age_group() to authenticated, service_role;
grant execute on function public.my_festival() to authenticated, service_role;
grant execute on function public.my_team() to authenticated, service_role;

-- ═══ 2. tabelele care lipseau: battles, questions, reports ═══════════════
-- Doar schema minimă din contracte (src/types.ts: Battle; plan secțiunile 4–5), ca RLS să poată fi
-- pusă și testată acum. Logica (battle-challenge, submit-answer, battle-next) e în RT-04/RT-05; dacă au
-- nevoie de coloane sau tabele în plus (răspunsuri, întrebările alese per battle), le adaugă acolo,
-- cu RLS activ și fără politici pentru client (vezi verificarea din testul rls.sql: orice tabel din
-- public fără RLS face testul să pice).

-- întrebările de trivia, CU răspunsul corect: clientul nu are voie să le citească (RLS fără politică).
create table if not exists public.questions (
  id           text primary key,
  festival_id  text references public.festivals (id),  -- null = valabilă la ambele festivaluri
  artist_id    text,
  text         text not null,
  options      text[] not null check (cardinality(options) = 4),
  correct      smallint not null check (correct between 0 and 3)
);

-- un battle între două echipe din același festival și aceeași grupă (rândul din contractul Battle).
-- festival_id / age_group sunt copiate din echipe de battle-challenge, ca politica să nu depindă doar de
-- echipe și să existe o a doua verificare pe grupă.
create table if not exists public.battles (
  id           uuid primary key default gen_random_uuid(),
  festival_id  text not null references public.festivals (id),
  age_group    public.age_group not null,
  team_a       uuid not null references public.teams (id) on delete cascade,
  team_b       uuid not null references public.teams (id) on delete cascade,
  status       text not null default 'pending' check (status in ('pending', 'active', 'finished', 'declined')),
  current_q    integer not null default 0,
  total_q      integer not null default 5,
  q_ends_at    timestamptz,
  score_a      integer not null default 0,
  score_b      integer not null default 0,
  winner       uuid references public.teams (id) on delete set null,
  last_reveal  jsonb,
  created_at   timestamptz not null default now(),
  check (team_a <> team_b)
);

create index if not exists battles_team_a_idx on public.battles (team_a);
create index if not exists battles_team_b_idx on public.battles (team_b);

-- raportări pentru moderare. reporter = auth.uid() implicit; clientul nu le poate citi, nici pe ale lui.
create table if not exists public.reports (
  id             uuid primary key default gen_random_uuid(),
  reporter       uuid not null default auth.uid() references public.profiles (id) on update cascade on delete cascade,
  reported_user  uuid not null references public.profiles (id) on update cascade on delete cascade,
  team_id        uuid references public.teams (id) on delete set null,
  reason         text not null check (char_length(btrim(reason)) between 1 and 500),
  created_at     timestamptz not null default now(),
  check (reporter <> reported_user)
);

-- ═══ 3. row level security pe TOATE tabelele din public ══════════════════
-- Și pe cele care au deja RLS (idempotent). Fără RLS activ, un tabel e complet deschis prin PostgREST.
alter table public.festivals    enable row level security;
alter table public.profiles     enable row level security;
alter table public.tickets      enable row level security;
alter table public.teams        enable row level security;
alter table public.team_members enable row level security;
alter table public.queues       enable row level security;
alter table public.positions    enable row level security;
alter table public.battles      enable row level security;
alter table public.questions    enable row level security;
alter table public.reports      enable row level security;

-- ═══ 4. politici de SELECT ═══════════════════════════════════════════════
-- teams: același festival și aceeași grupă -> "teams same group" (teams_icebreaker), neschimbată.
-- positions: eu sau colegii de echipă      -> "pos self or teammate" (map), neschimbată.
-- festivals, queues: date statice, fără date personale -> using (true), neschimbate.
-- tickets: RLS fără politică (invizibil), neschimbat.

-- profiles: eu sau colegii de echipă. Ca în plan, plus o a doua barieră pe grupă și festival: chiar dacă
-- un rând greșit ar ajunge vreodată în team_members (triggerul din match îl refuză), profilul unui om
-- din altă grupă tot nu devine vizibil.
drop policy if exists "profile self or teammate" on public.profiles;
create policy "profile self or teammate" on public.profiles for select
  using (
    id = auth.uid()
    or (
      age_group = public.my_age_group()
      and festival_id = public.my_festival()
      and id in (select tm.user_id from public.team_members tm where tm.team_id = public.my_team())
    )
  );

-- team_members: membrii echipelor din grupa mea (din festivalul meu). Înainte: doar echipa mea.
-- Subinterogarea pe teams trece și ea prin "teams same group"; nu citește team_members, deci fără buclă.
-- Clientul vede doar user_id + team_id; profilurile celor din alte echipe rămân invizibile.
drop policy if exists "team members of my team" on public.team_members;
drop policy if exists "team members of my group" on public.team_members;
create policy "team members of my group" on public.team_members for select
  using (
    team_id in (
      select t.id from public.teams t
      where t.festival_id = public.my_festival() and t.age_group = public.my_age_group()
    )
  );

-- battles: doar dacă echipa mea e team_a sau team_b (+ aceeași grupă, a doua barieră).
drop policy if exists "my battles" on public.battles;
create policy "my battles" on public.battles for select
  using (public.my_team() in (team_a, team_b) and age_group = public.my_age_group());

-- questions: RLS activ, FĂRĂ nicio politică. Clientul primește 0 rânduri; întrebarea curentă (fără
-- câmpul correct) vine doar prin battle_question (RT-04).

-- reports: doar insert, doar ca mine, doar despre un coleg de echipă (singurul om pe care UI-ul îl poate
-- raporta: vezi reportUser în api.mock.team.ts). Asta împiedică și ghicirea id-urilor de profil din alte
-- grupe prin erori de foreign key: politica pică înaintea verificării FK.
-- Fără select: clientul trebuie să insereze fără "returning" (supabase-js: insert fără .select()).
drop policy if exists "report as me" on public.reports;
create policy "report as me" on public.reports for insert to authenticated
  with check (
    reporter = auth.uid()
    and reported_user <> auth.uid()
    and reported_user in (select tm.user_id from public.team_members tm where tm.team_id = public.my_team())
    and (team_id is null or team_id = public.my_team())
  );

-- ═══ 5. drepturi pe tabele ═══════════════════════════════════════════════
-- Pe lângă RLS, rolurile client nu au drept de scriere pe nimic (dublă barieră: chiar dacă cineva
-- adaugă din greșeală o politică de insert, Postgres refuză înainte de RLS).
revoke insert, update, delete, truncate, references, trigger
  on all tables in schema public from anon, authenticated;

-- anon = cheia publică fără sesiune: nu vede nimic personal. festivals și queues rămân publice (statice).
revoke select on all tables in schema public from anon;
grant select on public.festivals, public.queues to anon;

-- authenticated: select pe tot ce are politici (RLS filtrează rândurile). questions: select rămâne
-- acordat, deci clientul primește 0 rânduri (nu eroare), cum cere planul. tickets: nimic.
grant select on public.festivals, public.queues, public.profiles, public.teams, public.team_members,
  public.positions, public.battles, public.questions to authenticated;
revoke select on public.tickets, public.reports from authenticated;

-- profiles: doar cele 3 coloane editabile (age_group, festival_id, id rămân ale serverului).
revoke update on public.profiles from authenticated;
grant update (display_name, artists, is_ghost) on public.profiles to authenticated;

-- reports: insert doar pe coloanele din formular; reporter vine din default (auth.uid()) și e verificat
-- și de politică.
grant insert (reported_user, team_id, reason) on public.reports to authenticated;

-- Tabelele create de migrațiile viitoare nu mai primesc automat drept de scriere pentru client
-- (default-ul Supabase dă ALL). Select-ul rămâne implicit, iar RLS trebuie activat explicit.
alter default privileges in schema public
  revoke insert, update, delete, truncate, references, trigger on tables from anon, authenticated;

-- ═══ 6. realtime ═════════════════════════════════════════════════════════
-- Postgres Changes pentru teams, team_members, battles. Realtime aplică RLS per abonat pentru insert și
-- update. Publicația există pe Supabase (local și cloud); blocul e sărit pe un Postgres simplu.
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
