// The records, their zod schemas and matching. Pure: no file, network or database access and no
// clock reads (the time is passed in). Each record's type is inferred from its schema.
export * from './dog.ts'
export * from './held.ts'
export * from './kinds.ts'
export * from './listing.ts'
export * from './match/index.ts'
export * from './match.ts'
export * from './message/index.ts'
export * from './pair.ts'
export * from './paste/index.ts'
export * from './photoRead.ts'
export * from './site.ts'
export * from './source.ts'
export * from './sweep.ts'
export * from './time.ts'
export * from './towns.ts'
export * from './traits.ts'
export * from './verdict.ts'

/** The API's whole-number version (ADR-0005 point 5). A breaking change to any route raises it. */
export const API_VERSION = 1
export * from './zips.ts'
