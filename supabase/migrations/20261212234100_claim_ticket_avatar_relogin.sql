-- Reintrarea cu același bilet (alt browser / reinstalare) pica pentru cine avea poză de profil:
-- profilul trecea pe noul cont, dar avatar_path rămânea în folderul contului vechi, iar
-- profiles_avatar_path_own cere folderul contului curent (eroare 23514, „Ceva n-a mers”).
-- Acum poza e scoasă din profil la mutare. Restul funcției e identic cu 20261212233000_profile_about.sql.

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
      -- poza rămâne în folderul contului vechi (storage), iar profiles_avatar_path_own cere folderul
      -- contului curent: o scoatem din profil, utilizatorul o poate pune din nou
      update public.profiles set id = p_user, avatar_path = null where id = v_ticket.profile_id;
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
