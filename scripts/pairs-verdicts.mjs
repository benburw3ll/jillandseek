// pnpm pairs:verdicts <file.jsonl>: sends a look's verdicts to the running app on 127.0.0.1
// (JILL_PORT, 5200 unless set), at most 100 lines a request, and prints counts and the lines it
// could not place (ADR-0012). `--help` says what one line looks like. The file stays where it is:
// this reads it and sends it to this computer's own app only.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { appOrigin, batchesOf, readLook } from './lib/posts.mjs'
import { HELP, verdictsReport } from './lib/verdicts.mjs'

const file = process.argv[2]
if (file === '--help' || file === '-h') {
  console.log(HELP)
  process.exit(0)
}
if (file === undefined) {
  console.error('usage: pnpm pairs:verdicts <file.jsonl>   (--help says what one line looks like)')
  process.exit(2)
}
// pnpm runs a script from the repo's root: a relative path is read from where it was typed.
const path = resolve(process.env.INIT_CWD ?? process.cwd(), file)
let text
try {
  text = readFileSync(path, 'utf8')
} catch {
  console.error('pairs:verdicts: the file could not be read')
  process.exit(2)
}

const { posts: lines, bad } = readLook(text)
const origin = appOrigin(process.env)
const results = []
for (const batch of batchesOf(lines)) {
  let res
  try {
    res = await fetch(`${origin}/api/verdicts`, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json', 'x-jill-and-seek': '1' },
      body: JSON.stringify({ verdicts: batch.map((l) => l.post) }),
    })
  } catch {
    console.error(`pairs:verdicts: no app answered at ${origin}. Start it with pnpm start, then try again.`)
    process.exit(1)
  }
  if (!res.ok) {
    const code = await res.json().then(
      (b) => b?.error?.code ?? 'error',
      () => 'error',
    )
    console.error(`pairs:verdicts: the app answered ${res.status} (${code})`)
    process.exit(1)
  }
  const body = await res.json()
  body.results.forEach((result, i) => {
    results.push({ line: batch[i].line, result })
  })
}

for (const line of verdictsReport({ lines: lines.length + bad.length, results, bad })) console.log(line)
