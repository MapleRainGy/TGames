import type { ClearEffect, Hit, Position } from './game.ts'
import { blastTime, cheer, fractureTime } from './feedback.ts'

const sizes = { brick: .31, star: .49, frame: .28, cube: .28, ray: .97 }
const kinds = ['brick', 'star', 'frame', 'cube', 'ray', 'brick', 'star'] as const
export const FLIGHT_MS = 390

export type Fragment = Position & {
  kind: keyof typeof sizes
  color?: string
  start: number
  angle: number
  spin: number
  dx: number
  dy: number
  size: number
}

// Positions and velocities are in grid cells. Keep the simulation independent
// of frame rate, board size and the dealer's random source.
export function fragments(effect: ClearEffect) {
  const { tier } = cheer(effect)
  let state = effect.id
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
  const result: Fragment[] = []
  function burst({ row, column }: Position, start: number, count: number, range: number, color?: string) {
    const offset = random() * 2 * Math.PI
    for (let i = 0; i < count; i++) {
      const angle = offset + (i + random() * .56) * 2 * Math.PI / count
      const speed = (.95 + random() * .95) * range
      const kind = kinds[i % kinds.length]
      result.push({
        row, column, start, color, kind, angle,
        spin: kind === 'ray' ? 0 : (random() - .5) * 10,
        dx: Math.cos(angle) * speed,
        dy: Math.sin(angle) * speed - .48,
        size: sizes[kind] * (.78 + random() * .44) * (color ? 1 : 1.4),
      })
    }
  }
  const chip = (hit: Hit, time: number) =>
    burst(hit, time, Math.min(7, 4 + tier), .88 + tier * .15, hit.color)
  for (const hit of effect.lineCells) chip(hit, fractureTime(effect, hit))
  effect.waves.forEach(({ cells, centers }, index) => {
    const time = blastTime(index, effect)
    const heat = Math.min(index, 3)
    for (const hit of cells) chip(hit, time)
    for (const center of centers) {
      const star = center.bomb === 'star'
      burst(center, time, (star ? 18 : 10) + heat * 2, (star ? 2.3 : 1.6) + heat * .16)
    }
  })
  return result
}
