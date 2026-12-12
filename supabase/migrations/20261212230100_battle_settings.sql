-- Battle: setările alese de cine provoacă și runde care se termină mai devreme.
--
-- 1. Cine provoacă alege câte întrebări are battle-ul (3–10) și câte secunde are fiecare (5–30).
--    battles.q_seconds ține durata, battles.total_q numărul. Implicit 5 întrebări × 15 s, ca înainte.
--    battle_challenge(p_team) și battle_challenge_player(p_user) primesc p_total și p_seconds opționali.
--
-- 2. O rundă se termină când au răspuns toți oamenii din battle (ambele echipe întregi sau ambii jucători
--    la 1 vs 1), fără să mai aștepte finalul timpului. Boții care nu „răspunseseră” încă răspund în acel
--    moment. Punctele nu se schimbă: tot 500 + 500 × timp rămas / q_seconds, din momentul răspunsului.
--    Avansul îl face tot battle_next (idempotent, for update); clientul îl apelează imediat după fiecare
--    răspuns, iar cel al ultimului om care răspunde câștigă. Ceilalți primesc update-ul prin realtime.
--    Un coleg care nu răspunde deloc (telefon închis) doar lasă runda să meargă până la final, ca înainte.
--
-- Depinde de 20261212200400_battle_solo.sql (funcțiile de battle de acum) și 20261212210000_open_battles.sql.

-- ═══ schema ══════════════════════════════════════════════════════════════
alter table public.battles
  add column if not exists q_seconds integer not null default 15;

alter table public.battles drop constraint if exists battles_q_seconds_range;
alter table public.battles add constraint battles_q_seconds_range check (q_seconds between 5 and 30);

-- ═══ limitele setărilor (aceleași ca src/features/battle/constants.ts) ═══
create or replace function public.battle_min_questions() returns integer
language sql immutable set search_path = '' as $$ select 3 $$;
create or replace function public.battle_max_questions() returns integer
language sql immutable set search_path = '' as $$ select 10 $$;
create or replace function public.battle_min_seconds() returns integer
language sql immutable set search_path = '' as $$ select 5 $$;
create or replace function public.battle_max_seconds() returns integer
language sql immutable set search_path = '' as $$ select 30 $$;

/** BAD_INPUT dacă setările sunt în afara limitelor; null = valoarea implicită. */
create or replace function public.battle_check_settings(p_total integer, p_seconds integer) returns void
language plpgsql immutable set search_path = ''
as $$
begin
  if p_total is not null and p_total not between public.battle_min_questions() and public.battle_max_questions() then
    raise exception using message = 'BAD_INPUT',
      detail = format('Alege între %s și %s întrebări.', public.battle_min_questions(), public.battle_max_questions());
  end if;
  if p_seconds is not null and p_seconds not between public.battle_min_seconds() and public.battle_max_seconds() then
    raise exception using message = 'BAD_INPUT',
      detail = format('Alege între %s și %s secunde pe întrebare.', public.battle_min_seconds(), public.battle_max_seconds());
  end if;
end $$;

-- ═══ forma din contract: + q_seconds ═════════════════════════════════════
create or replace function public.battle_json(b public.battles) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'id', b.id, 'mode', b.mode,
    'team_a', coalesce(b.team_a, b.player_a), 'team_b', coalesce(b.team_b, b.player_b),
    'status', b.status, 'current_q', b.current_q, 'total_q', b.total_q, 'q_seconds', b.q_seconds,
    'q_ends_at', b.q_ends_at, 'score_a', b.score_a, 'score_b', b.score_b,
    'winner', coalesce(b.winner, b.winner_player), 'last_reveal', b.last_reveal
  )
$$;

-- ═══ provocările ═════════════════════════════════════════════════════════
-- Semnătura se schimbă (parametri noi cu valori implicite), deci întâi scot varianta veche: altfel un apel
-- cu un singur argument ar fi ambiguu.
drop function if exists public.battle_challenge(uuid);
drop function if exists public.battle_challenge_player(uuid);

create function public.battle_challenge(p_team uuid, p_total integer default null, p_seconds integer default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  my_t  uuid := public.my_team();
  mine  public.teams;
  other public.teams;
  b     public.battles;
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
  perform public.battle_check_settings(p_total, p_seconds);

  select * into mine from public.teams where id = my_t;
  select * into other from public.teams where id = p_team;
  if other.id is null or other.festival_id <> mine.festival_id or other.age_group <> mine.age_group then
    raise exception using message = 'FORBIDDEN', detail = 'Poți provoca doar echipe din festivalul și grupa ta de vârstă.';
  end if;

  perform pg_advisory_xact_lock(hashtext('battle-team:' || least(my_t, p_team)::text));
  perform pg_advisory_xact_lock(hashtext('battle-team:' || greatest(my_t, p_team)::text));

  if public.battle_busy(array[my_t, p_team],
       array(select user_id from public.team_members where team_id in (my_t, p_team))) then
    raise exception using message = 'BAD_INPUT', detail = 'Una dintre echipe e deja într-un battle.';
  end if;

  insert into public.battles (mode, festival_id, age_group, team_a, team_b, total_q, q_seconds)
  values ('team', mine.festival_id, mine.age_group, my_t, p_team,
          coalesce(p_total, 5), coalesce(p_seconds, public.battle_question_seconds()))
  returning * into b;

  perform public.battle_pick_rounds(b.id, mine.festival_id, b.total_q);
  return public.battle_json(b);
end $$;

create function public.battle_challenge_player(p_user uuid, p_total integer default null, p_seconds integer default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me    public.profiles;
  other public.profiles;
  b     public.battles;
begin
  if auth.uid() is null then
    raise exception using message = 'UNAUTHENTICATED', detail = 'Nu ești autentificat.';
  end if;
  if p_user is null or p_user = auth.uid() then
    raise exception using message = 'BAD_INPUT', detail = 'Nu te poți provoca pe tine.';
  end if;
  perform public.battle_check_settings(p_total, p_seconds);

  select * into me from public.profiles where id = auth.uid();
  select * into other from public.profiles where id = p_user;

  if me.age_group = '14_15' then
    raise exception using message = 'FORBIDDEN', detail = '1 vs 1 cu jucători din coadă e disponibil de la 16 ani.';
  end if;
  if other.id is null or other.festival_id <> me.festival_id or other.age_group <> me.age_group
     or other.age_group = '14_15' or other.is_ghost then
    raise exception using message = 'FORBIDDEN', detail = 'Poți provoca doar jucători din festivalul și grupa ta de vârstă.';
  end if;

  perform pg_advisory_xact_lock(hashtext('battle-user:' || least(me.id, other.id)::text));
  perform pg_advisory_xact_lock(hashtext('battle-user:' || greatest(me.id, other.id)::text));

  if public.battle_busy(
       array(select team_id from public.team_members where user_id in (me.id, other.id)),
       array[me.id, other.id]) then
    raise exception using message = 'BAD_INPUT', detail = 'Unul dintre voi e deja într-un battle.';
  end if;

  insert into public.battles (mode, festival_id, age_group, player_a, player_b, total_q, q_seconds)
  values ('solo', me.festival_id, me.age_group, me.id, other.id,
          coalesce(p_total, 5), coalesce(p_seconds, public.battle_question_seconds()))
  returning * into b;

  perform public.battle_pick_rounds(b.id, me.festival_id, b.total_q);
  return public.battle_json(b);
end $$;

-- ═══ accept: prima întrebare cu durata aleasă ════════════════════════════
create or replace function public.battle_respond(p_battle uuid, p_accept boolean)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  b public.battles := public.battle_for_me(p_battle, true);
begin
  if public.battle_my_side(b) <> 'b' then
    raise exception using message = 'FORBIDDEN', detail = 'Doar cine e provocat poate răspunde.';
  end if;

  if (p_accept and b.status = 'active') or (not p_accept and b.status = 'declined') then
    return public.battle_json(b);
  end if;

  if b.status <> 'pending' or b.created_at < now() - make_interval(secs => public.battle_pending_seconds()) then
    raise exception using message = 'BAD_INPUT', detail = 'Provocarea nu mai așteaptă un răspuns.';
  end if;

  if p_accept then
    update public.battles
    set status = 'active', current_q = 0,
        q_ends_at = now() + make_interval(secs => public.battle_intro_seconds() + b.q_seconds),
        updated_at = now()
    where id = b.id returning * into b;
  else
    update public.battles set status = 'declined', updated_at = now()
    where id = b.id returning * into b;
  end if;

  return public.battle_json(b);
end $$;

-- ═══ răspunsul: punctat după durata aleasă ═══════════════════════════════
create or replace function public.submit_answer(p_battle uuid, p_idx integer, p_choice integer)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  b         public.battles := public.battle_for_me(p_battle);
  v_correct smallint;
  v_left    double precision;
  v_points  integer := 0;
begin
  if p_choice is null or p_choice not between 0 and 3 then
    raise exception using message = 'BAD_INPUT', detail = 'Variantă invalidă.';
  end if;

  select * into b from public.battles where id = b.id for share;

  if b.status <> 'active' or b.q_ends_at is null or p_idx is distinct from b.current_q then
    raise exception using message = 'BAD_INPUT', detail = 'Runda s-a încheiat.';
  end if;
  if now() < b.q_ends_at - make_interval(secs => b.q_seconds) then
    raise exception using message = 'BAD_INPUT', detail = 'Runda n-a început încă.';
  end if;
  if now() > b.q_ends_at + public.battle_answer_grace() then
    raise exception using message = 'BAD_INPUT', detail = 'Timpul a expirat.';
  end if;

  select q.correct into v_correct
  from public.battle_rounds r join public.questions q on q.id = r.question_id
  where r.battle_id = b.id and r.idx = b.current_q;

  if p_choice = v_correct then
    v_left := greatest(0, least(b.q_seconds, extract(epoch from (b.q_ends_at - least(now(), b.q_ends_at)))));
    v_points := round(500 + 500 * v_left / b.q_seconds);
  end if;

  insert into public.battle_answers (battle_id, idx, user_id, team_id, choice, points, answered_at)
  values (b.id, b.current_q, auth.uid(), case when b.mode = 'team' then public.my_team() end,
          p_choice, v_points, least(now(), b.q_ends_at))
  on conflict (battle_id, idx, user_id) do nothing;

  return jsonb_build_object('ok', true);
end $$;

-- ═══ boții: răspund în fereastra rundei, cel târziu când se termină runda ═
-- p_ends_at = sfârșitul programat al rundei (de aici se socotește timpul rămas);
-- p_cut     = când s-a terminat de fapt (mai devreme, dacă au răspuns toți oamenii).
drop function if exists public.battle_bot_answers(uuid, integer, timestamptz);

create function public.battle_bot_answers(p_battle uuid, p_idx integer, p_ends_at timestamptz, p_cut timestamptz)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_secs    integer;
  v_correct smallint;
  bot       record;
  v_ok      boolean;
  v_after   double precision; -- secunde de la începutul rundei
  v_choice  smallint;
  v_start   timestamptz;
  v_at      timestamptz;
begin
  select q_seconds into v_secs from public.battles where id = p_battle;
  v_start := p_ends_at - make_interval(secs => v_secs);

  select q.correct into v_correct
  from public.battle_rounds r join public.questions q on q.id = r.question_id
  where r.battle_id = p_battle and r.idx = p_idx;

  for bot in
    select tm.user_id, tm.team_id
    from public.battles b join public.team_members tm on tm.team_id in (b.team_a, b.team_b)
    where b.id = p_battle and b.mode = 'team' and public.is_bot(tm.user_id)
    union all
    select u.user_id, null::uuid
    from public.battles b cross join lateral (values (b.player_a), (b.player_b)) as u(user_id)
    where b.id = p_battle and b.mode = 'solo' and public.is_bot(u.user_id)
  loop
    v_ok := public.battle_rand(p_battle || ':' || p_idx || ':' || bot.user_id || ':ok') < public.battle_bot_accuracy();
    -- între 2 s de la start și 2 s înainte de final (la 15 s: 2–13 s, ca înainte)
    v_after := 2 + public.battle_rand(p_battle || ':' || p_idx || ':' || bot.user_id || ':t') * greatest(0, v_secs - 4);
    v_at := least(v_start + make_interval(secs => v_after), p_cut);
    v_choice := case when v_ok then v_correct
                     else ((v_correct + 1 + floor(public.battle_rand(p_battle || ':' || p_idx || ':' || bot.user_id || ':w') * 3)::int) % 4)::smallint end;

    insert into public.battle_answers (battle_id, idx, user_id, team_id, choice, points, answered_at)
    values (
      p_battle, p_idx, bot.user_id, bot.team_id, v_choice,
      case when v_ok
           then round(500 + 500 * greatest(0, least(v_secs, extract(epoch from (p_ends_at - v_at)))) / v_secs)
           else 0 end,
      v_at
    )
    on conflict (battle_id, idx, user_id) do nothing;
  end loop;
end $$;

-- ═══ au răspuns toți oamenii la runda curentă? ═══════════════════════════
-- Oamenii = membrii (ne-boți) ai celor două echipe acum, sau cei doi jucători la 1 vs 1.
-- Fără niciun om (n-ar trebui să existe) -> false: runda merge până la final.
create or replace function public.battle_round_done(b public.battles) returns boolean
language sql stable security definer set search_path = ''
as $$
  with people as (
    select tm.user_id from public.team_members tm
    where b.mode = 'team' and tm.team_id in (b.team_a, b.team_b)
    union
    select u.user_id from (values (b.player_a), (b.player_b)) as u(user_id)
    where b.mode = 'solo' and u.user_id is not null
  ),
  humans as (
    select user_id from people where not public.is_bot(user_id)
  )
  select exists (select 1 from humans)
     and not exists (
       select 1 from humans h
       where not exists (
         select 1 from public.battle_answers a
         where a.battle_id = b.id and a.idx = b.current_q and a.user_id = h.user_id
       )
     )
$$;

-- ═══ battle_next: avansează la final de timp SAU când au răspuns toți ════
create or replace function public.battle_next(p_battle uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  b         public.battles := public.battle_for_me(p_battle, true); -- for update: primul apel câștigă
  v_correct smallint;
  v_start   timestamptz;
  v_end     timestamptz; -- când s-a terminat de fapt runda
begin
  -- adversarul e bot: acceptă singur după câteva secunde
  if b.status = 'pending'
     and ((b.mode = 'team' and public.team_is_bot(b.team_b)) or (b.mode = 'solo' and public.is_bot(b.player_b)))
     and now() >= b.created_at + public.battle_bot_accept_after() then
    v_start := b.created_at + public.battle_bot_accept_after();
    update public.battles
    set status = 'active', current_q = 0,
        q_ends_at = v_start + make_interval(secs => public.battle_intro_seconds() + b.q_seconds),
        updated_at = now()
    where id = b.id returning * into b;
  end if;

  if b.status = 'pending' and b.created_at < now() - make_interval(secs => public.battle_pending_seconds()) then
    update public.battles set status = 'declined', updated_at = now() where id = b.id returning * into b;
  end if;

  while b.status = 'active' and b.q_ends_at is not null
        and (now() >= b.q_ends_at
             or (now() >= b.q_ends_at - make_interval(secs => b.q_seconds) and public.battle_round_done(b))) loop
    v_end := least(now(), b.q_ends_at);
    perform public.battle_bot_answers(b.id, b.current_q, b.q_ends_at, v_end);

    select q.correct into v_correct
    from public.battle_rounds r join public.questions q on q.id = r.question_id
    where r.battle_id = b.id and r.idx = b.current_q;

    if b.mode = 'solo' then
      b.score_a := b.score_a + public.battle_round_player(b.id, b.current_q, b.player_a);
      b.score_b := b.score_b + public.battle_round_player(b.id, b.current_q, b.player_b);
    else
      b.score_a := b.score_a + public.battle_round_score(b.id, b.current_q, b.team_a);
      b.score_b := b.score_b + public.battle_round_score(b.id, b.current_q, b.team_b);
    end if;
    b.last_reveal := jsonb_build_object('idx', b.current_q, 'correct', v_correct);

    if b.current_q + 1 >= b.total_q then
      b.status := 'finished';
      b.q_ends_at := null;
      if b.mode = 'solo' then
        b.winner_player := case when b.score_a > b.score_b then b.player_a when b.score_b > b.score_a then b.player_b end;
      else
        b.winner := case when b.score_a > b.score_b then b.team_a when b.score_b > b.score_a then b.team_b end;
      end if;
    else
      b.current_q := b.current_q + 1;
      -- runda următoare pornește după reveal, socotit de la sfârșitul real al rundei
      b.q_ends_at := v_end + make_interval(secs => public.battle_reveal_seconds() + b.q_seconds);
    end if;

    update public.battles
    set status = b.status, current_q = b.current_q, q_ends_at = b.q_ends_at, score_a = b.score_a,
        score_b = b.score_b, winner = b.winner, winner_player = b.winner_player,
        last_reveal = b.last_reveal, updated_at = now()
    where id = b.id;

    if b.status = 'finished' and b.mode = 'team' then
      update public.teams set score = score + b.score_a where id = b.team_a;
      update public.teams set score = score + b.score_b where id = b.team_b;
    end if;
  end loop;

  return public.battle_json(b);
end $$;

-- ═══ drepturi ════════════════════════════════════════════════════════════
revoke execute on function public.battle_check_settings(integer, integer) from public, anon, authenticated;
revoke execute on function public.battle_round_done(public.battles) from public, anon, authenticated;
revoke execute on function public.battle_bot_answers(uuid, integer, timestamptz, timestamptz) from public, anon, authenticated;
revoke execute on function public.battle_json(public.battles) from public, anon, authenticated;

revoke execute on function public.battle_challenge(uuid, integer, integer) from public, anon;
revoke execute on function public.battle_challenge_player(uuid, integer, integer) from public, anon;
grant execute on function public.battle_challenge(uuid, integer, integer) to authenticated;
grant execute on function public.battle_challenge_player(uuid, integer, integer) to authenticated;
