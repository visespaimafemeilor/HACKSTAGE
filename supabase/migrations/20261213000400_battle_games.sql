-- Battle: cine provoacă alege și JOCUL, nu doar câte întrebări și câte secunde.
--
-- Jocurile stau în tabelul battle_games. Acum sunt două, amândouă cu întrebări cu 4 variante:
--   - 'trivia' : întrebările de până acum (implicit, ca battle-urile vechi);
--   - 'emoji'  : „Ghicește piesa după emoji” — întrebarea e un rând de emoji, variantele sunt piese.
-- Fiecare întrebare are jocul ei (questions.game), iar battle_pick_rounds alege doar din jocul battle-ului.
-- Restul (punctele, timpul, boții, runda care se termină când au răspuns toți) rămâne la fel.
--
-- Un joc nou (de ex. al treilea, la care lucrează Maria): un rând nou în battle_games, plus întrebările lui
-- cu game = id-ul jocului (scripts/gen-questions-seed.ts), plus id-ul în BattleGame / BATTLE_GAMES în aplicație.
--
-- battle_challenge și battle_challenge_player primesc p_game (opțional; null = 'trivia'). Semnătura se schimbă,
-- deci varianta veche se scoate întâi (altfel un apel fără p_game ar fi ambiguu). Corpurile sunt cele din
-- 20261212230100_battle_settings.sql (echipe) și 20261213000200_battle_friends.sql (1 vs 1), plus jocul.

-- ═══ jocurile ════════════════════════════════════════════════════════════
create table if not exists public.battle_games (
  id   text primary key check (id ~ '^[a-z][a-z0-9_]{1,23}$'),
  name text not null
);
alter table public.battle_games enable row level security;
revoke all on public.battle_games from anon, authenticated;

insert into public.battle_games (id, name) values
  ('trivia', 'Trivia'),
  ('emoji', 'Ghicește piesa după emoji')
on conflict (id) do update set name = excluded.name;

-- ═══ jocul fiecărei întrebări și al fiecărui battle ══════════════════════
alter table public.questions
  add column if not exists game text not null default 'trivia' references public.battle_games (id);
create index if not exists questions_game_festival_idx on public.questions (game, festival_id);

alter table public.battles
  add column if not exists game text not null default 'trivia' references public.battle_games (id);

/** BAD_INPUT dacă jocul nu există; null = 'trivia'. */
create or replace function public.battle_check_game(p_game text) returns text
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_game is null then
    return 'trivia';
  end if;
  if not exists (select 1 from public.battle_games where id = p_game) then
    raise exception using message = 'BAD_INPUT', detail = 'Jocul ales nu există.';
  end if;
  return p_game;
end $$;

-- ═══ întrebările battle-ului: doar din jocul lui ═════════════════════════
drop function if exists public.battle_pick_rounds(uuid, text, integer);

create function public.battle_pick_rounds(p_battle uuid, p_festival text, p_total integer, p_game text default 'trivia')
returns void
language plpgsql security definer set search_path = ''
as $$
declare n integer;
begin
  insert into public.battle_rounds (battle_id, idx, question_id)
  select p_battle, (row_number() over ()) - 1, id
  from (
    select q.id from public.questions q
    where q.game = coalesce(p_game, 'trivia')
      and (q.festival_id = p_festival or q.festival_id is null)
    order by (q.festival_id is null), random()
    limit p_total
  ) picked;
  get diagnostics n = row_count;
  if n < p_total then
    raise exception using message = 'BAD_INPUT', detail = 'Nu sunt destule întrebări pentru jocul ăsta. Alege mai puține întrebări.';
  end if;
end $$;

revoke execute on function public.battle_pick_rounds(uuid, text, integer, text) from public, anon, authenticated;

-- ═══ forma din contract: + game ══════════════════════════════════════════
create or replace function public.battle_json(b public.battles) returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'id', b.id, 'mode', b.mode, 'game', b.game,
    'team_a', coalesce(b.team_a, b.player_a), 'team_b', coalesce(b.team_b, b.player_b),
    'status', b.status, 'current_q', b.current_q, 'total_q', b.total_q, 'q_seconds', b.q_seconds,
    'q_ends_at', b.q_ends_at, 'score_a', b.score_a, 'score_b', b.score_b,
    'winner', coalesce(b.winner, b.winner_player), 'last_reveal', b.last_reveal
  )
$$;

-- ═══ provocările, cu jocul ales ══════════════════════════════════════════
drop function if exists public.battle_challenge(uuid, integer, integer);
drop function if exists public.battle_challenge_player(uuid, integer, integer);

create function public.battle_challenge(
  p_team uuid, p_total integer default null, p_seconds integer default null, p_game text default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  my_t  uuid := public.my_team();
  mine  public.teams;
  other public.teams;
  b     public.battles;
  game  text;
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
  game := public.battle_check_game(p_game);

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

  insert into public.battles (mode, festival_id, age_group, team_a, team_b, total_q, q_seconds, game)
  values ('team', mine.festival_id, mine.age_group, my_t, p_team,
          coalesce(p_total, 5), coalesce(p_seconds, public.battle_question_seconds()), game)
  returning * into b;

  perform public.battle_pick_rounds(b.id, mine.festival_id, b.total_q, b.game);
  return public.battle_json(b);
end $$;

create function public.battle_challenge_player(
  p_user uuid, p_total integer default null, p_seconds integer default null, p_game text default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me    public.profiles;
  other public.profiles;
  b     public.battles;
  game  text;
begin
  if auth.uid() is null then
    raise exception using message = 'UNAUTHENTICATED', detail = 'Nu ești autentificat.';
  end if;
  if p_user is null or p_user = auth.uid() then
    raise exception using message = 'BAD_INPUT', detail = 'Nu te poți provoca pe tine.';
  end if;
  perform public.battle_check_settings(p_total, p_seconds);
  game := public.battle_check_game(p_game);

  select * into me from public.profiles where id = auth.uid();
  select * into other from public.profiles where id = p_user;

  if me.age_group = '14_15' then
    raise exception using message = 'FORBIDDEN', detail = '1 vs 1 cu jucători din coadă e disponibil de la 16 ani.';
  end if;
  if other.id is null or other.festival_id <> me.festival_id or other.age_group <> me.age_group
     or other.age_group = '14_15' or (other.is_ghost and not public.is_my_friend(other.id)) then
    raise exception using message = 'FORBIDDEN', detail = 'Poți provoca doar jucători din festivalul și grupa ta de vârstă.';
  end if;

  perform pg_advisory_xact_lock(hashtext('battle-user:' || least(me.id, other.id)::text));
  perform pg_advisory_xact_lock(hashtext('battle-user:' || greatest(me.id, other.id)::text));

  if public.battle_busy(
       array(select team_id from public.team_members where user_id in (me.id, other.id)),
       array[me.id, other.id]) then
    raise exception using message = 'BAD_INPUT', detail = 'Unul dintre voi e deja într-un battle.';
  end if;

  insert into public.battles (mode, festival_id, age_group, player_a, player_b, total_q, q_seconds, game)
  values ('solo', me.festival_id, me.age_group, me.id, other.id,
          coalesce(p_total, 5), coalesce(p_seconds, public.battle_question_seconds()), game)
  returning * into b;

  perform public.battle_pick_rounds(b.id, me.festival_id, b.total_q, b.game);
  return public.battle_json(b);
end $$;

revoke execute on function public.battle_challenge(uuid, integer, integer, text) from public, anon;
revoke execute on function public.battle_challenge_player(uuid, integer, integer, text) from public, anon;
grant execute on function public.battle_challenge(uuid, integer, integer, text) to authenticated;
grant execute on function public.battle_challenge_player(uuid, integer, integer, text) to authenticated;
revoke execute on function public.battle_check_game(text) from public, anon, authenticated;
