// Utilitare comune pentru mock-urile din fiecare feature (src/features/*/api.mock.*.ts).

import { ApiError } from '../types'

export const delay = (ms = 250) => new Promise((r) => setTimeout(r, ms))

export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

export const save = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value))

/** Schiță pentru o funcție încă neimplementată: aruncă NOT_IMPLEMENTED. */
export const notImplemented =
  (what: string) =>
  async (..._args: unknown[]): Promise<never> => {
    await delay(50)
    throw new ApiError('NOT_IMPLEMENTED', `${what} nu e încă implementat în mock.`)
  }
