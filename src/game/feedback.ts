import type { ClearEffect } from './game.ts'

// Compress long chains into the same short window. The last wave still has
// time to scatter, and scheduled audio never trails the next round.
export const blastTime = (wave: number, total: number) =>
  145 + Math.round(wave * Math.min(110, 195 / Math.max(1, total - 1)))

export const effectDuration = (effect: ClearEffect) => effect.waves.length || effect.clearBonus ? 830 : 710
export const clearPitch = (combo: number) => 545 * (1 + .085 * Math.min(10, Math.max(0, combo - 1)))

export function lineLabel(rows: number, columns: number) {
  const count = rows + columns
  if (count === 1) return '消除一线'
  if (count === 2) return rows && columns ? '十字双消' : '双线齐消'
  if (count === 3) return '三线连爆'
  return `${count} 线齐消`
}

export function cheer(effect: ClearEffect) {
  const { rows, columns, clearBonus, combo, waves } = effect
  const count = rows.length + columns.length
  const chain = waves.reduce((sum, wave) => sum + wave.centers.length, 0)
  const tier = clearBonus || combo >= 8 ? 4 : Math.min(4, Math.max(count, chain >= 2 || combo >= 5 ? 3 : 1))
  const label = clearBonus ? '完美全清' : combo >= 8 ? '超神连击'
    : count > 1 ? lineLabel(rows.length, columns.length)
      : combo >= 5 ? '势不可挡' : combo >= 3 ? '连击不断' : '漂亮'
  return { tier, label, chain, shake: count > 1 || chain > 1 || !!clearBonus }
}
