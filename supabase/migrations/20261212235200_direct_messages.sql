-- Mesaje private între prieteni + profilul prietenilor.
--
-- Siguranță (aceleași reguli ca la chatul de echipă, 20261212235000_team_chat.sql):
--   * scrii doar prietenilor (prietenia e reciprocă și doar din același festival și aceeași grupă de vârstă);
--     după ce ștergi un prieten, conversația nu se mai vede și nu mai poți scrie;
--   * citesc doar cei doi (RLS); clientul nu scrie direct în tabel, doar prin send_direct_message;
--   * 14–15 ani: doar mesaje rapide; 16–17: fără linkuri și numere de telefon; toți: filtrul de cuvinte;
--   * cel mult 8 mesaje private în 30 de secunde; mesajele dispar după 7 zile;
--   * raportarea: politica „report as me” acceptă acum și prietenii, nu doar colegii de echipă.
-- În plus:
--   * get_friends întoarce și câte mesaje necitite ai de la fiecare prieten (unread);
--   * get_teammate_profile merge și pentru prieteni (profilul lor, cu aceleași câmpuri).
--
-- Depinde de 20261212235000_team_chat.sql (team_chat_preset, team_chat_clean) și
-- 20261212235100_teammate_profiles.sql (friend_status, require_teammate, get_teammate_profile).

create table public.direct_messages (
  id         uuid primary key default gen_random_uuid(),
  from_user  uuid not null references public.profiles (id) on update cascade on delete cascade,
  to_user    uuid not null references public.profiles (id) on update cascade on delete cascade,
  body       text not null check (char_length(body) between 1 and 300),
  preset     text,
  created_at timestamptz not null default clock_timestamp(),
  read_at    timestamptz,
  check (from_user <> to_user)
);
create index direct_messages_pair_idx on public.direct_messages (from_user, to_user, created_at desc);
create index direct_messages_unread_idx on public.direct_messages (to_user, from_user) where read_at is null;

alter table public.direct_messages enable row level security;
revoke all on public.direct_messages from anon, authenticated;
/** E prietenul meu? Pentru politicile RLS: clientul nu are drept de citire pe friends. */
create or replace function public.is_my_friend(p_other uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.friends where user_id = auth.uid() and friend_id = p_other)
$$;
revoke execute on function public.is_my_friend(uuid) from public, anon;
grant execute on function public.is_my_friend(uuid) to authenticated;

-- select doar pentru Realtime (evenimentele trec prin RLS); citirea normală e prin get_direct_messages
grant select on public.direct_messages to authenticated;
create policy "direct messages between friends" on public.direct_messages for select
  to authenticated
  using (
    (from_user = auth.uid() or to_user = auth.uid())
    and created_at > now() - interval '7 days'
    and public.is_my_friend(case when from_user = auth.uid() then to_user else from_user end)
  );

-- ─── helper-e ────────────────────────────────────────────────────────────
/** Profilul unui prieten (din festivalul și grupa mea); altfel FORBIDDEN. */
create or replace function public.require_friend(p_user uuid)
returns public.profiles
language plpgsql stable security definer set search_path = ''
as $$
declare
  me    public.profiles := public.require_me();
  other public.profiles;
begin
  if p_user is null or p_user = me.id then
    raise exception using message = 'BAD_INPUT', detail = 'Alege un prieten.';
  end if;
  select p.* into other
  from public.profiles p
  join public.friends f on f.friend_id = p.id and f.user_id = me.id
  where p.id = p_user and p.festival_id = me.festival_id and p.age_group = me.age_group;
  if other.id is null then
    raise exception using message = 'FORBIDDEN', detail = 'Poți scrie doar prietenilor tăi de pe QueueUp.';
  end if;
  return other;
end $$;
revoke execute on function public.require_friend(uuid) from public, anon, authenticated;

-- ─── trimiterea ──────────────────────────────────────────────────────────
-- request: {"p_to": "...", "p_body": "..."} sau {"p_to": "...", "p_preset": "where"}
-- response: {id, user_id, display_name, body, preset, created_at, is_me}  erori: FORBIDDEN | BAD_INPUT
create or replace function public.send_direct_message(p_to uuid, p_body text default null, p_preset text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me     public.profiles := public.require_me();
  other  public.profiles := public.require_friend(p_to);
  clean  text;
  recent integer;
  msg    public.direct_messages;
begin
  if p_preset is not null then
    clean := public.team_chat_preset(p_preset);
    if clean is null then
      raise exception using message = 'BAD_INPUT', detail = 'Mesaj rapid necunoscut.';
    end if;
  else
    if me.age_group = '14_15' then
      raise exception using message = 'FORBIDDEN', detail = 'La 14–15 ani poți trimite doar mesaje rapide.';
    end if;
    clean := btrim(regexp_replace(coalesce(p_body, ''), '\s+', ' ', 'g'));
    if char_length(clean) not between 1 and 300 then
      raise exception using message = 'BAD_INPUT', detail = 'Mesajul trebuie să aibă între 1 și 300 de caractere.';
    end if;
    if me.age_group = '16_17' and (
         clean ~* '(https?://|www\.|\m[a-z0-9-]+\.(ro|com|net|org|me|io|gg|ly|app)\M)'
      or regexp_replace(clean, '[\s.\-()]', '', 'g') ~ '(\+?40|0)7[0-9]{8}'
    ) then
      raise exception using message = 'BAD_INPUT', detail = 'Fără linkuri sau numere de telefon în chat.';
    end if;
    clean := public.team_chat_clean(clean);
  end if;

  select count(*) into recent from public.direct_messages
   where from_user = me.id and created_at > now() - interval '30 seconds';
  if recent >= 8 then
    raise exception using message = 'BAD_INPUT', detail = 'Prea multe mesaje. Mai așteaptă puțin.';
  end if;

  -- mesajele mai vechi de 7 zile dintre voi nu mai sunt păstrate
  delete from public.direct_messages
   where ((from_user = me.id and to_user = other.id) or (from_user = other.id and to_user = me.id))
     and created_at < now() - interval '7 days';

  insert into public.direct_messages (from_user, to_user, body, preset)
  values (me.id, other.id, clean, p_preset)
  returning * into msg;

  return jsonb_build_object(
    'id', msg.id, 'user_id', msg.from_user, 'display_name', me.display_name,
    'body', msg.body, 'preset', msg.preset, 'created_at', msg.created_at, 'is_me', true);
end $$;

-- ─── citirea (și marcarea ca citite) ─────────────────────────────────────
-- request: {"p_friend": "..."}  response: ultimele 100 de mesaje din 7 zile, în ordine
create or replace function public.get_direct_messages(p_friend uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me    public.profiles := public.require_me();
  other public.profiles := public.require_friend(p_friend);
begin
  update public.direct_messages set read_at = now()
   where from_user = other.id and to_user = me.id and read_at is null;

  return coalesce((
    select jsonb_agg(m order by m.created_at, m.id)
      from (
        select d.id, d.from_user as user_id, p.display_name, d.body, d.preset, d.created_at,
               d.from_user = me.id as is_me
          from public.direct_messages d
          join public.profiles p on p.id = d.from_user
         where ((d.from_user = me.id and d.to_user = other.id) or (d.from_user = other.id and d.to_user = me.id))
           and d.created_at > now() - interval '7 days'
         order by d.created_at desc, d.id desc
         limit 100
      ) m
  ), '[]'::jsonb);
end $$;

-- ─── prietenii, cu mesajele necitite ─────────────────────────────────────
create or replace function public.get_friends()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(
    public.friend_json(f.friend_id) || jsonb_build_object('unread', (
      select count(*) from public.direct_messages d
       where d.from_user = f.friend_id and d.to_user = me.id and d.read_at is null
         and d.created_at > now() - interval '7 days'
    ))
    order by p.display_name, p.id), '[]'::jsonb)
  from public.friends f
  join public.profiles p on p.id = f.friend_id
  join public.profiles me on me.id = f.user_id
  where f.user_id = (public.require_me()).id
    and p.festival_id = me.festival_id and p.age_group = me.age_group
$$;

-- ─── profilul: colegi de echipă sau prieteni ─────────────────────────────
create or replace function public.get_teammate_profile(p_user uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  me    public.profiles := public.require_me();
  other public.profiles;
begin
  if p_user is null or p_user = me.id then
    raise exception using message = 'BAD_INPUT', detail = 'Alege un coleg sau un prieten.';
  end if;
  if exists (select 1 from public.friends where user_id = me.id and friend_id = p_user) then
    other := public.require_friend(p_user);
  else
    other := public.require_teammate(p_user);
  end if;
  return jsonb_build_object(
    'user_id', other.id,
    'display_name', other.display_name,
    'avatar_path', other.avatar_path,
    'artists', to_jsonb(other.artists),
    'common_artists', coalesce((
      select jsonb_agg(a order by ord)
      from unnest(other.artists) with ordinality as t(a, ord)
      where lower(a) in (select lower(x) from unnest(me.artists) x)
    ), '[]'::jsonb),
    'genres', to_jsonb(other.genres),
    'interests', to_jsonb(other.interests),
    'languages', to_jsonb(other.languages),
    'looking_for', to_jsonb(other.looking_for),
    'festival_vibe', other.festival_vibe,
    'social_style', other.social_style,
    'play_style', other.play_style,
    'friend_status', public.friend_status(me.id, other.id)
  );
end $$;

-- ─── raportare: colegi de echipă sau prieteni ────────────────────────────
drop policy if exists "report as me" on public.reports;
create policy "report as me" on public.reports for insert to authenticated
  with check (
    reporter = auth.uid()
    and reported_user <> auth.uid()
    and (
      reported_user in (select tm.user_id from public.team_members tm where tm.team_id = public.my_team())
      or public.is_my_friend(reported_user)
    )
    and (team_id is null or team_id = public.my_team())
  );

revoke execute on function public.send_direct_message(uuid, text, text), public.get_direct_messages(uuid)
  from public, anon;
grant execute on function public.send_direct_message(uuid, text, text), public.get_direct_messages(uuid),
  public.get_friends(), public.get_teammate_profile(uuid)
  to authenticated;

-- ─── realtime ────────────────────────────────────────────────────────────
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'direct_messages')
  then
    alter publication supabase_realtime add table public.direct_messages;
  end if;
end
$$;
