/**
 * upload-faces.ts — urcă pozele pentru „Ghicește artistul” în bucket-ul Supabase artist-faces.
 *
 * Rulare:  npm run upload:faces                     (pozele din public/artist-faces/: placeholderele)
 *          npm run upload:faces -- --dir ./faces    (pozele reale, din press kit-uri, cu aceleași nume)
 *          npm run upload:faces -- --check          (doar verifică ce lipsește online, nu urcă nimic)
 *
 * Ce urcă: pentru fiecare întrebare din src/data/festivals/<festival>/face-questions.json, fișierul de la
 * calea din `image` (ex. nibiru/f001.webp), luat din --dir. Înlocuiește ce era deja (upsert). Refuză fișierele
 * care nu sunt WebP sau au peste 40 KB (ca limita bucket-ului). La final cere fiecare poză prin URL-ul public,
 * cum o cere și aplicația, și spune care nu se vede.
 *
 * De ce un script: bucket-ul e public doar la citire; scrie numai service role (20261213010000_battle_faces.sql).
 *
 * Config din .env (niciodată în cod):
 *   SUPABASE_URL (sau VITE_SUPABASE_URL)  — local: http://127.0.0.1:54321
 *   SUPABASE_SERVICE_ROLE_KEY             — din `npx supabase status` (local) sau dashboard → API (online)
 */
import { createClient } from '@supabase/supabase-js'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { z } from 'zod'
import { QuestionSchema } from '../src/data/schemas'

const BUCKET = 'artist-faces'
const MAX_BYTES = 40 * 1024

function fail(msg: string): never {
  console.error(`✗ ${msg}`)
  process.exit(1)
}

const args = process.argv.slice(2)
const checkOnly = args.includes('--check')
const dirArg = args.indexOf('--dir')
const dir = resolve(dirArg >= 0 && args[dirArg + 1] ? args[dirArg + 1] : 'public/artist-faces')

const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url) fail('Lipsește SUPABASE_URL (sau VITE_SUPABASE_URL) din .env.')
if (!checkOnly && !key) fail('Lipsește SUPABASE_SERVICE_ROLE_KEY din .env (local: `npx supabase status`; online: dashboard → API).')

// căile din toate face-questions.json
const festRoot = join(process.cwd(), 'src/data/festivals')
const paths: string[] = []
for (const festival of readdirSync(festRoot)) {
  const file = join(festRoot, festival, 'face-questions.json')
  if (!existsSync(file)) continue
  for (const q of z.array(QuestionSchema).parse(JSON.parse(readFileSync(file, 'utf8')))) {
    if (q.image) paths.push(q.image)
  }
}
if (!paths.length) fail('Nicio întrebare cu poză în src/data/festivals/*/face-questions.json.')

const publicUrl = (path: string) => `${url!.replace(/\/$/, '')}/storage/v1/object/public/${BUCKET}/${path}`

async function upload() {
  const sb = createClient(url!, key!, { auth: { persistSession: false, autoRefreshToken: false } })
  console.log(`▶ urc ${paths.length} poze din ${dir} în ${BUCKET} (${new URL(url!).hostname})`)
  let bad = 0
  for (const path of paths) {
    const file = join(dir, path)
    if (!existsSync(file)) {
      console.error(`  ✗ ${path}: lipsește ${file}`)
      bad++
      continue
    }
    const bytes = readFileSync(file)
    if (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WEBP') {
      console.error(`  ✗ ${path}: nu e WebP`)
      bad++
      continue
    }
    if (statSync(file).size > MAX_BYTES) {
      console.error(`  ✗ ${path}: ${Math.round(statSync(file).size / 1024)} KB, peste 40 KB`)
      bad++
      continue
    }
    const { error } = await sb.storage.from(BUCKET).upload(path, bytes, {
      contentType: 'image/webp',
      upsert: true,
      cacheControl: '3600',
    })
    if (error) {
      // „Bucket not found”: migrația 20261213010000_battle_faces.sql nu e aplicată pe proiectul ăsta
      console.error(`  ✗ ${path}: ${error.message}`)
      bad++
    } else {
      console.log(`  ✓ ${path}`)
    }
  }
  if (bad) fail(`${bad} poze nu au fost urcate.`)
}

/** Fiecare poză prin URL-ul public, ca aplicația. */
async function check(): Promise<number> {
  let missing = 0
  for (const path of paths) {
    const res = await fetch(publicUrl(path))
    const ok = res.ok && (res.headers.get('content-type') ?? '').startsWith('image/')
    if (!ok) missing++
    console.log(`  ${ok ? '✓' : '✗'} ${path}${ok ? '' : ` (${res.status}${res.ok ? `, ${res.headers.get('content-type')}` : ''})`}`)
  }
  return missing
}

if (!checkOnly) await upload()
console.log(`▶ verific URL-urile publice`)
const missing = await check()
if (missing) fail(`${missing} din ${paths.length} poze nu se văd în aplicație.`)
console.log(`✓ Toate cele ${paths.length} poze se văd.`)
