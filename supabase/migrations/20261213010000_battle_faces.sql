-- Battle: al treilea joc, „Ghicește artistul” (game = 'face'). Jucătorii văd o porțiune decupată din fața unui
-- artist din line-up și aleg din 4 variante cine e. Se sprijină pe jocurile din 20261213000400_battle_games.sql:
-- un rând nou în battle_games, întrebările cu questions.game = 'face', iar battle_challenge /
-- battle_challenge_player (p_game) și battle_pick_rounds rămân cum sunt.
--
-- Ce adaugă:
-- 1. questions.image: calea pozei decupate în bucket-ul artist-faces, „<festival>/<id>.webp” (ex. nibiru/f001.webp).
--    Doar întrebările 'face' au poză, și toate au una. Numele fișierului e id-ul întrebării, niciodată numele
--    artistului. Răspunsul corect (correct) rămâne doar aici, ca la celelalte jocuri.
-- 2. battle_question trimite și „game” și „image” (calea din bucket; null la trivia și emoji), tot fără „correct”.
--    Se poate cere în cele 3 s de intro / reveal, deci aplicația preîncarcă poza înainte de rundă.
-- 3. public_live_battles (proiectorul) trimite și jocul (doar numele lui, niciodată întrebarea sau poza).
-- 4. Bucket-ul artist-faces: public la citire (URL direct, pentru <img>), WebP, max 40 KB; fără politici pentru
--    anon / authenticated, deci scrie doar service role (care trece de RLS). Fără listare.
--
-- Depinde de 20261213000400_battle_games.sql și 20261212210100_public_leaderboard.sql.

-- ═══ jocul ═══════════════════════════════════════════════════════════════
insert into public.battle_games (id, name) values ('face', 'Ghicește artistul')
on conflict (id) do update set name = excluded.name;

-- ═══ poza întrebării ═════════════════════════════════════════════════════
alter table public.questions add column if not exists image text;
alter table public.questions drop constraint if exists questions_face_image;
alter table public.questions drop constraint if exists questions_image_path;
-- doar întrebările cu poze au poză, și toate au una
alter table public.questions add constraint questions_face_image check ((game = 'face') = (image is not null));
-- „<festival>/<id>.webp”, cu id-ul de forma f001: în calea pozei nu poate apărea numele artistului
alter table public.questions add constraint questions_image_path
  check (image is null or image ~ '^[a-z0-9-]+/[a-z]{0,2}[0-9]+\.webp$');

-- ═══ bucket-ul cu pozele decupate ════════════════════════════════════════
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('artist-faces', 'artist-faces', true, 40 * 1024, array['image/webp'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
-- Intenționat fără nicio politică pe storage.objects pentru acest bucket: anon / authenticated nu pot
-- încărca, șterge sau lista; citirea merge doar prin URL-ul public al fiecărui fișier.

-- ═══ întrebarea curentă: + game și calea pozei, tot fără correct ══════════
-- response: {"idx", "game", "text", "options", "image": "nibiru/f001.webp" | null, "ends_at"}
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
    'game', q.game,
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

revoke execute on function public.public_live_battles(text, text) from public;
grant execute on function public.public_live_battles(text, text) to anon, authenticated;
