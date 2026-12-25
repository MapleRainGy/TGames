import type { ClearEffect } from './game'

// The sound and the animation use the same clock. Neither delays the next move.
export const blastTime = (wave: number) => 330 + wave * 245
export const effectDuration = (effect: ClearEffect) => effect.waves.length
  ? blastTime(effect.waves.length - 1) + 760
  : 860

export const lineLabel = (rows: number, columns: number) => {
  const count = rows + columns
  if (count === 1) return '消除'
  if (count === 2) return rows && columns ? '十字双消' : '双线消除'
  if (count === 3) return '三线齐消'
  return `${count} 线齐消`
}
