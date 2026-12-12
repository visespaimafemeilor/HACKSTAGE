-- Battle engine (RT-04..RT-08), partea 1: tabelele, regulile RLS și Realtime.
-- Funcțiile (battle_challenge, battle_respond, battle_question, submit_answer, battle_next) vin în
-- migrația următoare. Clientul nu scrie direct în nicio tabelă de aici: doar prin acele funcții.
--
-- Depinde de 20261212092857_teams_icebreaker.sql (teams, team_members, my_team()).

-- ─── întrebări ───────────────────────────────────────────────────────────
-- Răspunsul corect stă doar aici, deci tabelul e INVIZIBIL pentru client (RLS fără policy).
-- festival_id null = întrebare generală, folosită de orice festival care nu are destule ale lui.
create table public.questions (
  id           text primary key,
  festival_id  text references public.festivals (id),
  text         text not null,
  options      text[] not null check (cardinality(options) = 4),
  correct      smallint not null check (correct between 0 and 3),
  artist_id    text
);

create index questions_festival_idx on public.questions (festival_id);

alter table public.questions enable row level security;
revoke all on public.questions from anon, authenticated;

-- ─── battle-uri ──────────────────────────────────────────────────────────
create type public.battle_status as enum ('pending', 'active', 'finished', 'declined');

-- Un rând = forma Battle din contract (src/types.ts), plus ce îi trebuie serverului.
-- Ritmul (ca în mock): acceptat → 3 s intro → runda 0 durează 15 s; după fiecare rundă 3 s de reveal,
-- apoi încă 15 s. q_ends_at e mereu absolut, iar runda următoare se calculează din runda anterioară
-- (nu din now()), deci toate telefoanele văd același countdown.
create table public.battles (
  id           uuid primary key default gen_random_uuid(),
  festival_id  text not null references public.festivals (id),
  age_group    public.age_group not null,
  team_a       uuid not null references public.teams (id) on delete cascade, -- cine provoacă
  team_b       uuid not null references public.teams (id) on delete cascade, -- cine e provocat
  status       public.battle_status not null default 'pending',
  current_q    integer not null default 0,
  total_q      integer not null default 5 check (total_q between 1 and 10),
  q_ends_at    timestamptz,
  score_a      integer not null default 0,
  score_b      integer not null default 0,
  winner       uuid references public.teams (id) on delete set null,
  last_reveal  jsonb, -- {"idx": 1, "correct": 3}
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (team_a <> team_b)
);

create index battles_team_a_idx on public.battles (team_a, status);
create index battles_team_b_idx on public.battles (team_b, status);

-- Ce întrebare e la fiecare rundă. Separat de battles, ca un client să nu poată afla dinainte
-- întrebările următoare (nici măcar id-urile). Invizibil pentru client.
create table public.battle_rounds (
  battle_id    uuid not null references public.battles (id) on delete cascade,
  idx          integer not null,
  question_id  text not null references public.questions (id),
  primary key (battle_id, idx)
);

-- Un răspuns per om per rundă. Punctele se calculează pe server la trimitere
-- (500 + 500 × timp rămas / 15 s dacă e corect, altfel 0). Invizibil pentru client.
create table public.battle_answers (
  battle_id    uuid not null references public.battles (id) on delete cascade,
  idx          integer not null,
  user_id      uuid not null references public.profiles (id) on update cascade on delete cascade,
  team_id      uuid not null references public.teams (id) on delete cascade,
  choice       smallint not null check (choice between 0 and 3),
  points       integer not null default 0,
  answered_at  timestamptz not null default now(),
  primary key (battle_id, idx, user_id)
);

create index battle_answers_round_idx on public.battle_answers (battle_id, idx, team_id);

-- ─── RLS ─────────────────────────────────────────────────────────────────
alter table public.battles enable row level security;
alter table public.battle_rounds enable row level security;
alter table public.battle_answers enable row level security;

-- Vezi doar battle-urile echipei tale (inclusiv o provocare primită, cu status pending).
create policy "my battles" on public.battles for select
  using (public.my_team() in (team_a, team_b));

-- battle_rounds și battle_answers: fără policy, deci clientul nu vede nimic.
revoke all on public.battles, public.battle_rounds, public.battle_answers from anon, authenticated;
grant select on public.battles to authenticated;

-- ─── Realtime ────────────────────────────────────────────────────────────
-- Telefoanele ascultă modificările din battles (respectă RLS). Fallback-ul e polling-ul din useBattle.
alter publication supabase_realtime add table public.battles;
