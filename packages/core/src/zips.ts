import { ZIP_ROWS } from './zips-data.ts'

// The local postal codes table: the codes of Minnesota, and of its neighbours near the border, with
// approximate coordinates (ADR-0013, #107), so a post that gives its code is placed at that part of
// a city without any outside geocoder. `scripts/refresh-zips.mjs` regenerates it.

/** A postal code: its middle, and how far it reaches (the radius of a circle with its land area). */
export type Zip = { zip: string; lat: number; lon: number; reachKm: number }

const BY_ZIP = new Map<string, Zip>(ZIP_ROWS.map(([zip, lat, lon, reachKm]) => [zip, { zip, lat, lon, reachKm }]))

/** Words a code never follows: after them five digits are an id, a case, a tag or a kennel. */
export const NOT_ZIP_BEFORE: ReadonlySet<string> = new Set([
  'id',
  'number',
  'no',
  'case',
  'ref',
  'tag',
  'animal',
  'apt',
  'unit',
  'suite',
  'lot',
  'kennel',
])

/**
 * Five digits that stand where a code does: at the end of a place or of one of its parts, or after
 * a state. A rural house number has five digits too ("55012 County Road 8"), and is never one.
 */
const CODE =
  /\b(\d{5})(?:-\d{4})?(?=\s*(?:$|[,;.()/&]|and\b|or\b))|\b(?:MN|Minn|Minnesota|WI|Wisconsin|IA|Iowa|ND|SD|Dakota)\.?,?\s+(\d{5})\b/gi

/** Five digits after `#`, `$`, a digit, a dash or a slash, or after a word of `NOT_ZIP_BEFORE`. */
function isIdAt(place: string, at: number): boolean {
  if (/[#$\d/-]/.test(place.charAt(at - 1))) return true
  const before = /([a-z]+)[^a-z\d]*$/i.exec(place.slice(0, at))?.[1]
  return before !== undefined && NOT_ZIP_BEFORE.has(before.toLowerCase())
}

/**
 * The postal code a place names, or null when it names none the table holds. A place that names
 * two different ones names neither. A case, kennel or tag number is never one ("case #55409").
 */
export function findZip(place: string | null): Zip | null {
  if (place === null) return null
  const found = new Set<Zip>()
  for (const m of place.matchAll(CODE)) {
    const code = (m[1] ?? m[2]) as string
    // The first form starts with its code; the second ends with it.
    if (isIdAt(place, m[1] === undefined ? m.index + m[0].length - code.length : m.index)) continue
    const zip = BY_ZIP.get(code)
    if (zip !== undefined) found.add(zip)
  }
  return found.size === 1 ? ([...found][0] as Zip) : null
}
