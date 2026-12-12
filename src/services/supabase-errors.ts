// RPC-urile aruncă `raise exception using message = '<COD>', detail = '<text>'` (vezi migrațiile).
// Aici le transformăm în aceleași ApiError ca mock-urile, ca UI-ul să nu știe de unde vin.
import { ApiError, type ApiErrorCode } from '../types'

const CODES: ReadonlySet<string> = new Set<ApiErrorCode>([
  'INVALID_TICKET',
  'TICKET_USED',
  'BAD_INPUT',
  'NOT_IN_POLYGON',
  'WRONG_FESTIVAL',
  'NOT_IN_QUEUE',
  'ALREADY_IN_TEAM',
  'FORBIDDEN',
  'TEAM_FULL',
  'UNAUTHENTICATED',
  'NOT_IMPLEMENTED',
])

interface PgLikeError {
  message?: string
  details?: string | null
  code?: string
}

export function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err
  const e = (err ?? {}) as PgLikeError
  const msg = e.message ?? ''
  if (CODES.has(msg)) return new ApiError(msg as ApiErrorCode, e.details || msg)
  // 42501 = permission denied (anon / fără grant), PGRST301 = JWT invalid sau expirat
  if (e.code === '42501' || e.code === 'PGRST301' || /JWT/i.test(msg)) {
    return new ApiError('UNAUTHENTICATED', 'Sesiunea a expirat. Deschide din nou aplicația.')
  }
  console.error('[api.supabase]', err)
  return new ApiError('BAD_INPUT', 'Ceva n-a mers. Încearcă din nou.')
}
