// The telling marks (#96): a few marks that tell one dog from another better than its breed or
// colour, read from words by rule. A dog's marks are what the owner wrote in the form; a listing's
// are its post's own words (a saved post's words hold its marks and what its photo shows). Pure:
// no names, numbers or places are read, and nothing is guessed. Left and right are never told
// apart, since a photo may be mirrored and posts mix them up.

/** The marks the matcher compares. Each is said in a few ways. */
export const MARKS = ['odd-eyes', 'missing-eye', 'missing-leg', 'short-tail', 'torn-ear'] as const
export type Mark = (typeof MARKS)[number]

/** How a reason names a mark both sides share: "Both have a docked tail". */
export const MARK_WORDS: Record<Mark, string> = {
  'odd-eyes': 'Both have eyes of two colours',
  'missing-eye': 'Both are missing an eye',
  'missing-leg': 'Both are missing a leg',
  'short-tail': 'Both have a docked or missing tail',
  'torn-ear': 'Both have a torn or notched ear',
}

const SIDE = '(?:(?:left|right|front|back|rear|hind|his|her|its|the|one|a|an) )*'
const EYE_COLORS = ['blue', 'brown', 'amber', 'green', 'hazel', 'gold', 'golden', 'yellow']
const EYE_COLOR = `(?:${EYE_COLORS.join('|')})`
/** "blue and brown eyes": two colours that differ, and never "blue eyes" on both sides. */
const TWO_EYE_COLORS = EYE_COLORS.flatMap((a) => EYE_COLORS.filter((b) => b !== a).map((b) => `${a} and ${b}`))

/** The ways each mark is written, over words made lower case with the punctuation taken out. */
const SAID: Record<Mark, RegExp[]> = {
  'odd-eyes': [
    /\b(?:one|1|a) blue eye\b/,
    /\b(?:one|1) eye (?:that )?(?:is )?blue\b/,
    /\b(?:left|right) eye (?:is )?blue\b/,
    /\bblue (?:left|right) eye\b/,
    /\b(?:two|2|different|mismatched|odd) colou?red eyes\b/,
    /\beyes (?:of|in) (?:two|2|different) colou?rs\b/,
    /\b(?:odd|mismatched|different) eyes\b/,
    /\bodd eyed\b/,
    /\bheterochromia\b/,
    new RegExp(`\\bone ${EYE_COLOR} (?:and )?(?:one )?${EYE_COLOR} eye\\b`),
    new RegExp(`\\b(?:${TWO_EYE_COLORS.join('|')}) eyes\\b`),
  ],
  'missing-eye': [
    /\bone eyed\b/,
    new RegExp(
      `\\b(?:only (?:has )?|has (?:only )?)one eye\\b(?! (?:is |that is )?(?:${EYE_COLORS.join('|')}|cloudy))`,
    ),
    // Not "makes no eye contact".
    new RegExp(`\\b(?:missing|lost|no) ${SIDE}eye\\b(?! contact)`),
    /\beye (?:was |has been )?(?:removed|missing)\b/,
    /\benucleat/,
  ],
  'missing-leg': [
    /\b(?:three|3) legged\b/,
    // Not "white on three legs": socks, not a missing leg.
    /(?<!\b(?:on|of|socks|stockings) )\b(?:three|3) legs\b/,
    /\btri ?pod\b/,
    /\btri ?pawd\b/,
    /\bamputee\b/,
    new RegExp(`\\b(?:missing|lost|no) ${SIDE}(?:leg|limb)\\b`),
    new RegExp(`\\bamputated ${SIDE}(?:leg|limb)\\b`),
    /\b(?:leg|limb) (?:was |has been )?(?:amputated|missing)\b/,
  ],
  'short-tail': [
    // Not "docked at the boat launch".
    /\bdocked tail/,
    /\bbob ?tail(?:ed)?\b/,
    /\bbobbed tail\b/,
    /\b(?:stub|stubby|nub|nubby|nubbin) tail\b/,
    /\btailless\b/,
    /\bno tail\b(?! wag)/,
    /\bwithout (?:a )?tail\b/,
    new RegExp(`\\b(?:missing|lost) ${SIDE}tail\\b`),
    /\btail (?:is |was )?(?:docked|missing)\b/,
  ],
  'torn-ear': [
    new RegExp(`\\b(?:torn|notched|nicked|split|ripped) ${SIDE}ears?\\b`),
    new RegExp(`\\b(?:notch|nick|tear|chunk|piece) (?:in|out of|missing from) ${SIDE}ears?\\b`),
    /\bears? (?:is |are |was )?(?:torn|notched|nicked|split)\b/,
    new RegExp(`\\bmissing (?:part of |the tip of )?${SIDE}ears?\\b`),
    /\bear tip (?:is )?missing\b/,
  ],
}

/** Words that say no to what follows them in the same clause: "no docked tail", "not missing an eye". */
const NO = new Set(['no', 'not', 'without', 'never', 'nor', 'isnt', 'doesnt', 'dont', 'wasnt', 'hasnt', 'none'])
/** How many words before a mark a "no" reaches. */
const NO_REACH = 3

/** The words, one clause at a time: lower case, apostrophes dropped, other punctuation a break. */
function clausesOf(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[’']/g, '')
    .split(/[.,;:!?()\n\r]+|\bbut\b/)
    .map((c) =>
      c
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
        .replace(/\s+/g, ' '),
    )
    .filter(Boolean)
}

/** Whether a "no" stands in the few words before a match. A mark that is itself "no tail" isn't denied by its own "no". */
function denied(clause: string, at: number): boolean {
  const before = clause.slice(0, at).trim().split(' ').filter(Boolean).slice(-NO_REACH)
  return before.some((w) => NO.has(w))
}

function said(clause: string, mark: Mark): boolean {
  return SAID[mark].some((pattern) => {
    const re = new RegExp(pattern.source, 'g')
    for (let m = re.exec(clause); m !== null; m = re.exec(clause)) {
      if (!denied(clause, m.index)) return true
    }
    return false
  })
}

// The same words are read once: a sweep scores every listing against every search.
const READ = new Map<string, readonly Mark[]>()
const READ_MOST = 5000

/** The telling marks some words name, in `MARKS` order. No words, or none that say one, give none. */
export function readMarks(text: string | null | undefined): readonly Mark[] {
  if (text === null || text === undefined || text.trim() === '') return []
  const held = READ.get(text)
  if (held !== undefined) return held
  const clauses = clausesOf(text)
  const marks = MARKS.filter((mark) => clauses.some((c) => said(c, mark)))
  if (READ.size >= READ_MOST) READ.clear()
  READ.set(text, marks)
  return marks
}
