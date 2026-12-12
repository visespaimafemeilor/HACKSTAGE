-- Battle engine (RT-08), partea 4: echipa de boți care acceptă și răspunde automat, ca un battle
-- să fie posibil și cu o singură echipă reală.
--
-- Boții sunt utilizatori din seed-ul hărții (scripts/gen-map-seed.ts), marcați cu
-- auth.users.raw_app_meta_data = {"provider": "anonymous", "bot": true}.
--
-- Nu există un ceas pe server, deci boții „acționează” când un telefon apelează battle_next (care e
-- apelat oricum: la 1,5 s cât provocarea așteaptă și la finalul fiecărei runde):
--   - o echipă formată doar din boți acceptă provocarea după 2,5 s (ca în mock);
--   - la finalul fiecărei runde, fiecare bot din cele două echipe (și cei dintr-o echipă mixtă, cu
--     oameni reali) primește un răspuns: corect cu probabilitatea 60%, dat după 2–13 s.
--     Răspunsul e determinist pentru (battle, rundă, bot), deci orice telefon ar calcula același scor.
--
-- Depinde de 20261212190200_battle_play.sql (înlocuiește battle_next).

/** După cât timp acceptă o echipă de boți. */
create or replace function public.battle_bot_accept_after() returns interval
language sql immutable set search_path = '' as $$ select interval '2.5 seconds' $$;

/** Cât de des răspund boții corect. */
create or replace function public.battle_bot_accuracy() returns double precision
language sql immutable set search_path = '' as $$ select 0.6::double precision $$;

-- ─── cine e bot ──────────────────────────────────────────────────────────
create or replace function public.is_bot(p_user uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select (u.raw_app_meta_data ->> 'bot')::boolean from auth.users u where u.id = p_user), false)
$$;

/** Echipă în care toți membrii sunt boți (și are cel puțin un membru). */
create or replace function public.team_is_bot(p_team uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.team_members where team_id = p_team)
     and not exists (select 1 from public.team_members tm where tm.team_id = p_team and not public.is_bot(tm.user_id))
$$;

/** Număr pseudo-aleator stabil în [0, 1) pentru o cheie. */
create or replace function public.battle_rand(p_key text) returns double precision
language sql immutable set search_path = ''
as $$ select ((hashtext(p_key)::bigint & 2147483647)::double precision / 2147483648) $$;

-- ─── răspunsurile boților pentru o rundă care tocmai s-a încheiat ────────
create or replace function public.battle_bot_answers(p_battle uuid, p_idx integer, p_ends_at timestamptz)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_correct smallint;
  bot       record;
  v_ok      boolean;
  v_after   double precision; -- secunde de la începutul rundei
  v_choice  smallint;
begin
  select q.correct into v_correct
  from public.battle_rounds r join public.questions q on q.id = r.question_id
  where r.battle_id = p_battle and r.idx = p_idx;

  for bot in
    select tm.user_id, tm.team_id
    from public.battles b
    join public.team_members tm on tm.team_id in (b.team_a, b.team_b)
    where b.id = p_battle and public.is_bot(tm.user_id)
  loop
    v_ok := public.battle_rand(p_battle || ':' || p_idx || ':' || bot.user_id || ':ok') < public.battle_bot_accuracy();
    v_after := 2 + public.battle_rand(p_battle || ':' || p_idx || ':' || bot.user_id || ':t') * 11;
    v_choice := case when v_ok then v_correct else ((v_correct + 1 + floor(public.battle_rand(p_battle || ':' || p_idx || ':' || bot.user_id || ':w') * 3)::int) % 4)::smallint end;

    insert into public.battle_answers (battle_id, idx, user_id, team_id, choice, points, answered_at)
    values (
      p_battle, p_idx, bot.user_id, bot.team_id, v_choice,
      case when v_ok then round(500 + 500 * (public.battle_question_seconds() - v_after) / public.battle_question_seconds()) else 0 end,
      p_ends_at - make_interval(secs => public.battle_question_seconds() - v_after)
    )
    on conflict (battle_id, idx, user_id) do nothing;
  end loop;
end $$;

-- ─── battle_next, cu boți ────────────────────────────────────────────────
-- La fel ca în 20261212190200_battle_play.sql, plus:
--   (1) o echipă de boți acceptă singură o provocare după 2,5 s;
--   (2) înainte de punctarea unei runde, boții își primesc răspunsurile.
create or replace function public.battle_next(p_battle uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  b         public.battles := public.battle_for_me(p_battle, true); -- for update: primul apel câștigă
  v_correct smallint;
  v_start   timestamptz;
begin
  -- (1) echipa provocată e formată doar din boți: acceptă singură. Ritmul e calculat din momentul
  -- acceptării (created_at + 2,5 s), nu din momentul apelului, deci e același pe orice telefon.
  if b.status = 'pending' and public.team_is_bot(b.team_b) and now() >= b.created_at + public.battle_bot_accept_after() then
    v_start := b.created_at + public.battle_bot_accept_after();
    update public.battles
    set status = 'active', current_q = 0,
        q_ends_at = v_start + make_interval(secs => public.battle_intro_seconds() + public.battle_question_seconds()),
        updated_at = now()
    where id = b.id returning * into b;
  end if;

  -- o provocare la care nu a răspuns nimeni expiră
  if b.status = 'pending' and b.created_at < now() - make_interval(secs => public.battle_pending_seconds()) then
    update public.battles set status = 'declined', updated_at = now() where id = b.id returning * into b;
  end if;

  while b.status = 'active' and b.q_ends_at is not null and now() >= b.q_ends_at loop
    -- (2) răspunsurile boților pentru runda care s-a încheiat
    perform public.battle_bot_answers(b.id, b.current_q, b.q_ends_at);

    select q.correct into v_correct
    from public.battle_rounds r join public.questions q on q.id = r.question_id
    where r.battle_id = b.id and r.idx = b.current_q;

    b.score_a := b.score_a + public.battle_round_score(b.id, b.current_q, b.team_a);
    b.score_b := b.score_b + public.battle_round_score(b.id, b.current_q, b.team_b);
    b.last_reveal := jsonb_build_object('idx', b.current_q, 'correct', v_correct);

    if b.current_q + 1 >= b.total_q then
      b.status := 'finished';
      b.q_ends_at := null;
      b.winner := case when b.score_a > b.score_b then b.team_a
                       when b.score_b > b.score_a then b.team_b end;
    else
      b.current_q := b.current_q + 1;
      b.q_ends_at := b.q_ends_at + make_interval(secs => public.battle_reveal_seconds() + public.battle_question_seconds());
    end if;

    update public.battles
    set status = b.status, current_q = b.current_q, q_ends_at = b.q_ends_at, score_a = b.score_a,
        score_b = b.score_b, winner = b.winner, last_reveal = b.last_reveal, updated_at = now()
    where id = b.id;

    -- clasamentul: scorul total al battle-ului intră în scorul fiecărei echipe, o singură dată
    if b.status = 'finished' then
      update public.teams set score = score + b.score_a where id = b.team_a;
      update public.teams set score = score + b.score_b where id = b.team_b;
    end if;
  end loop;

  return public.battle_json(b);
end $$;

-- ─── cine are voie să le apeleze ────────────────────────────────────────
-- Toate helper-ele sunt interne. battle_next își păstrează grant-ul (create or replace nu-l schimbă).
revoke execute on function public.is_bot(uuid) from public, anon, authenticated;
revoke execute on function public.team_is_bot(uuid) from public, anon, authenticated;
revoke execute on function public.battle_rand(text) from public, anon, authenticated;
revoke execute on function public.battle_bot_answers(uuid, integer, timestamptz) from public, anon, authenticated;
