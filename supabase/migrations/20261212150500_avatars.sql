-- Poza de profil (opțională) și numele ales pentru jucătorii solo.
--
-- - profiles.avatar_path: calea pozei în bucket-ul avatars („<user_id>/<uuid>.jpg”) sau null;
--   se schimbă doar prin set_avatar() / clear_avatar(), care verifică calea (nu poți pune
--   poza altcuiva sau un link oarecare);
-- - bucket-ul avatars: public la citire după URL (ca să meargă <img>), JPEG, max 300 KB;
--   fiecare scrie / șterge doar în folderul lui și nu poate lista folderele altora;
-- - player_markers() trimite acum numele (display_name) și poza, în loc de codul QU-XXXX.
--   Regulile de vizibilitate rămân: aceeași grupă și același festival, fără ghost, niciodată 14–15.
--
-- Depinde de 20261212150400_battle_solo.sql (player_markers).

-- ─── profil ──────────────────────────────────────────────────────────────
alter table public.profiles
  add column avatar_path text
  constraint profiles_avatar_path_own check (
    avatar_path is null or avatar_path ~ ('^' || id::text || '/[0-9a-f-]{36}\.jpg$')
  );
-- fără grant update pe avatar_path: doar prin funcțiile de mai jos

-- ─── storage ─────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 300 * 1024, array['image/jpeg'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "avatars own insert" on storage.objects;
drop policy if exists "avatars own select" on storage.objects;
drop policy if exists "avatars own delete" on storage.objects;
create policy "avatars own insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
-- select doar pe folderul tău (îl cere ștergerea); pozele altora se văd prin URL-ul public, nu prin listare
create policy "avatars own select" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatars own delete" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- ─── set_avatar / clear_avatar ───────────────────────────────────────────
-- set_avatar: request {"p_path": "<user_id>/<uuid>.jpg"} (fișierul trebuie să fie deja încărcat).
-- response: calea veche (ca s-o ștergă clientul) sau null. erori: UNAUTHENTICATED | BAD_INPUT
create or replace function public.set_avatar(p_path text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_old text;
begin
  if auth.uid() is null then
    raise exception using message = 'UNAUTHENTICATED', detail = 'Nu ești autentificat.';
  end if;
  if p_path is null or p_path !~ ('^' || auth.uid()::text || '/[0-9a-f-]{36}\.jpg$') then
    raise exception using message = 'BAD_INPUT', detail = 'Poză invalidă.';
  end if;
  if not exists (select 1 from storage.objects where bucket_id = 'avatars' and name = p_path) then
    raise exception using message = 'BAD_INPUT', detail = 'Poza nu a fost încărcată.';
  end if;

  select avatar_path into v_old from public.profiles where id = auth.uid() for update;
  update public.profiles set avatar_path = p_path where id = auth.uid();
  return nullif(v_old, p_path);
end $$;

-- clear_avatar: scoate poza din profil; response: calea veche (ca s-o ștergă clientul) sau null
create or replace function public.clear_avatar()
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_old text;
begin
  if auth.uid() is null then
    raise exception using message = 'UNAUTHENTICATED', detail = 'Nu ești autentificat.';
  end if;
  select avatar_path into v_old from public.profiles where id = auth.uid() for update;
  update public.profiles set avatar_path = null where id = auth.uid();
  return v_old;
end $$;

-- ─── player_markers: nume + poză ─────────────────────────────────────────
drop function public.player_markers(text);
create function public.player_markers(p_festival text)
returns table (user_id uuid, name text, avatar_path text, queue_id text, x double precision, y double precision, common integer)
language sql stable security definer set search_path = ''
as $$
  with me as (
    select id, age_group, festival_id, artists from public.profiles where id = auth.uid()
  )
  select
    p.id as user_id,
    p.display_name as name,
    p.avatar_path,
    q.id as queue_id,
    (q.anchor ->> 0)::double precision as x,
    (q.anchor ->> 1)::double precision as y,
    (select count(*) from unnest(p.artists) a where a = any(me.artists))::integer as common
  from me
  join public.profiles p
    on p.festival_id = me.festival_id and p.age_group = me.age_group and p.id <> me.id
   and not p.is_ghost and p.age_group <> '14_15'
  join public.positions po on po.user_id = p.id
  join public.queues q on q.id = po.queue_id
  where me.age_group <> '14_15'
    and me.festival_id = p_festival
    and not exists (select 1 from public.team_members tm where tm.user_id = p.id)
  order by common desc, name
$$;

-- ─── drepturi ────────────────────────────────────────────────────────────
revoke execute on function public.set_avatar(text) from public, anon;
revoke execute on function public.clear_avatar() from public, anon;
revoke execute on function public.player_markers(text) from public, anon;
grant execute on function public.set_avatar(text) to authenticated;
grant execute on function public.clear_avatar() to authenticated;
grant execute on function public.player_markers(text) to authenticated;
