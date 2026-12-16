import { createHash } from 'node:crypto'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { join } from 'node:path'

// The one model file (ADR-0011 point 3): DINOv2 small, int8, as converted by onnx-community,
// pinned to one revision so the address always names the same bytes. `pnpm photos:setup` is the
// only code that fetches it; the server only reads it from the data home's cache.

/** The revision of onnx-community/dinov2-small the address names. */
export const MODEL_REVISION = '8b1f705a3a7f6f062f6bdd21986c1583d3ef105d'
export const MODEL_URL = `https://huggingface.co/onnx-community/dinov2-small/resolve/${MODEL_REVISION}/onnx/model_int8.onnx`
export const MODEL_SHA256 = 'dfce54a839b491f395c516350ebb4a78f947e9170a6beac0f2bc5638e0f09d61'
export const MODEL_BYTES = 24_446_700
/** The name a print's row carries, so prints from two models are never compared. */
export const MODEL_ID = `dinov2-small-int8@${MODEL_REVISION.slice(0, 8)}`
/** The file's name in the data home's cache/models/. */
export const MODEL_FILE = 'dinov2-small-int8.onnx'

/** Where the model file lives in a data home's cache folder. */
export const modelPath = (cacheDir: string) => join(cacheDir, 'models', MODEL_FILE)

/** The sha256 of a file, read as a stream. */
export function sha256OfFile(path: string): Promise<string> {
  return new Promise((done, fail) => {
    const hash = createHash('sha256')
    createReadStream(path)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', fail)
      .on('end', () => done(hash.digest('hex')))
  })
}

/** Whether the model file is in place with the right size and checksum. */
export async function modelInPlace(path: string): Promise<boolean> {
  try {
    if (!existsSync(path) || statSync(path).size !== MODEL_BYTES) return false
    return (await sha256OfFile(path)) === MODEL_SHA256
  } catch {
    return false
  }
}
