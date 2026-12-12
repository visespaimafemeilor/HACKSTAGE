-- Battle engine (RT-05), partea 3: răspunsurile, punctajul și avansul rundelor.
--
-- Regula din plan: clientul trimite doar varianta aleasă. Corectitudinea, timpul și punctele se
-- calculează aici, deci nimeni nu poate trimite din consolă „am răspuns corect în 0 s”.
--
-- Cine avansează battle-ul: nu există un ceas central, așa că fiecare telefon apelează battle_next
-- când expiră runda (cu 0–400 ms jitter). Funcția blochează rândul battle-ului (for update) și
-- avansează doar dacă now() >= q_ends_at, deci primul apel câștigă, iar celelalte găsesc runda
-- deja avansată și doar întorc battle-ul. Dacă telefoanele au stat închise, battle_next recuperează
-- toate rundele expirate, în ordine.
--
-- Depinde de 20261212190100_battle_challenge.sql.

/** Toleranță pentru latența rețelei: un răspuns trimis în ultima clipă mai e primit 300 ms. */
create or replace function public.battle_answer_grace() returns interval
language sql immutable set search_path = '' as $$ select interval '300 milliseconds' $$;

-- ─── submit_answer ───────────────────────────────────────────────────────
-- request : {"p_battle": "...", "p_idx": 2, "p_choice": 1}
-- response: {"ok": true}
-- erori   : FORBIDDEN (nu e battle-ul echipei tale), BAD_INPUT (rundă greșită, prea devreme,
--           prea târziu, variantă invalidă)
-- Punctele: corect → 500 + 500 × (timp rămas / 15 s), rotunjit; greșit → 0.
-- Contează doar primul răspuns al fiecărui om într-o rundă.
create or replace function public.submit_answer(p_battle uuid, p_idx integer, p_choice integer)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  b         public.battles := public.battle_for_me(p_battle);
  my_t      uuid := public.my_team();
  v_correct smallint;
  v_left    double precision;
  v_points  integer := 0;
begin
  if p_choice is null or p_choice not between 0 and 3 then
    raise exception using message = 'BAD_INPUT', detail = 'Variantă invalidă.';
  end if;

  -- for share: battle_next (for update) așteaptă până se termină inserarea răspunsului, iar dacă
  -- battle_next a apucat să avanseze runda, aici vedem current_q nou și refuzăm. Așa niciun răspuns
  -- primit nu rămâne nepunctat.
  select * into b from public.battles where id = b.id for share;

  if b.status <> 'active' or b.q_ends_at is null or p_idx is distinct from b.current_q then
    raise exception using message = 'BAD_INPUT', detail = 'Runda s-a încheiat.';
  end if;
  if now() < b.q_ends_at - make_interval(secs => public.battle_question_seconds()) then
    raise exception using message = 'BAD_INPUT', detail = 'Runda n-a început încă.';
  end if;
  if now() > b.q_ends_at + public.battle_answer_grace() then
    raise exception using message = 'BAD_INPUT', detail = 'Timpul a expirat.';
  end if;

  select q.correct into v_correct
  from public.battle_rounds r join public.questions q on q.id = r.question_id
  where r.battle_id = b.id and r.idx = b.current_q;

  if p_choice = v_correct then
    v_left := greatest(0, least(public.battle_question_seconds(),
                extract(epoch from (b.q_ends_at - least(now(), b.q_ends_at)))));
    v_points := round(500 + 500 * v_left / public.battle_question_seconds());
  end if;

  insert into public.battle_answers (battle_id, idx, user_id, team_id, choice, points, answered_at)
  values (b.id, b.current_q, auth.uid(), my_t, p_choice, v_points, least(now(), b.q_ends_at))
  on conflict (battle_id, idx, user_id) do nothing;

  return jsonb_build_object('ok', true);
end $$;

-- ─── scorul unei echipe pe o rundă ───────────────────────────────────────
-- suma punctelor membrilor / numărul de membri, ca o echipă de 6 să nu aibă avantaj față de una de 3
-- (exemplul din plan: (800 + 700 + 0 + 0) / 4 = 375).
create or replace function public.battle_round_score(p_battle uuid, p_idx integer, p_team uuid)
returns integer
language sql stable set search_path = ''
as $$
  select round(
    coalesce((select sum(points) from public.battle_answers
              where battle_id = p_battle and idx = p_idx and team_id = p_team), 0)::numeric
    / greatest(1, (select count(*) from public.team_members where team_id = p_team))
  )::integer
$$;

-- ─── battle_next ─────────────────────────────────────────────────────────
-- request : {"p_battle": "..."}
-- response: Battle (avansat dacă runda a expirat, altfel neschimbat)
-- La fiecare rundă expirată: adună scorurile echipelor, setează last_reveal = {idx, correct} și
-- pornește runda următoare cu q_ends_at = finalul rundei + 3 s reveal + 15 s. După ultima rundă:
-- status 'finished', winner (null la egalitate) și scorul battle-ului se adaugă în teams.score.
create or replace function public.battle_next(p_battle uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  b         public.battles := public.battle_for_me(p_battle, true); -- for update: primul apel câștigă
  v_correct smallint;
begin
  -- o provocare la care nu a răspuns nimeni expiră
  if b.status = 'pending' and b.created_at < now() - make_interval(secs => public.battle_pending_seconds()) then
    update public.battles set status = 'declined', updated_at = now() where id = b.id returning * into b;
  end if;

  while b.status = 'active' and b.q_ends_at is not null and now() >= b.q_ends_at loop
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
revoke execute on function public.battle_round_score(uuid, integer, uuid) from public, anon, authenticated;
revoke execute on function public.submit_answer(uuid, integer, integer) from public, anon;
revoke execute on function public.battle_next(uuid) from public, anon;
grant execute on function public.submit_answer(uuid, integer, integer) to authenticated;
grant execute on function public.battle_next(uuid) to authenticated;
