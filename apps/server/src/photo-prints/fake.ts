import { type PhotoEncoder, PRINT_LENGTH } from './encoder.ts'
import { unitLength } from './prepare.ts'

// Tests only: a stand-in for the model (ADR-0011 point 9). Its print of a made-up picture is the
// share of each byte value in it, so two pictures with mostly the same bytes come out close and
// two made of different bytes come out far apart. It loads nothing and needs no file.

export const FAKE_MODEL = 'stand-in'

export function fakeEncoder(options: { fail?: (bytes: Uint8Array) => boolean } = {}): PhotoEncoder & {
  encoded: number
} {
  const encoder = {
    model: FAKE_MODEL,
    encoded: 0,
    async encode(bytes: Uint8Array): Promise<Float32Array> {
      if (options.fail?.(bytes)) throw new Error('fake-unreadable')
      encoder.encoded++
      const print = new Float32Array(PRINT_LENGTH)
      for (const b of bytes) print[b] = (print[b] ?? 0) + 1
      return unitLength(print)
    },
  }
  return encoder
}

/** A made-up "JPEG": the start-of-image marker, then `fill` repeated. Only the stand-in reads it. */
export function madeUpJpeg(fill: number[], length = 400): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(length)
  bytes.set([0xff, 0xd8, 0xff, 0xe0])
  for (let i = 4; i < length; i++) bytes[i] = fill[i % fill.length] ?? 0
  return bytes
}
