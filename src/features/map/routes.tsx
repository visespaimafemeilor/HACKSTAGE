import { lazy, Suspense } from 'react'
import type { AppRoute } from '../../routes'
import MapScreen from './MapScreen'

// Unealta de editare există doar în development; în build-ul de producție ramura e eliminată.
const MapEditor = import.meta.env.DEV ? lazy(() => import('../dev/MapEditor')) : null

export const mapRoutes: AppRoute[] = [
  { path: '/map', element: <MapScreen /> },
  ...(MapEditor
    ? [{ path: '/dev/map-editor', element: <Suspense fallback={null}><MapEditor /></Suspense> }]
    : []),
]
