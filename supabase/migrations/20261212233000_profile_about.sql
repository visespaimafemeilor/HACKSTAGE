-- Profil „despre tine”: întrebări în plus la onboarding, doar ce ajută la potrivirea cu alți oameni.
-- Fără date sensibile și fără text liber: doar alegeri dintr-o listă fixă (genuri, hobby-uri, limbi,
-- ce cauți, cum stai la festival, cum joci battle-urile).
--
--   * coloane noi pe profiles, cu constrângeri: doar valori cunoscute, fără duplicate, cel mult N
--   * clientul le poate schimba singur (grant update), ca artiștii
--   * claim_ticket primește răspunsurile (p_about jsonb, opțional: o aplicație veche din cache merge în continuare)
--   * match_score(): scorul de potrivire (artiști + răspunsuri); match_queue îl folosește în loc de jaccard pe artiști
--
-- Listele de valori sunt și în src/features/user/aboutMe.ts. src/features/user/aboutMe.test.ts verifică
-- că about_choices() de aici și listele de acolo sunt la fel, iar formula din match_score() e aceeași.

-- ─── valorile permise ────────────────────────────────────────────────────
create or replace function public.about_choices(p_field text)
returns text[]
language sql immutable parallel safe set search_path = ''
as $$
  select case p_field
    when 'genres' then array['pop','hip-hop','trap','rnb','rock','metal','indie','electronic','techno-house','drum-and-bass','latino','jazz-soul']
    when 'interests' then array['gaming','sports','dance','anime','movies','art','photo','tech','fashion','books','travel','skate','making-music','memes','outdoors']
    when 'languages' then array['ro','en','hu','de','fr','es','it','uk']
    when 'looking_for' then array['friends','squad','concerts','battles','queue-chat']
    when 'festival_vibe' then array['front-row','dance','chill','explore']
    when 'social_style' then array['small-group','depends','big-group']
    when 'play_style' then array['competitive','casual']
  end
$$;

-- cel mult câte valori are voie fiecare listă (minimul îl cere doar aplicația: profilurile vechi au liste goale)
create or replace function public.about_max(p_field text)
returns integer
language sql immutable parallel safe set search_path = ''
as $$
  select case p_field
    when 'genres' then 5
    when 'interests' then 6
    when 'languages' then 5
    when 'looking_for' then 3
  end
$$;

-- lista e validă: nu e null, doar valori cunoscute, fără duplicate, cel mult maximul
create or replace function public.about_list_ok(p_vals text[], p_field text)
returns boolean
language sql immutable parallel safe set search_path = ''
as $$
  select p_vals is not null
     and array_position(p_vals, null) is null
     and p_vals <@ public.about_choices(p_field)
     and cardinality(p_vals) <= public.about_max(p_field)
     and cardinality(p_vals) = (select count(distinct v) from unnest(p_vals) v)
$$;

-- ─── coloane ─────────────────────────────────────────────────────────────
alter table public.profiles
  add column genres        text[] not null default '{}'
    constraint profiles_genres_ok check (public.about_list_ok(genres, 'genres')),
  add column interests     text[] not null default '{}'
    constraint profiles_interests_ok check (public.about_list_ok(interests, 'interests')),
  add column languages     text[] not null default '{}'
    constraint profiles_languages_ok check (public.about_list_ok(languages, 'languages')),
  add column looking_for   text[] not null default '{}'
    constraint profiles_looking_for_ok check (public.about_list_ok(looking_for, 'looking_for')),
  add column festival_vibe text
    constraint profiles_festival_vibe_ok check (festival_vibe = any (public.about_choices('festival_vibe'))),
  add column social_style  text
    constraint profiles_social_style_ok check (social_style = any (public.about_choices('social_style'))),
  add column play_style    text
    constraint profiles_play_style_ok check (play_style = any (public.about_choices('play_style')));

-- Clientul își poate schimba singur răspunsurile (doar pe rândul lui: politica "profile self update").
-- Le văd doar el și colegii de echipă (politica de select pe profiles rămâne aceeași).
grant update (genres, interests, languages, looking_for, festival_vibe, social_style, play_style)
  on public.profiles to authenticated;

-- ─── scorul de potrivire ─────────────────────────────────────────────────
-- Între 0 și 1. Ponderile sunt aceleași ca MATCH_WEIGHTS din src/features/user/aboutMe.ts.
-- Răspuns lipsă la limbă / alegerile simple = 0.5 (neutru), ca un profil vechi să nu fie nici avantajat,
-- nici exclus. Fără niciun răspuns la nimeni, ordinea e aceeași ca înainte (doar după artiști).
create or replace function public.match_score(a public.profiles, b public.profiles)
returns double precision
language sql immutable parallel safe set search_path = ''
as $$
  select 0.35 * public.jaccard(a.artists, b.artists)
       + 0.15 * public.jaccard(a.genres, b.genres)
       + 0.20 * public.jaccard(a.interests, b.interests)
       + 0.10 * public.jaccard(a.looking_for, b.looking_for)
       + 0.10 * case
                  when cardinality(a.languages) = 0 or cardinality(b.languages) = 0 then 0.5
                  when a.languages && b.languages then 1
                  else 0
                end
       + 0.04 * case
                  when a.festival_vibe is null or b.festival_vibe is null then 0.5
                  when a.festival_vibe = b.festival_vibe then 1
                  else 0
                end
       + 0.03 * coalesce(
                  1 - abs(array_position(public.about_choices('social_style'), a.social_style)
                        - array_position(public.about_choices('social_style'), b.social_style)) / 2.0,
                  0.5)
       + 0.03 * case
                  when a.play_style is null or b.play_style is null then 0.5
                  when a.play_style = b.play_style then 1
                  else 0
                end
$$;

revoke execute on function public.match_score(public.profiles, public.profiles) from public, anon, authenticated;
grant execute on function public.match_score(public.profiles, public.profiles) to service_role;

-- ─── citirea răspunsurilor din claim_ticket ──────────────────────────────
-- o listă din p_about: fără duplicate (în ordinea primită), doar valori cunoscute, cel mult maximul; altfel BAD_INPUT
create or replace function public.about_list_from(p_about jsonb, p_field text)
returns text[]
language plpgsql immutable set search_path = ''
as $$
declare
  v   jsonb := p_about -> p_field;
  out text[];
begin
  if v is null or jsonb_typeof(v) = 'null' then
    return '{}';
  end if;
  if jsonb_typeof(v) <> 'array'
     or exists (select 1 from jsonb_array_elements(v) e where jsonb_typeof(e) <> 'string') then
    raise exception using message = 'BAD_INPUT', detail = 'Răspuns invalid la ' || p_field || '.';
  end if;
  select coalesce(array_agg(x order by pos), '{}') into out
    from (select x, min(ord) as pos from jsonb_array_elements_text(v) with ordinality as t(x, ord) group by x) s;
  if not out <@ public.about_choices(p_field) then
    raise exception using message = 'BAD_INPUT', detail = 'Răspuns necunoscut la ' || p_field || '.';
  end if;
  if cardinality(out) > public.about_max(p_field) then
    raise exception using message = 'BAD_INPUT',
      detail = 'Alege cel mult ' || public.about_max(p_field) || ' la ' || p_field || '.';
  end if;
  return out;
end $$;

-- o alegere simplă din p_about: null sau o valoare cunoscută; altfel BAD_INPUT
create or replace function public.about_one_from(p_about jsonb, p_field text)
returns text
language plpgsql immutable set search_path = ''
as $$
declare
  v jsonb := p_about -> p_field;
begin
  if v is null or jsonb_typeof(v) = 'null' then
    return null;
  end if;
  if jsonb_typeof(v) <> 'string' or not (v #>> '{}') = any (public.about_choices(p_field)) then
    raise exception using message = 'BAD_INPUT', detail = 'Răspuns necunoscut la ' || p_field || '.';
  end if;
  return v #>> '{}';
end $$;

revoke execute on function public.about_list_from(jsonb, text) from public, anon, authenticated;
revoke execute on function public.about_one_from(jsonb, text) from public, anon, authenticated;

-- ─── claim_ticket, cu răspunsurile „despre tine” ─────────────────────────
-- La fel ca în 20261212091012_profiles_tickets.sql, plus p_about (jsonb, opțional):
--   {"genres": [...], "interests": [...], "languages": [...], "looking_for": [...],
--    "festival_vibe": "...", "social_style": "...", "play_style": "..."}
-- p_about null (aplicație veche) = la profil nou rămân goale, la un profil existent rămân cum erau.
drop function if exists public.claim_ticket(uuid, text, text, date, text, text[]);

create or replace function public.claim_ticket(
  p_user uuid,
  p_tid text,
  p_festival text,
  p_birth_date date,
  p_display_name text,
  p_artists text[],
  p_about jsonb default null
)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_festival  public.festivals;
  v_group     public.age_group;
  v_name      text := btrim(coalesce(p_display_name, ''));
  v_artists   text[];
  v_ticket    public.tickets;
  v_mine      public.profiles;
  v_result    public.profiles;
  v_has_about boolean := p_about is not null and jsonb_typeof(p_about) = 'object';
  v_genres    text[];
  v_interests text[];
  v_languages text[];
  v_looking   text[];
  v_vibe      text;
  v_social    text;
  v_play      text;
begin
  if p_user is null then
    raise exception using message = 'UNAUTHENTICATED', detail = 'Lipsește utilizatorul.';
  end if;

  select * into v_festival from public.festivals where id = p_festival;
  if not found then
    raise exception using message = 'INVALID_TICKET', detail = 'Festival necunoscut.';
  end if;

  v_group := public.compute_age_group(p_birth_date, v_festival.starts_on);
  if v_group is null then
    raise exception using message = 'FORBIDDEN', detail = 'QueueUp e disponibil de la 14 ani.';
  end if;

  if char_length(v_name) not between 2 and 20 then
    raise exception using message = 'BAD_INPUT', detail = 'Numele trebuie să aibă între 2 și 20 de caractere.';
  end if;

  -- artiști unici, fără spații goale, în ordinea primită
  select coalesce(array_agg(a order by first_pos), '{}') into v_artists
  from (
    select btrim(x) as a, min(ord) as first_pos
    from unnest(coalesce(p_artists, '{}')) with ordinality as t(x, ord)
    where btrim(x) <> ''
    group by btrim(x)
  ) s;
  if cardinality(v_artists) not between 3 and 10 then
    raise exception using message = 'BAD_INPUT', detail = 'Alege între 3 și 10 artiști.';
  end if;

  if p_about is not null and jsonb_typeof(p_about) not in ('object', 'null') then
    raise exception using message = 'BAD_INPUT', detail = 'Răspunsurile despre tine nu sunt valide.';
  end if;
  v_genres    := public.about_list_from(p_about, 'genres');
  v_interests := public.about_list_from(p_about, 'interests');
  v_languages := public.about_list_from(p_about, 'languages');
  v_looking   := public.about_list_from(p_about, 'looking_for');
  v_vibe      := public.about_one_from(p_about, 'festival_vibe');
  v_social    := public.about_one_from(p_about, 'social_style');
  v_play      := public.about_one_from(p_about, 'play_style');

  perform pg_advisory_xact_lock(hashtext('ticket:' || p_tid));

  select * into v_ticket from public.tickets where tid = p_tid;
  select * into v_mine from public.profiles where id = p_user;

  if v_ticket.tid is not null then
    if v_ticket.profile_id <> p_user then
      if v_mine.id is not null then
        raise exception using message = 'TICKET_USED', detail = 'Contul tău e deja legat de alt bilet.';
      end if;
      -- reinstalare / alt browser: profilul (și tot ce îl referă cu on update cascade) trece pe p_user
      update public.profiles set id = p_user where id = v_ticket.profile_id;
    end if;

    update public.profiles
       set display_name  = v_name,
           artists       = v_artists,
           genres        = case when v_has_about then v_genres    else genres end,
           interests     = case when v_has_about then v_interests else interests end,
           languages     = case when v_has_about then v_languages else languages end,
           looking_for   = case when v_has_about then v_looking   else looking_for end,
           festival_vibe = case when v_has_about then v_vibe      else festival_vibe end,
           social_style  = case when v_has_about then v_social    else social_style end,
           play_style    = case when v_has_about then v_play      else play_style end
     where id = p_user
     returning * into v_result;
    return v_result;
  end if;

  if v_mine.id is not null then
    raise exception using message = 'TICKET_USED', detail = 'Contul tău e deja legat de alt bilet.';
  end if;

  insert into public.profiles (id, display_name, age_group, festival_id, artists,
                               genres, interests, languages, looking_for, festival_vibe, social_style, play_style)
  values (p_user, v_name, v_group, v_festival.id, v_artists,
          v_genres, v_interests, v_languages, v_looking, v_vibe, v_social, v_play)
  returning * into v_result;

  insert into public.tickets (tid, festival_id, profile_id)
  values (p_tid, v_festival.id, p_user);

  return v_result;
end
$$;

revoke execute on function public.claim_ticket(uuid, text, text, date, text, text[], jsonb) from public, anon, authenticated;
grant execute on function public.claim_ticket(uuid, text, text, date, text, text[], jsonb) to service_role;

-- ─── match_queue: match_score în loc de jaccard pe artiști ───────────────
-- Restul funcției e identic cu 20261212230200_match_remember_decline.sql.
create or replace function public.match_queue(p_name text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me        public.profiles := public.require_me();
  my_q      text;
  clean     text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  proposal  uuid;
  target    uuid;
  partners  uuid[];
  partner   uuid;
begin
  if char_length(clean) not between 3 and 24 then
    raise exception using message = 'BAD_INPUT', detail = 'Numele echipei trebuie să aibă între 3 și 24 de caractere.';
  end if;
  perform public.lock_team_group(me.festival_id, me.age_group);
  perform public.expire_match_proposals(me.festival_id, me.age_group);

  select queue_id into my_q from public.positions where user_id = me.id;
  if my_q is null then
    raise exception using message = 'NOT_IN_QUEUE', detail = 'Intră mai întâi într-o coadă de pe hartă.';
  end if;
  perform pg_advisory_xact_lock(hashtext('queue:' || my_q));

  select p.id into proposal
    from public.team_match_proposals p
    join public.team_match_proposal_members m on m.proposal_id = p.id
   where p.status = 'pending' and m.user_id = me.id and m.active
   order by p.created_at desc
   limit 1;
  if proposal is not null then
    return public.team_match_proposal_json(proposal);
  end if;
  if exists (select 1 from public.team_members where user_id = me.id) then
    raise exception using message = 'ALREADY_IN_TEAM', detail = 'Ești deja într-o echipă.';
  end if;
  if me.is_ghost then
    raise exception using message = 'FORBIDDEN', detail = 'Ești în ghost mode. Dezactivează-l ca să intri într-o echipă.';
  end if;

  select t.id into target
    from public.teams t
    join public.team_members tm on tm.team_id = t.id
    join public.profiles member on member.id = tm.user_id
   where t.queue_id = my_q and t.festival_id = me.festival_id and t.age_group = me.age_group
     and t.origin = 'matching'
     -- o echipă refuzată nu-ți mai e propusă 30 de minute
     and not exists (
       select 1
         from public.team_match_proposals dp
         join public.team_match_proposal_members dm on dm.proposal_id = dp.id
        where dp.target_team_id = t.id and dm.user_id = me.id and dm.status = 'declined'
          and dp.created_at > now() - interval '30 minutes'
     )
   group by t.id, t.created_at
  having count(*) +
         (select count(*) from public.team_invites i where i.team_id = t.id) +
         (select count(*) from public.team_match_proposals mp
           join public.team_match_proposal_members m on m.proposal_id = mp.id
          where mp.target_team_id = t.id and mp.status = 'pending' and m.active) < 6
     and bool_and(member.age_group = me.age_group)
   order by avg(public.match_score(member, me)) desc, count(*) desc, t.created_at, t.id
   limit 1;

  if target is not null then
    insert into public.team_match_proposals
      (created_by, target_team_id, festival_id, queue_id, age_group, team_name, color)
    select me.id, target, me.festival_id, my_q, me.age_group, t.name, t.color
      from public.teams t where t.id = target
    returning id into proposal;
    insert into public.team_match_proposal_members (proposal_id, user_id, status, active)
    select proposal, tm.user_id, 'accepted', false
      from public.team_members tm where tm.team_id = target;
    insert into public.team_match_proposal_members (proposal_id, user_id, status, active)
    values (proposal, me.id, 'pending', true);
    return public.team_match_proposal_json(proposal);
  end if;

  select coalesce(array_agg(c.id order by c.score desc, c.updated_at, c.id), '{}'::uuid[])
    into partners
    from (
      select p.id, public.match_score(p, me) as score, po.updated_at
        from public.profiles p
        join public.positions po on po.user_id = p.id
       where po.queue_id = my_q
         and p.festival_id = me.festival_id
         and p.age_group = me.age_group
         and p.id <> me.id
         and not p.is_ghost
         and not exists (select 1 from public.team_members tm where tm.user_id = p.id)
         and not exists (
           select 1
             from public.team_match_proposal_members pm
             join public.team_match_proposals mp on mp.id = pm.proposal_id
            where pm.user_id = p.id and pm.active and mp.status = 'pending'
         )
         -- nici oamenii dintr-o propunere refuzată (de tine sau de ei) în ultimele 30 de minute
         and not exists (
           select 1
             from public.team_match_proposals dp
             join public.team_match_proposal_members d_me on d_me.proposal_id = dp.id and d_me.user_id = me.id
             join public.team_match_proposal_members d_p on d_p.proposal_id = dp.id and d_p.user_id = p.id
            where dp.target_team_id is null
              and dp.created_at > now() - interval '30 minutes'
              and (d_me.status = 'declined' or d_p.status = 'declined')
         )
       order by score desc, po.updated_at, p.id
       limit 4
    ) c;
  if cardinality(partners) = 0 then return null; end if;

  insert into public.team_match_proposals
    (created_by, festival_id, queue_id, age_group, team_name, color)
  values (me.id, me.festival_id, my_q, me.age_group, clean, public.random_color())
  returning id into proposal;
  insert into public.team_match_proposal_members (proposal_id, user_id, status, active)
  values (proposal, me.id, 'pending', true);
  foreach partner in array partners loop
    insert into public.team_match_proposal_members (proposal_id, user_id, status, active)
    values (proposal, partner, 'pending', true);
  end loop;
  return public.team_match_proposal_json(proposal);
end $$;
