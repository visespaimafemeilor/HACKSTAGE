-- Battle engine (RT-04..RT-08), partea 1: ce le mai trebuie tabelelor battles și questions.
--
-- 20261212160000_rls.sql a creat deja schema minimă (questions, battles), cu RLS, politica „my battles”
-- și battles în publicația supabase_realtime. Aici doar completăm ce îi trebuie motorului:
--   - battles.updated_at și indecși pe (echipă, status);
--   - battle_rounds: ce întrebare e la fiecare rundă (invizibil pentru client);
--   - battle_answers: răspunsurile, cu punctele calculate pe server (invizibil pentru client).
-- Funcțiile (battle_challenge, battle_respond, battle_question, submit_answer, battle_next) vin în
-- migrația următoare. Clientul nu scrie direct în nicio tabelă de aici: doar prin acele funcții.
--
-- Ritmul (ca în mock): acceptat → 3 s intro → runda 0 durează 15 s; după fiecare rundă 3 s de reveal,
-- apoi încă 15 s. q_ends_at e mereu absolut, iar runda următoare se calculează din runda anterioară
-- (nu din now()), deci toate telefoanele văd același countdown.
--
-- Depinde de 20261212160000_rls.sql.

-- ─── întrebări ───────────────────────────────────────────────────────────
-- Răspunsul corect stă doar aici: RLS fără politică (din migrația RLS), clientul primește 0 rânduri.
-- festival_id null = întrebare generală, folosită de orice festival care nu are destule ale lui.
create index if not exists questions_festival_idx on public.questions (festival_id);

-- ─── battle-uri ──────────────────────────────────────────────────────────
alter table public.battles
  add column if not exists updated_at timestamptz not null default now(),
  add constraint battles_total_q_range check (total_q between 1 and 10);

create index if not exists battles_team_a_status_idx on public.battles (team_a, status);
create index if not exists battles_team_b_status_idx on public.battles (team_b, status);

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
-- battle_rounds și battle_answers: RLS activ, fără politici, fără drepturi pentru client.
-- (Politica „my battles” și realtime pe battles sunt deja în migrația RLS.)
alter table public.battle_rounds enable row level security;
alter table public.battle_answers enable row level security;
revoke all on public.battle_rounds, public.battle_answers from anon, authenticated;
