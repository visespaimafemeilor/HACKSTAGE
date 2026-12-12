// „Ghicește artistul” (game = 'face') în mock, ca pe server, plus datele: face-questions.json și pozele.
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { checkFaceQuestions } from '../../data/faceQuestions'
import faceJson from '../../data/festivals/nibiru/face-questions.json'
import { artists, lineup } from '../../data/festivals/nibiru'
import { QuestionSchema } from '../../data/schemas'
import type { Profile, Team } from '../../types'
import { EMPTY_ABOUT } from '../user/aboutMe'

const store = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
})

const me: Profile = {
  id: 'me-1',
  display_name: 'Ana',
  age_group: '18_plus',
  festival_id: 'nibiru',
  artists: ['Ian', 'Nane', 'Azteca'],
  is_ghost: false,
  ...EMPTY_ABOUT,
}
const team: Team = {
  id: 'team-me',
  name: 'Basul Rebel',
  color: '#E4572E',
  queue_id: 'q',
  age_group: '18_plus',
  score: 0,
  icebreaker: null,
  members: [{ user_id: me.id, display_name: me.display_name }],
  common_artists: [],
  origin: 'matching',
  pending_invites: [],
}

const faces = z.array(QuestionSchema).parse(faceJson)
const publicDir = join(process.cwd(), 'public/artist-faces')

let mock: typeof import('./api.mock.battle')
let settings: typeof import('./currentBattle')

beforeAll(async () => {
  mock = await import('./api.mock.battle')
  settings = await import('./currentBattle')
})

beforeEach(() => {
  vi.restoreAllMocks()
  store.clear()
  store.set('qu.session', JSON.stringify('TID-1'))
  store.set('qu.claims', JSON.stringify({ 'TID-1': me }))
  store.set('qu.teams', JSON.stringify({ [me.id]: team }))
})

async function otherTeam() {
  const markers = await (await import('../map/api.mock.map')).mapMock.getTeamMarkers()
  return markers.find((m) => m.team_id !== team.id)!
}

/** Un battle primit și acceptat, cu runda 0 începută. */
async function started(game: 'quiz' | 'face') {
  const sim = await mock.simulateIncomingChallenge('team', game)
  const active = await mock.battleMock.respond(sim.id, true)
  const end = new Date(active.q_ends_at!).getTime()
  vi.spyOn(Date, 'now').mockReturnValue(end - 10_000) // 5 s din runda de 15 s
  return { id: sim.id, battle: active }
}

describe('Ghicește artistul (mock)', () => {
  it('cine provoacă alege jocul; implicit rămâne quiz', async () => {
    const t = (await otherTeam()).team_id
    const quiz = await mock.battleMock.challenge(t)
    expect(quiz.game).toBe('quiz')
    store.delete('qu.battles')
    const face = await mock.battleMock.challenge(t, { total: 10, seconds: 15, game: 'face' })
    expect([face.game, face.total_q]).toEqual(['face', 10])
  })

  it('joc necunoscut: BAD_INPUT', async () => {
    const t = (await otherTeam()).team_id
    // @ts-expect-error: un client vechi / stricat poate trimite orice
    await expect(mock.battleMock.challenge(t, { total: 5, seconds: 15, game: 'poze' })).rejects.toMatchObject({ code: 'BAD_INPUT' })
  })

  it('provocarea primită spune că e cu poze', async () => {
    const sim = await mock.simulateIncomingChallenge('team', 'face')
    expect(sim.game).toBe('face')
    expect((await mock.battleMock.getIncomingChallenges())[0].game).toBe('face')
  })

  it('întrebarea are poza (fișier separat, numit după id), fără răspunsul corect', async () => {
    const { id } = await started('face')
    const q = await mock.battleMock.getQuestion(id)
    expect(q.kind).toBe('face')
    expect(q.options).toHaveLength(4)
    expect(q.image).toMatch(/^\/artist-faces\/nibiru\/f\d{3}\.webp$/)
    expect(q).not.toHaveProperty('correct')
    expect(q).not.toHaveProperty('artist_id')
    // nici în URL nu apare cine e
    for (const a of artists) expect(q.image!.toLowerCase()).not.toContain(a.id)
  })

  it('răspunsul corect e artistul, punctat ca la quiz; reveal-ul îl arată', async () => {
    const { id } = await started('face')
    const q = await mock.battleMock.getQuestion(id)
    const data = faces.find((f) => q.image!.endsWith(`/${f.image}`))!
    await mock.battleMock.submitAnswer(id, 0, data.correct)
    const after = await mock.battleMock.nextQuestion(id)
    expect(after.last_reveal).toEqual({ idx: 0, correct: data.correct })
    expect(q.options[after.last_reveal!.correct]).toBe(artists.find((a) => a.id === data.artist_id)!.name)
    // 500 + 500 × 10/15 = 833 (singurul membru al echipei)
    expect(after.score_b).toBe(833)
  })

  it('quiz-ul nu se schimbă: fără poză', async () => {
    const { id } = await started('quiz')
    const q = await mock.battleMock.getQuestion(id)
    expect(q.kind).toBe('quiz')
    expect(q.image).toBeNull()
    expect(q).not.toHaveProperty('correct')
  })

  it('jocul ales se ține minte separat de numărul de întrebări și secunde', () => {
    expect(settings.loadBattleGame()).toBe('quiz')
    settings.saveBattleSettings({ total: 7, seconds: 30, game: 'face' })
    expect(settings.loadBattleGame()).toBe('face')
    expect(settings.loadBattleSettings()).toEqual({ total: 7, seconds: 30 })
    store.set('qu.battleGame', JSON.stringify('altceva'))
    expect(settings.loadBattleGame()).toBe('quiz')
  })
})

describe('face-questions.json și pozele', () => {
  it('variantele sunt artiști din lineup, iar cea corectă e artist_id', () => {
    expect(faces.length).toBeGreaterThanOrEqual(10) // cât cere cel mai lung battle
    expect(checkFaceQuestions('nibiru', faces, artists, lineup)).toEqual([])
  })

  it('schema: kind lipsă = quiz; poza e obligatorie doar la face', () => {
    const base = { id: 'x', text: 't', options: ['a', 'b', 'c', 'd'], correct: 0 }
    expect(QuestionSchema.parse(base).kind).toBe('quiz')
    expect(QuestionSchema.safeParse({ ...base, kind: 'face', artist_id: 'inna' }).success).toBe(false)
    expect(QuestionSchema.safeParse({ ...base, image: 'nibiru/f001.webp' }).success).toBe(false)
    expect(QuestionSchema.safeParse({ ...base, kind: 'face', artist_id: 'inna', image: 'nibiru/inna.webp' }).success).toBe(false)
  })

  it('placeholderele sunt WebP 400×400, sub 40 KB', () => {
    for (const f of faces) {
      const file = join(publicDir, f.image!)
      expect(statSync(file).size).toBeLessThan(40 * 1024)
      const buf = readFileSync(file)
      expect(buf.toString('ascii', 0, 4) + buf.toString('ascii', 8, 12)).toBe('RIFFWEBP')
      expect(webpSize(buf)).toEqual([400, 400])
    }
  })
})

/** Lățimea și înălțimea dintr-un WebP (VP8, VP8L sau VP8X). */
function webpSize(b: Buffer): [number, number] {
  const chunk = b.toString('ascii', 12, 16)
  if (chunk === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff]
  if (chunk === 'VP8L') {
    const bits = b.readUInt32LE(21)
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1]
  }
  return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1]
}
