-- Sondajul „Pe cine vrei să vezi diseară?”: scene, program, publicul așteptat și voturile.
-- Clientul nu citește și nu scrie voturi direct: votează prin vote_tonight() și primește doar agregate prin
-- tonight_crowd(). Aceeași formulă ca src/features/tonight/crowd.ts (mock-ul și testele).
-- Datele statice vin din src/data/festivals/<id>/lineup.json, prin supabase/seeds/lineup.sql (npm run seed:lineup).
--
-- Depinde de: festivals, profiles (profiles_tickets), queues / positions (map), is_bot() (battle_bots).

-- ─── scene ───────────────────────────────────────────────────────────────
create table if not exists public.stages (
  id           text primary key,
  festival_id  text not null references public.festivals (id),
  name         text not null,
  capacity     integer not null check (capacity > 0),
  -- poziția pe imaginea hărții, în pixeli (ca anchor-ul cozilor)
  x            double precision not null,
  y            double precision not null
);

create index if not exists stages_festival_idx on public.stages (festival_id);

-- ─── program: cine cântă, unde, în a câta zi și la ce oră ───────────────
-- day = ziua festivalului, de la 1 (zilele trebuie să fie 1..n, vezi festival_tonight)
create table if not exists public.lineup (
  festival_id  text not null references public.festivals (id),
  day          smallint not null check (day >= 1),
  artist_id    text not null,
  artist_name  text not null,
  stage_id     text not null references public.stages (id) on delete cascade,
  starts_at    time not null,
  primary key (festival_id, day, artist_id)
);

-- ─── publicul așteptat pe zi ─────────────────────────────────────────────
create table if not exists public.expected_attendance (
  festival_id  text not null references public.festivals (id),
  day          smallint not null check (day >= 1),
  people       integer not null check (people > 0),
  primary key (festival_id, day)
);

-- date publice: oricine le citește, nimeni nu le scrie din client
alter table public.stages enable row level security;
alter table public.lineup enable row level security;
alter table public.expected_attendance enable row level security;
drop policy if exists "stages readable" on public.stages;
drop policy if exists "lineup readable" on public.lineup;
drop policy if exists "attendance readable" on public.expected_attendance;
create policy "stages readable" on public.stages for select using (true);
create policy "lineup readable" on public.lineup for select using (true);
create policy "attendance readable" on public.expected_attendance for select using (true);
revoke insert, update, delete on public.stages, public.lineup, public.expected_attendance from anon, authenticated;
grant select on public.stages, public.lineup, public.expected_attendance to anon, authenticated;

-- ─── voturi: maximum 3 pe zi, câte un rând pe artist ────────────────────
-- day = ziua calendaristică (ora României) în care s-a votat. Se șterg odată cu profilul.
create table if not exists public.lineup_votes (
  user_id      uuid not null references public.profiles (id) on update cascade on delete cascade,
  festival_id  text not null references public.festivals (id),
  day          date not null,
  artist_id    text not null,
  created_at   timestamptz not null default now(),
  primary key (user_id, day, artist_id)
);

create index if not exists lineup_votes_day_idx on public.lineup_votes (festival_id, day);

-- RLS fără nicio politică + fără grant: niciun select / insert direct din client, doar prin funcțiile de mai jos.
alter table public.lineup_votes enable row level security;
revoke all on public.lineup_votes from anon, authenticated;

-- ─── festival_tonight ────────────────────────────────────────────────────
-- A câta zi din program se cântă azi (day_index, 1..n) și data de azi (ora României).
-- În timpul festivalului e chiar ziua lui; înainte și după, programul se reia ciclic, ca demo-ul să aibă
-- mereu un „diseară”. Ca tonightDayIndex() din crowd.ts. Niciun rând dacă festivalul nu are program.
create or replace function public.festival_tonight(p_festival text)
returns table (day_index smallint, on_date date)
language sql stable security definer set search_path = ''
as $$
  with today as (
    select (now() at time zone 'Europe/Bucharest')::date as d
  ),
  n as (
    select count(distinct l.day)::integer as days from public.lineup l where l.festival_id = p_festival
  )
  select
    ((((today.d - f.starts_on) % n.days) + n.days) % n.days + 1)::smallint as day_index,
    today.d as on_date
  from public.festivals f, n, today
  where f.id = p_festival
    and n.days > 0
$$;

-- ─── vote_tonight ────────────────────────────────────────────────────────
-- request: 1–3 artist_id care cântă azi în festivalul tău. Revotul înlocuiește votul de azi.
-- response: {"ok": true}. erori: UNAUTHENTICATED | BAD_INPUT
create or replace function public.vote_tonight(p_artists text[])
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_me     public.profiles;
  v_day    smallint;
  v_date   date;
  v_picks  text[];
begin
  -- blocăm profilul: două voturi trimise deodată nu pot lăsa mai mult de 3 rânduri
  select * into v_me from public.profiles where id = auth.uid() for update;
  if v_me.id is null then
    raise exception using message = 'UNAUTHENTICATED', detail = 'Nu ai profil.';
  end if;

  select array_agg(distinct a) into v_picks
  from unnest(coalesce(p_artists, '{}'::text[])) a
  where a is not null and a <> '';
  if coalesce(cardinality(v_picks), 0) not between 1 and 3 then
    raise exception using message = 'BAD_INPUT', detail = 'Alege între 1 și 3 artiști.';
  end if;

  select t.day_index, t.on_date into v_day, v_date from public.festival_tonight(v_me.festival_id) t;
  if v_day is null then
    raise exception using message = 'BAD_INPUT', detail = 'Festivalul tău nu are program azi.';
  end if;

  if exists (
    select 1 from unnest(v_picks) a
    where not exists (
      select 1 from public.lineup l
      where l.festival_id = v_me.festival_id and l.day = v_day and l.artist_id = a
    )
  ) then
    raise exception using message = 'BAD_INPUT', detail = 'Poți vota doar artiști care cântă azi.';
  end if;

  delete from public.lineup_votes where user_id = v_me.id and day = v_date;
  insert into public.lineup_votes (user_id, festival_id, day, artist_id)
  select v_me.id, v_me.festival_id, v_date, a from unnest(v_picks) a;

  return jsonb_build_object('ok', true);
end
$$;

-- ─── tonight_crowd ───────────────────────────────────────────────────────
-- Pentru fiecare concert de azi, doar agregate (niciun vot individual, nicio identitate):
--   share            = (voturi + 30 × fani / profiluri) / (răspunsuri + 30), maximum 1
--                      (fani = profilurile din festival care au artistul în profiles.artists)
--   estimated_people = share × expected_attendance, rotunjit la sute; null sub 20 de răspunsuri azi
--   level            = față de capacitatea scenei, cu pragurile de la queue_density (0.35 / 0.65 / 0.9)
--   arrive_early_min = 0 / 10 / 25 / 45 după level
--   mine             = l-a ales cel care întreabă (doar votul lui)
-- Boții din seed votează doar în demo: cei care stau la o coadă cu demo_crowd. Votul lor nu se scrie nicăieri,
-- se calculează aici, determinist pe zi (ca botPicks din crowd.ts): ca un om, fiecare alege 1–3 artiști, întâi pe
-- cei din profilul lui, apoi completează. Rândurile de boți din lineup_votes (dacă ar exista) nu se numără de două ori.
create or replace function public.tonight_crowd(p_festival text)
returns table (
  day date, festival_day smallint, artist_id text, artist_name text,
  stage_id text, stage_name text, stage_x double precision, stage_y double precision,
  starts_at text, share numeric, estimated_people integer, level text, arrive_early_min integer,
  mine boolean, enough boolean
)
language sql stable security definer set search_path = ''
as $$
  with t as (
    select ft.day_index, ft.on_date from public.festival_tonight(p_festival) ft
    where auth.uid() is not null
  ),
  att as (
    select a.people from public.expected_attendance a, t
    where a.festival_id = p_festival and a.day = t.day_index
  ),
  tonight as (
    select l.artist_id, l.artist_name, l.starts_at, s.id as stage_id, s.name as stage_name, s.capacity, s.x, s.y
    from t
    join public.lineup l on l.festival_id = p_festival and l.day = t.day_index
    join public.stages s on s.id = l.stage_id
  ),
  human_votes as (
    select v.user_id, v.artist_id
    from t
    join public.lineup_votes v on v.festival_id = p_festival and v.day = t.on_date
    where not public.is_bot(v.user_id)
  ),
  bot_scored as (
    select
      p.id as user_id, tn.artist_id,
      exists (select 1 from unnest(p.artists) a where lower(a) = lower(tn.artist_name)) as fan,
      abs(hashtext(p.id::text || ':' || t.on_date::text || ':' || tn.artist_id)::bigint) as h,
      1 + abs(hashtext(p.id::text || ':' || t.on_date::text)::bigint) % 3 as k
    from t
    join public.profiles p on p.festival_id = p_festival
    join public.positions po on po.user_id = p.id
    join public.queues q on q.id = po.queue_id and q.demo_crowd
    cross join tonight tn
    where public.is_bot(p.id)
  ),
  bot_ranked as (
    select
      b.user_id, b.artist_id, b.k,
      row_number() over (partition by b.user_id order by b.fan desc, b.h) as rk
    from bot_scored b
  ),
  all_votes as (
    select hv.user_id, hv.artist_id from human_votes hv
    union all
    select br.user_id, br.artist_id from bot_ranked br where br.rk <= br.k
  ),
  resp as (
    select count(distinct av.user_id)::integer as n from all_votes av
  ),
  pop as (
    select count(*)::integer as total from public.profiles p where p.festival_id = p_festival
  ),
  calc as (
    select
      tn.*,
      least(1.0, (
        (select count(*) from all_votes av where av.artist_id = tn.artist_id)
        + 30.0 * case when pop.total > 0 then
            (select count(*) from public.profiles p
              where p.festival_id = p_festival
                and exists (select 1 from unnest(p.artists) a where lower(a) = lower(tn.artist_name)))::numeric / pop.total
          else 0 end
      ) / (resp.n + 30.0)) as share
    from tonight tn, pop, resp
  ),
  sized as (
    select
      c.*,
      round(c.share * coalesce((select people from att), 0) / 100.0) * 100 as people
    from calc c
  ),
  leveled as (
    select
      s.*,
      case
        when s.people / s.capacity < 0.35 then 'low'
        when s.people / s.capacity < 0.65 then 'medium'
        when s.people / s.capacity < 0.9 then 'high'
        else 'packed'
      end as lvl
    from sized s
  )
  select
    t.on_date as day,
    t.day_index as festival_day,
    lv.artist_id,
    lv.artist_name,
    lv.stage_id,
    lv.stage_name,
    lv.x as stage_x,
    lv.y as stage_y,
    to_char(lv.starts_at, 'HH24:MI') as starts_at,
    round(lv.share, 3) as share,
    case when resp.n >= 20 and exists (select 1 from att) then lv.people::integer end as estimated_people,
    lv.lvl as level,
    case lv.lvl when 'low' then 0 when 'medium' then 10 when 'high' then 25 else 45 end as arrive_early_min,
    exists (
      select 1 from public.lineup_votes v
      where v.user_id = auth.uid() and v.day = t.on_date and v.artist_id = lv.artist_id
    ) as mine,
    resp.n >= 20 as enough
  from leveled lv, t, resp
  order by lv.starts_at, lv.stage_id
$$;

-- ─── drepturi ────────────────────────────────────────────────────────────
revoke execute on function public.festival_tonight(text) from public, anon, authenticated;
revoke execute on function public.vote_tonight(text[]) from public, anon;
revoke execute on function public.tonight_crowd(text) from public, anon;
grant execute on function public.vote_tonight(text[]) to authenticated;
grant execute on function public.tonight_crowd(text) to authenticated;
