#!/usr/bin/env bash
# RT-05, „gata când”: 10 apeluri simultane la battle_next → un singur avans.
# Rulare (Git Bash, cu Supabase local pornit):  bash supabase/tests/battle_next_concurrency.sh
# Creează date de test, lansează 10 sesiuni în paralel, verifică, apoi șterge datele.
set -u
DB="docker exec -i supabase_db_queueup psql -U postgres -d postgres -qtA -v ON_ERROR_STOP=1"
A=00000000-0000-0000-0000-00000000c0a1
B=00000000-0000-0000-0000-00000000c0b1
TA=10000000-0000-0000-0000-00000000c00a
TB=10000000-0000-0000-0000-00000000c00b

cleanup() { $DB -c "delete from public.teams where id in ('$TA','$TB'); delete from auth.users where id in ('$A','$B');" >/dev/null; }
cleanup

# 1) două echipe de câte un om, un battle activ, Ana a răspuns corect (1000 de puncte), runda a expirat
BATTLE=$($DB <<SQL
insert into auth.users (id, aud, role) values ('$A','authenticated','authenticated'), ('$B','authenticated','authenticated');
insert into public.profiles (id, display_name, age_group, festival_id, artists) values
  ('$A','Ana','16_17','nibiru',array['Ian','Inna','Nane']), ('$B','Ioana','16_17','nibiru',array['Ian','Inna','Nane']);
insert into public.teams (id, festival_id, queue_id, age_group, name, color) values
  ('$TA','nibiru','q','16_17','A','#111'), ('$TB','nibiru','q','16_17','B','#222');
insert into public.team_members (user_id, team_id) values ('$A','$TA'), ('$B','$TB');
with b as (
  insert into public.battles (festival_id, age_group, team_a, team_b, status, current_q, q_ends_at)
  values ('nibiru','16_17','$TA','$TB','active',0, now() - interval '1 second') returning id
), r as (
  insert into public.battle_rounds (battle_id, idx, question_id)
  select b.id, g, (select id from public.questions order by id offset g limit 1) from b, generate_series(0,4) g
)
insert into public.battle_answers (battle_id, idx, user_id, team_id, choice, points)
select id, 0, '$A', '$TA', 0, 1000 from b returning battle_id;
SQL
)
echo "battle: $BATTLE"

# 2) 10 sesiuni în paralel, jumătate din echipa A, jumătate din B, toate apelează battle_next
OUT=$(mktemp -d)
for i in $(seq 1 10); do
  U=$([ $((i % 2)) -eq 0 ] && echo $A || echo $B)
  $DB <<SQL > "$OUT/$i.txt" 2>&1 &
begin;
select set_config('request.jwt.claims', '{"sub":"$U","role":"authenticated"}', true);
set local role authenticated;
select public.battle_next('$BATTLE');
commit;
SQL
done
wait

# 3) verificare: o singură rundă avansată, punctele adăugate o singură dată
RES=$($DB -c "select current_q || ' ' || score_a from public.battles where id = '$BATTLE'")
OKS=$(grep -l '"current_q": 1' "$OUT"/*.txt | wc -l | tr -d ' ')
echo "apeluri care au răspuns cu runda 1: $OKS din 10"
grep -h -i error "$OUT"/*.txt | head -3
rm -rf "$OUT"
echo "după 10 apeluri simultane: current_q score_a = $RES"
cleanup
if [ "$RES" = "1 1000" ] && [ "$OKS" = "10" ]; then echo "OK: un singur avans (current_q 0 → 1, scorul adăugat o dată)"; exit 0
else echo "EȘUAT: așteptam '1 1000'"; exit 1; fi
