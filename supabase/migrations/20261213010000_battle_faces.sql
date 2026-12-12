-- Battle: al doilea joc, „Ghicește artistul”. Jucătorii văd o porțiune decupată din fața unui artist din
-- lineup și aleg din 4 variante cine e. Quiz-ul rămâne jocul implicit și merge exact ca înainte.
--
-- 1. battles.game: 'quiz' (implicit) sau 'face'. NU se numește „mode”: battles.mode există deja și
--    înseamnă 'team' / 'solo' (20261212200400_battle_solo.sql). battle_json trimite și „game”.
-- 2. questions.kind ('quiz' implicit / 'face') și questions.image: calea pozei decupate în bucket-ul
--    artist-faces, „<festival>/<id>.webp” (ex. nibiru/f001.webp). Numele fișierului e id-ul întrebării,
--    niciodată numele artistului. Răspunsul corect (correct) rămâne doar aici, ca la quiz.
-- 3. Cine provoacă alege jocul: battle_challenge(p_team, p_total, p_seconds, p_game) și
--    battle_challenge_player(p_user, p_total, p_seconds, p_game). Variantele cu 3 parametri rămân (aplicațiile
--    vechi le apelează) și joacă quiz. battle_pick_rounds alege întrebările după jocul battle-ului.
-- 4. battle_question trimite și „kind” și „image” (calea din bucket, la 'face'), tot fără „correct”.
--    Se poate cere în cele 3 s de intro / reveal, deci aplicația preîncarcă poza înainte de rundă.
-- 5. public_live_battles (proiectorul) trimite și jocul.
-- 6. Bucket-ul artist-faces: public la citire (URL direct, pentru <img>), WebP, max 40 KB; fără politici
--    pentru anon / authenticated, deci scrie doar service role (care trece de RLS). Fără listare.
--
-- Depinde de 20261212230100_battle_settings.sql și 20261212210100_public_leaderboard.sql.

-- ═══ schema ══════════════════════════════════════════════════════════════
alter table public.battles
  add column if not exists game text not null default 'quiz';
alter table public.battles drop constraint if exists battles_game_check;
alter table public.battles add constraint battles_game_check check (game in ('quiz', 'face'));

alter table public.questions
  add column if not exists kind text not null default 'quiz',
  add column if not exists image text;
alter table public.questions drop constraint if exists questions_kind_check;
alter table public.questions drop constraint if exists questions_face_image;
alter table public.questions drop constraint if exists questions_image_path;
alter table public.questions add constraint questions_kind_check check (kind in ('quiz', 'face'));
-- doar întrebările cu poze au poză, și toate au una
alter table public.questions add constraint questions_face_image check ((kind = 'face') = (image is not null));
-- „<festival>/<id>.webp”, cu id-ul de forma f001: în calea pozei nu poate apărea numele artistului
alter table public.questions add constraint questions_image_path
  check (image is null or image ~ '^[a-z0-9-]+/[a-z]{0,2}[0-9]+\.webp$');

create index if not exists questions_festival_kind_idx on public.questions (festival_id, kind);

-- ═══ bucket-ul cu pozele decupate ════════════════════════════════════════
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('artist-faces', 'artist-faces', true, 40 * 1024, array['image/webp'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
-- Intenționat fără nicio politică pe storage.objects pentru acest bucket: anon / authenticated nu pot
-- încărca, șterge sau lista; citirea merge doar prin URL-ul public al fiecărui fișier.

-- ═══ limitele setărilor + jocul ══════════════════════════════════════════
/** BAD_INPUT dacă setările sau jocul nu sunt valide; null = valoarea implicită. */
create or replace function public.battle_check_settings(p_total integer, p_seconds integer, p_game text)
returns void
language plpgsql immutable set search_path = ''
as $$
begin
  perform public.battle_check_settings(p_total, p_seconds);
  if p_game is not null and p_game not in ('quiz', 'face') then
    raise exception using message = 'BAD_INPUT', detail = 'Alege Quiz sau Poze.';
  end if;
end $$;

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

-- ═══ întrebările, după jocul battle-ului ═════════════════════════════════
-- Aceeași semnătură ca înainte; jocul îl citește din battle (e deja inserat când se aleg rundele).
-- Quiz: ale festivalului, apoi generale. Poze: doar 'face' (întrebările generale sunt toate quiz).
create or replace function public.battle_pick_rounds(p_battle uuid, p_festival text, p_total integer) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  n      integer;
  v_game text;
begin
  select coalesce(b.game, 'quiz') into v_game from public.battles b where b.id = p_battle;

  insert into public.battle_rounds (battle_id, idx, question_id)
  select p_battle, (row_number() over ()) - 1, id
  from (
    select q.id from public.questions q
    where (q.festival_id = p_festival or q.festival_id is null)
      and q.kind = v_game
    order by (q.festival_id is null), random()
    limit p_total
  ) picked;
  get diagnostics n = row_count;
  if n < p_total then
    raise exception using message = 'BAD_INPUT', detail = case when v_game = 'face'
      then 'Nu sunt destule poze pentru atâtea întrebări. Alege mai puține.'
      else 'Nu sunt destule întrebări pentru un battle.' end;
  end if;
end $$;

-- ═══ provocările, cu jocul ales ══════════════════════════════════════════
-- Variantele noi au p_game fără valoare implicită: așa un apel cu 1–3 argumente ajunge, neambiguu, la
-- variantele vechi (care au implicite), iar PostgREST alege după numele parametrilor trimiși.
create or replace function public.battle_challenge(p_team uuid, p_total integer, p_seconds integer, p_game text)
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
  perform public.battle_check_settings(p_total, p_seconds, p_game);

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

  insert into public.battles (mode, game, festival_id, age_group, team_a, team_b, total_q, q_seconds)
  values ('team', coalesce(p_game, 'quiz'), mine.festival_id, mine.age_group, my_t, p_team,
          coalesce(p_total, 5), coalesce(p_seconds, public.battle_question_seconds()))
  returning * into b;

  perform public.battle_pick_rounds(b.id, mine.festival_id, b.total_q);
  return public.battle_json(b);
end $$;

create or replace function public.battle_challenge_player(p_user uuid, p_total integer, p_seconds integer, p_game text)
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
  perform public.battle_check_settings(p_total, p_seconds, p_game);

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

  insert into public.battles (mode, game, festival_id, age_group, player_a, player_b, total_q, q_seconds)
  values ('solo', coalesce(p_game, 'quiz'), me.festival_id, me.age_group, me.id, other.id,
          coalesce(p_total, 5), coalesce(p_seconds, public.battle_question_seconds()))
  returning * into b;

  perform public.battle_pick_rounds(b.id, me.festival_id, b.total_q);
  return public.battle_json(b);
end $$;

-- variantele de până acum: aceleași semnături, joacă quiz
create or replace function public.battle_challenge(p_team uuid, p_total integer default null, p_seconds integer default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  return public.battle_challenge(p_team, p_total, p_seconds, null::text);
end $$;

create or replace function public.battle_challenge_player(p_user uuid, p_total integer default null, p_seconds integer default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  return public.battle_challenge_player(p_user, p_total, p_seconds, null::text);
end $$;

-- ═══ întrebarea curentă: + kind și calea pozei, tot fără correct ══════════
-- response: {"idx", "kind": "quiz" | "face", "text", "options", "image": "nibiru/f001.webp" | null, "ends_at"}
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
    'kind', q.kind,
    'text', q.text,
    'options', to_jsonb(q.options),
    'image', q.image,
    'ends_at', b.q_ends_at
  );
end $$;

-- ═══ proiectorul: + jocul ════════════════════════════════════════════════
-- Tipul rezultatului se schimbă, deci funcția se recreează (aceiași parametri, aceleași drepturi).
drop function if exists public.public_live_battles(text, text);
create function public.public_live_battles(p_festival text, p_age_group text)
returns table (
  id uuid, current_q integer, total_q integer,
  a_id uuid, a_name text, a_color text, a_score integer,
  b_id uuid, b_name text, b_color text, b_score integer,
  game text
)
language sql stable security definer set search_path = ''
as $$
  select b.id, b.current_q, b.total_q,
         ta.id, ta.name, ta.color, b.score_a,
         tb.id, tb.name, tb.color, b.score_b,
         b.game
  from public.battles b
  join public.teams ta on ta.id = b.team_a
  join public.teams tb on tb.id = b.team_b
  where b.mode = 'team'
    and b.status = 'active'
    and b.festival_id = p_festival
    and b.age_group::text = p_age_group
    and b.q_ends_at > now() - interval '30 seconds'
  order by b.created_at desc
  limit 6
$$;

-- ═══ drepturi ════════════════════════════════════════════════════════════
revoke execute on function public.battle_check_settings(integer, integer, text) from public, anon, authenticated;
revoke execute on function public.battle_pick_rounds(uuid, text, integer) from public, anon, authenticated;
revoke execute on function public.battle_json(public.battles) from public, anon, authenticated;

revoke execute on function public.battle_challenge(uuid, integer, integer, text) from public, anon;
revoke execute on function public.battle_challenge_player(uuid, integer, integer, text) from public, anon;
grant execute on function public.battle_challenge(uuid, integer, integer, text) to authenticated;
grant execute on function public.battle_challenge_player(uuid, integer, integer, text) to authenticated;

revoke execute on function public.public_live_battles(text, text) from public;
grant execute on function public.public_live_battles(text, text) to anon, authenticated;
