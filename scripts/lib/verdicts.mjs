// The pure parts of `pnpm pairs:verdicts` (ADR-0012): its help, and the words it prints. It prints
// counts and the lines it could not place, by number and code, never a note or a post's words.

export const HELP = `usage: pnpm pairs:verdicts <file.jsonl>

Sends a look's verdicts to the running app on 127.0.0.1 (JILL_PORT, 5200 unless set): what was
seen when a pair's two dogs were compared (ADR-0012). The file holds one JSON object per line:

  {"lost":"https://site.example/lost/123","other":"k-7","verdict":"not-it","note":"eye colour differs"}

  lost, other  each post by its link, or by the short key the look saved it with (the "key" of
               a line pnpm posts:save sent). The lost post may be on either side.
  verdict      not-it, maybe or likely. None of them says two dogs are the same dog.
  note         optional: what decided it, in a few words, at most 300 characters.

A link with more than one dog on it needs the key instead. A new verdict on a pair replaces the
one before, and covers every listing of the two dogs. A verdict changes what the lists show, never
a score or a band. It prints counts and the lines it could not place, never a note.`

/** What each code means, said once under the lines that have it. */
const MEANING = {
  'bad-json': 'the line is not JSON',
  'not-an-object': 'the line is not one JSON object',
  invalid: 'a field is missing or has the wrong shape (see --help)',
  'not-found': 'no post held has that link or key: save it first with pnpm posts:save',
  ambiguous: 'that link has more than one dog on it: name the post by its key',
  'not-a-pair': 'the two are not one lost post and one other listing',
  'same-dog': 'both name one dog, held twice',
}

/**
 * What a send did, as lines to print: counts, then each line that could not be placed, by its
 * number and code, with the side or fields at fault, then what each code means.
 */
export function verdictsReport({ lines, results, bad }) {
  const notPlaced = [...bad.map((b) => ({ line: b.line, code: b.code, fields: [] }))]
  let saved = 0
  for (const { line, result } of results) {
    if (result.outcome === 'saved') saved++
    else notPlaced.push({ line, code: result.code ?? 'error', fields: result.fields ?? [] })
  }
  notPlaced.sort((a, b) => a.line - b.line)
  const codes = [...new Set(notPlaced.map((n) => n.code))]
  return [
    `pairs:verdicts: ${lines} lines read`,
    `saved ${saved}, not placed ${notPlaced.length}`,
    ...(notPlaced.length > 0
      ? [
          'not placed:',
          ...notPlaced.map(
            (n) => `  line ${n.line}: ${n.code}${n.fields.length > 0 ? ` (${n.fields.join(', ')})` : ''}`,
          ),
          ...codes.filter((c) => MEANING[c]).map((c) => `${c}: ${MEANING[c]}`),
        ]
      : []),
  ]
}
