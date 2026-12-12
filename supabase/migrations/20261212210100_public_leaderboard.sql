-- Ecranul de proiector (RT-07): clasamentul și battle-urile în desfășurare, fără login.
--
-- Proiectorul nu are profil, iar RLS-ul pe teams arată doar echipele din grupa ta. Nu slăbim RLS-ul:
-- două funcții security definer, apelabile și de anon, care întorc DOAR ce se vede pe un ecran public:
--   - public_leaderboard: team_id, name, color, score (fără membri, fără poziții, fără coadă);
--   - public_live_battles: battle-urile pe echipe active acum, cu numele, culoarea și scorul celor două
--     echipe (fără jucători, fără întrebări). 1 vs 1 nu apare (sunt oameni, nu echipe).
-- Grupa vine ca parametru (proiectorul o ia din URL); o grupă necunoscută dă 0 rânduri.
-- Realtime nu trece de RLS pentru anon, deci proiectorul face polling (1 s).
--
-- Depinde de 20261212200400_battle_solo.sql (battles.mode).

create or replace function public.public_leaderboard(p_festival text, p_age_group text)
returns table (team_id uuid, name text, color text, score integer)
language sql stable security definer set search_path = ''
as $$
  select t.id, t.name, t.color, t.score
  from public.teams t
  where t.festival_id = p_festival
    and t.age_group::text = p_age_group
    and exists (select 1 from public.team_members m where m.team_id = t.id)
  order by t.score desc, t.name
  limit 20
$$;

create or replace function public.public_live_battles(p_festival text, p_age_group text)
returns table (
  id uuid, current_q integer, total_q integer,
  a_id uuid, a_name text, a_color text, a_score integer,
  b_id uuid, b_name text, b_color text, b_score integer
)
language sql stable security definer set search_path = ''
as $$
  select b.id, b.current_q, b.total_q,
         ta.id, ta.name, ta.color, b.score_a,
         tb.id, tb.name, tb.color, b.score_b
  from public.battles b
  join public.teams ta on ta.id = b.team_a
  join public.teams tb on tb.id = b.team_b
  where b.mode = 'team'
    and b.status = 'active'
    and b.festival_id = p_festival
    and b.age_group::text = p_age_group
    and b.q_ends_at > now() - interval '30 seconds'
  order by b.created_at desc
  limit 6
$$;

revoke execute on function public.public_leaderboard(text, text) from public;
revoke execute on function public.public_live_battles(text, text) from public;
grant execute on function public.public_leaderboard(text, text) to anon, authenticated;
grant execute on function public.public_live_battles(text, text) to anon, authenticated;
