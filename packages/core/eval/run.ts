// pnpm eval:match [--json] [--baseline] [--seed <n>] [--dogs <n>] [--shelter <n>]
//
// Generates the synthetic set from a seed, runs the matcher (#19) over it and prints recall at
// 5, recall at 20 and the median rank of the true listings, beside the newest-first baseline's,
// then what the matcher's bands claim (#77): per dog, how many listings that are not its true
// ones are banded strong and possible, and how the true listings were banded. `--shelter` sets
// the strays on each dog's town's shelter list (0 gives #18's set). `--json` prints the figures
// as JSON (baseline.json is that output for the defaults); `--json --baseline` prints the
// baseline's alone. Nothing is stored and nothing is sent.
import { DEFAULTS } from './defaults.ts'
import { generateSet } from './generate.ts'
import { type Figures, report } from './measure.ts'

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

const set = generateSet({
  ...DEFAULTS,
  seed: value('--seed', DEFAULTS.seed),
  dogs: value('--dogs', DEFAULTS.dogs),
  shelterPerDog: value('--shelter', DEFAULTS.shelterPerDog, 0),
})
const { matcher, baseline } = report(set, DEFAULTS.now)

if (args.includes('--json')) {
  const out = args.includes('--baseline') ? baseline : { matcher, baseline }
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
} else {
  const pct = (n: number) => `${(n * 100).toFixed(1)}%`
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
          `true listings banded: ${f.trueBands.strong} strong, ${f.trueBands.possible} possible, ${f.trueBands.weak} weak`,
        ]),
    '',
  ]
  process.stdout.write([...lines(matcher), ...lines(baseline)].join('\n'))
}
