// Run with Node and sharp. Only the transparent PNGs are written into the game.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const sharp = require('sharp')

const root = path.resolve(__dirname, '../../src/assets/art')
const colors = {
  // Main face, upper panel, deepest edge
  yellow: ['fccc68', 'ffe079', 'c96a25'],
  rose:   ['e93b75', 'f44a90', '97164e'],
  cyan:   ['44b6c0', '5ccbcd', '087083'],
  orange: ['ec642f', 'f97a3e', 'b13024'],
  violet: ['953ff1', 'a742f5', '5213af'],
  indigo: ['5b69ee', '6f8ef9', '3223a5'],
}
const sprites = [
  // File, canvas width, visible long edge, key
  ['icons/bomb-normal', 128, 100, 'white'],
  ['icons/bomb-star', 128, 100, 'plum'],
  ['stickers/avatar-hud', 160, 152, 'sticker'],
  ['stickers/mascot-cheer', 256, 244, 'sticker'],
  ['stickers/badge-1', 160, 152, 'sticker'],
  ['stickers/badge-2', 160, 152, 'sticker'],
  ['vfx/spark-star', 64, 60, 'light'],
  ['vfx/pixel-cube', 64, 54, 'ice'],
  ['vfx/pixel-frame', 64, 58, 'light'],
]

const clamp = x => Math.max(0, Math.min(1, x))
const byte = x => Math.round(Math.max(0, Math.min(255, x)))
const rgb = hex => [...Buffer.from(hex, 'hex')]
const mix = (a, b, t) => a.map((c, i) => byte(c + (b[i] - c) * clamp(t)))

function bounds(data, width) {
  let left = width, top = data.length, right = -1, bottom = -1
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue
    const x = (i / 4) % width, y = Math.floor(i / 4 / width)
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  assert(right >= left, 'Empty sprite')
  return { left, top, width: right - left + 1, height: bottom - top + 1 }
}

// Use the known rim color for mixed edge pixels. This removes the backing
// color before resampling, even at the fine tips and in the frame's hole.
function key(data, type) {
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2]
    let a = 1
    if (type === 'tile') {
      // White highlights have r == g. Only the magenta backing lacks green.
      a = clamp((g - 22) / 112)
      if (a < 1) data.set(b > 208 ? [80, 215, 220] : [3, 137, 145], i)
    } else if (type === 'light') {
      a = clamp((g - 6) / 246)
      data.fill(255, i, i + 3)
    } else if (type === 'ice') {
      a = clamp((Math.max(r, g, b) - 16) / 222)
      if (a > 0 && a < 1) {
        for (let c = i; c < i + 3; c++) data[c] = byte(data[c] / a)
      }
    } else if (type === 'plum') {
      if (r < 124 && b < 115) {
        a = clamp((230 - g) / 222)
        if (a < 1) data.set([93, 3, 57], i)
      }
      // Warm the lemon core while preserving the white reflections.
      if (r > 240 && g > 170) {
        const t = clamp((g - 170) / 81) * clamp((195 - b) / 80)
        data.set(mix([r, g, b], [r + 1, g - 28, b + 2], t), i)
      }
    } else {
      const green = g - Math.max(r, b)
      a = clamp((215 - green) / 207)
      if (green > 5) data.fill(255, i, i + 3)
      if (type === 'white' && b > r && b > g) {
        const t = clamp((147 - b) / 55)
        data.set(mix([r, g, b], [r + 2, g + 18, b], t), i)
      }
    }
    data[i + 3] = byte(a * 255)
    if (!data[i + 3]) data.fill(0, i, i + 3)
  }
}

// The stickers have a continuous dark ink contour. Extend the white cutline
// from that contour to the same relative width across all four drawings.
function cutline(data, width) {
  const box = bounds(data, width)
  const radius = Math.round(Math.max(box.width, box.height) * 0.028)
  const offsets = []
  for (let y = -radius; y <= radius; y++) {
    for (let x = -radius; x <= radius; x++) {
      if (x*x + y*y <= radius*radius) offsets.push(4 * (y * width + x))
    }
  }
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3] || data[i + 1] > 90 || data[i] > 140) continue
    if ([4, -4, 4 * width, -4 * width].every(d => data[i + d + 1] < 115)) continue
    for (const d of offsets) {
      const j = i + d
      if (data[j + 3] < 255) data.fill(255, j, j + 4)
    }
  }
}

async function isolate(file, size, extent, type) {
  const source = path.join(__dirname, 'source', path.basename(file) + '.png')
  const image = sharp(source).ensureAlpha()
  // Extra space prevents clipping the new white stroke on the wide gamepad.
  if (type === 'sticker') {
    image.extend({ top: 32, bottom: 32, left: 32, right: 32, background: '#00ff00' })
  }
  const { data, info } = await image.raw().toBuffer({ resolveWithObject: true })
  key(data, type)
  if (type === 'sticker') cutline(data, info.width)
  const box = bounds(data, info.width)
  const scale = extent / Math.max(box.width, box.height)
  const square = ['tile', 'ice', 'light'].includes(type)
  const frame = file === 'vfx/pixel-frame'
  const side = frame ? extent - 4 : extent
  const w = square ? side : 2 * Math.round(box.width * scale / 2)
  const h = square ? side : 2 * Math.round(box.height * scale / 2)
  const pixels = await sharp(data, { raw: info }).extract(box)
    .resize(w, h, { fit: 'fill', kernel: 'cubic' }).raw().toBuffer()
  const result = Buffer.alloc(size * size * 4)
  for (let y = 0; y < h; y++) {
    const start = ((y + (size - h) / 2) * size + (size - w) / 2) * 4
    pixels.copy(result, start, y * w * 4, (y + 1) * w * 4)
  }
  // Restore the narrow glow lost when shrinking the hard-edged square.
  if (frame) {
    const glow = await sharp(result, { raw: { width: size, height: size, channels: 4 } })
      .extractChannel(3).blur(1.9).raw().toBuffer()
    for (let i = 3; i < result.length; i += 4) {
      const a = result[i]
      result[i] = byte(a + (1 - a / 255) * glow[(i - 3) / 4] * 0.48)
    }
  }
  for (let i = 0; i < result.length; i += 4) {
    const a = result[i + 3]
    if (a <= (file === 'vfx/spark-star' ? 1 : 6)) result.fill(0, i, i + 4)
    else if (type === 'light') result.fill(255, i, i + 3)
    else if (a >= 249) result[i + 3] = 255
    else if (type === 'sticker' || type === 'white') result.fill(255, i, i + 3)
  }
  return result
}

function tint(master, palette) {
  const [base, highlight, edge] = palette.map(rgb)
  const result = Buffer.from(master)
  // Shared measured luminance stops. Flat ranges suppress generation noise
  // on the face and upper panel without flattening the engraving or the lip.
  for (let i = 0; i < master.length; i += 4) {
    if (!master[i + 3]) continue
    const l = 0.18 * master[i] + 0.72 * master[i + 1] + 0.10 * master[i + 2]
    let color = l < 167 ? mix(edge, base, (l - 111) / 56)
      : l <= 170 ? base
      : l < 192 ? mix(base, highlight, (l - 170) / 22)
      : l <= 195 ? highlight
      : mix(highlight, [255, 255, 255], (l - 195) / 59)
    // Lift the master's shallow relief slightly so it survives board scaling.
    const x = i / 4 % 128, y = Math.floor(i / 512)
    if (x > 48 && x < 79 && y > 36 && y < 90) {
      color = mix(color, [255, 255, 255], 0.07 * clamp((l - 171) / 3))
    }
    result.set(color, i)
  }
  return result
}

async function build() {
  const master = await isolate('tile-master', 128, 122, 'tile')
  for (const [name, palette] of Object.entries(colors)) {
    await save('tiles/tile-' + name, 128, tint(master, palette))
  }
  for (const spec of sprites) await save(spec[0], spec[1], await isolate(...spec))
}

async function save(file, size, data) {
  const target = path.join(root, file + '.png')
  fs.mkdirSync(path.dirname(target), { recursive: true })
  await sharp(data, { raw: { width: size, height: size, channels: 4 } })
    .png({ compressionLevel: 9 }).toFile(target)
}

async function verify() {
  const tiles = Object.keys(colors).map(name => ['tiles/tile-' + name, 128, 122])
  const specs = [...tiles, ...sprites]
  const files = fs.readdirSync(root, { recursive: true }).filter(f => /\.png$/i.test(f))
  assert.deepEqual(files.sort(), specs.map(([f]) => path.normalize(f + '.png')).sort())
  let alpha
  for (const [file, size, extent] of specs) {
    const img = sharp(path.join(root, file + '.png'))
    const { format, width, height, channels, hasAlpha } = await img.metadata()
    assert.deepEqual([format, width, height, channels, hasAlpha], ['png', size, size, 4, true], file)
    const data = await img.raw().toBuffer()
    const box = bounds(data, size)
    console.log(file, size + 'x' + size, 'RGBA', box)
    for (const p of [0, size - 1, size * (size - 1), size * size - 1]) {
      assert.equal(data[p * 4 + 3], 0, file)
    }
    assert.equal(Math.max(box.width, box.height), extent, file)
    assert.equal(box.left * 2 + box.width, size, file)
    assert.equal(box.top * 2 + box.height, size, file)
    if (file.startsWith('tiles/')) {
      assert.deepEqual(box, { left: 3, top: 3, width: 122, height: 122 })
      const mask = data.filter((_, i) => i % 4 === 3)
      alpha ??= mask
      assert.deepEqual(mask, alpha, file)
      const pixel = (x, y) => data.toString('hex', (y * size + x) * 4, (y * size + x) * 4 + 3)
      const [base, highlight] = colors[file.slice('tiles/tile-'.length)]
      assert.equal(pixel(40, 50), base, file)
      assert.equal(pixel(64, 16), highlight, file)
    }
    if (file === 'vfx/pixel-frame') assert.equal(data[(size * 32 + 32) * 4 + 3], 0)
  }
}

async function main() {
  if (!process.argv.includes('--check')) await build()
  await verify()
}
main().catch(error => { console.error(error); process.exitCode = 1 })
