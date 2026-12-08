// 의존성 없이 PWA 아이콘(PNG)을 생성하는 스크립트: npm run icons
import { writeFileSync, mkdirSync } from 'node:fs'
import { deflateSync } from 'node:zlib'

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (buf) => {
  let c = 0xffffffff
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const chunk = (type, data) => {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}

// 0..1 정규화 좌표에서 둥근 사각형 내부 여부
const inRoundRect = (x, y, x0, y0, x1, y1, r) => {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false
  const cx = Math.min(Math.max(x, x0 + r), x1 - r)
  const cy = Math.min(Math.max(y, y0 + r), y1 - r)
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r
}
// 선분과 점 사이 거리
const distSeg = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

function pixel(x, y) {
  const BG = [17, 17, 17], FG = [246, 246, 244]
  // 달력 모양: 흰 둥근 사각형 외곽선 + 상단 바 + 체크 표시
  const outer = inRoundRect(x, y, 0.24, 0.27, 0.76, 0.76, 0.07)
  const inner = inRoundRect(x, y, 0.285, 0.315, 0.715, 0.715, 0.035)
  if (outer && !inner) return FG
  if (inRoundRect(x, y, 0.24, 0.27, 0.76, 0.40, 0.0) && outer) return FG
  // 고리
  if (inRoundRect(x, y, 0.36, 0.21, 0.40, 0.32, 0.02)) return FG
  if (inRoundRect(x, y, 0.60, 0.21, 0.64, 0.32, 0.02)) return FG
  // 체크
  const w = 0.028
  if (distSeg(x, y, 0.39, 0.56, 0.47, 0.64) < w || distSeg(x, y, 0.47, 0.64, 0.62, 0.48) < w) return FG
  return BG
}

function png(size) {
  const ss = 3 // 슈퍼샘플링(안티앨리어싱)
  const raw = Buffer.alloc((size * 3 + 1) * size)
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0
      for (let sy = 0; sy < ss; sy++)
        for (let sx = 0; sx < ss; sx++) {
          const [pr, pg, pb] = pixel((x + (sx + 0.5) / ss) / size, (y + (sy + 0.5) / ss) / size)
          r += pr; g += pg; b += pb
        }
      const o = y * (size * 3 + 1) + 1 + x * 3
      raw[o] = r / ss / ss; raw[o + 1] = g / ss / ss; raw[o + 2] = b / ss / ss
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

mkdirSync('public', { recursive: true })
writeFileSync('public/pwa-192.png', png(192))
writeFileSync('public/pwa-512.png', png(512))
writeFileSync('public/apple-touch-icon.png', png(180))
console.log('icons generated')
