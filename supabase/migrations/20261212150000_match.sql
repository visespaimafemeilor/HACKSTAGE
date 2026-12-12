-- Matching (BE-06): jaccard, nume și culori random, match_user și RPC-ul match_queue pentru client.
-- ("0004_match" din planul de taskuri; numele cu timestamp e ca să ruleze după celelalte migrații.)
--
-- Depinde de:
--   20261212091012_profiles_tickets.sql  profiles, age_group
--   20261212092857_teams_icebreaker.sql  teams, team_members, team_common_artists(), RLS pe echipe
--   20261212140000_map.sql               positions (coada în care stă fiecare om)
--
-- Regula de vârstă e hard: candidații (echipe și oameni) sunt filtrați pe coadă și grupă ÎNAINTE de scor,
-- iar triggerul de pe team_members refuză orice rând care ar amesteca grupele sau ar trece de 6 membri,
-- indiferent cine scrie (match_user, echipele de prieteni, un script de seed).

-- ─── jaccard ─────────────────────────────────────────────────────────────
-- |a ∩ b| / |a ∪ b| pe elemente distincte; 0 dacă ambele sunt goale (sau null).
create or replace function public.jaccard(a text[], b text[])
returns double precision
language sql immutable parallel safe set search_path = ''
as $$
  select case when u.n = 0 then 0::double precision else i.n::double precision / u.n end
  from
    (select count(*) as n from (select unnest(coalesce(a, '{}')) intersect select unnest(coalesce(b, '{}'))) x) i,
    (select count(*) as n from (select unnest(coalesce(a, '{}')) union select unnest(coalesce(b, '{}'))) y) u
$$;

-- ─── nume și culori (aceleași liste ca src/features/team/api.mock.team.ts) ─
-- Ton potrivit pentru 14+: fără alcool, droguri, sex, politică.
create or replace function public.random_team_name()
returns text
language sql volatile set search_path = ''
as $$
  select (array[
    'Basul Rebel', 'Refren Infinit', 'Drop-ul Perfect', 'Ritm de Coadă', 'Echipa Encore', 'Volum Maxim',
    'Ultimul Rând', 'Backstage Crew', 'Beat Hunters', 'Mosh Pit Mic', 'Sunet de Plajă', 'Lumini de Scenă'
  ])[1 + floor(random() * 12)::int]
$$;

create or replace function public.random_color()
returns text
language sql volatile set search_path = ''
as $$
  select (array['#E4572E', '#29B6F6', '#7CB342', '#FFB300', '#AB47BC', '#26A69A', '#EC407A', '#5C6BC0'])
         [1 + floor(random() * 8)::int]
$$;

-- ─── garda pe team_members ───────────────────────────────────────────────
-- Plasă de siguranță sub match_user: membrul are grupa echipei și echipa are cel mult 6 oameni.
-- "for update" pe rândul echipei serializează inserările în aceeași echipă, deci numărătoarea e corectă
-- și când scriu două tranzacții deodată.
create or replace function public.team_members_guard()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_team  public.age_group;
  v_me    public.age_group;
  v_count int;
begin
  select age_group into v_team from public.teams where id = new.team_id for update;
  select age_group into v_me from public.profiles where id = new.user_id;
  if v_team is distinct from v_me then
    raise exception using message = 'FORBIDDEN', detail = 'Grupa de vârstă nu se potrivește cu a echipei.';
  end if;

  select count(*) into v_count from public.team_members
   where team_id = new.team_id and user_id <> new.user_id;
  if v_count >= 6 then
    raise exception using message = 'TEAM_FULL', detail = 'Echipa are deja 6 membri.';
  end if;
  return new;
end
$$;

drop trigger if exists team_members_guard on public.team_members;
create trigger team_members_guard
  before insert or update of team_id, user_id on public.team_members
  for each row execute function public.team_members_guard();

-- ─── match_user ──────────────────────────────────────────────────────────
-- Logica din plan (secțiunea 6), cu queue_id text (cozile au id-uri ca 'poarta-principala').
-- Diferențe față de textul din plan, toate în sensul siguranței:
--   * verificarea ALREADY_IN_TEAM se face după lock, ca două apeluri ale aceluiași om să nu se calce;
--   * fără profil -> UNAUTHENTICATED; ghost -> FORBIDDEN (ca în mock: ghost e exclus din matching nou);
--   * echipele existente trebuie să aibă TOȚI membrii din grupa ta (pe lângă t.age_group);
--   * la egalitate de scor: cine așteaptă de mai mult în coadă, apoi id, ca rezultatul să fie determinist.
-- Întoarce id-ul echipei sau null dacă nu e nimeni compatibil în coadă.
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

  -- un singur matching pe coadă la un moment dat; se eliberează la finalul tranzacției
  perform pg_advisory_xact_lock(hashtext('queue:' || my_q));

  if exists (select 1 from public.team_members where user_id = p_user) then
    raise exception using message = 'ALREADY_IN_TEAM', detail = 'Ești deja într-o echipă.';
  end if;
  if me.is_ghost then
    raise exception using message = 'FORBIDDEN', detail = 'Ești în ghost mode. Dezactivează-l ca să intri într-o echipă.';
  end if;

  -- 1) echipă existentă cu loc, aceeași coadă + grupă, cea mai compatibilă
  select t.id into t_id
  from public.teams t
  join public.team_members tm on tm.team_id = t.id
  join public.profiles p on p.id = tm.user_id
  where t.queue_id = my_q
    and t.festival_id = me.festival_id
    and t.age_group = me.age_group
  group by t.id, t.created_at
  having count(*) < 6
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

-- ─── echipa în forma din contract (Team din src/types.ts) ────────────────
-- p_viewer apare primul în members; restul în ordinea intrării, apoi după compatibilitatea cu p_viewer.
-- common_artists = artiștii pe care îi au cel puțin 2 membri (team_common_artists din teams_icebreaker).
-- origin / pending_invites: echipele din matching n-au invitații.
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
    'origin', 'matching',
    'pending_invites', '[]'::jsonb
  )
  from public.teams t
  where t.id = p_team
$$;

-- ─── match_queue: RPC-ul apelat de client ("Găsește echipă") ─────────────
-- request: {}   response: Team | null   erori: NOT_IN_QUEUE | ALREADY_IN_TEAM (+ UNAUTHENTICATED, FORBIDDEN)
create or replace function public.match_queue()
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_team uuid;
begin
  if v_uid is null then
    raise exception using message = 'UNAUTHENTICATED', detail = 'Nu ești autentificat.';
  end if;
  v_team := public.match_user(v_uid);
  if v_team is null then
    return null;
  end if;
  return public.team_json(v_team, v_uid);
end
$$;

-- ─── drepturi ────────────────────────────────────────────────────────────
-- Clientul apelează doar match_queue; match_user, team_json și helper-ele random nu sunt expuse.
revoke execute on function public.jaccard(text[], text[]) from public, anon, authenticated;
revoke execute on function public.random_team_name() from public, anon, authenticated;
revoke execute on function public.random_color() from public, anon, authenticated;
revoke execute on function public.team_members_guard() from public, anon, authenticated;
revoke execute on function public.match_user(uuid) from public, anon, authenticated;
revoke execute on function public.team_json(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.match_queue() from public, anon;

grant execute on function public.match_user(uuid) to service_role;
grant execute on function public.team_json(uuid, uuid) to service_role;
grant execute on function public.match_queue() to authenticated;
