import { describe, expect, it } from 'vitest'
import { batchesOf, readLook } from './posts.mjs'
import { HELP, verdictsReport } from './verdicts.mjs'

// A made-up look's verdicts file, with links on example domains.

describe('pairs:verdicts', () => {
  it('says what one line looks like, by link or by a look’s key', () => {
    expect(HELP).toContain('{"lost":"https://site.example/lost/123","other":"k-7","verdict":"not-it"')
    expect(HELP).toContain('not-it, maybe or likely')
  })

  it('sends a good line, and names a bad one by its number and code, never its note', () => {
    const { posts, bad } = readLook(
      [
        '{"lost":"https://board.example.org/lost/1","other":"k-7","verdict":"not-it","note":"A white toe"}',
        '{"lost":"https://board.example.org/lost/9","other":"k-8","verdict":"maybe"}',
        'not json',
      ].join('\n'),
    )
    expect(batchesOf(posts).map((b) => b.map((p) => p.line))).toEqual([[1, 2]])
    const lines = verdictsReport({
      lines: 3,
      bad,
      results: [
        { line: 1, result: { outcome: 'saved', code: null, fields: [] } },
        { line: 2, result: { outcome: 'refused', code: 'not-found', fields: ['lost'] } },
      ],
    })
    expect(lines).toEqual([
      'pairs:verdicts: 3 lines read',
      'saved 1, not placed 2',
      'not placed:',
      '  line 2: not-found (lost)',
      '  line 3: bad-json',
      'not-found: no post held has that link or key: save it first with pnpm posts:save',
      'bad-json: the line is not JSON',
    ])
    expect(lines.join('\n')).not.toContain('white toe')
  })
})
