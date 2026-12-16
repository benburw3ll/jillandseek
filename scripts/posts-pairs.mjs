// pnpm posts:pairs [--cross-site] [--held] [--all]: prints the running app's likely pairs (127.0.0.1, JILL_PORT,
// 5200 unless set) for a session to check by eye: the ones nobody has compared first, then by
// verdict (ADR-0012), best first within each, with both links, both kinds, places, days, the band,
// the reasons and any verdict's note. Every page of lost posts is read. A pair ruled out by eye is
// left out; `--all` shows it too, last. `--cross-site` keeps only pairs whose two links are on
// different sites, the ones nobody has put together yet. `--held` prints them by dog a pound holds
// now (#105), in the held sheet's order: the most urgent dog first, its lost posts under it. A dog
// posted twice shows once. It prints to this terminal only and writes no log and no file.
import { appOrigin, heldReport, pairsReport } from './lib/posts.mjs'

const crossSite = process.argv.includes('--cross-site')
const held = process.argv.includes('--held')
const all = process.argv.includes('--all')
const origin = appOrigin(process.env)

/** One page of the pairs, or the process ends with what went wrong. */
async function page(at) {
  const query = new URLSearchParams()
  if (held) query.set('by', 'held')
  else if (crossSite) query.set('crossSite', 'true')
  if (all) query.set('ruledOut', 'true')
  if (at > 1) query.set('page', String(at))
  const q = query.toString()
  let res
  try {
    res = await fetch(`${origin}/api/pairs${q ? `?${q}` : ''}`, { headers: { accept: 'application/json' } })
  } catch {
    console.error(`posts:pairs: no app answered at ${origin}. Start it with pnpm start, then try again.`)
    process.exit(1)
  }
  if (!res.ok) {
    console.error(`posts:pairs: the app answered ${res.status}`)
    process.exit(1)
  }
  return res.json()
}

const first = await page(1)
const key = held ? 'rows' : 'items'
const rest = []
for (let at = 2; at <= (first.page?.of ?? 1); at++) rest.push(...(await page(at))[key])
const whole = { ...first, [key]: [...first[key], ...rest] }
const lines = held ? heldReport(whole, { all }) : pairsReport(whole, { crossSite, all })
for (const line of lines) console.log(line)
