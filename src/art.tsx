import type { CSSProperties } from 'react'
import type { Bomb } from './game/board'
import yellow from './assets/art/tiles/tile-yellow.png'
import rose from './assets/art/tiles/tile-rose.png'
import cyan from './assets/art/tiles/tile-cyan.png'
import orange from './assets/art/tiles/tile-orange.png'
import violet from './assets/art/tiles/tile-violet.png'
import indigo from './assets/art/tiles/tile-indigo.png'
import normal from './assets/art/icons/bomb-normal.png'
import star from './assets/art/icons/bomb-star.png'

export const faces: Record<string, string> = {
  '#fccc68': yellow, '#e93b75': rose, '#44b6c0': cyan,
  '#ec642f': orange, '#953ff1': violet, '#5b69ee': indigo,
}

export const tileStyle = (color: string) => ({
  '--tile-color': color,
  '--tile-image': `url("${faces[color]}")`,
} as CSSProperties)

export const bombName = (kind: Bomb) => kind === 'star' ? '星形炸弹' : '普通炸弹'

export function BombIcon({ kind }: { kind: Bomb }) {
  return <img className={`bomb-icon bomb-${kind}`} src={kind === 'star' ? star : normal} alt="" draggable={false} />
}
