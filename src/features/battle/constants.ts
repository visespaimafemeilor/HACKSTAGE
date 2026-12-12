// Regulile de timp ale battle-ului, comune pentru ecran și mock (pe server sunt în battle-next).

export const TOTAL_QUESTIONS = 5
/** cât durează o întrebare */
export const QUESTION_SECONDS = 15
/** cât stă pe ecran răspunsul corect înainte de următoarea întrebare */
export const REVEAL_SECONDS = 3
/** după cât timp expiră o provocare fără răspuns (battle_pending_seconds() pe server) */
export const PENDING_SECONDS = 60
