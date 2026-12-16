import { BORDER_TOWN_ROWS } from './border-towns-data.ts'
import { TOWN_ROWS } from './towns-data.ts'

// The local towns tables: Minnesota's cities and towns with approximate coordinates, so a place
// is placed without any outside geocoder (#17), and a second table of the towns over the border,
// in North Dakota, South Dakota, Iowa and Wisconsin, within about 60 km of it (#103), since a dog
// lost near the line is posted from both sides. `scripts/refresh-towns.mjs` and
// `scripts/refresh-border-towns.mjs` regenerate them.

/** A town and its two-letter state. A town over the border is named with its state: "Fargo, ND". */
export type Town = { name: string; lat: number; lon: number; state: string }

/** Minnesota's towns. */
export const TOWNS: readonly Town[] = TOWN_ROWS.map(([name, lat, lon]) => ({ name, lat, lon, state: 'MN' }))

/** The towns over Minnesota's border, each named with its state. */
export const BORDER_TOWNS: readonly Town[] = BORDER_TOWN_ROWS.map(([name, state, lat, lon]) => ({
  name: `${name}, ${state}`,
  lat,
  lon,
  state,
}))

/** A name as typed, folded so "saint paul", "St Paul" and "St. Paul" are the same. */
export function townKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/^saint\b/, 'st')
    .replace(/\s+/g, ' ')
}

// Every state, by its code and its name, so a town named with a state the tables don't hold is
// known to be elsewhere and is never taken for a Minnesota town of the same name.
const STATE_NAMES =
  'AL Alabama,AK Alaska,AZ Arizona,AR Arkansas,CA California,CO Colorado,CT Connecticut,DE Delaware,' +
  'DC District of Columbia,FL Florida,GA Georgia,HI Hawaii,ID Idaho,IL Illinois,IN Indiana,IA Iowa,' +
  'KS Kansas,KY Kentucky,LA Louisiana,ME Maine,MD Maryland,MA Massachusetts,MI Michigan,MN Minnesota,' +
  'MS Mississippi,MO Missouri,MT Montana,NE Nebraska,NV Nevada,NH New Hampshire,NJ New Jersey,' +
  'NM New Mexico,NY New York,NC North Carolina,ND North Dakota,OH Ohio,OK Oklahoma,OR Oregon,' +
  'PA Pennsylvania,RI Rhode Island,SC South Carolina,SD South Dakota,TN Tennessee,TX Texas,UT Utah,' +
  'VT Vermont,VA Virginia,WA Washington,WV West Virginia,WI Wisconsin,WY Wyoming'
const STATES = new Map<string, string>()
for (const entry of STATE_NAMES.split(',')) {
  const [code, ...name] = entry.split(' ')
  STATES.set((code as string).toLowerCase(), code as string)
  STATES.set(name.join(' ').toLowerCase(), code as string)
}
// The common short forms people write for the states the tables hold.
for (const [short, code] of [
  ['minn', 'MN'],
  ['wis', 'WI'],
  ['wisc', 'WI'],
  ['n dak', 'ND'],
  ['s dak', 'SD'],
]) {
  STATES.set(short as string, code as string)
}

const BY_KEY = new Map(TOWNS.map((t) => [townKey(t.name), t]))
const BORDER_BY_KEY = new Map(BORDER_TOWNS.map((t) => [townKey(t.name), t]))
/** The towns over the border by their name alone: a name two states share names neither. */
const BORDER_BY_NAME = new Map<string, Town[]>()
for (const t of BORDER_TOWNS) {
  const bare = townKey(t.name.slice(0, t.name.lastIndexOf(',')))
  BORDER_BY_NAME.set(bare, [...(BORDER_BY_NAME.get(bare) ?? []), t])
}

/** "fargo, nd", "superior wi" or "hudson, wisconsin" as the town's words and its state's code. */
function splitState(key: string): { town: string; state: string } | null {
  const comma = key.lastIndexOf(',')
  if (comma >= 0) {
    const state = STATES.get(key.slice(comma + 1).trim())
    return state === undefined ? null : { town: key.slice(0, comma).trim(), state }
  }
  const words = key.split(' ')
  for (const n of [2, 1]) {
    const state = words.length > n ? STATES.get(words.slice(-n).join(' ')) : undefined
    if (state !== undefined) return { town: words.slice(0, -n).join(' '), state }
  }
  return null
}

/**
 * The town with this name, or null when the tables have no such town. A name alone is
 * Minnesota's town, and a town over the border only when no Minnesota town has that name and
 * one state alone does. A name with its state ("Fargo, ND", "Superior WI", "Hudson, Wisconsin",
 * with or without a ZIP code) is that state's town, and a state the tables don't hold places it
 * nowhere: never at a Minnesota town of the same name.
 */
export function findTown(name: string): Town | null {
  const key = townKey(name).replace(/,?\s*\d{5}(?:-\d{4})?$/, '')
  const whole = BY_KEY.get(key) ?? BORDER_BY_KEY.get(key)
  if (whole !== undefined) return whole
  const split = splitState(key)
  if (split === null) {
    const over = BORDER_BY_NAME.get(key) ?? []
    return over.length === 1 ? (over[0] as Town) : null
  }
  const town = townKey(split.town.replace(/,$/, ''))
  if (town === '') return null
  if (split.state === 'MN') return BY_KEY.get(town) ?? null
  return BORDER_BY_KEY.get(`${town}, ${split.state.toLowerCase()}`) ?? null
}

const EARTH_KM = 6371

/** The great-circle distance between two points, in kilometres. */
export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad
  const dLon = (b.lon - a.lon) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)))
}
