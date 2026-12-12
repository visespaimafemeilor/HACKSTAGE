import { api } from '../../services/api';
import { usePolling } from './usePolling';

export const MAP_POLL_MS = 10_000;

export function useQueueDensity() {
  return usePolling(() => api.getQueueDensity(), MAP_POLL_MS);
}

export function useTeamMarkers(enabled: boolean) {
  return usePolling(() => api.getTeamMarkers(), MAP_POLL_MS, enabled);
}

export function usePlayerMarkers(enabled: boolean) {
  return usePolling(() => api.getPlayerMarkers(), MAP_POLL_MS, enabled);
}

/** Eu + colegii de echipă; mai des decât restul, ca să vă vedeți mișcându-vă. */
export function useTeammatePositions(enabled: boolean) {
  return usePolling(() => api.getTeammatePositions(), 5_000, enabled);
}

/** Sondajul „diseară”: rar, rezultatele se schimbă încet. */
export function useTonightCrowd(enabled: boolean) {
  return usePolling(() => api.getTonightCrowd(), 60_000, enabled);
}
