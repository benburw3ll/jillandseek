import { describe, expect, it } from 'vitest'
import baseline from '../../eval/baseline.json' with { type: 'json' }
import { DEFAULTS, METRO } from '../../eval/defaults.ts'
import { generateSet } from '../../eval/generate.ts'
import { measure, measurePairs, pairedAt, scoredAt } from '../../eval/measure.ts'
import { generateMetro } from '../../eval/metro.ts'

// The matcher on the synthetic set (#18): the figures `pnpm eval:match` prints.

describe('the matcher on the synthetic set', () => {
  it('beats the newest-first baseline at recall at 20 and on the median rank', () => {
    const figures = measure(generateSet(DEFAULTS), scoredAt(DEFAULTS.now))
    expect(figures.recallAt20).toBeGreaterThan(baseline.baseline.recallAt20)
    expect(figures.recallAt20).toBeGreaterThanOrEqual(0.9)
    expect(figures.medianRank).toBeLessThan(baseline.baseline.medianRank)
  })

  it('gives half the lost posts of the dense metro part three likely pairs or fewer, and keeps most true pairs likely (#100)', () => {
    const figures = measurePairs(generateMetro(METRO), pairedAt(DEFAULTS.now))
    expect(figures.threeOrFewer).toBeGreaterThanOrEqual(0.5)
    expect(figures.recallAt5).toBeGreaterThanOrEqual(0.9)
    expect(figures.recallAt20).toBe(1)
    const bands = figures.trueBands as { strong: number; possible: number; weak: number }
    expect(bands.weak).toBeLessThanOrEqual(figures.truePairs * 0.1)
  })
})
