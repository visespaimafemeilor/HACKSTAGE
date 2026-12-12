import { uuid } from '../../lib/uuid'
// Mock pentru battle (RT-01), cu adversar simulat. Oglinda Edge Functions battle-challenge,
// battle-respond, battle_question, submit-answer și battle-next din planul tehnic.
//
// Ca pe server:
//   - doar echipe din același festival și aceeași grupă se pot provoca, altfel FORBIDDEN;
//   - clientul trimite doar `choice`; corectitudinea și timpul se calculează aici;
//   - nextQuestion e idempotent: avansează doar dacă a trecut q_ends_at sau au răspuns toți oamenii
//     (în mock singurul om ești tu; colegii și adversarii sunt boți), deci oricâte apeluri simultane
//     produc un singur avans;
//   - cine provoacă alege numărul de întrebări și secundele pe întrebare (implicit 5 × 15);
//   - scorul unei runde: 500 + 500 × (timp rămas / q_seconds) pentru un răspuns corect, iar scorul
//     echipei = suma / numărul de membri (o echipă de 6 nu are avantaj față de una de 3).

import { emitMockChange } from '../../lib/realtime'
import type { Api } from '../../services/api'
import { delay, load, save } from '../../services/mock-utils'
import { ApiError, type Battle, type BattleGame, type BattleMode, type BattleSettings, type BattleOpponent, type DailyLeaderboardEntry, type LeaderboardEntry, type LiveBattleSummary, type OpenBattle, type Team } from '../../types'
import { mapMock, publicTeams } from '../map/api.mock.map'
import { addTeamScore, teamMock } from '../team/api.mock.team'
import { currentProfile } from '../user/api.mock.user'
import {
  DEFAULT_SETTINGS,
  MAX_QUESTIONS,
  MAX_SECONDS,
  MIN_QUESTIONS,
  MIN_SECONDS,
  PENDING_SECONDS,
  REVEAL_SECONDS,
  TOTAL_QUESTIONS,
  questionSeconds,
} from './constants'
import { festivalDay } from './festivalDay'
import { z } from 'zod'
import nibiruQuestions from '../../data/festivals/nibiru/questions.json'
import emojiQuestions from '../../data/games/emoji.json'
import nibiruFaceQuestions from '../../data/festivals/nibiru/face-questions.json'
import { DEFAULT_GAME, isBattleGame } from './games'
import { QuestionSchema } from '../../data/schemas'
import { QUESTIONS, type MockQuestion } from './data/questions'

export type BattleApi = Pick<
  Api,
  | 'challenge'
  | 'challengePlayer'
  | 'respond'
  | 'getQuestion'
  | 'submitAnswer'
  | 'nextQuestion'
  | 'getBattle'
  | 'getIncomingChallenges'
  | 'getOpenBattles'
  | 'getLeaderboard'
  | 'getDailyLeaderboard'
  | 'getPublicLeaderboard'
  | 'getPublicLiveBattles'
>

const BATTLES_KEY = 'qu.battles'

/**
 * Întrebările pe festival (PA-01). Nibiru are setul real (68, fără versuri); pentru festivalurile
 * fără set încă rămân cele provizorii din data/questions.ts.
 */
const QUESTION_BANKS: Record<string, MockQuestion[]> = { nibiru: z.array(QuestionSchema).parse(nibiruQuestions) }
/** Întrebările celorlalte jocuri (ca pe server: game = id-ul jocului, aceleași la toate festivalurile). */
const GAME_BANKS: Partial<Record<BattleGame, MockQuestion[]>> = { emoji: z.array(QuestionSchema).parse(emojiQuestions) }

/** O întrebare „Ghicește artistul”: `image` = calea în bucket-ul artist-faces (ex. nibiru/f001.webp). */
type FaceQuestion = MockQuestion & { image?: string }
/** „Ghicește artistul”: artiștii din line-up-ul fiecărui festival (face-questions.json). Fără set: niciuna. */
const FACE_BANKS: Record<string, FaceQuestion[]> = { nibiru: z.array(QuestionSchema).parse(nibiruFaceQuestions) }

function questionBank(festivalId: string | undefined, game: BattleGame = DEFAULT_GAME): FaceQuestion[] {
  if (game === 'face') return (festivalId && FACE_BANKS[festivalId]) || []
  if (game !== 'trivia') return GAME_BANKS[game] ?? []
  return (festivalId && QUESTION_BANKS[festivalId]) || QUESTIONS
}

/**
 * URL-ul pozei în mock: placeholderele din public/artist-faces/ (aceeași cale ca în bucket). Nu intră în
 * bundle (nu se importă) și nici în precache-ul PWA (vite.config.ts → workbox.globIgnores).
 */
const faceUrl = (path: string) => `${import.meta.env?.BASE_URL ?? '/'}artist-faces/${path}`

/** Clasamentul zilei: primii 50, plus rândul tău dacă ești mai jos (ca pe server). */
const DAILY_TOP = 50
/** Jucători simulați pentru clasamentul zilei din mock: toate grupele, ca pe server. */
const DAILY_PLAYERS = [
  'Ana', 'Radu', 'Ioana', 'Vlad', 'Mara', 'Dan', 'Ilinca', 'Mihai', 'Teodora', 'Eric', 'Larisa', 'Sara',
  'Matei', 'Bianca', 'Andrei', 'Irina', 'Luca', 'Daria', 'Tudor', 'Alexia', 'Rareș', 'Ema',
]

const INTRO_SECONDS = 3 // între „acceptat” și prima întrebare
const ACCEPT_AFTER_MS = 2500 // echipa de boți acceptă singură (RT-08)
const PENDING_MS = PENDING_SECONDS * 1000 // o provocare fără răspuns expiră
const NEVER = Number.MAX_SAFE_INTEGER // provocare primită: acceptă doar omul (JSON nu știe Infinity)
const ANSWER_GRACE_MS = 300 // toleranță pentru latența rețelei la ultimul moment
const BOT_ACCURACY_MINE = 0.6
const BOT_ACCURACY_OPPONENT = 0.55

interface StoredBattle extends Battle {
  festival_id?: string // ce set de întrebări folosește
  age_group?: string // grupa (pentru proiector)
  my_team?: { name: string; color: string } // echipa mea, la battle-urile pe echipe (pentru proiector)
  questions: number[] // indici în setul festivalului
  accept_at: number // ms
  created_at?: number // ms; lipsă la battle-urile vechi
  opp?: BattleOpponent // adversarul, din partea mea
  my_side: 'a' | 'b'
  my_members: number
  opp_members: number
  answers: Record<number, { choice: number; at: number }> // răspunsurile mele, pe runde
  my_points?: number // punctele mele (nu ale echipei), pentru clasamentul zilei; lipsă la battle-urile vechi
  my_correct?: number
}

// ── utilitare ────────────────────────────────────────────────────────────

const SOLO_OPP_COLOR = '#E2358E'

const iso = (ms: number) => new Date(ms).toISOString()
const ms = (isoDate: string) => new Date(isoDate).getTime()

/** Număr pseudo-aleator stabil pentru (battle, rundă, jucător): replay-ul dă același scor. */
function seeded(key: string): number {
  let h = 2166136261
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619)
  h = Math.imul(h ^ (h >>> 15), 2246822507)
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296
}

function pointsFor(correct: boolean, answeredAt: number, roundEnd: number, secs: number): number {
  if (!correct) return 0
  const remaining = Math.max(0, Math.min(secs, (roundEnd - answeredAt) / 1000))
  return Math.round(500 + 500 * (remaining / secs))
}

/**
 * Punctajul unui bot: răspunde corect cu probabilitatea `accuracy`, între 2 s de la start și 2 s înainte
 * de final (la 15 s: 2–13 s), dar cel târziu la `cut` (runda s-a încheiat mai devreme).
 */
function botPoints(key: string, accuracy: number, roundEnd: number, secs: number, cut: number): number {
  const correct = seeded(`${key}:ok`) < accuracy
  const scheduled = roundEnd - secs * 1000 + (2 + seeded(`${key}:t`) * Math.max(0, secs - 4)) * 1000
  return pointsFor(correct, Math.min(scheduled, cut), roundEnd, secs)
}

/** Setările alese la provocare, verificate ca battle_check_settings și battle_check_game de pe server. */
function checkSettings(s: BattleSettings | undefined): Required<BattleSettings> {
  const out = { ...DEFAULT_SETTINGS, game: DEFAULT_GAME, ...s }
  if (!isBattleGame(out.game)) throw new ApiError('BAD_INPUT', 'Jocul ales nu există.')
  if (!Number.isInteger(out.total) || out.total < MIN_QUESTIONS || out.total > MAX_QUESTIONS) {
    throw new ApiError('BAD_INPUT', `Alege între ${MIN_QUESTIONS} și ${MAX_QUESTIONS} întrebări.`)
  }
  if (!Number.isInteger(out.seconds) || out.seconds < MIN_SECONDS || out.seconds > MAX_SECONDS) {
    throw new ApiError('BAD_INPUT', `Alege între ${MIN_SECONDS} și ${MAX_SECONDS} secunde pe întrebare.`)
  }
  return out
}

function loadBattles(): Record<string, StoredBattle> {
  return load<Record<string, StoredBattle>>(BATTLES_KEY, {})
}

function store(b: StoredBattle) {
  const all = loadBattles()
  const isNew = !all[b.id]
  all[b.id] = b
  save(BATTLES_KEY, all)
  // ce ar trimite Postgres Changes pe tabelul battles (src/lib/realtime.ts); la 1 vs 1 rândul real are
  // jucătorii în player_a / player_b, deci și filtrele pe acele coloane trebuie să prindă evenimentul
  const solo = (b.mode ?? 'team') === 'solo'
  emitMockChange('battles', isNew ? 'INSERT' : 'UPDATE', {
    ...toPublic(b),
    ...(solo ? { player_a: b.team_a, player_b: b.team_b, team_a: null, team_b: null } : {}),
  })
}

function toPublic(b: StoredBattle): Battle {
  const { id, team_a, team_b, status, current_q, total_q, q_ends_at, score_a, score_b, winner, last_reveal } = b
  return {
    id, team_a, team_b, status, current_q, total_q, q_seconds: questionSeconds(b), q_ends_at,
    score_a, score_b, winner, last_reveal, mode: b.mode ?? 'team', game: b.game ?? DEFAULT_GAME,
  }
}

/** Partea mea într-un battle: echipa mea, sau eu la 1 vs 1. */
function mySideIds(): Set<string> {
  const me = currentProfile()
  if (!me) throw new ApiError('UNAUTHENTICATED', 'Nu ești autentificat.')
  const team = load<Record<string, Team>>('qu.teams', {})[me.id]
  return new Set([me.id, ...(team ? [team.id] : [])])
}

/** E deja (echipa mea sau eu) într-un battle care așteaptă sau e în desfășurare? */
function busy(ids: Set<string>): boolean {
  const all = Object.values(loadBattles())
  all.forEach((b) => advance(b))
  return all.some((b) => (ids.has(b.team_a) || ids.has(b.team_b)) && (b.status === 'pending' || b.status === 'active'))
}

function myTeam(): Team | null {
  const me = currentProfile()
  if (!me) throw new ApiError('UNAUTHENTICATED', 'Nu ești autentificat.')
  return load<Record<string, Team>>('qu.teams', {})[me.id] ?? null
}

function getBattle(battleId: string): StoredBattle {
  const mine = mySideIds()
  const b = loadBattles()[battleId]
  // ca RLS-ul „my battles”: vezi doar battle-urile echipei tale (sau ale tale, la 1 vs 1)
  if (!b || (!mine.has(b.team_a) && !mine.has(b.team_b))) {
    throw new ApiError('FORBIDDEN', 'Battle-ul nu există sau nu e al echipei tale.')
  }
  return b
}

/** Punctează runda curentă pentru ambele echipe. `cut` = când s-a încheiat de fapt runda. */
function scoreRound(b: StoredBattle, roundEnd: number, cut: number) {
  const secs = questionSeconds(b)
  const q = questionBank(b.festival_id, b.game)[b.questions[b.current_q]]
  const mine = b.answers[b.current_q]
  const myPoints = mine ? pointsFor(mine.choice === q.correct, mine.at, roundEnd, secs) : 0
  if (mine) {
    b.my_points = (b.my_points ?? 0) + myPoints
    b.my_correct = (b.my_correct ?? 0) + (myPoints > 0 ? 1 : 0)
  }
  let myTotal = myPoints
  for (let i = 1; i < b.my_members; i++) {
    myTotal += botPoints(`${b.id}:${b.current_q}:mine:${i}`, BOT_ACCURACY_MINE, roundEnd, secs, cut)
  }
  let oppTotal = 0
  for (let i = 0; i < b.opp_members; i++) {
    oppTotal += botPoints(`${b.id}:${b.current_q}:opp:${i}`, BOT_ACCURACY_OPPONENT, roundEnd, secs, cut)
  }

  const myRound = Math.round(myTotal / b.my_members)
  const oppRound = Math.round(oppTotal / b.opp_members)
  if (b.my_side === 'a') {
    b.score_a += myRound
    b.score_b += oppRound
  } else {
    b.score_b += myRound
    b.score_a += oppRound
  }
  b.last_reveal = { idx: b.current_q, correct: q.correct }
}

/**
 * Aduce battle-ul la zi față de ceasul curent. Echivalentul lui battle-next: dacă au trecut mai
 * multe runde (aplicația a stat închisă), le punctează pe toate, în ordine. O rundă se încheie și mai
 * devreme, când au răspuns toți oamenii: în mock, singurul om ești tu.
 */
function advance(b: StoredBattle, now = Date.now()): boolean {
  const secs = questionSeconds(b)
  const allAnswered = (end: number) => now >= end - secs * 1000 && b.answers[b.current_q] !== undefined
  let changed = false
  if (b.status === 'pending' && b.created_at !== undefined && now >= b.created_at + PENDING_MS && now < b.accept_at) {
    b.status = 'declined'
    changed = true
  }
  if (b.status === 'pending' && now >= b.accept_at) {
    b.status = 'active'
    b.current_q = 0
    b.q_ends_at = iso(b.accept_at + (INTRO_SECONDS + secs) * 1000)
    changed = true
  }
  while (b.status === 'active' && b.q_ends_at && (now >= ms(b.q_ends_at) || allAnswered(ms(b.q_ends_at)))) {
    const end = ms(b.q_ends_at)
    const cut = Math.min(now, end)
    scoreRound(b, end, cut)
    if (b.current_q + 1 >= b.total_q) {
      b.status = 'finished'
      b.q_ends_at = null
      b.winner = b.score_a === b.score_b ? null : b.score_a > b.score_b ? b.team_a : b.team_b
      // în clasament intră doar battle-urile pe echipe; 1 vs 1 e doar pentru distracție
      if ((b.mode ?? 'team') === 'team') addTeamScore(b.my_side === 'a' ? b.score_a : b.score_b)
    } else {
      b.current_q += 1
      // runda următoare pornește după reveal, socotit de la sfârșitul real al rundei
      b.q_ends_at = iso(cut + (REVEAL_SECONDS + secs) * 1000)
    }
    changed = true
  }
  if (changed) store(b)
  return changed
}

function toOpen(b: StoredBattle): OpenBattle {
  return {
    ...toPublic(b),
    my_side: b.my_side,
    expires_at: b.status === 'pending' && b.created_at !== undefined ? iso(b.created_at + PENDING_MS) : null,
    opponent: b.opp ?? { id: b.my_side === 'a' ? b.team_b : b.team_a, name: 'Adversar', color: SOLO_OPP_COLOR, size: b.opp_members, avatar_url: null },
  }
}

/** Scorul (fix) al unei echipe de boți în mock. */
const botTeamScore = (teamId: string) => Math.round(seeded(`score:${teamId}`) * 40) * 100

function pickQuestions(bank: MockQuestion[], total: number): number[] {
  const all = bank.map((_, i) => i)
  const out: number[] = []
  while (out.length < total && all.length) out.push(all.splice(Math.floor(Math.random() * all.length), 1)[0])
  // ca battle_pick_rounds: fără destule întrebări în jocul ăsta (ex. poze la un festival fără set), BAD_INPUT
  if (out.length < total) {
    throw new ApiError('BAD_INPUT', 'Nu sunt destule întrebări pentru jocul ăsta. Alege mai puține întrebări.')
  }
  return out
}

// ── implementarea contractului ───────────────────────────────────────────

export const battleMock: BattleApi = {
  async challenge(teamId: string, settings?: BattleSettings) {
    await delay(300)
    const { total, seconds, game } = checkSettings(settings)
    const team = myTeam()
    if (!team) throw new ApiError('FORBIDDEN', 'Ai nevoie de o echipă ca să provoci pe cineva.')
    if (teamId === team.id) throw new ApiError('BAD_INPUT', 'Nu-ți poți provoca propria echipă.')

    // getTeamMarkers e deja filtrat pe festivalul și grupa ta (RLS), deci o echipă care nu e în
    // listă e din altă grupă sau alt festival.
    const opponent = (await mapMock.getTeamMarkers()).find((m) => m.team_id === teamId)
    if (!opponent) throw new ApiError('FORBIDDEN', 'Poți provoca doar echipe din festivalul și grupa ta de vârstă.')

    if (busy(mySideIds())) {
      throw new ApiError('BAD_INPUT', 'Ești deja într-un battle în desfășurare.')
    }

    const battle: StoredBattle = {
      id: uuid(),
      team_a: team.id,
      team_b: opponent.team_id,
      status: 'pending',
      current_q: 0,
      total_q: total,
      q_seconds: seconds,
      game,
      q_ends_at: null,
      score_a: 0,
      score_b: 0,
      winner: null,
      last_reveal: null,
      festival_id: currentProfile()?.festival_id,
      age_group: team.age_group,
      my_team: { name: team.name, color: team.color },
      questions: pickQuestions(questionBank(currentProfile()?.festival_id, game), total),
      accept_at: Date.now() + ACCEPT_AFTER_MS,
      created_at: Date.now(),
      opp: { id: opponent.team_id, name: opponent.name, color: opponent.color, size: opponent.size, avatar_url: null },
      my_side: 'a',
      my_members: Math.max(1, team.members.length),
      opp_members: Math.max(1, opponent.size),
      answers: {},
    }
    store(battle)
    // pe server, acceptul adversarului e un update pe battles; aici echipa de boți acceptă singură
    setTimeout(() => {
      const b = loadBattles()[battle.id]
      if (b) advance(b)
    }, ACCEPT_AFTER_MS + 20)
    return toPublic(battle)
  },

  async challengePlayer(userId: string, settings?: BattleSettings) {
    await delay(300)
    const { total, seconds, game } = checkSettings(settings)
    const me = currentProfile()
    if (!me) throw new ApiError('UNAUTHENTICATED', 'Nu ești autentificat.')
    if (userId === me.id) throw new ApiError('BAD_INPUT', 'Nu te poți provoca pe tine.')

    // getPlayerMarkers e deja filtrat pe festivalul și grupa ta (și fără 14–15), deci un jucător care
    // nu e în listă e din altă grupă sau alt festival
    // ...sau un prieten (aceeași grupă și același festival, oriunde ar fi: în echipă, ghost, în afara cozilor)
    const friend = (await teamMock.getFriends()).find((f) => f.user_id === userId)
    const opponent =
      (await mapMock.getPlayerMarkers()).find((p) => p.user_id === userId) ??
      (friend ? { user_id: friend.user_id, name: friend.display_name, avatar_url: null } : undefined)
    if (!opponent) throw new ApiError('FORBIDDEN', 'Poți provoca doar jucători din festivalul și grupa ta de vârstă.')

    if (busy(mySideIds())) throw new ApiError('BAD_INPUT', 'Ești deja într-un battle în desfășurare.')

    const battle: StoredBattle = {
      id: uuid(),
      team_a: me.id,
      team_b: opponent.user_id,
      mode: 'solo',
      status: 'pending',
      current_q: 0,
      total_q: total,
      q_seconds: seconds,
      game,
      q_ends_at: null,
      score_a: 0,
      score_b: 0,
      winner: null,
      last_reveal: null,
      festival_id: me.festival_id,
      questions: pickQuestions(questionBank(me.festival_id, game), total),
      accept_at: Date.now() + ACCEPT_AFTER_MS,
      created_at: Date.now(),
      opp: { id: opponent.user_id, name: opponent.name, color: SOLO_OPP_COLOR, size: 1, avatar_url: opponent.avatar_url },
      my_side: 'a',
      my_members: 1,
      opp_members: 1,
      answers: {},
    }
    store(battle)
    // ca la echipe: jucătorul bot acceptă singur, iar update-ul ajunge prin canalul mock
    setTimeout(() => {
      const b = loadBattles()[battle.id]
      if (b) advance(b)
    }, ACCEPT_AFTER_MS + 20)
    return toPublic(battle)
  },

  async respond(battleId: string, accept: boolean) {
    await delay(200)
    const b = getBattle(battleId)
    advance(b)
    if (b.my_side !== 'b') throw new ApiError('FORBIDDEN', 'Doar cine e provocat poate răspunde.')
    // idempotent, ca battle_respond: același răspuns trimis de doi colegi
    if ((accept && b.status === 'active') || (!accept && b.status === 'declined')) return toPublic(b)
    if (b.status !== 'pending') throw new ApiError('BAD_INPUT', 'Provocarea nu mai așteaptă un răspuns.')
    if (accept) {
      b.accept_at = Date.now()
      advance(b)
    } else {
      b.status = 'declined'
      store(b)
    }
    return toPublic(b)
  },

  async getQuestion(battleId: string) {
    await delay(100)
    const b = getBattle(battleId)
    advance(b)
    if (b.status !== 'active' || !b.q_ends_at) throw new ApiError('BAD_INPUT', 'Battle-ul nu e în desfășurare.')
    const q = questionBank(b.festival_id, b.game)[b.questions[b.current_q]]
    // fără câmpul `correct` (și, la poze, doar calea pozei, fără artist_id)
    return {
      idx: b.current_q,
      text: q.text,
      options: [...q.options],
      image: b.game === 'face' && q.image ? faceUrl(q.image) : null,
      ends_at: b.q_ends_at,
    }
  },

  async submitAnswer(battleId: string, idx: number, choice: number) {
    await delay(80)
    const now = Date.now()
    const b = getBattle(battleId)
    advance(b, now)
    if (b.status !== 'active' || !b.q_ends_at || idx !== b.current_q) {
      throw new ApiError('BAD_INPUT', 'Runda s-a încheiat.')
    }
    const end = ms(b.q_ends_at)
    if (now < end - questionSeconds(b) * 1000) throw new ApiError('BAD_INPUT', 'Runda n-a început încă.')
    if (now > end + ANSWER_GRACE_MS) throw new ApiError('BAD_INPUT', 'Timpul a expirat.')
    if (!Number.isInteger(choice) || choice < 0 || choice > 3) throw new ApiError('BAD_INPUT', 'Variantă invalidă.')
    // contează doar primul răspuns
    if (!b.answers[idx]) {
      b.answers[idx] = { choice, at: Math.min(now, end) }
      store(b)
    }
    return { ok: true as const }
  },

  async nextQuestion(battleId: string) {
    await delay(80)
    const b = getBattle(battleId)
    advance(b)
    return toPublic(b)
  },

  // ── citiri pentru realtime ────────────────────────────────────────────
  async getBattle(battleId: string) {
    await delay(60)
    const b = getBattle(battleId)
    // în mock „serverul” nu are ceas propriu: starea se aduce la zi când e citită (ca nextQuestion)
    advance(b)
    return toPublic(b)
  },

  async getIncomingChallenges() {
    return (await battleMock.getOpenBattles()).filter((b) => b.my_side === 'b' && b.status === 'pending')
  },

  async getOpenBattles() {
    await delay(60)
    const mine = mySideIds()
    return Object.values(loadBattles())
      .filter((b) => mine.has(b.team_a) || mine.has(b.team_b))
      .map((b) => {
        advance(b)
        return b
      })
      .filter((b) => b.status === 'pending' || b.status === 'active')
      .sort((x, y) => (y.created_at ?? 0) - (x.created_at ?? 0))
      .map(toOpen)
  },

  async getLeaderboard() {
    await delay(80)
    const team = myTeam()
    // echipele de boți vizibile pentru grupa ta (14_15 nu vede markere, deci doar echipa proprie)
    const others = (await mapMock.getTeamMarkers()).filter((m) => m.team_id !== team?.id)
    const rows: LeaderboardEntry[] = others.map((m) => ({
      team_id: m.team_id,
      name: m.name,
      color: m.color,
      score: botTeamScore(m.team_id),
    }))
    if (team) rows.push({ team_id: team.id, name: team.name, color: team.color, score: team.score })
    return rows.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
  },

  async getDailyLeaderboard(day) {
    await delay(80)
    const me = currentProfile()
    if (!me) throw new ApiError('UNAUTHENTICATED', 'Nu ești autentificat.')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new ApiError('BAD_INPUT', 'Ziua trebuie să fie YYYY-MM-DD.')
    if (day > festivalDay()) return []

    // jucători simulați (pe server: doar oameni reali, fără boți), cu scor stabil pentru (festival, zi)
    const rows: Omit<DailyLeaderboardEntry, 'rank'>[] = []
    for (const name of DAILY_PLAYERS) {
      const key = `${me.festival_id}:${day}:${name}`
      if (seeded(`${key}:a`) > 0.75) continue // n-a jucat în ziua asta
      const battles = 1 + Math.floor(seeded(`${key}:b`) * 5)
      const correct = Math.round(battles * TOTAL_QUESTIONS * (0.3 + seeded(`${key}:c`) * 0.6))
      const points = correct * (550 + Math.floor(seeded(`${key}:p`) * 350))
      rows.push({ user_id: `mock-${name}`, name, points, correct, battles, is_me: false })
    }

    // eu: punctele mele din battle-urile jucate în ziua asta, la festivalul meu
    const mineToday = Object.values(loadBattles()).filter(
      (b) =>
        b.created_at !== undefined &&
        festivalDay(b.created_at) === day &&
        (b.festival_id ?? me.festival_id) === me.festival_id &&
        Object.keys(b.answers).length > 0,
    )
    for (const b of mineToday) advance(b)
    if (mineToday.length > 0) {
      rows.push({
        user_id: me.id,
        name: me.display_name,
        points: mineToday.reduce((s, b) => s + (b.my_points ?? 0), 0),
        correct: mineToday.reduce((s, b) => s + (b.my_correct ?? 0), 0),
        battles: mineToday.length,
        is_me: true,
      })
    }

    const ranked = rows
      .sort((a, b) => b.points - a.points || b.correct - a.correct || a.name.localeCompare(b.name))
      .map((r, i) => ({ ...r, rank: i + 1 }))
    return ranked.filter((r) => r.rank <= DAILY_TOP || r.is_me)
  },

  // ── proiector: fără sesiune; în mock vede echipele de boți și echipa ta, dacă e în aceeași grupă ──
  async getPublicLeaderboard(festival, ageGroup) {
    await delay(60)
    const rows: LeaderboardEntry[] = publicTeams(festival, ageGroup).map((t) => ({
      team_id: t.team_id,
      name: t.name,
      color: t.color,
      score: botTeamScore(t.team_id),
    }))
    const mine = Object.values(load<Record<string, Team>>('qu.teams', {})).find(
      (t) => t.age_group === ageGroup && currentProfile()?.festival_id === festival,
    )
    if (mine && !rows.some((r) => r.team_id === mine.id)) {
      rows.push({ team_id: mine.id, name: mine.name, color: mine.color, score: mine.score })
    }
    return rows.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, 20)
  },

  async getPublicLiveBattles(festival, ageGroup) {
    await delay(60)
    const out: LiveBattleSummary[] = []
    for (const b of Object.values(loadBattles())) {
      advance(b)
      if ((b.mode ?? 'team') !== 'team' || b.status !== 'active') continue
      if (b.festival_id !== festival || b.age_group !== ageGroup || !b.my_team || !b.opp) continue
      const mine = { team_id: b.my_side === 'a' ? b.team_a : b.team_b, ...b.my_team }
      const opp = { team_id: b.opp.id, name: b.opp.name, color: b.opp.color }
      const [a, bb] = b.my_side === 'a' ? [mine, opp] : [opp, mine]
      out.push({
        id: b.id,
        current_q: b.current_q,
        total_q: b.total_q,
        a: { ...a, score: b.score_a },
        b: { ...bb, score: b.score_b },
        game: b.game ?? DEFAULT_GAME,
      })
    }
    return out
  },
}

// ── provocare primită, simulată (doar mock) ─────────────────────────────

/**
 * O echipă de boți (sau, la 1 vs 1, un jucător bot) din grupa ta te provoacă. Pe Supabase asta vine de
 * la un alt telefon; în mock nu există altcineva, așa că o pornim de aici ca fluxul ChallengeModal
 * (accept / refuz / expirare) să se poată testa fără backend.
 * Din consolă: `__quMock.challenge()`, `__quMock.challenge('solo')` sau cu alt joc, ex. `__quMock.challenge('team', 'face')`.
 */
export async function simulateIncomingChallenge(mode: BattleMode = 'team', game: BattleGame = DEFAULT_GAME): Promise<OpenBattle> {
  if (!isBattleGame(game)) throw new ApiError('BAD_INPUT', 'Jocul ales nu există.')
  const me = currentProfile()
  if (!me) throw new ApiError('UNAUTHENTICATED', 'Nu ești autentificat.')
  const team = myTeam()
  if (mode === 'team' && !team) throw new ApiError('FORBIDDEN', 'Ai nevoie de o echipă ca să fii provocat pe echipe.')
  if (busy(mySideIds())) throw new ApiError('BAD_INPUT', 'Ești deja într-un battle în desfășurare.')

  let opp: BattleOpponent
  if (mode === 'team') {
    const t = (await mapMock.getTeamMarkers()).find((m) => m.team_id !== team!.id)
    if (!t) throw new ApiError('BAD_INPUT', 'Nu e nicio altă echipă în grupa ta.')
    opp = { id: t.team_id, name: t.name, color: t.color, size: t.size, avatar_url: null }
  } else {
    const p = (await mapMock.getPlayerMarkers())[0]
    if (!p) throw new ApiError('BAD_INPUT', 'Nu e niciun jucător solo în grupa ta.')
    opp = { id: p.user_id, name: p.name, color: SOLO_OPP_COLOR, size: 1, avatar_url: p.avatar_url }
  }

  const battle: StoredBattle = {
    id: uuid(),
    team_a: opp.id,
    team_b: mode === 'team' ? team!.id : me.id,
    mode,
    status: 'pending',
    current_q: 0,
    total_q: DEFAULT_SETTINGS.total,
    q_seconds: DEFAULT_SETTINGS.seconds,
    game,
    q_ends_at: null,
    score_a: 0,
    score_b: 0,
    winner: null,
    last_reveal: null,
    festival_id: me.festival_id,
    age_group: me.age_group,
    my_team: mode === 'team' ? { name: team!.name, color: team!.color } : undefined,
    questions: pickQuestions(questionBank(me.festival_id, game), DEFAULT_SETTINGS.total),
    accept_at: NEVER,
    created_at: Date.now(),
    opp,
    my_side: 'b',
    my_members: mode === 'team' ? Math.max(1, team!.members.length) : 1,
    opp_members: Math.max(1, opp.size),
    answers: {},
  }
  store(battle)
  return toOpen(battle)
}

if (import.meta.env?.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { __quMock: unknown }).__quMock = { challenge: simulateIncomingChallenge }
}
