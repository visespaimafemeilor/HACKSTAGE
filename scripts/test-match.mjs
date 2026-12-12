// Teste BE-06: rulează supabase/tests/match.sql, apoi testul de concurență pentru match_user.
//
//   npm run test:match
//
// Variabile (opționale):
//   DATABASE_URL  baza de test (implicit Supabase local: postgresql://postgres:postgres@127.0.0.1:54322/postgres)
//   PSQL          calea către psql (implicit "psql" din PATH)
//   ROUNDS        câte încercări de concurență (implicit 20, ca în criteriile de evaluare din plan)
//   CALLERS       câte apeluri simultane pe încercare (implicit 20)
//
// Concurența: CALLERS oameni din aceeași coadă și grupă, fără echipă, apasă „Găsește echipă” în același
// moment, fiecare pe conexiunea lui. Cu lock-ul pe coadă rezultatul trebuie să fie același ca la apeluri
// pe rând: toți au echipă, echipele se umplu până la 6 înainte să apară una nouă (deci cel mult o echipă
// cu loc), nicio echipă de 1 sau peste 6. „Echipe duplicate” = echipe cu loc în plus față de una.
// Datele de test se șterg la final (și dacă testul pică).
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'

const DB = process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
const PSQL = process.env.PSQL ?? 'psql'
const ROUNDS = Number(process.env.ROUNDS ?? 20)
const CALLERS = Number(process.env.CALLERS ?? 20)
const QUEUE = 'test-concurenta'
const BARRIER_MS = Math.max(2000, CALLERS * 100)

function psql(args, input) {
  return new Promise((resolve) => {
    const p = spawn(PSQL, [DB, '-X', '-v', 'ON_ERROR_STOP=1', '-At', ...args], { stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    p.stdout.on('data', (d) => (out += d))
    p.stderr.on('data', (d) => (err += d))
    p.on('error', (e) => resolve({ code: -1, out, err: String(e) }))
    p.on('close', (code) => resolve({ code, out: out.trim(), err: err.trim() }))
    p.stdin.end(input ?? '')
  })
}

async function sql(query) {
  const r = await psql(['-q'], query)
  if (r.code !== 0) throw new Error(`psql a eșuat:\n${r.err}\n--- query ---\n${query.slice(0, 500)}`)
  return r.out
}

const lit = (s) => `'${String(s).replaceAll("'", "''")}'`

async function setupRound(ids) {
  const users = ids
    .map((id) => `('00000000-0000-0000-0000-000000000000', ${lit(id)}, 'authenticated', 'authenticated', true, '{"provider":"anonymous","test":true}', '{}', now(), now())`)
    .join(',\n')
  // artiști diferiți ca scorurile să nu fie toate egale
  const profiles = ids
    .map((id, i) => `(${lit(id)}, ${lit('Conc ' + (i + 1))}, '16_17', 'nibiru', array['Ian','Nane','Azteca','Artist ${i % 5}'])`)
    .join(',\n')
  const positions = ids.map((id, i) => `(${lit(id)}, ${lit(QUEUE)}, 10, ${10 + i})`).join(',\n')
  await sql(`
    insert into public.queues (id, festival_id, name, type, polygon, anchor, capacity, service_rate_per_min)
    values (${lit(QUEUE)}, 'nibiru', 'Test concurență', 'entrance', '[[0,0],[100,0],[100,100],[0,100]]', '[50,50]', 50, 5)
    on conflict (id) do nothing;
    insert into auth.users (instance_id, id, aud, role, is_anonymous, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
    ${users};
    insert into public.profiles (id, display_name, age_group, festival_id, artists) values
    ${profiles};
    insert into public.positions (user_id, queue_id, x, y) values
    ${positions};
  `)
}

async function cleanup(ids) {
  const list = ids.length ? ids.map(lit).join(',') : 'null'
  await sql(`
    delete from public.teams where queue_id = ${lit(QUEUE)};
    delete from auth.users where id in (${list});
  `)
}

async function round(n) {
  const ids = Array.from({ length: CALLERS }, () => randomUUID())
  await setupRound(ids)
  try {
    // toți se conectează, apoi așteaptă același moment și apelează match_user deodată
    const start = new Date(Date.now() + BARRIER_MS).toISOString()
    const calls = await Promise.all(
      ids.map((id) =>
        psql(['-q'], `
          select pg_sleep(greatest(0, extract(epoch from (${lit(start)}::timestamptz - clock_timestamp()))));
          select coalesce(public.match_user(${lit(id)})::text, 'null');
        `),
      ),
    )

    const unexpected = calls.filter((c) => c.code !== 0 && !/ALREADY_IN_TEAM/.test(c.err))
    const report = JSON.parse(
      await sql(`
        with t as (
          select t.id, count(tm.user_id)::int as size
          from public.teams t left join public.team_members tm on tm.team_id = t.id
          where t.queue_id = ${lit(QUEUE)}
          group by t.id
        )
        select json_build_object(
          'teams', (select count(*) from t),
          'sizes', (select coalesce(json_agg(size order by size desc), '[]') from t),
          'with_room', (select count(*) from t where size < 6),
          'bad_size', (select count(*) from t where size < 2 or size > 6),
          'matched', (select count(*) from public.team_members tm join public.teams x on x.id = tm.team_id
                       where x.queue_id = ${lit(QUEUE)}),
          'mixed_groups', (select count(*) from (
             select tm.team_id from public.team_members tm join public.profiles p on p.id = tm.user_id
             join public.teams x on x.id = tm.team_id where x.queue_id = ${lit(QUEUE)}
             group by tm.team_id having count(distinct p.age_group) > 1) s)
        )`),
    )
    const duplicates = Math.max(0, report.with_room - 1)
    const ok =
      unexpected.length === 0 &&
      duplicates === 0 &&
      report.bad_size === 0 &&
      report.mixed_groups === 0 &&
      report.matched === CALLERS
    const errs = calls.filter((c) => c.code !== 0).length
    console.log(
      `${ok ? 'ok  ' : 'FAIL'} încercarea ${String(n).padStart(2)}: ${report.teams} echipe [${report.sizes.join(', ')}], ` +
        `${report.matched}/${CALLERS} cu echipă, ${errs} x ALREADY_IN_TEAM, duplicate: ${duplicates}`,
    )
    for (const c of unexpected) console.log('     eroare neașteptată:', c.err || c.out)
    return { ok, duplicates }
  } finally {
    await cleanup(ids)
  }
}

async function main() {
  console.log(`== supabase/tests/match.sql`)
  const unit = await psql(['-f', 'supabase/tests/match.sql'])
  const lines = (unit.err + '\n' + unit.out).split(/\r?\n/).filter((l) => /ok {2}|FAIL|ERROR|toate testele/.test(l))
  for (const l of lines) console.log('  ' + l.replace(/^psql:[^:]+:\d+: (NOTICE|ERROR): {1,2}/, ''))
  if (unit.code !== 0) {
    console.error(unit.err)
    process.exit(1)
  }

  console.log(`\n== concurență: ${ROUNDS} încercări x ${CALLERS} apeluri simultane în aceeași coadă`)
  await cleanup([])
  let failed = 0
  let duplicates = 0
  for (let i = 1; i <= ROUNDS; i++) {
    const r = await round(i)
    if (!r.ok) failed++
    duplicates += r.duplicates
  }
  await sql(`delete from public.queues where id = ${lit(QUEUE)};`)
  console.log(`\nconcurență: ${ROUNDS - failed}/${ROUNDS} încercări corecte, ${duplicates} echipe duplicate în total`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
