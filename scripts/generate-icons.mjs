// Generates simple PWA icons (pure Node, no deps). Writes:
//   public/icon-192.png, public/icon-512.png, public/apple-touch-icon.png
// Design: a "target / matching" mark — concentric amber rings on slate.

import { deflateSync, crc32 } from 'node:zlib'
import { writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public')
mkdirSync(outDir, { recursive: true })

const BG = [30, 41, 59] // slate-800
const RING = [245, 158, 11] // amber-500

function makePng(size, render) {
  const stride = size * 4 + 1
  const raw = Buffer.alloc(stride * size)
  for (let y = 0; y < size; y++) {
    const row = y * stride
    raw[row] = 0 // filter: None
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = render(x, y)
      const p = row + 1 + x * 4
      raw[p] = r
      raw[p + 1] = g
      raw[p + 2] = b
      raw[p + 3] = a
    }
  }
  const idat = deflateSync(raw)
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // color type RGBA
  const chunks = []
  chunks.push(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  chunks.push(chunk('IHDR', ihdr))
  chunks.push(chunk('IDAT', idat))
  chunks.push(chunk('IEND', Buffer.alloc(0)))
  return Buffer.concat(chunks)
}

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  out.write(type, 4, 'ascii')
  data.copy(out, 8)
  out.writeUInt32BE(crc32(data), 8 + data.length)
  return out
}

function target(size) {
  const pad = size * 0.1
  const cx = size / 2
  const cy = size / 2
  return (x, y) => {
    if (x < pad || y < pad || x > size - pad || y > size - pad) return [0, 0, 0, 0]
    const ux = (x - cx) / size
    const uy = (y - cy) / size
    const d = Math.hypot(ux, uy)
    const ringWidth = 0.035
    const hit =
      Math.abs(d - 0.36) <= ringWidth ||
      Math.abs(d - 0.24) <= ringWidth ||
      d <= 0.12
    return hit ? [...RING, 255] : [...BG, 255]
  }
}

writeFileSync(join(outDir, 'icon-192.png'), makePng(192, target(192)))
writeFileSync(join(outDir, 'icon-512.png'), makePng(512, target(512)))
writeFileSync(join(outDir, 'apple-touch-icon.png'), makePng(180, target(180)))
console.log('Icons written to public/')
