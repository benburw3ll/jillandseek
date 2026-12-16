import { createHash, randomBytes } from 'node:crypto'
import { closeSync, mkdirSync, openSync, renameSync, rmSync, writeSync } from 'node:fs'
import { dirname } from 'node:path'
import { MODEL_BYTES, MODEL_SHA256, MODEL_URL, modelInPlace, modelPath } from './model.ts'

// `pnpm photos:setup` (ADR-0011 point 4): the one command that fetches the model. It writes to a
// temporary name beside the file, checks the size and the sha256, and only then moves it into
// place, so a cut-off or altered download never sits where the server looks. Nothing else in the
// app contacts Hugging Face.

export type SetupResult = 'in-place' | 'saved' | 'refused'

export type SetupOptions = {
  cacheDir: string
  /** The User-Agent the request carries: the app's own, as for every read. */
  userAgent: string
  log: (line: string) => void
  /** Tests give a fake transport and made-up bytes; the command uses fetch and the pinned file. */
  transport?: (url: string, init: RequestInit) => Promise<Response>
  expected?: { url: string; sha256: string; bytes: number }
}

export async function setupModel(options: SetupOptions): Promise<SetupResult> {
  const expected = options.expected ?? { url: MODEL_URL, sha256: MODEL_SHA256, bytes: MODEL_BYTES }
  const transport = options.transport ?? fetch
  const path = modelPath(options.cacheDir)
  if (options.expected === undefined && (await modelInPlace(path))) {
    options.log('photos:setup: the model is already in place')
    return 'in-place'
  }
  mkdirSync(dirname(path), { recursive: true })
  const temp = `${path}.part-${randomBytes(6).toString('hex')}`
  try {
    const res = await transport(expected.url, {
      headers: { 'user-agent': options.userAgent },
      redirect: 'follow',
      credentials: 'omit',
      signal: AbortSignal.timeout(10 * 60_000),
    })
    if (!res.ok || res.body === null) {
      options.log(`photos:setup: refused code=http-${res.status}`)
      return 'refused'
    }
    const hash = createHash('sha256')
    let size = 0
    const fd = openSync(temp, 'wx')
    try {
      for await (const chunk of res.body) {
        const bytes = chunk as Uint8Array
        size += bytes.byteLength
        if (size > expected.bytes) break
        hash.update(bytes)
        writeSync(fd, bytes)
      }
    } finally {
      closeSync(fd)
    }
    const sha = hash.digest('hex')
    if (size !== expected.bytes || sha !== expected.sha256) {
      options.log(`photos:setup: refused code=checksum bytes=${size}`)
      return 'refused'
    }
    renameSync(temp, path)
    options.log(`photos:setup: saved the model bytes=${size}`)
    return 'saved'
  } catch {
    options.log('photos:setup: refused code=download-failed')
    return 'refused'
  } finally {
    rmSync(temp, { force: true })
  }
}
