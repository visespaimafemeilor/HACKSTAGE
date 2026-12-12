// useBattle (RT-02): ține un battle la zi și spune în ce fază suntem.
//
// Rândul battle-ului vine live (useLiveBattle: Postgres Changes pe battles filtrat pe id, cu polling la
// 2 s dacă websocket-ul nu merge): acceptul adversarului, scorurile și rundele apar fără refresh.
// Ceasul rămâne cel din plan: când expiră o întrebare, fiecare client apelează nextQuestion
// (idempotent) cu un jitter de 0–400 ms. Primul apel câștigă, ceilalți primesc update-ul prin canal.
// În plus, după fiecare răspuns clientul apelează imediat nextQuestion: dacă au răspuns toți oamenii,
// serverul încheie runda fără să mai aștepte timpul, iar ceilalți văd reveal-ul prin canal.

import { useCallback, useEffect, useState } from 'react'
import { serverClockOffset } from '../../lib/supabase'
import { api } from '../../services/api'
import type { BattleQuestion } from '../../types'
import { questionSeconds } from './constants'

/**
 * Preîncarcă poza unei întrebări „Ghicește artistul”. Întrebarea vine în cele 3 s de intro / reveal dinaintea
 * rundei ei, deci poza următoare se descarcă cât încă se vede rezultatul celei de acum. Doar poza
 * întrebării curente: serverul nu spune dinainte care sunt următoarele.
 */
function preloadImage(url: string) {
  const img = new Image()
  img.decoding = 'async'
  img.src = url
}
import { newerBattle, useLiveBattle } from './liveBattle'

export type BattlePhase = 'waiting' | 'declined' | 'intro' | 'question' | 'reveal' | 'result'

const POLL_MS = 1500

/** Ora serverului. În mock e ora telefonului; pe backend se corectează din header-ul Date. */
function serverNow() {
  return Date.now() + serverClockOffset()
}

export function useBattle(battleId: string) {
  const live = useLiveBattle(battleId)
  const battle = live.data
  const setLiveBattle = live.setData
  const [question, setQuestion] = useState<BattleQuestion | null>(null)
  /** întrebările deja văzute, ca reveal-ul să poată arăta varianta corectă */
  const [seen, setSeen] = useState<Record<number, BattleQuestion>>({})
  const [choices, setChoices] = useState<Record<number, number>>({})
  const [now, setNow] = useState(serverNow)
  const [error, setError] = useState<string | null>(null)

  // battle-next: avansează (idempotent) și aplică rezultatul fără să sară înapoi față de canal
  const refresh = useCallback(async () => {
    try {
      const next = await api.nextQuestion(battleId)
      setLiveBattle((prev) => newerBattle(prev, next))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nu am putut încărca battle-ul.')
    }
  }, [battleId, setLiveBattle])

  // ceasul pentru countdown (prima citire și provocarea în așteptare vin din useLiveBattle)
  useEffect(() => {
    const t = setInterval(() => setNow(serverNow()), 200)
    return () => clearInterval(t)
  }, [])

  // cât timp provocarea așteaptă: battle-next la 1,5 s. Acceptul unui om vine prin canal, dar o echipă
  // (sau un jucător) de boți acceptă doar când cineva apelează battle_next, la fel ca expirarea după 60 s.
  useEffect(() => {
    if (battle?.status !== 'pending') return
    const t = setInterval(refresh, POLL_MS)
    return () => clearInterval(t)
  }, [battle?.status, refresh])

  // întrebarea curentă (fără răspunsul corect)
  useEffect(() => {
    if (battle?.status !== 'active' || question?.idx === battle.current_q) return
    let alive = true
    api
      .getQuestion(battleId)
      .then((q) => {
        if (!alive) return
        if (q.image) preloadImage(q.image)
        setQuestion(q)
        setSeen((s) => ({ ...s, [q.idx]: q }))
      })
      .catch((e) => alive && setError(e instanceof Error ? e.message : 'Nu am putut încărca întrebarea.'))
    return () => {
      alive = false
    }
  }, [battle?.status, battle?.current_q, battleId, question?.idx])

  // la expirarea timpului: battle-next, programat o singură dată pentru fiecare q_ends_at
  const endsAt = battle?.q_ends_at ? new Date(battle.q_ends_at).getTime() : null
  useEffect(() => {
    if (battle?.status !== 'active' || !endsAt) return
    const t = setTimeout(refresh, Math.max(0, endsAt - serverNow()) + Math.random() * 400)
    return () => clearTimeout(t)
  }, [battle?.status, endsAt, refresh])

  // plasă de siguranță: dacă serverul n-a avansat încă (ceasuri diferite, rețea lentă), mai întreb
  const overdue = battle?.status === 'active' && endsAt !== null && now > endsAt + POLL_MS
  useEffect(() => {
    if (!overdue) return
    const t = setInterval(refresh, POLL_MS)
    return () => clearInterval(t)
  }, [overdue, refresh])

  const answer = useCallback(
    async (choice: number) => {
      if (!question || choices[question.idx] !== undefined) return
      setChoices((c) => ({ ...c, [question.idx]: choice }))
      try {
        await api.submitAnswer(battleId, question.idx, choice)
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Răspunsul nu a fost trimis.')
        return
      }
      // poate am fost ultimul care a răspuns: runda se încheie acum, nu la final de timp
      await refresh()
    },
    [battleId, choices, question, refresh],
  )

  let phase: BattlePhase = 'waiting'
  let secondsLeft = 0
  if (battle) {
    if (battle.status === 'declined') phase = 'declined'
    else if (battle.status === 'finished') phase = 'result'
    else if (battle.status === 'active' && endsAt) {
      const roundStart = endsAt - questionSeconds(battle) * 1000
      if (now < roundStart) {
        phase = battle.last_reveal ? 'reveal' : 'intro'
        secondsLeft = Math.ceil((roundStart - now) / 1000)
      } else {
        phase = 'question'
        secondsLeft = Math.max(0, Math.ceil((endsAt - now) / 1000))
      }
    }
  }

  return {
    battle,
    phase,
    secondsLeft,
    /** ora serverului (ms), la zi la 200 ms */
    now,
    /** întrebarea de acum, doar dacă a început runda ei */
    question: phase === 'question' && question?.idx === battle?.current_q ? question : null,
    seen,
    choices,
    answer,
    error: error ?? (live.error ? (live.error instanceof Error ? live.error.message : 'Nu am putut încărca battle-ul.') : null),
    /** informativ: live / polling / ... (UI-ul nu se schimbă) */
    transport: live.transport,
  }
}
