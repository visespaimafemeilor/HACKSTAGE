-- Întăriri de confidențialitate (după verificarea codului față de planul tehnic, secțiunea 4).
--
-- 1. positions: politica "pos self or teammate" (copiată din plan) lăsa pe oricine să citească DIRECT din
--    tabel poziția exactă a colegilor, inclusiv a celor în ghost mode și în grupa 14_15. UI-ul folosea
--    teammate_positions(), care îi filtra, dar o aplicație modificată ocolea filtrul. Acum tabelul aplică
--    aceleași reguli ca teammate_positions():
--      * propria poziție: mereu;
--      * colegii: doar dacă NU ești 14_15, colegul nu e 14_15, nu e în ghost mode și e din grupa ta.
--
-- 2. avatars: bucket-ul era public, deci oricine avea URL-ul (și fără cont) vedea poza, inclusiv pozele
--    minorilor. Acum e privat: o poză se poate citi (deci și semna) doar de proprietar și de cei din
--    același festival și aceeași grupă de vârstă. Clientul cere URL-uri semnate (createSignedUrls).
--
-- 3. friend_code(uuid) nu mai e expus clientului: cu el, oricine putea calcula codul de prieten al oricărui
--    user_id primit de pe hartă și se putea adăuga singur ca prieten. Clientul își ia codul doar prin
--    my_friend_code(); add_friend și player_markers rulează ca owner, deci merg mai departe.

-- ═══ 1. positions ═══════════════════════════════════════════════════════
-- security definer: citește profiles / team_members fără RLS, deci politica nu depinde de alte politici.
create or replace function public.can_see_position(p_user uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_user = auth.uid()
      or exists (
        select 1
        from public.profiles me
        join public.team_members my_tm on my_tm.user_id = me.id
        join public.team_members tm on tm.team_id = my_tm.team_id and tm.user_id = p_user
        join public.profiles p on p.id = tm.user_id
        where me.id = auth.uid()
          and me.age_group <> '14_15'
          and p.age_group = me.age_group
          and p.festival_id = me.festival_id
          and not p.is_ghost
      )
$$;

revoke execute on function public.can_see_position(uuid) from public, anon;
grant execute on function public.can_see_position(uuid) to authenticated;

drop policy if exists "pos self or teammate" on public.positions;
create policy "pos self or teammate" on public.positions for select
  using (public.can_see_position(user_id));

-- ═══ 2. avatars ═════════════════════════════════════════════════════════
update storage.buckets set public = false where id = 'avatars';

-- folderul din bucket = id-ul proprietarului (vezi "avatars own insert")
create or replace function public.can_see_avatar(p_owner text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles me
    join public.profiles p on p.id::text = p_owner
    where me.id = auth.uid()
      and (p.id = me.id or (p.festival_id = me.festival_id and p.age_group = me.age_group))
  )
$$;

revoke execute on function public.can_see_avatar(text) from public, anon;
grant execute on function public.can_see_avatar(text) to authenticated;

drop policy if exists "avatars own select" on storage.objects;
drop policy if exists "avatars same group select" on storage.objects;
create policy "avatars same group select" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and public.can_see_avatar((storage.foldername(name))[1]));

-- ═══ 3. friend_code ═════════════════════════════════════════════════════
revoke execute on function public.friend_code(uuid) from public, anon, authenticated;
