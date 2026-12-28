import { BOARD_SIZE, BOMB_RADIUS, type ClearEffect } from './game/game'
import { blastTime, SWEEP_MS } from './game/feedback'

type Context = CanvasRenderingContext2D

// Small software-rasterized stamps keep gradients, masking and blur out of
// the first animated frame. The live board only composites scaled images.
function stamp(width: number, height: number, draw: (c: Context) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const c = canvas.getContext('2d', { willReadFrequently: true })!
  draw(c)
  return canvas
}

function fill(c: Context, gradient: CanvasGradient, stops: [number, string][]) {
  for (const [offset, color] of stops) gradient.addColorStop(offset, color)
  c.fillStyle = gradient
  c.fillRect(0, 0, c.canvas.width, c.canvas.height)
}

function blast(color: string, weight: number) {
  const core = stamp(128, 128, c => {
    fill(c, c.createRadialGradient(64, 64, 0, 64, 64, 64), [
      [.28, 'white'], [.48, '#fffaac'], [.65, color], [1, color + '00'],
    ])
  })
  const ring = stamp(192, 192, c => {
    c.strokeStyle = 'white'
    c.lineWidth = weight
    c.shadowColor = color
    c.shadowBlur = 13
    c.beginPath()
    c.arc(96, 96, 72 - weight / 2, 0, 2 * Math.PI)
    c.stroke()
    c.stroke()
  })
  return { core, ring }
}

function makeGlows() {
  const beam = stamp(256, 64, c => {
    fill(c, c.createLinearGradient(0, 0, 256, 0), [
      [0, '#b499ff00'], [.28, '#b499ff85'], [.59, '#e3d7ffed'], [.8, 'white'],
      [.86, 'white'], [.92, '#c6faffbb'], [1, '#c6faff00'],
    ])
    c.globalCompositeOperation = 'destination-in'
    fill(c, c.createLinearGradient(0, 0, 0, 64), [
      [0, 'transparent'], [.17, '#000a'], [.4, 'black'], [.6, 'black'], [.83, '#000a'], [1, 'transparent'],
    ])
  })
  const flash = ['#c3a8ff', '#90f5ff', '#fb97ff', '#ffd976'].map(color => stamp(2, 96, c => {
    fill(c, c.createLinearGradient(0, 0, 0, 96), [
      [0, color + '00'], [.15, color], [.36, 'white'], [.64, 'white'], [.85, color], [1, color + '00'],
    ])
  }))
  const normal = ['#ffe187', '#ffc66f', '#ffaa56', '#ff8f3e'].map((color, i) => blast(color, 9 + i * 1.4))
  const star = ['#ffbd42', '#ffab3b', '#ff9934', '#ff862c'].map((color, i) => blast(color, 13 + i * 1.4))
  return { beam, flash, normal, star }
}

let glows: ReturnType<typeof makeGlows> | undefined
export function prepareGlows() {
  return glows ??= makeGlows()
}

const ease = (t: number) => 1 - (1 - Math.min(1, t)) ** 3

// One canvas unit per cell. The first cell centre is (1, 1) including bleed.
export function paintImpact(ctx: Context, effect: ClearEffect, tier: number, elapsed: number, pitch: number) {
  const art = prepareGlows()
  if (elapsed < SWEEP_MS) {
    const strip = art.flash[tier - 1]
    function sweep(index: number, vertical: boolean) {
      const origin = (index + 1) * pitch
      if (vertical) ctx.setTransform(0, pitch, pitch, 0, origin, pitch / 2)
      else ctx.setTransform(pitch, 0, 0, pitch, pitch / 2, origin)
      ctx.save()
      ctx.beginPath()
      ctx.rect(0, -.58, BOARD_SIZE, 1.16)
      ctx.clip()
      ctx.globalAlpha = Math.min(1, (SWEEP_MS - elapsed) / 16)
      ctx.drawImage(art.beam, (ease(elapsed / SWEEP_MS) - .42) * BOARD_SIZE, -.58, BOARD_SIZE / 2, 1.16)
      if (elapsed < 70) {
        ctx.globalAlpha = elapsed < 15 ? .72 + .22 * elapsed / 15 : .94 * (1 - ease((elapsed - 15) / 55))
        ctx.drawImage(strip, 0, -.58, BOARD_SIZE, 1.16)
      }
      ctx.restore()
    }
    for (const row of effect.rows) sweep(row, false)
    for (const column of effect.columns) sweep(column, true)
  }
  for (const [wave, { centers }] of effect.waves.entries()) {
    const time = elapsed - blastTime(wave, effect)
    if (time < -90 || time >= 355) continue
    const heat = Math.min(3, wave)
    for (const { row, column, bomb } of centers) {
      const { core, ring } = art[bomb][heat]
      const diameter = BOMB_RADIUS[bomb] * 2 + 1
      ctx.setTransform(pitch, 0, 0, pitch, (column + 1) * pitch, (row + 1) * pitch)
      if (time < 0) {
        ctx.globalAlpha = ((time + 90) / 90) ** 2
        ctx.drawImage(core, -.72, -.72, 1.44, 1.44)
        continue
      }
      if (time < 185) {
        const peak = diameter * .68 + heat * .14
        const size = time < 33 ? .65 + (peak - .65) * ease(time / 33) : peak + (diameter - peak) * ease((time - 33) / 152)
        ctx.globalAlpha = time < 33 ? ease(time / 33) : 1 - ease((time - 33) / 152)
        ctx.drawImage(core, -size / 2, -size / 2, size, size)
      }
      const size = (.45 + (diameter - .45) * ease(time / 355)) * 192 / 144
      ctx.globalAlpha = time < 32 ? ease(time / 32) : 1 - ease((time - 32) / 323)
      ctx.drawImage(ring, -size / 2, -size / 2, size, size)
    }
  }
}
