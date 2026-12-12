// Întrebări de test pentru mock. Setul real (60+, fără versuri) vine din questions.json (PA-01).
// Pe server, câmpul `correct` nu ajunge niciodată la client; aici stă doar în mock.

export interface MockQuestion {
  text: string
  options: string[] // mereu 4 variante
  correct: number // indicele variantei corecte, 0–3
}

export const QUESTIONS: MockQuestion[] = [
  { text: 'În ce stațiune are loc Beach, Please!?', options: ['Mamaia', 'Costinești', 'Vama Veche', 'Eforie Nord'], correct: 1 },
  { text: 'Din ce oraș american e Travis Scott?', options: ['Atlanta', 'Chicago', 'Houston', 'Los Angeles'], correct: 2 },
  { text: 'Al cui este albumul „Astroworld”?', options: ['Future', 'Travis Scott', 'Lil Baby', 'Gunna'], correct: 1 },
  { text: 'Ce înseamnă BPM în muzică?', options: ['Bas pe minut', 'Bătăi pe minut', 'Beat pe microfon', 'Bandă per melodie'], correct: 1 },
  { text: 'Cu ce piesă a devenit Inna cunoscută în toată Europa?', options: ['Hot', 'Lalalala', 'Dragostea din tei', 'Mr. Saxobeat'], correct: 0 },
  { text: 'Metro Boomin e cunoscut mai ales ca…', options: ['dansator', 'producător', 'regizor de clipuri', 'baterist'], correct: 1 },
  { text: 'Din ce oraș e Playboi Carti?', options: ['Atlanta', 'Miami', 'New York', 'Detroit'], correct: 0 },
  { text: 'În ce cartier din New York a apărut hip-hop-ul, în anii ’70?', options: ['Manhattan', 'Brooklyn', 'Bronx', 'Queens'], correct: 2 },
  { text: 'La ce emisiune a fost Delia jurat?', options: ['Vocea României', 'X Factor', 'Românii au talent', 'Te cunosc de undeva'], correct: 1 },
  { text: 'Ce înseamnă „feat.” în titlul unei piese?', options: ['o variantă remix', 'un artist invitat', 'o piesă live', 'o versiune acustică'], correct: 1 },
  { text: 'Câte corzi are o chitară clasică obișnuită?', options: ['4', '5', '6', '7'], correct: 2 },
  { text: 'Ce e „line-up-ul” unui festival?', options: ['coada de la intrare', 'lista artiștilor', 'harta scenelor', 'programul de autobuze'], correct: 1 },
  { text: 'Ce instrument are clape albe și negre?', options: ['Vioara', 'Pianul', 'Toba', 'Saxofonul'], correct: 1 },
  { text: 'Ce înseamnă DJ?', options: ['Disc jockey', 'Digital jam', 'Dance judge', 'Drum journey'], correct: 0 },
]
