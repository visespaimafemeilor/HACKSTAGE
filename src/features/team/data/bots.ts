// Boți pentru mock: oamenii „din coadă” cu care poți fi pus în echipă până există backend-ul.
// Pentru fiecare festival și fiecare grupă de vârstă sunt 7 boți, ca matching-ul să aibă din ce alege.
// Gusturile sunt alese pe „familii” de artiști, ca scorul Jaccard să difere vizibil între boți.

import type { AgeGroup, FestivalId, Profile } from '../../../types'

const FESTIVALS: FestivalId[] = ['beach-please', 'nibiru']
const GROUPS: AgeGroup[] = ['14_15', '16_17', '18_plus']

const NAMES = [
  'Radu', 'Mara', 'Dan', 'Ioana', 'Vlad', 'Bianca', 'Tudor', 'Sara', 'Matei', 'Ilinca', 'Luca', 'Daria',
  'Andrei', 'Ema', 'Sebi', 'Alexia', 'Rareș', 'Irina', 'Toma', 'Carla', 'Victor', 'Maia', 'Eric', 'Anastasia',
]

// Familii de gusturi: fiecare bot ia 4–5 artiști din una sau două familii.
const TASTES: string[][] = [
  ['Ian', 'Nane', 'Azteca', 'Oscar', 'Bogdan DLP', 'Killa Fonic'],
  ['Travis Scott', 'Playboi Carti', 'Lil Uzi Vert', 'Future', 'Metro Boomin', '21 Savage'],
  ['Inna', 'Delia', 'Irina Rimes', "Carla's Dreams", 'Alex Velea', 'Smiley'],
  ['Satra B.E.N.Z.', 'Grasu XXL', 'Spike', 'Guess Who', 'Macanache', 'Zhao'],
]

/** Generator determinist: aceiași boți la fiecare încărcare a paginii. */
function rng(seed: number) {
  let s = seed
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648
    return s / 2147483648
  }
}

function pick<T>(list: T[], n: number, rand: () => number): T[] {
  const copy = [...list]
  const out: T[] = []
  while (out.length < n && copy.length) out.push(copy.splice(Math.floor(rand() * copy.length), 1)[0])
  return out
}

function makeBots(): Profile[] {
  const bots: Profile[] = []
  let seed = 7
  for (const festival_id of FESTIVALS) {
    for (const age_group of GROUPS) {
      const rand = rng(seed++)
      for (let i = 0; i < 7; i++) {
        const main = TASTES[(i + seed) % TASTES.length]
        const second = TASTES[(i + seed + 1) % TASTES.length]
        const artists = [...new Set([...pick(main, 3, rand), ...pick(second, 1 + Math.floor(rand() * 2), rand)])]
        bots.push({
          id: `bot-${festival_id}-${age_group}-${i}`,
          display_name: NAMES[(i * 5 + seed) % NAMES.length],
          age_group,
          festival_id,
          artists,
          // ultimul bot din fiecare grupă e în ghost mode: nu trebuie să apară niciodată în echipe
          is_ghost: i === 6,
        })
      }
    }
  }
  return bots
}

export const BOTS: Profile[] = makeBots()
