// useBattle (RT-02): ține un battle la zi și spune în ce fază suntem.
//
// Contractul nu are încă un abonament Realtime pentru battle-uri, așa că hook-ul face ce cere
// planul pentru fallback: polling cât timp provocarea așteaptă și, când expiră o întrebare,
// fiecare client apelează nextQuestion (idempotent) cu un jitter de 0–400 ms. Primul apel câștigă.

import { useCallback, useEffect, useState } from 'react'
import { api } from '../../services/api'
import type { Battle, BattleQuestion } from '../../types'
import { QUESTION_SECONDS } from './constants'

export type BattlePhase = 'waiting' | 'declined' | 'intro' | 'question' | 'reveal' | 'result'

const POLL_MS = 1500

/** Ora serverului. În mock e ora telefonului; pe backend se corectează din header-ul Date. */
function serverNow() {
  return Date.now()
}

export function useBattle(battleId: string) {
  const [battle, setBattle] = useState<Battle | null>(null)
  const [question, setQuestion] = useState<BattleQuestion | null>(null)
  /** întrebările deja văzute, ca reveal-ul să poată arăta varianta corectă */
  const [seen, setSeen] = useState<Record<number, BattleQuestion>>({})
  const [choices, setChoices] = useState<Record<number, number>>({})
  const [now, setNow] = useState(serverNow)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      setBattle(await api.nextQuestion(battleId))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Nu am putut încărca battle-ul.')
    }
  }, [battleId])

  // prima încărcare + ceasul pentru countdown
  useEffect(() => {
    refresh()
    const t = setInterval(() => setNow(serverNow()), 200)
    return () => clearInterval(t)
  }, [refresh])

  // cât timp provocarea așteaptă răspuns: polling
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
      }
    },
    [battleId, choices, question],
  )

  let phase: BattlePhase = 'waiting'
  let secondsLeft = 0
  if (battle) {
    if (battle.status === 'declined') phase = 'declined'
    else if (battle.status === 'finished') phase = 'result'
    else if (battle.status === 'active' && endsAt) {
      const roundStart = endsAt - QUESTION_SECONDS * 1000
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
    /** întrebarea de acum, doar dacă a început runda ei */
    question: phase === 'question' && question?.idx === battle?.current_q ? question : null,
    seen,
    choices,
    answer,
    error,
  }
}
