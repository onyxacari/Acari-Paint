/** A part of a picture, which may reach past its edges, and whether it's only a few thin lines. */
export interface Frame { x: number; y: number; w: number; h: number; paper: [number, number, number]; faint: boolean }

/**
 * Where to point the camera for a thumbnail: the same shape as the picture, with whatever's drawn in the middle.
 * Nothing for a picture that goes right to its edges, such as a photo.
 */
export function framing(px: Uint8ClampedArray, w: number, h: number): Frame | null {
  const at = (x: number, y: number) => (y * w + x) * 4, over = (i: number, c: number) => 255 + (px[i + c] - 255) * px[i + 3] / 255
  const corners = [at(0, 0), at(w - 1, 0), at(0, h - 1), at(w - 1, h - 1)], paper = [0, 1, 2].map(c => Math.round(over(corners[0], c))) as Frame['paper']
  const drawn = (i: number) => Math.abs(over(i, 0) - paper[0]) + Math.abs(over(i, 1) - paper[1]) + Math.abs(over(i, 2) - paper[2]) > 36
  if (corners.some(drawn)) return null
  let l = w, t = h, r = -1, b = -1, n = 0
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (drawn(at(x, y))) { n++; if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y }
  if (r < 0) return null
  // A margin all round, and never so close that a dot looks like a disc.
  const k = Math.max(0.55, Math.min(1.12, Math.max((r - l + 1) / w, (b - t + 1) / h) * 1.16))
  return { x: (l + r + 1) / 2 - w * k / 2, y: (t + b + 1) / 2 - h * k / 2, w: w * k, h: h * k, paper, faint: n < w * h * 0.06 && Math.min(...paper) > 200 }
}
