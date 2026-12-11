/**
 * The set `pnpm eval:match` and baseline.json use: a fixed seed and a fixed "now", never the
 * clock. Each dog's town has a shelter list of 6 strays (#77); `--shelter 0` gives #18's set.
 */
export const DEFAULTS = {
  seed: 20261126,
  dogs: 100,
  now: '2026-06-01T12:00:00.000Z',
  distractorsPerDog: 8,
  shelterPerDog: 6,
} as const
