-- Provocările primite și battle-urile în care joci (RT-03, ChallengeModal).
--
-- open_battles(): battle-urile care așteaptă răspuns sau sunt în desfășurare și în care e utilizatorul
-- curent (echipa lui sau el, la 1 vs 1), fiecare cu:
--   - my_side: 'a' (a provocat) sau 'b' (a fost provocat);
--   - expires_at: la 'pending', când expiră provocarea (created_at + battle_pending_seconds()), ora
--     serverului, ca toate telefoanele să arate același countdown;
--   - opponent: cine e de partea cealaltă: numele și culoarea echipei (și câți membri are) sau, la
--     1 vs 1, numele și poza jucătorului. Fără membri, fără poziții.
-- De ce o funcție și nu un select pe battles: RLS nu arată profilul unui jucător din afara echipei tale,
-- deci clientul n-ar putea afla cine îl provoacă la 1 vs 1.
--
-- Provocările expirate trec întâi în 'declined' (ca battle_busy), ca cine a provocat să vadă „expirat”.
-- Aceleași bariere ca politica „my battles”: doar battle-urile tale, doar din grupa ta.
--
-- Depinde de 20261212200500_avatars.sql (avatar_path) și 20261212200400_battle_solo.sql.

create or replace function public.open_battles()
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  me   uuid := auth.uid();
  my_t uuid := public.my_team();
  my_g public.age_group := public.my_age_group();
  res  jsonb;
begin
  if me is null then
    raise exception using message = 'UNAUTHENTICATED', detail = 'Nu ești autentificat.';
  end if;

  update public.battles set status = 'declined', updated_at = now()
  where status = 'pending'
    and created_at < now() - make_interval(secs => public.battle_pending_seconds())
    and ((my_t is not null and my_t in (team_a, team_b)) or me in (player_a, player_b));

  select coalesce(jsonb_agg(x.j order by x.created desc), '[]'::jsonb) into res
  from (
    select
      b.created_at as created,
      public.battle_json(b) || jsonb_build_object(
        'my_side', s.side,
        'expires_at', case when b.status = 'pending'
                           then b.created_at + make_interval(secs => public.battle_pending_seconds()) end,
        'opponent', case
          when b.mode = 'solo' then (
            select jsonb_build_object('id', p.id, 'name', p.display_name, 'color', '#E2358E', 'size', 1,
                                      'avatar_path', p.avatar_path)
            from public.profiles p
            where p.id = case s.side when 'a' then b.player_b else b.player_a end)
          else (
            select jsonb_build_object('id', t.id, 'name', t.name, 'color', t.color,
                                      'size', (select count(*) from public.team_members m where m.team_id = t.id),
                                      'avatar_path', null)
            from public.teams t
            where t.id = case s.side when 'a' then b.team_b else b.team_a end)
        end
      ) as j
    from public.battles b
    cross join lateral (select public.battle_my_side(b) as side) s
    where s.side is not null
      and b.age_group = my_g
      and ((my_t is not null and my_t in (b.team_a, b.team_b)) or me in (b.player_a, b.player_b))
      and (b.status = 'pending'
           or (b.status = 'active' and b.q_ends_at > now() - interval '30 seconds'))
  ) x;

  return res;
end $$;

revoke execute on function public.open_battles() from public, anon;
grant execute on function public.open_battles() to authenticated;
