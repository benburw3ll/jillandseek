// pnpm posts:save <file.jsonl>: sends a look's file to the running app on 127.0.0.1 (JILL_PORT, 5200
// unless set), in batches of at most 100 posts, and prints counts and refusal codes, never a post's
// words (ADR-0009). A post already held is updated, never doubled; one whose link a list the app reads
// holds goes into that listing (#101). The app searches each batch once. The file stays where it is:
// this reads it and sends it to this computer's own app only.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { appOrigin, batchesOf, readLook, saveReport } from './lib/posts.mjs'

const file = process.argv[2]
if (file === undefined) {
  console.error('usage: pnpm posts:save <file.jsonl>')
  process.exit(2)
}
// pnpm runs a script from the repo's root: a relative path is read from where it was typed.
const path = resolve(process.env.INIT_CWD ?? process.cwd(), file)
let text
try {
  text = readFileSync(path, 'utf8')
} catch {
  console.error('posts:save: the file could not be read')
  process.exit(2)
}

const { posts, bad } = readLook(text)
const origin = appOrigin(process.env)
const results = []
for (const batch of batchesOf(posts)) {
  let res
  try {
    res = await fetch(`${origin}/api/posts`, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json', 'x-jill-and-seek': '1' },
      body: JSON.stringify({ posts: batch.map((p) => p.post) }),
    })
  } catch {
    console.error(`posts:save: no app answered at ${origin}. Start it with pnpm start, then try again.`)
    process.exit(1)
  }
  if (!res.ok) {
    const code = await res.json().then(
      (b) => b?.error?.code ?? 'error',
      () => 'error',
    )
    console.error(`posts:save: the app answered ${res.status} (${code})`)
    process.exit(1)
  }
  const body = await res.json()
  body.results.forEach((result, i) => {
    results.push({ line: batch[i].line, result })
  })
}

for (const line of saveReport({ lines: posts.length + bad.length, results, bad })) console.log(line)
