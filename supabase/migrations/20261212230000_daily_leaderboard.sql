-- Clasamentul zilei: jucătorii care au jucat în ziua aceea, după puncte, ca să alegem primii 3 câștigători.
--
-- Regulile, impuse aici:
--   * îl vede oricine are cont (profil); fără profil my_festival() e null, deci 0 rânduri;
--   * tot festivalul tău, toate grupele de vârstă la un loc (cerință: un singur top 3 pe zi și festival);
--   * apare cine a răspuns la cel puțin o întrebare în ziua aceea, în orice battle (pe echipe sau 1 vs 1);
--   * punctele = suma punctelor lui din battle_answers în ziua aceea (nu scorul echipei);
--   * ziua e după ora României (Europe/Bucharest): un răspuns de la 00:30 contează la ziua nouă;
--   * boții nu apar (nu pot câștiga premii);
--   * locul e unic: la egalitate de puncte, mai multe răspunsuri corecte, apoi cine a ajuns primul la scor
--     (ultimul răspuns mai devreme). Așa „primii 3” sunt mereu exact 3 oameni;
--   * doar numele afișat, fără poză, grupă sau poziție: îl văd și oameni din alte grupe de vârstă.
-- Întoarce primii 50 și, dacă ești mai jos, și rândul tău.
--
-- Depinde de 20261212200300_battle_bots.sql (is_bot) și 20261212200400_battle_solo.sql (battle_answers.team_id null).

create index if not exists battle_answers_answered_at_idx on public.battle_answers (answered_at);

create or replace function public.daily_leaderboard(p_day date)
returns table (
  rank     integer,
  user_id  uuid,
  name     text,
  points   integer,
  correct  integer,
  battles  integer,
  is_me    boolean
)
language sql stable security definer set search_path = ''
as $$
  with per_user as (
    select a.user_id,
           sum(a.points)::integer                          as points,
           (count(*) filter (where a.points > 0))::integer as correct,
           count(distinct a.battle_id)::integer            as battles,
           max(a.answered_at)                              as last_at
    from public.battle_answers a
    join public.battles b on b.id = a.battle_id
    where b.festival_id = public.my_festival()
      -- intervalul zilei la ora României, ca indexul pe answered_at să poată fi folosit
      and a.answered_at >= (p_day::timestamp at time zone 'Europe/Bucharest')
      and a.answered_at <  ((p_day + 1)::timestamp at time zone 'Europe/Bucharest')
      and not public.is_bot(a.user_id)
    group by a.user_id
  ),
  ranked as (
    select u.user_id, p.display_name, u.points, u.correct, u.battles,
           row_number() over (order by u.points desc, u.correct desc, u.last_at asc, u.user_id) as rn
    from per_user u
    join public.profiles p on p.id = u.user_id
  )
  select r.rn::integer, r.user_id, r.display_name, r.points, r.correct, r.battles, r.user_id = auth.uid()
  from ranked r
  where r.rn <= 50 or r.user_id = auth.uid()
  order by r.rn
$$;

revoke execute on function public.daily_leaderboard(date) from public, anon;
grant execute on function public.daily_leaderboard(date) to authenticated;
