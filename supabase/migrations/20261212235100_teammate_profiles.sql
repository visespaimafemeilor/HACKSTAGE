-- Profilul colegilor de echipă și cereri de prietenie din echipă.
--
-- Reguli (toate aici, pe server):
--   - vezi profilul cuiva doar dacă e acum în echipa ta (și, ca a doua barieră, din festivalul și grupa ta);
--     profilul arată numele, poza, artiștii, artiștii comuni și răspunsurile „despre tine”, nimic altceva
--     (fără vârstă, fără cod de prieten, fără poziție);
--   - cererea de prietenie se trimite doar unui coleg de echipă; prietenia apare doar când celălalt acceptă;
--   - dacă amândoi își trimit cereri, devin prieteni direct;
--   - un refuz nu se anunță: cine a trimis vede în continuare „Cerere trimisă” și nu poate insista;
--   - prieteniile rămân și după ce ieșiți din echipă (lista de prieteni are deja regula de grupă/festival).
-- Tabelul are RLS activ fără politici: clientul îl atinge doar prin funcțiile de mai jos.
--
-- Depinde de 20261212210300_friends.sql (friends, require_me, my_team) și 20261212233000_profile_about.sql.

create table public.friend_requests (
  from_user  uuid not null references public.profiles (id) on update cascade on delete cascade,
  to_user    uuid not null references public.profiles (id) on update cascade on delete cascade,
  declined   boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (from_user, to_user),
  check (from_user <> to_user)
);
create index friend_requests_to_idx on public.friend_requests (to_user) where not declined;

alter table public.friend_requests enable row level security;
revoke all on public.friend_requests from anon, authenticated;

-- ─── helper-e ────────────────────────────────────────────────────────────
/** none | sent (am trimis eu, sau mi-a refuzat în tăcere) | received | friends */
create or replace function public.friend_status(p_me uuid, p_other uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select case
    when exists (select 1 from public.friends where user_id = p_me and friend_id = p_other) then 'friends'
    when exists (select 1 from public.friend_requests where from_user = p_me and to_user = p_other) then 'sent'
    when exists (select 1 from public.friend_requests where from_user = p_other and to_user = p_me and not declined) then 'received'
    else 'none'
  end
$$;
revoke execute on function public.friend_status(uuid, uuid) from public, anon, authenticated;

/** Profilul unui coleg din echipa mea; altfel FORBIDDEN (fără să spunem de ce). */
create or replace function public.require_teammate(p_user uuid)
returns public.profiles
language plpgsql stable security definer set search_path = ''
as $$
declare
  me    public.profiles := public.require_me();
  team  uuid := public.my_team();
  other public.profiles;
begin
  if p_user is null or p_user = me.id then
    raise exception using message = 'BAD_INPUT', detail = 'Alege un coleg de echipă.';
  end if;
  select p.* into other
  from public.profiles p
  join public.team_members tm on tm.user_id = p.id
  where p.id = p_user and team is not null and tm.team_id = team
    and p.festival_id = me.festival_id and p.age_group = me.age_group;
  if other.id is null then
    raise exception using message = 'FORBIDDEN', detail = 'Poți vedea doar profilul colegilor din echipa ta.';
  end if;
  return other;
end $$;
revoke execute on function public.require_teammate(uuid) from public, anon, authenticated;

-- ─── profilul unui coleg ─────────────────────────────────────────────────
-- request: {"p_user": "..."}  erori: UNAUTHENTICATED | BAD_INPUT | FORBIDDEN
-- response: {user_id, display_name, avatar_path, artists, common_artists, genres, interests, languages,
--            looking_for, festival_vibe, social_style, play_style, friend_status}
create or replace function public.get_teammate_profile(p_user uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  me    public.profiles := public.require_me();
  other public.profiles := public.require_teammate(p_user);
begin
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

-- ─── cereri de prietenie ─────────────────────────────────────────────────
-- request: {"p_user": "..."}  response: 'sent' | 'friends'  erori: BAD_INPUT | FORBIDDEN
create or replace function public.send_friend_request(p_user uuid)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  me    public.profiles := public.require_me();
  other public.profiles := public.require_teammate(p_user);
begin
  if exists (select 1 from public.friends where user_id = me.id and friend_id = other.id) then
    return 'friends';
  end if;
  -- mi-a trimis și el (chiar dacă am refuzat-o mai demult): acum vrem amândoi, deci suntem prieteni
  if exists (select 1 from public.friend_requests where from_user = other.id and to_user = me.id) then
    insert into public.friends (user_id, friend_id) values (me.id, other.id), (other.id, me.id)
    on conflict do nothing;
    delete from public.friend_requests
    where (from_user = me.id and to_user = other.id) or (from_user = other.id and to_user = me.id);
    return 'friends';
  end if;
  insert into public.friend_requests (from_user, to_user) values (me.id, other.id) on conflict do nothing;
  return 'sent';
end $$;

-- cererile primite, încă fără răspuns: [{user_id, display_name, avatar_path, created_at}]
create or replace function public.get_friend_requests()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id', p.id,
    'display_name', p.display_name,
    'avatar_path', p.avatar_path,
    'created_at', r.created_at
  ) order by r.created_at), '[]'::jsonb)
  from public.friend_requests r
  join public.profiles p on p.id = r.from_user
  join public.profiles me on me.id = r.to_user
  where r.to_user = (public.require_me()).id and not r.declined
    and p.festival_id = me.festival_id and p.age_group = me.age_group
$$;

-- request: {"p_user": "...", "p_accept": true}  response: 'friends' | 'none'
-- erori: BAD_INPUT (cererea nu mai există) | FORBIDDEN
create or replace function public.respond_friend_request(p_user uuid, p_accept boolean)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  me    public.profiles := public.require_me();
  other public.profiles;
begin
  if p_accept is null then
    raise exception using message = 'BAD_INPUT', detail = 'Lipsește răspunsul.';
  end if;
  if not exists (
    select 1 from public.friend_requests where from_user = p_user and to_user = me.id and not declined
  ) then
    raise exception using message = 'BAD_INPUT', detail = 'Cererea nu mai există.';
  end if;
  select * into other from public.profiles where id = p_user;
  if other.festival_id <> me.festival_id or other.age_group <> me.age_group then
    delete from public.friend_requests where from_user = p_user and to_user = me.id;
    raise exception using message = 'FORBIDDEN', detail = 'Nu mai puteți fi prieteni pe QueueUp.';
  end if;

  if not p_accept then
    update public.friend_requests set declined = true where from_user = p_user and to_user = me.id;
    return 'none';
  end if;
  insert into public.friends (user_id, friend_id) values (me.id, other.id), (other.id, me.id)
  on conflict do nothing;
  delete from public.friend_requests
  where (from_user = me.id and to_user = other.id) or (from_user = other.id and to_user = me.id);
  return 'friends';
end $$;

-- ştergerea unei prietenii șterge și cererile vechi, ca să vă puteți împrieteni din nou mai târziu
create or replace function public.remove_friend(p_user uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare me public.profiles := public.require_me();
begin
  delete from public.friends
  where (user_id = me.id and friend_id = p_user) or (user_id = p_user and friend_id = me.id);
  delete from public.friend_requests
  where (from_user = me.id and to_user = p_user) or (from_user = p_user and to_user = me.id);
  -- invitația trimisă din echipa mea nu mai are sens
  delete from public.team_invites where user_id = p_user and team_id = public.my_team();
end $$;

revoke execute on function public.get_teammate_profile(uuid), public.send_friend_request(uuid),
  public.get_friend_requests(), public.respond_friend_request(uuid, boolean) from public, anon;
grant execute on function public.get_teammate_profile(uuid), public.send_friend_request(uuid),
  public.get_friend_requests(), public.respond_friend_request(uuid, boolean), public.remove_friend(uuid)
  to authenticated;
