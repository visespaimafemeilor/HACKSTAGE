-- Prieteni și echipe de prieteni pe Supabase: aceleași reguli ca api.mock.team.ts, ca să meargă între
-- telefoane. Nu sunt în planul tehnic; sunt în contractul Api (getFriends … respondInvite).
--
-- Reguli (hard, toate aici, pe server):
--   - prietenii se adaugă prin cod (QU-XXXX = friend_code(id)), doar din același festival și aceeași grupă
--     de vârstă, altfel FORBIDDEN (mesajul nu spune grupa celuilalt);
--   - prietenia e reciprocă: dacă Ana adaugă codul lui Radu, se văd amândoi în listă;
--   - invitații doar către prieteni din grupa ta, care nu sunt în altă echipă; o echipă are cel mult 6 locuri
--     cu tot cu invitațiile în așteptare (TEAM_FULL);
--   - acceptarea re-verifică grupa și locul (plus triggerul team_members_guard de sub orice insert);
--   - echipele de prieteni (teams.origin = 'friends') nu primesc străini din matching.
-- Tabelele au RLS activ fără politici: clientul nu le citește și nu le scrie direct, doar prin funcțiile de
-- mai jos (security definer). Invitațiile se citesc la 2 s (TeamScreen); invitarea, acceptarea și refuzul
-- ating teams.updated_at, deci echipa celui care invită se actualizează live.
--
-- Depinde de 20261212150000_match.sql (match_user, team_json), 20261212180000_realtime.sql
-- (touch_team_on_members) și 20261212200400_battle_solo.sql (friend_code).

-- ─── schema ──────────────────────────────────────────────────────────────
alter table public.teams
  add column if not exists origin text not null default 'matching' check (origin in ('matching', 'friends'));

create table public.friends (
  user_id    uuid not null references public.profiles (id) on update cascade on delete cascade,
  friend_id  uuid not null references public.profiles (id) on update cascade on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id),
  check (user_id <> friend_id)
);

create table public.team_invites (
  team_id    uuid not null references public.teams (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on update cascade on delete cascade,
  invited_by uuid references public.profiles (id) on update cascade on delete set null,
  created_at timestamptz not null default now(),
  primary key (team_id, user_id)
);
create index team_invites_user_idx on public.team_invites (user_id);

alter table public.friends enable row level security;
alter table public.team_invites enable row level security;
revoke all on public.friends, public.team_invites from anon, authenticated;

-- invitațiile ocupă loc în echipă: echipa celui care invită se re-citește când se schimbă
drop trigger if exists touch_team_on_invites on public.team_invites;
create trigger touch_team_on_invites
  after insert or update or delete on public.team_invites
  for each row execute function public.touch_team_on_members();

-- ─── helper-e ────────────────────────────────────────────────────────────
create or replace function public.friend_json(p_user uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'user_id', p.id,
    'display_name', p.display_name,
    'in_team', exists (select 1 from public.team_members tm where tm.user_id = p.id)
  )
  from public.profiles p where p.id = p_user
$$;

/** Profilul utilizatorului curent; UNAUTHENTICATED dacă nu are. */
create or replace function public.require_me()
returns public.profiles
language plpgsql stable security definer set search_path = ''
as $$
declare me public.profiles;
begin
  select * into me from public.profiles where id = auth.uid();
  if auth.uid() is null or me.id is null then
    raise exception using message = 'UNAUTHENTICATED', detail = 'Nu ești autentificat.';
  end if;
  return me;
end $$;

-- ─── team_json: origin și invitațiile în așteptare ──────────────────────
create or replace function public.team_json(p_team uuid, p_viewer uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id', t.id,
    'name', t.name,
    'color', t.color,
    'queue_id', t.queue_id,
    'age_group', t.age_group,
    'score', t.score,
    'icebreaker', t.icebreaker,
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', p.id, 'display_name', p.display_name)
                       order by (p.id = p_viewer) desc, tm.joined_at,
                                public.jaccard(p.artists, v.artists) desc, p.display_name, p.id)
      from public.team_members tm
      join public.profiles p on p.id = tm.user_id
      left join public.profiles v on v.id = p_viewer
      where tm.team_id = t.id
    ), '[]'::jsonb),
    'common_artists', to_jsonb(public.team_common_artists(t.id)),
    'origin', t.origin,
    'pending_invites', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', p.id, 'display_name', p.display_name) order by i.created_at, p.id)
      from public.team_invites i join public.profiles p on p.id = i.user_id
      where i.team_id = t.id
    ), '[]'::jsonb)
  )
  from public.teams t
  where t.id = p_team
$$;

-- ─── match_user: neschimbat, doar fără echipele de prieteni la pasul 1 ──
create or replace function public.match_user(p_user uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  me       public.profiles;
  my_q     text;
  t_id     uuid;
  partner  record;
  n        int := 0;
begin
  select * into me from public.profiles where id = p_user;
  if me.id is null then
    raise exception using message = 'UNAUTHENTICATED', detail = 'Nu ai profil. Scanează biletul.';
  end if;

  select queue_id into my_q from public.positions where user_id = p_user;
  if my_q is null then
    raise exception using message = 'NOT_IN_QUEUE', detail = 'Intră mai întâi într-o coadă de pe hartă.';
  end if;

  perform pg_advisory_xact_lock(hashtext('queue:' || my_q));

  if exists (select 1 from public.team_members where user_id = p_user) then
    raise exception using message = 'ALREADY_IN_TEAM', detail = 'Ești deja într-o echipă.';
  end if;
  if me.is_ghost then
    raise exception using message = 'FORBIDDEN', detail = 'Ești în ghost mode. Dezactivează-l ca să intri într-o echipă.';
  end if;

  -- 1) echipă existentă cu loc (din matching, nu de prieteni), aceeași coadă + grupă, cea mai compatibilă.
  --    Invitațiile în așteptare ocupă și ele loc.
  select t.id into t_id
  from public.teams t
  join public.team_members tm on tm.team_id = t.id
  join public.profiles p on p.id = tm.user_id
  where t.queue_id = my_q
    and t.festival_id = me.festival_id
    and t.age_group = me.age_group
    and t.origin = 'matching'
  group by t.id, t.created_at
  having count(*) + (select count(*) from public.team_invites i where i.team_id = t.id) < 6
     and bool_and(p.age_group = me.age_group)
  order by avg(public.jaccard(p.artists, me.artists)) desc, count(*) desc, t.created_at, t.id
  limit 1;

  -- 2) altfel: echipă nouă cu cei mai compatibili (cel mult 4) oameni fără echipă
  if t_id is null then
    insert into public.teams (festival_id, queue_id, age_group, name, color)
    values (me.festival_id, my_q, me.age_group, public.random_team_name(), public.random_color())
    returning id into t_id;

    for partner in
      select p.id
      from public.profiles p
      join public.positions po on po.user_id = p.id
      where po.queue_id = my_q
        and p.festival_id = me.festival_id
        and p.age_group = me.age_group
        and p.id <> p_user
        and not p.is_ghost
        and not exists (select 1 from public.team_members x where x.user_id = p.id)
      order by public.jaccard(p.artists, me.artists) desc, po.updated_at, p.id
      limit 4
    loop
      insert into public.team_members (user_id, team_id) values (partner.id, t_id);
      n := n + 1;
    end loop;

    if n = 0 then
      delete from public.teams where id = t_id;
      return null;
    end if;
  end if;

  insert into public.team_members (user_id, team_id) values (p_user, t_id);
  return t_id;
end
$$;

-- ─── prieteni ────────────────────────────────────────────────────────────
create or replace function public.my_friend_code()
returns text
language sql stable security definer set search_path = ''
as $$ select public.friend_code((public.require_me()).id) $$;

create or replace function public.get_friends()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(public.friend_json(f.friend_id) order by p.display_name, p.id), '[]'::jsonb)
  from public.friends f
  join public.profiles p on p.id = f.friend_id
  join public.profiles me on me.id = f.user_id
  where f.user_id = (public.require_me()).id
    and p.festival_id = me.festival_id and p.age_group = me.age_group
$$;

-- request: {"p_code": "QU-7K3F"}  response: Friend  erori: BAD_INPUT | FORBIDDEN
create or replace function public.add_friend(p_code text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me    public.profiles := public.require_me();
  clean text := regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g');
  code  text;
  other public.profiles;
begin
  code := case when clean like 'QU%' then 'QU-' || substr(clean, 3) else 'QU-' || clean end;
  if code !~ '^QU-[A-Z0-9]{4}$' then
    raise exception using message = 'BAD_INPUT', detail = 'Codul are forma QU-XXXX.';
  end if;
  if code = public.friend_code(me.id) then
    raise exception using message = 'BAD_INPUT', detail = 'Ăsta e codul tău. Cere-l pe al prietenului.';
  end if;

  select * into other from public.profiles p where public.friend_code(p.id) = code and p.id <> me.id limit 1;
  if other.id is null then
    raise exception using message = 'BAD_INPUT', detail = 'Nu am găsit pe nimeni cu codul ăsta.';
  end if;
  if other.festival_id <> me.festival_id or other.age_group <> me.age_group then
    raise exception using message = 'FORBIDDEN',
      detail = 'Codul e al cuiva de la alt festival sau din altă grupă de vârstă. Din motive de siguranță, prietenii trebuie să fie din aceeași grupă.';
  end if;

  insert into public.friends (user_id, friend_id) values (me.id, other.id), (other.id, me.id)
  on conflict do nothing;
  return public.friend_json(other.id);
end $$;

create or replace function public.remove_friend(p_user uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare me public.profiles := public.require_me();
begin
  delete from public.friends
  where (user_id = me.id and friend_id = p_user) or (user_id = p_user and friend_id = me.id);
  -- invitația trimisă din echipa mea nu mai are sens
  delete from public.team_invites where user_id = p_user and team_id = public.my_team();
end $$;

-- ─── echipe de prieteni ──────────────────────────────────────────────────
-- request: {"p_name": "Gașca"}  response: Team (tu singur, origin 'friends')  erori: ALREADY_IN_TEAM | BAD_INPUT
create or replace function public.create_team(p_name text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me    public.profiles := public.require_me();
  clean text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  q     text;
  t_id  uuid;
begin
  perform pg_advisory_xact_lock(hashtext('user-team:' || me.id::text));
  if exists (select 1 from public.team_members where user_id = me.id) then
    raise exception using message = 'ALREADY_IN_TEAM', detail = 'Ești deja într-o echipă.';
  end if;
  if char_length(clean) not between 3 and 24 then
    raise exception using message = 'BAD_INPUT', detail = 'Numele echipei trebuie să aibă între 3 și 24 de caractere.';
  end if;

  -- echipa de prieteni nu cere o coadă: au venit împreună
  select queue_id into q from public.positions where user_id = me.id;
  insert into public.teams (festival_id, queue_id, age_group, name, color, origin)
  values (me.festival_id, coalesce(q, 'fara-coada'), me.age_group, clean, public.random_color(), 'friends')
  returning id into t_id;
  insert into public.team_members (user_id, team_id) values (me.id, t_id);
  -- a intrat într-o echipă: invitațiile primite nu mai pot fi acceptate
  delete from public.team_invites where user_id = me.id;
  return public.team_json(t_id, me.id);
end $$;

-- request: {"p_user": "..."}  response: Team  erori: FORBIDDEN | BAD_INPUT | TEAM_FULL
create or replace function public.invite_to_team(p_user uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me    public.profiles := public.require_me();
  my_t  uuid := public.my_team();
  t     public.teams;
  other public.profiles;
  used  integer;
begin
  if my_t is null then
    raise exception using message = 'FORBIDDEN', detail = 'Creează mai întâi o echipă sau intră într-una.';
  end if;
  if not exists (select 1 from public.friends where user_id = me.id and friend_id = p_user) then
    raise exception using message = 'FORBIDDEN', detail = 'Poți invita doar oameni din lista ta de prieteni.';
  end if;
  select * into other from public.profiles where id = p_user;
  select * into t from public.teams where id = my_t for update;  -- serializează locurile din echipă
  -- verificarea de siguranță se repetă la invitație (față de echipă, nu doar de mine)
  if other.id is null or other.festival_id <> t.festival_id or other.age_group <> t.age_group then
    raise exception using message = 'FORBIDDEN', detail = 'Poți invita doar prieteni din grupa ta de vârstă.';
  end if;
  if exists (select 1 from public.team_members where user_id = p_user and team_id = my_t) then
    raise exception using message = 'BAD_INPUT', detail = other.display_name || ' e deja în echipă.';
  end if;
  if exists (select 1 from public.team_invites where team_id = my_t and user_id = p_user) then
    raise exception using message = 'BAD_INPUT', detail = 'L-ai invitat deja pe ' || other.display_name || '.';
  end if;
  if exists (select 1 from public.team_members where user_id = p_user) then
    raise exception using message = 'BAD_INPUT', detail = other.display_name || ' e deja în altă echipă.';
  end if;
  select (select count(*) from public.team_members where team_id = my_t)
       + (select count(*) from public.team_invites where team_id = my_t) into used;
  if used >= 6 then
    raise exception using message = 'TEAM_FULL', detail = 'Echipa are deja 6 locuri ocupate (membri și invitații).';
  end if;

  insert into public.team_invites (team_id, user_id, invited_by) values (my_t, p_user, me.id);
  return public.team_json(my_t, me.id);
end $$;

create or replace function public.get_invites()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'team_id', t.id,
           'team_name', t.name,
           'color', t.color,
           'from_name', coalesce(f.display_name, 'Un prieten'),
           'members_count', (select count(*) from public.team_members m where m.team_id = t.id)
         ) order by i.created_at desc), '[]'::jsonb)
  from public.team_invites i
  join public.teams t on t.id = i.team_id
  join public.profiles me on me.id = i.user_id
  left join public.profiles f on f.id = i.invited_by
  where i.user_id = (public.require_me()).id
    and t.festival_id = me.festival_id and t.age_group = me.age_group
$$;

-- request: {"p_team": "...", "p_accept": true}  response: Team | null
-- erori: BAD_INPUT (invitația nu mai există) | ALREADY_IN_TEAM | TEAM_FULL | FORBIDDEN
create or replace function public.respond_invite(p_team uuid, p_accept boolean)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me public.profiles := public.require_me();
  t  public.teams;
begin
  select * into t from public.teams where id = p_team for update;
  delete from public.team_invites where team_id = p_team and user_id = me.id;
  if not found then
    raise exception using message = 'BAD_INPUT', detail = 'Invitația nu mai există.';
  end if;
  if not p_accept then
    return null;
  end if;

  perform pg_advisory_xact_lock(hashtext('user-team:' || me.id::text));
  if exists (select 1 from public.team_members where user_id = me.id) then
    raise exception using message = 'ALREADY_IN_TEAM', detail = 'Ieși mai întâi din echipa ta ca să intri în alta.';
  end if;
  if t.id is null or t.festival_id <> me.festival_id or t.age_group <> me.age_group then
    raise exception using message = 'FORBIDDEN', detail = 'Poți intra doar în echipe din grupa ta de vârstă.';
  end if;
  if (select count(*) from public.team_members where team_id = p_team) >= 6 then
    raise exception using message = 'TEAM_FULL', detail = 'Echipa s-a umplut între timp.';
  end if;

  insert into public.team_members (user_id, team_id) values (me.id, p_team);
  delete from public.team_invites where user_id = me.id;  -- celelalte invitații primite
  return public.team_json(p_team, me.id);
end $$;

-- ─── drepturi ────────────────────────────────────────────────────────────
revoke execute on function public.friend_json(uuid) from public, anon, authenticated;
revoke execute on function public.require_me() from public, anon, authenticated;
revoke execute on function public.team_json(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.match_user(uuid) from public, anon, authenticated;
grant execute on function public.team_json(uuid, uuid) to service_role;
grant execute on function public.match_user(uuid) to service_role;

revoke execute on function public.my_friend_code() from public, anon;
revoke execute on function public.get_friends() from public, anon;
revoke execute on function public.add_friend(text) from public, anon;
revoke execute on function public.remove_friend(uuid) from public, anon;
revoke execute on function public.create_team(text) from public, anon;
revoke execute on function public.invite_to_team(uuid) from public, anon;
revoke execute on function public.get_invites() from public, anon;
revoke execute on function public.respond_invite(uuid, boolean) from public, anon;
grant execute on function public.my_friend_code() to authenticated;
grant execute on function public.get_friends() to authenticated;
grant execute on function public.add_friend(text) to authenticated;
grant execute on function public.remove_friend(uuid) to authenticated;
grant execute on function public.create_team(text) to authenticated;
grant execute on function public.invite_to_team(uuid) to authenticated;
grant execute on function public.get_invites() to authenticated;
grant execute on function public.respond_invite(uuid, boolean) to authenticated;
