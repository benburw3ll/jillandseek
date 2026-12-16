// pnpm eval:match [--json] [--baseline] [--seed <n>] [--dogs <n>] [--shelter <n>] [--coats one] [--metro-seed <n>]
//
// Generates the synthetic set from a seed, runs the matcher (#19) over it and prints recall at
// 5, recall at 20 and the median rank of the true listings, beside the newest-first baseline's,
// then what the matcher's bands claim (#77): per dog, how many listings that are not its true
// ones are banded strong and possible, and how the true listings were banded. `--shelter` sets
// the strays on each dog's town's shelter list (0 gives #18's set), and `--coats one` gives #18's
// one-word coats (#85). Then the dense metro part (#100): every lost post searched against the
// other listings as the pairing searches it, with the same figures for the true pairs and how many
// likely pairs each lost post gets. `--json` prints the figures as JSON (baseline.json is that
// output for the defaults); `--json --baseline` prints the baselines' alone. Nothing is stored and
// nothing is sent.
import { DEFAULTS, METRO } from './defaults.ts'
import { generateSet } from './generate.ts'
import { type Figures, type PairFigures, report } from './measure.ts'
import { generateMetro } from './metro.ts'

// packages/core has no Node types (it is pure); this script is the one place that needs these two.
declare const process: { argv: string[]; stdout: { write(text: string): void } }

const args = process.argv.slice(2)
const value = (name: string, fallback: number, least = 1) => {
  const i = args.indexOf(name)
  if (i < 0) return fallback
  const n = Number(args[i + 1])
  if (!Number.isInteger(n) || n < least) throw new Error(`${name} takes a whole number from ${least}`)
  return n
}
const coats = args.includes('--coats') ? args[args.indexOf('--coats') + 1] : DEFAULTS.coats
if (coats !== 'one' && coats !== 'mixed') throw new Error('--coats takes one or mixed')

const set = generateSet({
  ...DEFAULTS,
  seed: value('--seed', DEFAULTS.seed),
  dogs: value('--dogs', DEFAULTS.dogs),
  shelterPerDog: value('--shelter', DEFAULTS.shelterPerDog, 0),
  coats,
})
const metroSet = generateMetro({ ...METRO, seed: value('--metro-seed', METRO.seed) })
const { matcher, baseline, metro } = report(set, metroSet, DEFAULTS.now)

if (args.includes('--json')) {
  const out = args.includes('--baseline')
    ? { baseline, metro: { baseline: metro.baseline } }
    : { matcher, baseline, metro }
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
} else {
  const pct = (n: number) => `${(n * 100).toFixed(1)}%`
  const bands = (b: Figures['trueBands']) => `${b?.strong} strong, ${b?.possible} possible, ${b?.weak} weak`
  const lines = (f: Figures & { matcher: string }) => [
    `matcher: ${f.matcher} (seed ${f.seed}: ${f.dogs} dogs, ${f.listings} listings, ${f.trueListings} true)`,
    `recall at 5:  ${pct(f.recallAt5)}`,
    `recall at 20: ${pct(f.recallAt20)}`,
    `median rank:  ${f.medianRank}`,
    ...(f.trueBands === null
      ? []
      : [
          `other listings banded strong, per dog:   ${f.otherStrong?.toFixed(2)}`,
          `other listings banded possible, per dog: ${f.otherPossible?.toFixed(2)}`,
          `true listings banded: ${bands(f.trueBands)}`,
        ]),
    '',
  ]
  const pairLines = (f: PairFigures & { matcher: string }) => [
    `dense metro, ${f.matcher} (seed ${f.seed}: ${f.lostPosts} lost posts, ${f.others} other listings, ${f.truePairs} true pairs)`,
    `recall at 5:  ${pct(f.recallAt5)}`,
    `recall at 20: ${pct(f.recallAt20)}`,
    `median rank:  ${f.medianRank}`,
    ...(f.trueBands === null
      ? []
      : [
          `likely pairs per lost post: ${f.likelyPerLostPost?.toFixed(2)} (median ${f.likelyMedian})`,
          `lost posts with 3 likely pairs or fewer: ${pct(f.threeOrFewer ?? 0)}, with none: ${pct(f.none ?? 0)}`,
          `other listings banded strong, per lost post:   ${f.otherStrong?.toFixed(2)}`,
          `other listings banded possible, per lost post: ${f.otherPossible?.toFixed(2)}`,
          `true pairs banded: ${bands(f.trueBands)}`,
        ]),
    '',
  ]
  process.stdout.write(
    [...lines(matcher), ...lines(baseline), ...pairLines(metro.matcher), ...pairLines(metro.baseline)].join('\n'),
  )
}
