-- Battle engine (RT-04), partea 2: provocarea, răspunsul la provocare și întrebarea curentă.
-- Aplicația le apelează direct ca RPC (supabase.rpc), ca join_queue de la hartă. Rulează pe server
-- (security definer) și decid totul aici: grupa, festivalul, cine e liber, ce întrebări se joacă.
--
-- Erorile: raise exception using message = '<COD din contract>', detail = '<text pentru utilizator>'
-- (aceeași convenție ca claim_ticket; aplicația le transformă în ApiError în supabase-errors.ts).
--
-- Depinde de 20261212200000_battles.sql.

-- ─── ritmul jocului (aceleași valori ca src/features/battle/constants.ts și mock-ul) ───
create or replace function public.battle_question_seconds() returns integer
language sql immutable set search_path = '' as $$ select 15 $$;

create or replace function public.battle_intro_seconds() returns integer
language sql immutable set search_path = '' as $$ select 3 $$;

create or replace function public.battle_reveal_seconds() returns integer
language sql immutable set search_path = '' as $$ select 3 $$;

/** După cât timp o provocare fără răspuns nu mai blochează echipele. */
create or replace function public.battle_pending_seconds() returns integer
language sql immutable set search_path = '' as $$ select 60 $$;

-- ─── forma Battle din contract (src/types.ts) ───────────────────────────
create or replace function public.battle_json(b public.battles) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'id', b.id, 'team_a', b.team_a, 'team_b', b.team_b, 'status', b.status,
    'current_q', b.current_q, 'total_q', b.total_q, 'q_ends_at', b.q_ends_at,
    'score_a', b.score_a, 'score_b', b.score_b, 'winner', b.winner, 'last_reveal', b.last_reveal
  )
$$;

/**
 * Battle-ul, doar dacă utilizatorul curent e într-una din cele două echipe (ca policy-ul „my battles”).
 * Altfel FORBIDDEN, fără să spună dacă battle-ul există.
 */
create or replace function public.battle_for_me(p_battle uuid, p_lock boolean default false)
returns public.battles
language plpgsql security definer set search_path = ''
as $$
declare
  b    public.battles;
  my_t uuid := public.my_team();
begin
  if auth.uid() is null then
    raise exception using message = 'UNAUTHENTICATED', detail = 'Nu ești autentificat.';
  end if;
  if p_lock then
    select * into b from public.battles where id = p_battle for update;
  else
    select * into b from public.battles where id = p_battle;
  end if;
  if b.id is null or my_t is null or my_t not in (b.team_a, b.team_b) then
    raise exception using message = 'FORBIDDEN', detail = 'Battle-ul nu există sau nu e al echipei tale.';
  end if;
  return b;
end $$;

-- ─── battle_challenge ────────────────────────────────────────────────────
-- request : {"p_team": "<id-ul echipei provocate>"}
-- response: Battle cu status 'pending'
-- erori   : FORBIDDEN (n-ai echipă / altă grupă sau alt festival), BAD_INPUT (propria echipă,
--           una dintre echipe e deja într-un battle)
create or replace function public.battle_challenge(p_team uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  my_t  uuid := public.my_team();
  mine  public.teams;
  other public.teams;
  b     public.battles;
  n     integer;
begin
  if auth.uid() is null then
    raise exception using message = 'UNAUTHENTICATED', detail = 'Nu ești autentificat.';
  end if;
  if my_t is null then
    raise exception using message = 'FORBIDDEN', detail = 'Ai nevoie de o echipă ca să provoci pe cineva.';
  end if;
  if p_team is null or p_team = my_t then
    raise exception using message = 'BAD_INPUT', detail = 'Nu-ți poți provoca propria echipă.';
  end if;

  select * into mine from public.teams where id = my_t;
  select * into other from public.teams where id = p_team;

  -- regula de vârstă (hard): doar același festival și aceeași grupă. O echipă care nu există
  -- primește același mesaj, ca să nu se poată afla echipe din alte grupe.
  if other.id is null or other.festival_id <> mine.festival_id or other.age_group <> mine.age_group then
    raise exception using message = 'FORBIDDEN', detail = 'Poți provoca doar echipe din festivalul și grupa ta de vârstă.';
  end if;

  -- lock pe ambele echipe, mereu în aceeași ordine: două provocări simultane nu pot crea
  -- două battle-uri pentru aceeași echipă (și nu se blochează una pe alta)
  perform pg_advisory_xact_lock(hashtext('battle-team:' || least(my_t, p_team)::text));
  perform pg_advisory_xact_lock(hashtext('battle-team:' || greatest(my_t, p_team)::text));

  -- provocările vechi fără răspuns expiră și nu mai ocupă echipele
  update public.battles set status = 'declined', updated_at = now()
  where status = 'pending' and created_at < now() - make_interval(secs => public.battle_pending_seconds())
    and (team_a in (my_t, p_team) or team_b in (my_t, p_team));

  -- un battle activ abandonat (nimeni n-a mai apelat battle-next) nu blochează la nesfârșit
  if exists (
    select 1 from public.battles x
    where (x.team_a in (my_t, p_team) or x.team_b in (my_t, p_team))
      and (x.status = 'pending'
           or (x.status = 'active' and x.q_ends_at > now() - interval '30 seconds'))
  ) then
    raise exception using message = 'BAD_INPUT', detail = 'Una dintre echipe are deja un battle în desfășurare.';
  end if;

  insert into public.battles (festival_id, age_group, team_a, team_b)
  values (mine.festival_id, mine.age_group, my_t, p_team)
  returning * into b;

  -- 5 întrebări la întâmplare: întâi ale festivalului, apoi cele generale dacă nu ajung
  insert into public.battle_rounds (battle_id, idx, question_id)
  select b.id, (row_number() over ()) - 1, id
  from (
    select q.id from public.questions q
    where q.festival_id = mine.festival_id or q.festival_id is null
    order by (q.festival_id is null), random()
    limit b.total_q
  ) picked;

  get diagnostics n = row_count;
  if n < b.total_q then
    raise exception using message = 'BAD_INPUT', detail = 'Nu sunt destule întrebări pentru un battle.';
  end if;

  return public.battle_json(b);
end $$;

-- ─── battle_respond ──────────────────────────────────────────────────────
-- request : {"p_battle": "...", "p_accept": true}
-- response: Battle ('active' cu q_ends_at = acum + 3 s intro + 15 s, sau 'declined')
-- Doar echipa provocată răspunde. Repetat cu același răspuns, întoarce battle-ul fără să-l schimbe.
create or replace function public.battle_respond(p_battle uuid, p_accept boolean)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  b public.battles := public.battle_for_me(p_battle, true);
begin
  if public.my_team() <> b.team_b then
    raise exception using message = 'FORBIDDEN', detail = 'Doar echipa provocată poate răspunde.';
  end if;

  -- idempotent: același răspuns trimis de doi colegi în același timp
  if (p_accept and b.status = 'active') or (not p_accept and b.status = 'declined') then
    return public.battle_json(b);
  end if;

  if b.status <> 'pending' or b.created_at < now() - make_interval(secs => public.battle_pending_seconds()) then
    raise exception using message = 'BAD_INPUT', detail = 'Provocarea nu mai așteaptă un răspuns.';
  end if;

  if p_accept then
    update public.battles
    set status = 'active', current_q = 0,
        q_ends_at = now() + make_interval(secs => public.battle_intro_seconds() + public.battle_question_seconds()),
        updated_at = now()
    where id = b.id returning * into b;
  else
    update public.battles set status = 'declined', updated_at = now()
    where id = b.id returning * into b;
  end if;

  return public.battle_json(b);
end $$;

-- ─── battle_question ─────────────────────────────────────────────────────
-- request : {"p_battle": "..."}
-- response: {"idx": 2, "text": "...", "options": ["...", "...", "...", "..."], "ends_at": "..."}
--           FĂRĂ câmpul correct. Se poate cere și în cele 3 s de intro / reveal dinaintea rundei
--           (aplicația o ține ascunsă până la începutul rundei); toți o primesc în același timp.
create or replace function public.battle_question(p_battle uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  b public.battles := public.battle_for_me(p_battle);
  q public.questions;
begin
  if b.status <> 'active' or b.q_ends_at is null then
    raise exception using message = 'BAD_INPUT', detail = 'Battle-ul nu e în desfășurare.';
  end if;

  select qq.* into q
  from public.battle_rounds r join public.questions qq on qq.id = r.question_id
  where r.battle_id = b.id and r.idx = b.current_q;

  return jsonb_build_object(
    'idx', b.current_q,
    'text', q.text,
    'options', to_jsonb(q.options),
    'ends_at', b.q_ends_at
  );
end $$;

-- ─── cine are voie să le apeleze ────────────────────────────────────────
-- Doar utilizatorii logați, și doar cele 3 funcții publice. Helper-ele rămân interne.
revoke execute on function public.battle_json(public.battles) from public, anon, authenticated;
revoke execute on function public.battle_for_me(uuid, boolean) from public, anon, authenticated;

revoke execute on function public.battle_challenge(uuid) from public, anon;
revoke execute on function public.battle_respond(uuid, boolean) from public, anon;
revoke execute on function public.battle_question(uuid) from public, anon;
grant execute on function public.battle_challenge(uuid) to authenticated;
grant execute on function public.battle_respond(uuid, boolean) to authenticated;
grant execute on function public.battle_question(uuid) to authenticated;
