// useBattle (RT-02): ține un battle la zi și spune în ce fază suntem.
//
// Realtime (api.onBattle) aduce imediat orice schimbare: acceptarea, runda nouă, finalul.
// Ca plasă de siguranță (și pe mock, unde onBattle nu face nimic): polling cât timp provocarea
// așteaptă și, când expiră o întrebare, fiecare client apelează nextQuestion (idempotent) cu un
// jitter de 0–400 ms. Primul apel câștigă; ceilalți primesc același rezultat.

import { useCallback, useEffect, useState } from 'react'
import { serverClockOffset } from '../../lib/supabase'
import { api } from '../../services/api'
import type { Battle, BattleQuestion } from '../../types'
import { QUESTION_SECONDS } from './constants'

export type BattlePhase = 'waiting' | 'declined' | 'intro' | 'question' | 'reveal' | 'result'

const POLL_MS = 1500

/** Ora serverului. În mock e ora telefonului; pe backend se corectează din header-ul Date. */
function serverNow() {
  return Date.now() + serverClockOffset()
}

/** Nu lăsa un update mai vechi (ajuns târziu) să-l înlocuiască pe unul mai nou. */
function newer(prev: Battle | null, next: Battle): Battle {
  if (!prev || prev.id !== next.id) return next
  const rank = (b: Battle) => (b.status === 'finished' || b.status === 'declined' ? 2 : b.status === 'active' ? 1 : 0)
  if (rank(next) !== rank(prev)) return rank(next) > rank(prev) ? next : prev
  return next.current_q >= prev.current_q ? next : prev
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
      const b = await api.nextQuestion(battleId)
      setBattle((prev) => newer(prev, b))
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

  // Realtime: schimbările vin fără să întrebăm
  useEffect(() => api.onBattle(battleId, (b) => setBattle((prev) => newer(prev, b))), [battleId])

  // cât timp provocarea așteaptă răspuns: polling (plasă de siguranță pentru Realtime)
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
