-- Harta (BE-05): cozi, poziții, point-in-polygon și RPC-urile pentru hartă.
-- Clientul nu scrie direct în nicio tabelă de aici: poziția se salvează doar prin join_queue().
--
-- Depinde de 20261212091012_profiles_tickets.sql (festivals, profiles, age_group).
-- teams / team_members / my_age_group() / my_festival() / my_team() sunt definite și în
-- 20261212092857_teams_icebreaker.sql (feature/icebreaker). Aici apar cu definiții IDENTICE și
-- "if not exists" / "create or replace", ca harta să meargă și fără acea migrație. Migrația aceea are
-- timestamp mai vechi, deci la db reset rulează prima, iar aici nu se mai creează nimic.

-- ─── helper-e (identice cu cele din teams_icebreaker) ────────────────────
create or replace function public.my_age_group()
returns public.age_group
language sql stable security definer set search_path = ''
as $$ select age_group from public.profiles where id = auth.uid() $$;

create or replace function public.my_festival()
returns text
language sql stable security definer set search_path = ''
as $$ select festival_id from public.profiles where id = auth.uid() $$;

-- ─── echipe: schema minimă din plan, doar dacă lipsește ──────────────────
create table if not exists public.teams (
  id           uuid primary key default gen_random_uuid(),
  festival_id  text not null references public.festivals (id),
  queue_id     text not null,
  age_group    public.age_group not null,
  name         text not null,
  color        text not null,
  score        integer not null default 0,
  icebreaker   text,
  created_at   timestamptz not null default now()
);

create table if not exists public.team_members (
  user_id    uuid primary key references public.profiles (id) on update cascade on delete cascade,
  team_id    uuid not null references public.teams (id) on delete cascade,
  joined_at  timestamptz not null default now()
);

create index if not exists teams_queue_group_idx on public.teams (queue_id, age_group);
create index if not exists team_members_team_idx on public.team_members (team_id);

create or replace function public.my_team()
returns uuid
language sql stable security definer set search_path = ''
as $$ select team_id from public.team_members where user_id = auth.uid() $$;

-- Fără policy-uri pe teams aici: le definește teams_icebreaker (RLS activ = clientul nu vede nimic până atunci).
-- Același grant ca acolo: policy-ul de pe positions citește team_members, deci rolul trebuie să aibă select.
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
revoke all on public.teams, public.team_members from anon, authenticated;
grant select on public.teams, public.team_members to authenticated;

-- ─── point_in_polygon ────────────────────────────────────────────────────
-- Aceeași logică ca src/lib/geo.ts: ray casting, iar punctul de pe o muchie sau de pe un vârf e ÎNĂUNTRU.
-- poly = [[x, y], ...] în pixelii imaginii hărții (origine stânga-sus, y în jos), minimum 3 vârfuri.
create or replace function public.point_in_polygon(p_x double precision, p_y double precision, p_poly jsonb)
returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  n        int;
  i        int;
  j        int;
  xi       double precision;
  yi       double precision;
  xj       double precision;
  yj       double precision;
  v_cross  double precision;
  v_tol    double precision;
  v_inside boolean := false;
begin
  if p_x is null or p_y is null or p_poly is null or jsonb_typeof(p_poly) <> 'array' then
    return false;
  end if;
  n := jsonb_array_length(p_poly);
  if n < 3 then
    return false;
  end if;

  j := n - 1;
  for i in 0 .. n - 1 loop
    xi := (p_poly -> i ->> 0)::double precision;
    yi := (p_poly -> i ->> 1)::double precision;
    xj := (p_poly -> j ->> 0)::double precision;
    yj := (p_poly -> j ->> 1)::double precision;

    -- pe muchie = înăuntru (aceeași toleranță ca onSegment din geo.ts)
    v_cross := (xj - xi) * (p_y - yi) - (yj - yi) * (p_x - xi);
    v_tol := 1e-9 * (abs(xj - xi) + abs(yj - yi) + 1);
    if abs(v_cross) <= v_tol
       and p_x between least(xi, xj) - v_tol and greatest(xi, xj) + v_tol
       and p_y between least(yi, yj) - v_tol and greatest(yi, yj) + v_tol then
      return true;
    end if;

    if ((yi > p_y) <> (yj > p_y)) and p_x < (xj - xi) * (p_y - yi) / (yj - yi) + xi then
      v_inside := not v_inside;
    end if;
    j := i;
  end loop;

  return v_inside;
end
$$;

revoke execute on function public.point_in_polygon(double precision, double precision, jsonb) from public, anon, authenticated;

-- ─── cozi (date statice din src/data/festivals/<id>/queues.json, încărcate prin seed) ──
create table if not exists public.queues (
  id                    text primary key,
  festival_id           text not null references public.festivals (id),
  name                  text not null,
  type                  text not null check (type in ('entrance', 'tickets', 'food', 'bar', 'toilet', 'experience', 'shop', 'locker')),
  polygon               jsonb not null check (jsonb_typeof(polygon) = 'array' and jsonb_array_length(polygon) >= 3),
  anchor                jsonb not null check (jsonb_typeof(anchor) = 'array' and jsonb_array_length(anchor) = 2),
  capacity              integer not null check (capacity > 0),
  service_rate_per_min  numeric not null check (service_rate_per_min > 0),
  -- doar pentru demo: adaugă la numărătoare o mulțime simulată, deterministă în timp (vezi queue_density)
  demo_crowd            boolean not null default false
);

create index if not exists queues_festival_idx on public.queues (festival_id);

alter table public.queues enable row level security;
drop policy if exists "queues readable" on public.queues;
create policy "queues readable" on public.queues for select using (true);
revoke insert, update, delete on public.queues from anon, authenticated;

-- ─── poziții: unde stă fiecare om (un rând per utilizator) ──────────────
create table if not exists public.positions (
  user_id     uuid primary key references public.profiles (id) on update cascade on delete cascade,
  queue_id    text not null references public.queues (id) on delete cascade,
  x           double precision not null,
  y           double precision not null,
  updated_at  timestamptz not null default now()
);

create index if not exists positions_queue_idx on public.positions (queue_id);

alter table public.positions enable row level security;
drop policy if exists "pos self or teammate" on public.positions;
create policy "pos self or teammate" on public.positions for select
  using (user_id = auth.uid() or user_id in (select user_id from public.team_members where team_id = public.my_team()));

-- fără scrieri directe din client: doar join_queue()
revoke all on public.positions from anon, authenticated;
grant select on public.positions to authenticated;

-- ─── join_queue ──────────────────────────────────────────────────────────
-- request: queueId, x, y (pixeli pe imaginea hărții). response: {"ok": true}
-- erori (ca în claim_ticket: message = codul, detail = textul): UNAUTHENTICATED | BAD_INPUT | WRONG_FESTIVAL | NOT_IN_POLYGON
create or replace function public.join_queue(p_queue text, p_x double precision, p_y double precision)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_me public.profiles;
  v_q  public.queues;
begin
  select * into v_me from public.profiles where id = auth.uid();
  if v_me.id is null then
    raise exception using message = 'UNAUTHENTICATED', detail = 'Nu ai profil.';
  end if;

  if p_x is null or p_y is null or p_x = 'NaN'::double precision or p_y = 'NaN'::double precision
     or p_x in ('Infinity', '-Infinity') or p_y in ('Infinity', '-Infinity') then
    raise exception using message = 'BAD_INPUT', detail = 'Coordonate invalide.';
  end if;

  select * into v_q from public.queues where id = p_queue;
  if v_q.id is null or v_q.festival_id <> v_me.festival_id then
    raise exception using message = 'WRONG_FESTIVAL', detail = 'Coada nu e în festivalul tău.';
  end if;

  if not public.point_in_polygon(p_x, p_y, v_q.polygon) then
    raise exception using message = 'NOT_IN_POLYGON', detail = 'Punctul nu e în zona cozii.';
  end if;

  insert into public.positions (user_id, queue_id, x, y, updated_at)
  values (v_me.id, v_q.id, round(p_x::numeric, 1), round(p_y::numeric, 1), now())
  on conflict (user_id) do update
    set queue_id = excluded.queue_id, x = excluded.x, y = excluded.y, updated_at = excluded.updated_at;

  return jsonb_build_object('ok', true);
end
$$;

-- ─── queue_density ───────────────────────────────────────────────────────
-- Doar numere, fără identități: câți oameni sunt în fiecare coadă + nivel + timp estimat.
-- count = poziții reale (+ mulțimea simulată dacă demo_crowd, deterministă pe tick de 10 s:
-- două telefoane văd aceleași numere, iar harta se schimbă în timp).
-- level după count / capacity: < 0.35 low, < 0.65 medium, < 0.9 high, altfel packed (ca density.ts).
create or replace function public.queue_density(p_festival text)
returns table (queue_id text, count integer, level text, wait_min integer)
language sql stable security definer set search_path = ''
as $$
  with tick as (
    select floor(extract(epoch from now()) / 10)::bigint as t
  ),
  base as (
    select
      q.id, q.capacity, q.service_rate_per_min,
      (select count(*) from public.positions p where p.queue_id = q.id)::integer as real_count,
      case when q.demo_crowd then
        greatest(0, round(q.capacity * (
          0.25 + (abs(hashtext(q.id)::bigint) % 1000) / 1000.0 * 0.5
          + 0.3 * sin(2 * pi() * tick.t / (24 + abs(hashtext(q.id)::bigint) % 25)
                      + (abs(hashtext(q.id)::bigint) / 1024 % 628) / 100.0)
          + ((abs(hashtext(q.id || ':' || tick.t)::bigint) % 1000) / 1000.0 * 2 - 1) * 0.08
        )))::integer
      else 0 end as crowd
    from public.queues q, tick
    where q.festival_id = p_festival
      and auth.uid() is not null
  )
  select
    b.id as queue_id,
    b.real_count + b.crowd as count,
    case
      when (b.real_count + b.crowd)::numeric / b.capacity < 0.35 then 'low'
      when (b.real_count + b.crowd)::numeric / b.capacity < 0.65 then 'medium'
      when (b.real_count + b.crowd)::numeric / b.capacity < 0.9 then 'high'
      else 'packed'
    end as level,
    round((b.real_count + b.crowd) / b.service_rate_per_min)::integer as wait_min
  from base b
  order by b.id
$$;

-- ─── team_markers ────────────────────────────────────────────────────────
-- Centrul fiecărei echipe (media pozițiilor membrilor vizibili), nu oameni individuali.
-- Doar echipele din festivalul și grupa celui care întreabă; membrii ghost nu intră în calcul.
-- 14_15: listă goală, iar pozițiile lor nu intră niciodată în calcul (filtru și pe profilul membrului).
create or replace function public.team_markers(p_festival text)
returns table (team_id uuid, name text, color text, x double precision, y double precision, size integer)
language sql stable security definer set search_path = ''
as $$
  with me as (
    select age_group, festival_id from public.profiles where id = auth.uid()
  )
  select
    t.id as team_id, t.name, t.color,
    round(avg(po.x))::double precision as x,
    round(avg(po.y))::double precision as y,
    count(*)::integer as size
  from me
  join public.teams t
    on t.festival_id = me.festival_id and t.age_group = me.age_group
  join public.team_members tm on tm.team_id = t.id
  join public.profiles p
    on p.id = tm.user_id
   and not p.is_ghost
   and p.age_group = me.age_group
   and p.age_group <> '14_15'
  join public.positions po on po.user_id = p.id
  where me.age_group <> '14_15'
    and me.festival_id = p_festival
  group by t.id, t.name, t.color
  order by t.id
$$;

-- ─── drepturi ────────────────────────────────────────────────────────────
revoke execute on function public.join_queue(text, double precision, double precision) from public, anon;
revoke execute on function public.queue_density(text) from public, anon;
revoke execute on function public.team_markers(text) from public, anon;
grant execute on function public.join_queue(text, double precision, double precision) to authenticated;
grant execute on function public.queue_density(text) to authenticated;
grant execute on function public.team_markers(text) to authenticated;
