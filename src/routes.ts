import type { ReactNode } from 'react'

/** O rută din interiorul AppShell (cu bara de jos). Fiecare feature exportă lista ei. */
export interface AppRoute {
  path: string
  element: ReactNode
}
