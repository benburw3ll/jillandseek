// The model's own preparation of a picture (ADR-0011 point 3), written out so no image library is
// needed: the shortest edge drawn to 256 with an antialiased bicubic filter, the centre 224 by 224
// cut out, each colour scaled to 0..1, less the ImageNet mean and over its spread, in planes.
// Pure: it takes decoded pixels and returns the model's input.

export const SHORT_EDGE = 256
export const SIZE = 224
const MEAN = [0.485, 0.456, 0.406] as const
const STD = [0.229, 0.224, 0.225] as const
/** A picture whose long side is more than this many times its short side is refused. */
export const MAX_SIDES_RATIO = 16

/** Pixels as rows of red, green, blue and alpha, 0..255. */
export type Rgba = { width: number; height: number; data: Uint8Array }

/** The bicubic kernel (a = -0.5), as the usual image libraries draw it. */
function cubic(x: number): number {
  const a = -0.5
  const t = Math.abs(x)
  if (t < 1) return ((a + 2) * t - (a + 3)) * t * t + 1
  if (t < 2) return (((t - 5) * t + 8) * t - 4) * a
  return 0
}

type Taps = { lo: number; weights: Float32Array }

/**
 * For `count` output positions from `start` (the window in use, never the whole drawn size), the
 * input positions each reads and their weights, which sum to one.
 */
function taps(inSize: number, outSize: number, start: number, count: number): Taps[] {
  const scale = inSize / outSize
  const spread = Math.max(scale, 1)
  const support = 2 * spread
  const out: Taps[] = []
  for (let i = start; i < Math.min(outSize, start + count); i++) {
    const centre = (i + 0.5) * scale
    const lo = Math.max(0, Math.floor(centre - support))
    const hi = Math.min(inSize, Math.ceil(centre + support))
    const weights = new Float32Array(Math.max(0, hi - lo))
    let sum = 0
    for (let j = lo; j < hi; j++) {
      const w = cubic((j - centre + 0.5) / spread)
      weights[j - lo] = w
      sum += w
    }
    if (sum !== 0) for (let k = 0; k < weights.length; k++) weights[k] = (weights[k] ?? 0) / sum
    out.push({ lo, weights })
  }
  return out
}

/**
 * Draws the picture to `outW` by `outH` and returns only the window from (x0, y0), `size` square,
 * as interleaved RGB. Columns first, then rows; only the rows the window needs are drawn.
 */
function resizeWindow(img: Rgba, outW: number, outH: number, x0: number, y0: number, size: number): Float32Array {
  const tx = taps(img.width, outW, x0, size)
  const ty = taps(img.height, outH, y0, size)
  const rowLo = ty.reduce((m, t) => Math.min(m, t.lo), img.height)
  const rowHi = ty.reduce((m, t) => Math.max(m, t.lo + t.weights.length), 0)
  // Each input row in use, drawn to the window's width.
  const across = new Float32Array((rowHi - rowLo) * size * 3)
  for (let y = rowLo; y < rowHi; y++) {
    for (let x = 0; x < size; x++) {
      const t = tx[x]
      if (t === undefined) continue
      let r = 0
      let g = 0
      let b = 0
      for (let k = 0; k < t.weights.length; k++) {
        const w = t.weights[k] ?? 0
        const p = (y * img.width + t.lo + k) * 4
        r += (img.data[p] ?? 0) * w
        g += (img.data[p + 1] ?? 0) * w
        b += (img.data[p + 2] ?? 0) * w
      }
      const q = ((y - rowLo) * size + x) * 3
      across[q] = r
      across[q + 1] = g
      across[q + 2] = b
    }
  }
  const out = new Float32Array(size * size * 3)
  for (let y = 0; y < size; y++) {
    const t = ty[y]
    if (t === undefined) continue
    for (let x = 0; x < size; x++) {
      let r = 0
      let g = 0
      let b = 0
      for (let k = 0; k < t.weights.length; k++) {
        const w = t.weights[k] ?? 0
        const p = ((t.lo + k - rowLo) * size + x) * 3
        r += (across[p] ?? 0) * w
        g += (across[p + 1] ?? 0) * w
        b += (across[p + 2] ?? 0) * w
      }
      const q = (y * size + x) * 3
      out[q] = Math.min(255, Math.max(0, r))
      out[q + 1] = Math.min(255, Math.max(0, g))
      out[q + 2] = Math.min(255, Math.max(0, b))
    }
  }
  return out
}

/** The model's input for one picture: 3 planes of 224 by 224, normalised. */
export function prepare(img: Rgba): Float32Array {
  if (img.width < 1 || img.height < 1 || img.data.length < img.width * img.height * 4) throw new Error('bad-pixels')
  // A strip, not a photo: its drawn size would be enormous, and no dog fits in it.
  if (Math.max(img.width, img.height) > MAX_SIDES_RATIO * Math.min(img.width, img.height)) throw new Error('bad-pixels')
  const scale = SHORT_EDGE / Math.min(img.width, img.height)
  const outW = Math.max(SIZE, Math.round(img.width * scale))
  const outH = Math.max(SIZE, Math.round(img.height * scale))
  const x0 = Math.max(0, Math.round((outW - SIZE) / 2))
  const y0 = Math.max(0, Math.round((outH - SIZE) / 2))
  const rgb = resizeWindow(img, outW, outH, x0, y0, SIZE)
  const n = SIZE * SIZE
  const planes = new Float32Array(3 * n)
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) {
      planes[c * n + i] = ((rgb[i * 3 + c] ?? 0) / 255 - (MEAN[c] ?? 0)) / (STD[c] ?? 1)
    }
  }
  return planes
}

/** Scales a vector to length one; a vector of zeros stays zeros. */
export function unitLength(v: Float32Array): Float32Array {
  let sum = 0
  for (const x of v) sum += x * x
  const norm = Math.sqrt(sum)
  if (norm === 0 || !Number.isFinite(norm)) return v
  return v.map((x) => x / norm)
}
