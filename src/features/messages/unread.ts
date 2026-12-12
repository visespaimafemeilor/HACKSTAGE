// Necititele din chatul echipei și lista colegilor raportați (ascunși doar în interfață).

import { load } from '../../services/mock-utils'
import type { TeamMessage } from '../../types'

const HIDDEN_KEY = 'qu.hidden'

/** Colegii raportați de mine, aceeași listă ca în ecranul Echipă. */
export const hiddenKeyFor = (meId: string) => `${HIDDEN_KEY}:${meId}`
export const loadHidden = (meId: string) => load<string[]>(hiddenKeyFor(meId), [])

/** Câte mesaje ale colegilor (neascunși) au venit după ultima dată când ai văzut chatul echipei. */
export function countTeamUnread(messages: TeamMessage[], seen: string, hidden: string[]) {
  return messages.filter((m) => !m.is_me && m.created_at > seen && !hidden.includes(m.user_id)).length
}
