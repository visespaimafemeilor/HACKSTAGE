-- 1 vs 1 și jucătorii solo pe hartă: aceleași reguli ca mock-ul de pe feature/solo-1v1.
--
-- Battle-uri:
--   - battles.mode: 'team' (echipă contra echipă) sau 'solo' (1 vs 1, între player_a și player_b);
--   - în forma din contract, la 'solo' câmpurile team_a / team_b / winner conțin id-uri de jucători;
--   - oricine (și cu echipă) poate provoca un jucător din festivalul și grupa lui, altfel FORBIDDEN;
--     14–15 nu joacă 1 vs 1 cu jucători din coadă (ca regula „fără hartă cu persoane”);
--   - un om e într-un singur battle odată (pe echipe sau 1 vs 1);
--   - 1 vs 1 nu intră în teams.score.
-- Hartă:
--   - player_markers(): jucătorii fără echipă din grupa ta, fără ghost, niciodată 14–15, la anchor-ul
--     cozii (NU poziția exactă), cu alias (cod de prieten) în loc de nume.
--
-- Depinde de 20261212190300_battle_bots.sql și 20261212140000_map.sql. Înlocuiește funcțiile de battle.

-- ─── schema ──────────────────────────────────────────────────────────────
alter table public.battles
  add column mode text not null default 'team' check (mode in ('team', 'solo')),
  add column player_a uuid references public.profiles (id) on update cascade on delete cascade,
  add column player_b uuid references public.profiles (id) on update cascade on delete cascade,
  add column winner_player uuid references public.profiles (id) on update cascade on delete set null,
  alter column team_a drop not null,
  alter column team_b drop not null,
  add constraint battles_sides check (
    (mode = 'team' and team_a is not null and team_b is not null and player_a is null and player_b is null)
    or (mode = 'solo' and player_a is not null and player_b is not null and player_a <> player_b
        and team_a is null and team_b is null)
  );

create index battles_player_a_idx on public.battles (player_a, status);
create index battles_player_b_idx on public.battles (player_b, status);

-- la 1 vs 1 răspunsul nu ține de o echipă
alter table public.battle_answers alter column team_id drop not null;

-- vezi battle-urile echipei tale și pe cele 1 vs 1 în care joci (+ aceeași grupă, a doua barieră din RLS)
drop policy "my battles" on public.battles;
create policy "my battles" on public.battles for select
  using ((public.my_team() in (team_a, team_b) or auth.uid() in (player_a, player_b))
         and age_group = public.my_age_group());

-- ─── cod de prieten (alias pe hartă) ────────────────────────────────────
-- QU-XXXX din md5(id), fără caractere care se confundă (0/O, 1/I).
create or replace function public.friend_code(p_user uuid) returns text
language sql immutable set search_path = ''
as $$
  select 'QU-' || string_agg(substr('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', (get_byte(decode(md5(p_user::text), 'hex'), i) % 32) + 1, 1), '' order by i)
  from generate_series(0, 3) i
$$;

-- ─── forma Battle din contract ───────────────────────────────────────────
create or replace function public.battle_json(b public.battles) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'id', b.id, 'mode', b.mode,
    'team_a', coalesce(b.team_a, b.player_a), 'team_b', coalesce(b.team_b, b.player_b),
    'status', b.status, 'current_q', b.current_q, 'total_q', b.total_q, 'q_ends_at', b.q_ends_at,
    'score_a', b.score_a, 'score_b', b.score_b,
    'winner', coalesce(b.winner, b.winner_player), 'last_reveal', b.last_reveal
  )
$$;

/** De ce parte e utilizatorul curent: 'a', 'b' sau null. */
create or replace function public.battle_my_side(b public.battles) returns text
language sql stable security definer set search_path = ''
as $$
  select case
    when b.mode = 'solo' then case when auth.uid() = b.player_a then 'a' when auth.uid() = b.player_b then 'b' end
    else case when public.my_team() = b.team_a then 'a' when public.my_team() = b.team_b then 'b' end
  end
$$;

create or replace function public.battle_for_me(p_battle uuid, p_lock boolean default false)
returns public.battles
language plpgsql security definer set search_path = ''
as $$
declare
  b public.battles;
begin
  if auth.uid() is null then
    raise exception using message = 'UNAUTHENTICATED', detail = 'Nu ești autentificat.';
  end if;
  if p_lock then
    select * into b from public.battles where id = p_battle for update;
  else
    select * into b from public.battles where id = p_battle;
  end if;
  if b.id is null or public.battle_my_side(b) is null then
    raise exception using message = 'FORBIDDEN', detail = 'Battle-ul nu există sau nu e al tău.';
  end if;
  return b;
end $$;

/**
 * Expiră provocările vechi, apoi spune dacă vreuna dintre echipe sau vreunul dintre oameni e deja
 * într-un battle (pe echipe sau 1 vs 1) care așteaptă sau e în desfășurare.
 */
create or replace function public.battle_busy(p_teams uuid[], p_users uuid[]) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  update public.battles set status = 'declined', updated_at = now()
  where status = 'pending' and created_at < now() - make_interval(secs => public.battle_pending_seconds())
    and (team_a = any(p_teams) or team_b = any(p_teams) or player_a = any(p_users) or player_b = any(p_users));

  return exists (
    select 1 from public.battles x
    where (x.team_a = any(p_teams) or x.team_b = any(p_teams) or x.player_a = any(p_users) or x.player_b = any(p_users))
      and (x.status = 'pending' or (x.status = 'active' and x.q_ends_at > now() - interval '30 seconds'))
  );
end $$;

/** 5 întrebări la întâmplare pentru un battle nou: ale festivalului, apoi generale. */
create or replace function public.battle_pick_rounds(p_battle uuid, p_festival text, p_total integer) returns void
language plpgsql security definer set search_path = ''
as $$
declare n integer;
begin
  insert into public.battle_rounds (battle_id, idx, question_id)
  select p_battle, (row_number() over ()) - 1, id
  from (
    select q.id from public.questions q
    where q.festival_id = p_festival or q.festival_id is null
    order by (q.festival_id is null), random()
    limit p_total
  ) picked;
  get diagnostics n = row_count;
  if n < p_total then
    raise exception using message = 'BAD_INPUT', detail = 'Nu sunt destule întrebări pentru un battle.';
  end if;
end $$;

-- ─── battle_challenge (pe echipe) ────────────────────────────────────────
create or replace function public.battle_challenge(p_team uuid)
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

  select * into mine from public.teams where id = my_t;
  select * into other from public.teams where id = p_team;
  if other.id is null or other.festival_id <> mine.festival_id or other.age_group <> mine.age_group then
    raise exception using message = 'FORBIDDEN', detail = 'Poți provoca doar echipe din festivalul și grupa ta de vârstă.';
  end if;

  perform pg_advisory_xact_lock(hashtext('battle-team:' || least(my_t, p_team)::text));
  perform pg_advisory_xact_lock(hashtext('battle-team:' || greatest(my_t, p_team)::text));

  -- nici echipele, nici vreun membru (într-un 1 vs 1) nu pot fi deja într-un battle
  if public.battle_busy(array[my_t, p_team],
       array(select user_id from public.team_members where team_id in (my_t, p_team))) then
    raise exception using message = 'BAD_INPUT', detail = 'Una dintre echipe e deja într-un battle.';
  end if;

  insert into public.battles (mode, festival_id, age_group, team_a, team_b)
  values ('team', mine.festival_id, mine.age_group, my_t, p_team)
  returning * into b;
  perform public.battle_pick_rounds(b.id, mine.festival_id, b.total_q);
  return public.battle_json(b);
end $$;

-- ─── battle_challenge_player (1 vs 1) ────────────────────────────────────
-- request : {"p_user": "<id-ul jucătorului>"}
-- response: Battle cu mode 'solo', status 'pending' (team_a = tu, team_b = adversarul)
-- erori   : FORBIDDEN (alt festival / altă grupă / 14–15 / ghost / nu există), BAD_INPUT (tu însuți, ocupat)
create or replace function public.battle_challenge_player(p_user uuid)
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

  select * into me from public.profiles where id = auth.uid();
  select * into other from public.profiles where id = p_user;
  if me.age_group = '14_15' then
    raise exception using message = 'FORBIDDEN', detail = '1 vs 1 cu jucători din coadă e disponibil de la 16 ani.';
  end if;
  -- regula de vârstă (hard). Un jucător care nu există sau e în ghost mode primește același mesaj.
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

  insert into public.battles (mode, festival_id, age_group, player_a, player_b)
  values ('solo', me.festival_id, me.age_group, me.id, other.id)
  returning * into b;
  perform public.battle_pick_rounds(b.id, me.festival_id, b.total_q);
  return public.battle_json(b);
end $$;

-- ─── battle_respond ──────────────────────────────────────────────────────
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
        q_ends_at = now() + make_interval(secs => public.battle_intro_seconds() + public.battle_question_seconds()),
        updated_at = now()
    where id = b.id returning * into b;
  else
    update public.battles set status = 'declined', updated_at = now()
    where id = b.id returning * into b;
  end if;
  return public.battle_json(b);
end $$;

-- ─── submit_answer ───────────────────────────────────────────────────────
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
  values (b.id, b.current_q, auth.uid(), case when b.mode = 'team' then public.my_team() end,
          p_choice, v_points, least(now(), b.q_ends_at))
  on conflict (battle_id, idx, user_id) do nothing;

  return jsonb_build_object('ok', true);
end $$;

-- ─── punctajul unui jucător pe o rundă (1 vs 1) ─────────────────────────
create or replace function public.battle_round_player(p_battle uuid, p_idx integer, p_user uuid)
returns integer
language sql stable set search_path = ''
as $$
  select coalesce((select points from public.battle_answers
                   where battle_id = p_battle and idx = p_idx and user_id = p_user), 0)
$$;

-- ─── răspunsurile boților (echipe și 1 vs 1) ────────────────────────────
create or replace function public.battle_bot_answers(p_battle uuid, p_idx integer, p_ends_at timestamptz)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_correct smallint;
  bot       record;
  v_ok      boolean;
  v_after   double precision;
  v_choice  smallint;
begin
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

-- ─── battle_next (echipe și 1 vs 1) ──────────────────────────────────────
create or replace function public.battle_next(p_battle uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  b         public.battles := public.battle_for_me(p_battle, true);
  v_correct smallint;
  v_start   timestamptz;
begin
  -- cine e provocat e bot (o echipă doar din boți sau, la 1 vs 1, un jucător bot): acceptă după 2,5 s
  if b.status = 'pending'
     and ((b.mode = 'team' and public.team_is_bot(b.team_b)) or (b.mode = 'solo' and public.is_bot(b.player_b)))
     and now() >= b.created_at + public.battle_bot_accept_after() then
    v_start := b.created_at + public.battle_bot_accept_after();
    update public.battles
    set status = 'active', current_q = 0,
        q_ends_at = v_start + make_interval(secs => public.battle_intro_seconds() + public.battle_question_seconds()),
        updated_at = now()
    where id = b.id returning * into b;
  end if;

  if b.status = 'pending' and b.created_at < now() - make_interval(secs => public.battle_pending_seconds()) then
    update public.battles set status = 'declined', updated_at = now() where id = b.id returning * into b;
  end if;

  while b.status = 'active' and b.q_ends_at is not null and now() >= b.q_ends_at loop
    perform public.battle_bot_answers(b.id, b.current_q, b.q_ends_at);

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
      b.q_ends_at := b.q_ends_at + make_interval(secs => public.battle_reveal_seconds() + public.battle_question_seconds());
    end if;

    update public.battles
    set status = b.status, current_q = b.current_q, q_ends_at = b.q_ends_at, score_a = b.score_a,
        score_b = b.score_b, winner = b.winner, winner_player = b.winner_player,
        last_reveal = b.last_reveal, updated_at = now()
    where id = b.id;

    -- clasamentul: doar battle-urile pe echipe, o singură dată
    if b.status = 'finished' and b.mode = 'team' then
      update public.teams set score = score + b.score_a where id = b.team_a;
      update public.teams set score = score + b.score_b where id = b.team_b;
    end if;
  end loop;

  return public.battle_json(b);
end $$;

-- ─── player_markers (hartă) ──────────────────────────────────────────────
-- Jucătorii fără echipă din festivalul și grupa celui care întreabă, fără ghost, niciodată 14–15
-- (nici cel care întreabă, nici cei afișați). Poziția = anchor-ul cozii, NU punctul exact, iar în loc
-- de nume se trimite alias-ul (codul de prieten). common = câți artiști aveți în comun.
create or replace function public.player_markers(p_festival text)
returns table (user_id uuid, alias text, queue_id text, x double precision, y double precision, common integer)
language sql stable security definer set search_path = ''
as $$
  with me as (
    select id, age_group, festival_id, artists from public.profiles where id = auth.uid()
  )
  select
    p.id as user_id,
    public.friend_code(p.id) as alias,
    q.id as queue_id,
    (q.anchor ->> 0)::double precision as x,
    (q.anchor ->> 1)::double precision as y,
    (select count(*) from unnest(p.artists) a where a = any(me.artists))::integer as common
  from me
  join public.profiles p
    on p.festival_id = me.festival_id and p.age_group = me.age_group and p.id <> me.id
   and not p.is_ghost and p.age_group <> '14_15'
  join public.positions po on po.user_id = p.id
  join public.queues q on q.id = po.queue_id
  where me.age_group <> '14_15'
    and me.festival_id = p_festival
    and not exists (select 1 from public.team_members tm where tm.user_id = p.id)
  order by common desc, alias
$$;

-- ─── drepturi ────────────────────────────────────────────────────────────
revoke execute on function public.battle_my_side(public.battles) from public, anon, authenticated;
revoke execute on function public.battle_busy(uuid[], uuid[]) from public, anon, authenticated;
revoke execute on function public.battle_pick_rounds(uuid, text, integer) from public, anon, authenticated;
revoke execute on function public.battle_round_player(uuid, integer, uuid) from public, anon, authenticated;
revoke execute on function public.battle_json(public.battles) from public, anon, authenticated;
revoke execute on function public.battle_for_me(uuid, boolean) from public, anon, authenticated;
revoke execute on function public.battle_bot_answers(uuid, integer, timestamptz) from public, anon, authenticated;

revoke execute on function public.battle_challenge_player(uuid) from public, anon;
revoke execute on function public.player_markers(text) from public, anon;
grant execute on function public.battle_challenge_player(uuid) to authenticated;
grant execute on function public.player_markers(text) to authenticated;
-- friend_code e o funcție pură, fără date: o poate folosi și clientul (ex. „Codul tău”)
grant execute on function public.friend_code(uuid) to authenticated;
