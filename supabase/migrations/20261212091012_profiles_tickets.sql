-- Profiluri și bilete (BE-01 parțial + BE-04).
-- Toate scrierile trec prin Edge Function claim-ticket -> claim_ticket(); clientul doar citește
-- propriul profil și poate modifica display_name, artists, is_ghost.

-- ─── tipuri ──────────────────────────────────────────────────────────────
create type public.age_group as enum ('14_15', '16_17', '18_plus');

-- ─── festivaluri ─────────────────────────────────────────────────────────
create table public.festivals (
  id         text primary key,
  name       text not null,
  starts_on  date not null
);

insert into public.festivals (id, name, starts_on) values
  ('beach-please', 'Beach, Please!', '2027-07-08'),
  ('nibiru',       'Nibiru',         '2027-08-05');  -- TODO: data reală Nibiru

alter table public.festivals enable row level security;
create policy "festivals readable" on public.festivals for select using (true);
revoke insert, update, delete on public.festivals from anon, authenticated;

-- ─── profiluri ───────────────────────────────────────────────────────────
-- id = auth.uid() al utilizatorului anonim. Tabelele care referă profiles(id) trebuie să aibă
-- "on update cascade": la reinstalarea PWA, profilul se mută pe noul utilizator (vezi claim_ticket).
create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  display_name  text not null check (char_length(btrim(display_name)) between 2 and 20),
  age_group     public.age_group not null,
  festival_id   text not null references public.festivals (id),
  artists       text[] not null check (cardinality(artists) between 3 and 10),
  is_ghost      boolean not null default false,
  created_at    timestamptz not null default now()
);

create index profiles_festival_group_idx on public.profiles (festival_id, age_group);

alter table public.profiles enable row level security;

-- Deocamdată: doar propriul profil. Clauza "sau coleg de echipă" se adaugă când există
-- team_members / my_team() (BE-03).
create policy "profile self" on public.profiles for select using (id = auth.uid());
create policy "profile self update" on public.profiles for update
  using (id = auth.uid()) with check (id = auth.uid());

-- Grupa, festivalul și id-ul nu pot fi modificate de client.
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name, artists, is_ghost) on public.profiles to authenticated;

-- ─── bilete ──────────────────────────────────────────────────────────────
-- Leagă tid-ul din bilet de profil. Invizibil pentru client (RLS fără policy).
create table public.tickets (
  tid          text primary key,
  festival_id  text not null references public.festivals (id),
  profile_id   uuid not null unique references public.profiles (id) on update cascade on delete cascade,
  claimed_at   timestamptz not null default now()
);

alter table public.tickets enable row level security;
revoke all on public.tickets from anon, authenticated;

-- ─── grupa de vârstă ─────────────────────────────────────────────────────
-- Vârsta în ani împliniți la data festivalului. null = sub 14 ani.
create or replace function public.compute_age_group(bd date, starts_on date)
returns public.age_group
language sql immutable
set search_path = ''
as $$
  select case
    when extract(year from age(starts_on, bd)) < 14 then null
    when extract(year from age(starts_on, bd)) < 16 then '14_15'
    when extract(year from age(starts_on, bd)) < 18 then '16_17'
    else '18_plus'
  end::public.age_group
$$;

-- ─── claim_ticket ────────────────────────────────────────────────────────
-- Apelată DOAR de Edge Function claim-ticket (service role), după verificarea semnăturii HMAC.
-- Atomică: lock pe tid, ca două apeluri simultane cu același bilet să nu creeze două profiluri.
--
-- Cazuri:
--   bilet nou, utilizator fără profil      -> creează profilul + leagă biletul
--   bilet al aceluiași utilizator          -> actualizează nume + artiști (grupa rămâne)
--   bilet al altui utilizator anonim       -> mută profilul pe utilizatorul curent
--                                             (aceeași persoană după reinstalarea PWA)
--   utilizatorul are deja profil din alt bilet -> TICKET_USED
create or replace function public.claim_ticket(
  p_user uuid,
  p_tid text,
  p_festival text,
  p_birth_date date,
  p_display_name text,
  p_artists text[]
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
       set display_name = v_name, artists = v_artists
     where id = p_user
     returning * into v_result;
    return v_result;
  end if;

  if v_mine.id is not null then
    raise exception using message = 'TICKET_USED', detail = 'Contul tău e deja legat de alt bilet.';
  end if;

  insert into public.profiles (id, display_name, age_group, festival_id, artists)
  values (p_user, v_name, v_group, v_festival.id, v_artists)
  returning * into v_result;

  insert into public.tickets (tid, festival_id, profile_id)
  values (p_tid, v_festival.id, p_user);

  return v_result;
end
$$;

revoke execute on function public.claim_ticket(uuid, text, text, date, text, text[]) from public, anon, authenticated;
grant execute on function public.claim_ticket(uuid, text, text, date, text, text[]) to service_role;
