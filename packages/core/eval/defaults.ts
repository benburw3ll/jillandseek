/**
 * The set `pnpm eval:match` and baseline.json use: a fixed seed and a fixed "now", never the
 * clock. Each dog's town has a shelter list of 6 strays (#77); `--shelter 0` gives #18's set. Coats
 * have one to three colours in posts' words (#85); `--coats one` gives #18's one-word coats.
 */
export const DEFAULTS = {
  seed: 20261126,
  dogs: 100,
  now: '2026-06-01T12:00:00.000Z',
  distractorsPerDog: 8,
  shelterPerDog: 6,
  coats: 'mixed',
} as const

/**
 * The dense metro part (#100): 150 lost posts against 250 other listings in one metro over two
 * months, about as many as the first saved look held. `--metro-seed` draws another.
 */
export const METRO = {
  seed: 20261216,
  now: DEFAULTS.now,
  lostPosts: 150,
  others: 250,
  days: 60,
  centre: 'Minneapolis',
  radiusKm: 25,
} as const
