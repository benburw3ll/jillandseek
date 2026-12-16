import { PRINT_LENGTH } from '../db/prints.ts'
import { MODEL_ID } from './model.ts'
import { prepare, SIZE, unitLength } from './prepare.ts'

// The encoder: one JPEG in, one photo print out (ADR-0011). The real one runs the model with
// onnxruntime-node, which is loaded only once the model file is in place and checked: a computer
// without the file never loads it. Tests use the stand-in in fake.ts, never this file's loader.

export { PRINT_LENGTH }

export type PhotoEncoder = {
  /** Names the model, so prints from two models are never compared. */
  model: string
  /** The print of one JPEG, length one. Throws for a picture it can't read. */
  encode(jpeg: Uint8Array): Promise<Float32Array>
}

/** A JPEG starts with a start-of-image marker and another marker. Nothing else gets a print. */
export const isJpeg = (bytes: Uint8Array) =>
  bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff

/** A picture larger than this many megapixels is not decoded. */
const MAX_MEGAPIXELS = 50
const MAX_DECODE_MB = 512

/** Loads the real encoder from a checked model file. */
export async function loadModelEncoder(path: string): Promise<PhotoEncoder> {
  const ort = await import('onnxruntime-node')
  const jpeg = await import('jpeg-js')
  const session = await ort.InferenceSession.create(path, {
    intraOpNumThreads: 2,
    interOpNumThreads: 1,
    graphOptimizationLevel: 'all',
  })
  // One picture at a time, so a burst of photos never holds more than one in memory.
  let queue: Promise<unknown> = Promise.resolve()
  const encodeOne = async (bytes: Uint8Array): Promise<Float32Array> => {
    const decoded = jpeg.decode(bytes, {
      useTArray: true,
      formatAsRGBA: true,
      maxResolutionInMP: MAX_MEGAPIXELS,
      maxMemoryUsageInMB: MAX_DECODE_MB,
    })
    const input = prepare({ width: decoded.width, height: decoded.height, data: decoded.data })
    const tensor = new ort.Tensor('float32', input, [1, 3, SIZE, SIZE])
    const out = await session.run({ pixel_values: tensor })
    const hidden = out.last_hidden_state
    if (hidden === undefined || !(hidden.data instanceof Float32Array) || hidden.data.length < PRINT_LENGTH) {
      throw new Error('model-output')
    }
    return unitLength(hidden.data.slice(0, PRINT_LENGTH))
  }
  return {
    model: MODEL_ID,
    encode(bytes) {
      const next = queue.then(() => encodeOne(bytes))
      queue = next.catch(() => undefined)
      return next
    },
  }
}
