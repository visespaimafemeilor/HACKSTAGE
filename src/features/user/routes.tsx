import type { AppRoute } from '../../routes'
import { ProfileScreen } from './ProfileScreen'

export const userRoutes: AppRoute[] = [{ path: '/me', element: <ProfileScreen /> }]
