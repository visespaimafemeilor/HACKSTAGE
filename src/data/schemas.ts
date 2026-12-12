/**
 * Schemele zod pentru datele statice ale festivalului. Tipurile se derivă cu z.infer.
 * Câmpurile sunt snake_case, ca în contractele din plan.
 */
import { z } from 'zod';

export const AgeGroupSchema = z.enum(['14_15', '16_17', '18_plus']);
export const PointSchema = z.tuple([z.number(), z.number()]); // [x, y] în pixelii imaginii
const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'id trebuie să fie slug (a-z, 0-9, -)');
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const FestivalSchema = z.object({
  id: slug,
  name: z.string().min(1),
  starts_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  brand: z.object({ primary: hex, accent: hex, background: hex, ink: hex }),
});

export const MapInfoSchema = z.object({
  image: z.string().startsWith('/'),
  width: z.number().int().positive().max(4096),
  height: z.number().int().positive().max(4096),
});

export const QueueTypeSchema = z.enum([
  'entrance', 'tickets', 'food', 'bar', 'toilet', 'experience', 'shop', 'locker',
]);

export const QueueSchema = z.object({
  id: slug,
  name: z.string().min(1),
  type: QueueTypeSchema,
  polygon: z.array(PointSchema).min(3), // zona unde stă coada, nu standul
  anchor: PointSchema, // în interiorul poligonului: etichetă + markere
  capacity: z.number().int().positive(),
  service_rate_per_min: z.number().positive(),
});

export const PoiCategorySchema = z.enum([
  'stage', 'experience', 'sport', 'music_spot', 'food', 'bar',
  'toilet', 'tickets', 'checkin', 'locker', 'first_aid', 'atm', 'info', 'shop',
]);

export const PoiSchema = z.object({
  id: slug,
  code: z.string().nullable(), // A, B, H... sau numărul din legendă (1–56); null pentru facilități
  name: z.string().min(1),
  category: PoiCategorySchema,
  pos: PointSchema.nullable(),
});

export const ArtistSchema = z.object({ id: slug, name: z.string().min(1) });

export const QuestionSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  options: z.array(z.string().min(1)).length(4),
  correct: z.number().int().min(0).max(3),
  artist_id: slug.optional(),
});

/** Scenele, programul pe zile și publicul așteptat (lineup.json). `day` = ziua festivalului, de la 1. */
export const StageSchema = z.object({
  id: slug,
  name: z.string().min(1),
  capacity: z.number().int().positive(),
  pos: PointSchema,
});

export const LineupSchema = z.object({
  stages: z.array(StageSchema).min(1),
  expected_attendance: z.array(z.object({ day: z.number().int().positive(), people: z.number().int().positive() })).min(1),
  lineup: z.array(z.object({
    day: z.number().int().positive(),
    artist_id: slug,
    stage_id: slug,
    starts_at: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'ora e HH:MM'),
  })).min(1),
});

export type AgeGroup = z.infer<typeof AgeGroupSchema>;
export type Festival = z.infer<typeof FestivalSchema>;
export type MapInfo = z.infer<typeof MapInfoSchema>;
export type QueueType = z.infer<typeof QueueTypeSchema>;
export type Queue = z.infer<typeof QueueSchema>;
export type PoiCategory = z.infer<typeof PoiCategorySchema>;
export type Poi = z.infer<typeof PoiSchema>;
export type Artist = z.infer<typeof ArtistSchema>;
export type Question = z.infer<typeof QuestionSchema>;
export type Stage = z.infer<typeof StageSchema>;
export type Lineup = z.infer<typeof LineupSchema>;
