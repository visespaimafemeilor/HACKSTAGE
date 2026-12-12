/**
 * Date statice ale hărții Nibiru, validate la încărcare. UI-ul are voie să le importe (sunt asset-uri publice).
 * questions.json NU se exportă de aici: răspunsurile corecte rămân în api.mock.ts / pe server.
 */
import { z } from 'zod';
import { ArtistSchema, FestivalSchema, LineupSchema, MapInfoSchema, PoiSchema, QueueSchema } from '../../schemas';
import festivalJson from './festival.json';
import mapJson from './map.json';
import queuesJson from './queues.json';
import poisJson from './pois.json';
import artistsJson from './artists.json';
import lineupJson from './lineup.json';

export const festival = FestivalSchema.parse(festivalJson);
export const mapInfo = MapInfoSchema.parse(mapJson);
export const queues = z.array(QueueSchema).parse(queuesJson);
export const pois = z.array(PoiSchema).parse(poisJson);
export const artists = z.array(ArtistSchema).parse(artistsJson);
/** Scenele, programul pe zile și publicul așteptat (sondajul „Pe cine vrei să vezi diseară?”). */
export const lineup = LineupSchema.parse(lineupJson);
