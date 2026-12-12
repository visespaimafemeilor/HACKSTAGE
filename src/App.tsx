import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import MapScreen from './features/map/MapScreen';

// Unealta de editare există doar în development; în build-ul de producție ramura e eliminată.
const MapEditor = import.meta.env.DEV ? lazy(() => import('./features/dev/MapEditor')) : null;

export default function App() {
  return (
    <Suspense fallback={null}>
      <Routes>
        <Route path="/" element={<Navigate to="/map" replace />} />
        <Route path="/map" element={<MapScreen />} />
        {MapEditor && <Route path="/dev/map-editor" element={<MapEditor />} />}
        <Route path="*" element={<Navigate to="/map" replace />} />
      </Routes>
    </Suspense>
  );
}
