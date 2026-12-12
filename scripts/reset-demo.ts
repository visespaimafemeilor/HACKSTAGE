/**
 * reset-demo.ts — readuce baza la starea din seed între două demo-uri (BE-07).
 *
 * Rulare:  npm run reset-demo            (cere confirmare dacă ținta nu e localhost)
 *          npm run reset-demo -- --yes   (fără confirmare, ex. din alt script)
 *
 * Ce face:
 *   1. șterge pozele de profil din bucket-ul avatars (doar oamenii reali au poze), prin API-ul de Storage;
 *   2. apelează reset_demo() (supabase/migrations/20261212210200_reset_demo.sql), care șterge
 *      utilizatorii reali, battle-urile, raportările, echipele care nu sunt din seed și readuce echipele
 *      boților și scorurile la 0.
 *
 * Config din .env (niciodată în cod):
 *   SUPABASE_URL (sau VITE_SUPABASE_URL)  — local: http://127.0.0.1:54321
 *   SUPABASE_SERVICE_ROLE_KEY             — din `supabase status` (local) sau dashboard → API (online)
 */
import { createClient } from '@supabase/supabase-js'
import { createInterface } from 'node:readline/promises'

const AVATARS = 'avatars'

function fail(msg: string): never {
  console.error(`✗ ${msg}`)
  process.exit(1)
}

const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url) fail('Lipsește SUPABASE_URL (sau VITE_SUPABASE_URL) din .env.')
if (!key) fail('Lipsește SUPABASE_SERVICE_ROLE_KEY din .env (local: `npx supabase status`).')

const host = new URL(url).hostname
const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(host) || host.endsWith('.localhost')

async function confirm(): Promise<void> {
  if (local || process.argv.includes('--yes')) return
  if (!process.stdin.isTTY) fail(`Ținta nu e locală (${host}): rulează din terminal, ca să confirmi, sau cu --yes.`)
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  const answer = await rl.question(
    `Atenție: ținta NU e locală (${host}).\nSe șterg toți utilizatorii reali, echipele și battle-urile lor.\nScrie „reset” ca să continui: `,
  )
  rl.close()
  if (answer.trim().toLowerCase() !== 'reset') fail('Anulat.')
}

const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })

/** Toate fișierele din bucket (folder = id-ul utilizatorului). */
async function listAvatars(): Promise<string[]> {
  const { data: folders, error } = await sb.storage.from(AVATARS).list('', { limit: 1000 })
  if (error) {
    // bucket-ul lipsește (migrația avatars nu e aplicată): nimic de șters
    if (/not found/i.test(error.message)) return []
    throw error
  }
  const lists = await Promise.all(
    (folders ?? []).map(async (f) => {
      const { data, error: e } = await sb.storage.from(AVATARS).list(f.name, { limit: 1000 })
      if (e) throw e
      return (data ?? []).map((file) => `${f.name}/${file.name}`)
    }),
  )
  return lists.flat()
}

async function main() {
  await confirm()
  const t0 = Date.now()

  const files = await listAvatars()
  for (let i = 0; i < files.length; i += 100) {
    const { error } = await sb.storage.from(AVATARS).remove(files.slice(i, i + 100))
    if (error) throw error
  }

  const { data, error } = await sb.rpc('reset_demo')
  if (error) throw new Error(`reset_demo(): ${error.message}${error.details ? ` (${error.details})` : ''}`)
  const r = data as { deleted_users: number; deleted_battles: number; deleted_teams: number; bots: number; teams: number; on_map: number }

  const secs = ((Date.now() - t0) / 1000).toFixed(1)
  console.log(`✓ Reset ${local ? 'local' : host} în ${secs} s`)
  console.log(`  șterse: ${r.deleted_users} utilizatori, ${r.deleted_teams} echipe, ${r.deleted_battles} battle-uri, ${files.length} poze`)
  console.log(`  acum:   ${r.bots} boți, ${r.on_map} oameni pe hartă, ${r.teams} echipe (scor 0)`)
  if (r.on_map < 40 || r.teams < 5) console.warn('! Mai puțin de 40 de oameni sau 5 echipe: e încărcat seed-ul (supabase/seeds/map.sql)?')
}

// fără process.exit() aici: cu conexiunile clientului încă deschise, Node pe Windows
// se oprește cu „Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)”
main().catch((e: unknown) => {
  console.error(`✗ ${e instanceof Error ? e.message : String(e)}`)
  process.exitCode = 1
})
