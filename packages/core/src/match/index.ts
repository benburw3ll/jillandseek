// The matcher (#19). Pure: the search, the listing and the time are arguments.
export { keepsPair, PAIR_BEFORE_GRACE_DAYS, scorePair, searchOfLostPost } from './pair.ts'
export {
  KEEPS_STRAYS_DAYS,
  rankScored,
  type Scored,
  type ScoreOptions,
  type Search,
  scoreListing,
} from './score.ts'
export { type TownCover, townCover } from './townCover.ts'
export { type BreedRead, lookalikeOf, readBreeds, readColors } from './words.ts'
