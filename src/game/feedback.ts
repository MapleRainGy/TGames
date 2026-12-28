import { BOARD_SIZE, type Position } from './board.ts'
import type { ClearEffect } from './game.ts'

export const HIGH_COMBO = 4
export const SWEEP_MS = 120
export const EFFECT_MS = 840

// Time of fracture, in ms. The wave front decelerates, so the far end
// bursts a little later. A crossing belongs to the earlier front only.
export function fractureTime({ rows, columns }: ClearEffect, { row, column }: Position) {
  const step = Math.min(rows.includes(row) ? column : Infinity, columns.includes(column) ? row : Infinity)
  return Math.round(80 + 50 * (1 - Math.sqrt(1 - step / (BOARD_SIZE - 1))))
}

// Share ignition times between the visible wave, score counter and sound.
// Leave 400 ms for debris even on unusually long chains.
export function blastTime(wave: number, effect: ClearEffect) {
  const interval = Math.min(105, 320 / Math.max(1, effect.waves.length - 1))
  return 100 + wave * interval
}

export const clearPitch = (combo: number) => 523.25 * 2 ** (Math.min(10, Math.max(0, combo - 1)) / 12)

export function lineLabel(rows: number, columns: number) {
  const count = rows + columns
  if (count === 1) return '消除一线'
  if (count === 2) return rows && columns ? '十字双消' : '双线齐消'
  if (count === 3) return '三线连爆'
  return `${'零一二三四五六七八九十'[count] ?? count}线齐消`
}

export function cheer(effect: ClearEffect) {
  const { rows, columns, clearBonus, combo, waves } = effect
  const count = rows.length + columns.length
  const chain = waves.reduce((sum, wave) => sum + wave.centers.length, 0)
  const star = waves.some(wave => wave.centers.some(center => center.bomb === 'star'))
  const tier = clearBonus ? 4 : Math.min(4, Math.max(count, combo, chain >= 2 ? 3 : 1))
  const strength = Math.max(
    count >= 2 ? count : 0, combo >= 3 ? combo - 1 : 0,
    chain >= 2 ? chain + 1 : 0,
  )
  const impact = clearBonus ? 5 : Math.min(5, star ? Math.max(3, strength + 1) : strength)
  const praise = combo > 1 ? 'Combo!' : tier >= 2 ? 'Great!' : 'Nice!'
  const title = chain >= 2 ? `连爆 ×${chain}` : count >= 2 ? lineLabel(rows.length, columns.length) : null
  const banner = clearBonus ? `完美全清 +${clearBonus}` : combo >= HIGH_COMBO ? '超神连击' : count >= 3 ? '漂亮！' : null
  return { tier, impact, praise, title, banner }
}
