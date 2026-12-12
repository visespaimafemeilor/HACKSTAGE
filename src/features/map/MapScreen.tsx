import FestivalMap from './FestivalMap';
import { mapInfo } from '../../data/festivals/nibiru';

export default function MapScreen() {
  return (
    <div className="app-screen">
      <FestivalMap map={mapInfo} />
    </div>
  );
}
