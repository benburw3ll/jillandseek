import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { modelPath } from './model.ts'
import { prepare, SIZE } from './prepare.ts'
import { setupModel } from './setup.ts'

// `pnpm photos:setup` with a fake transport and made-up bytes in place of the model: nothing
// leaves this computer. And the model's preparation, on a made-up picture of one colour.

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const c of cleanups.splice(0)) c()
})

function cacheDir() {
  const dir = mkdtempSync(join(tmpdir(), 'jill-model-'))
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

const FILE = new Uint8Array(3000).map((_, i) => i % 251)
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
const URL = 'https://models.example.com/model.onnx'

function run(dir: string, served: Uint8Array, expectedSha = sha(FILE)) {
  const asked: { url: string; ua: string | null }[] = []
  return {
    asked,
    result: setupModel({
      cacheDir: dir,
      userAgent: 'JillAndSeek/9.9.9 (+https://github.com/benburw3ll/jillandseek)',
      log: () => {},
      expected: { url: URL, sha256: expectedSha, bytes: FILE.length },
      transport: async (url, init) => {
        asked.push({ url, ua: new Headers(init.headers).get('user-agent') })
        return new Response(Buffer.from(served), { status: 200 })
      },
    }),
  }
}

describe('photos:setup', () => {
  it('saves the file under the data home cache once its checksum is right, with the app User-Agent', async () => {
    const dir = cacheDir()
    const r = run(dir, FILE)
    expect(await r.result).toBe('saved')
    expect(r.asked).toEqual([{ url: URL, ua: 'JillAndSeek/9.9.9 (+https://github.com/benburw3ll/jillandseek)' }])
    expect(sha(new Uint8Array(readFileSync(modelPath(dir))))).toBe(sha(FILE))
    expect(readdirSync(dirname(modelPath(dir)))).toEqual(['dinov2-small-int8.onnx'])
  })

  it('refuses a file whose checksum differs, and leaves nothing behind', async () => {
    const dir = cacheDir()
    const altered = FILE.slice()
    altered[100] = 7
    expect(await run(dir, altered).result).toBe('refused')
    expect(readdirSync(dirname(modelPath(dir)))).toEqual([])
  })
})

describe("the model's preparation", () => {
  it('draws any picture to 3 planes of 224 by 224 with the mean and spread taken off', () => {
    const width = 300
    const height = 200
    const data = new Uint8Array(width * height * 4)
    for (let i = 0; i < width * height; i++) data.set([255, 128, 0, 255], i * 4)
    const planes = prepare({ width, height, data })
    expect(planes).toHaveLength(3 * SIZE * SIZE)
    const n = SIZE * SIZE
    expect(planes[0]).toBeCloseTo((1 - 0.485) / 0.229, 4)
    expect(planes[n + 5000]).toBeCloseTo((128 / 255 - 0.456) / 0.224, 4)
    expect(planes[2 * n + n - 1]).toBeCloseTo((0 - 0.406) / 0.225, 4)
  })

  it('refuses a strip far longer than it is wide, before drawing it', () => {
    expect(() => prepare({ width: 4000, height: 1, data: new Uint8Array(4000 * 4) })).toThrow('bad-pixels')
    expect(() => prepare({ width: 1, height: 65_535, data: new Uint8Array(65_535 * 4) })).toThrow('bad-pixels')
  })

  it('draws an ordinary picture to exactly the same numbers as before the window-only drawing', () => {
    const width = 300
    const height = 200
    const data = new Uint8Array(width * height * 4)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        data.set([(x * 7 + y * 3) % 256, (x * x + y) % 256, (y * 11) % 256, 255], (y * width + x) * 4)
      }
    }
    const out = prepare({ width, height, data })
    expect(sha(new Uint8Array(out.buffer))).toBe('941633f15c64e6a3e2a46da20d3c2baa56a512a8ef7f7134a59f7cd51ef9dcb8')
  })
})
