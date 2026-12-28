import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { BOARD_SIZE, type Board, type ClearEffect, type Hit, type Position } from './game/game'
import { blastTime, cheer, EFFECT_MS, SWEEP_MS, fractureTime } from './game/feedback'
import { BombIcon, tileStyle } from './art'
import { Debris } from './Debris'
import mascot from './assets/art/stickers/mascot-cheer.png'
import './effects.css'

const at = ({ row, column }: Position, delay: number): CSSProperties => ({
  gridRow: row + 1,
  gridColumn: column + 1,
  '--delay': `${delay}ms`,
} as CSSProperties)

const cellIndex = ({ row, column }: Position) => row * BOARD_SIZE + column

const Shard = memo(function Shard({ hit, delay }: { hit: Hit; delay: number }) {
  return (
    <i className="fx-shard" style={{ ...tileStyle(hit.color), ...at(hit, delay) }}>
      <i className="fx-fracture"><i className="tile-face" data-tile-piece={hit.pieceId} /></i>
    </i>
  )
})

export type Placement = { pieceId: string; impact: number }

// This hook is driven exclusively by successful placements. Removing a clear
// layer, ticking the score or moving the pointer must never replay either hit.
export function useBoardMotion(placement: Placement | null) {
  const paint = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const layer = paint.current
    if (!layer || !placement || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const animations: Animation[] = []
    for (const tile of layer.querySelectorAll<HTMLElement>('[data-tile-piece]')) {
      if (tile.dataset.tilePiece !== placement.pieceId) continue
      animations.push(tile.animate([
        { transform: 'scale(1.03, .96)' },
        { transform: 'scale(1.07, .84)', boxShadow: 'inset 0 7px 12px #fff9, inset 0 0 4px white', offset: .22 },
        { transform: 'scale(.97, 1.07)', boxShadow: 'inset 0 2px 6px #fff6', offset: .54 },
        { transform: 'scale(1)', boxShadow: 'none' },
      ], { id: 'land', duration: 150, easing: 'ease-out' }))
    }
    // The decorative rim is a sibling of the measured grid. Even at maximum
    // displacement the drop outline and the surviving tiles never move.
    const rim = layer.closest('.board-frame')?.querySelector('.board-rim')
    const { impact } = placement
    if (rim && impact) {
      animations.push(rim.animate([
        { transform: 'translateY(0)', easing: 'ease-out' },
        { transform: `translateY(${impact}px)`, offset: .16, easing: 'ease-in-out' },
        { transform: `translateY(${-impact * .46}px)`, offset: .44, easing: 'ease-out' },
        { transform: 'translateY(0)' },
      ], { id: 'impact', duration: 190 }))
    }
    return () => animations.forEach(animation => animation.cancel())
  }, [placement])
  return paint
}

// Only the display is delayed. Gameplay, difficulty and the saved best score
// already include this turn, even if the page closes mid-animation.
export function useBoardEffects() {
  const [placement, setPlacement] = useState<Placement | null>(null)
  const [effects, setEffects] = useState<ClearEffect[]>([])
  const [pendingPoints, setPendingPoints] = useState(0)
  const timers = useRef(new Set<number>())

  const cancel = useCallback(() => {
    timers.current.forEach(id => window.clearTimeout(id))
    timers.current.clear()
  }, [])
  useEffect(() => cancel, [cancel])

  const resetEffects = useCallback(() => {
    cancel()
    setPlacement(null)
    setEffects([])
    setPendingPoints(0)
  }, [cancel])

  const showPlacement = useCallback((pieceId: string, effect: ClearEffect | null) => {
    setPlacement({ pieceId, impact: effect ? cheer(effect).impact : 0 })
    if (!effect) return
    const schedule = (delay: number, action: () => void) => {
      const id = window.setTimeout(() => {
        timers.current.delete(id)
        action()
      }, delay)
      timers.current.add(id)
    }
    setEffects(current => [...current, effect])
    const bonus = effect.waves.reduce((sum, wave) => sum + wave.points, 0)
    if (bonus) setPendingPoints(current => current + bonus)
    effect.waves.forEach(({ points }, index) => {
      schedule(blastTime(index, effect), () => setPendingPoints(current => current - points))
    })
    schedule(EFFECT_MS, () => setEffects(current => current.filter(item => item !== effect)))
  }, [])
  return { placement, effects, pendingPoints, resetEffects, showPlacement }
}

function Beam({ index, vertical = false }: { index: number; vertical?: boolean }) {
  const style = vertical ? { gridColumn: index + 1, gridRow: '1/-1' } : { gridRow: index + 1, gridColumn: '1/-1' }
  return (
    <i className={vertical ? 'fx-beam fx-beam-column' : 'fx-beam'} style={style} />
  )
}

// A cell can be placed and cleared again before the old sweep finishes.
// Only its newest effect may own a temporary face or bomb.
export const BoardEffects = memo(function BoardEffects({ effects, board }: {
  effects: ClearEffect[]
  board: Board
}) {
  const newest = new Map<number, number>()
  for (const effect of effects) {
    for (const cell of effect.lineCells) newest.set(cellIndex(cell), effect.id)
    for (const wave of effect.waves) {
      for (const cell of wave.cells) newest.set(cellIndex(cell), effect.id)
    }
  }
  return (
    <div className="fx-stage">
      <Debris effects={effects} />
      {effects.map(effect => (
        <ClearLayer key={effect.id} effect={effect}
          visible={hit => !board[hit.row][hit.column] && newest.get(cellIndex(hit)) === effect.id} />
      ))}
    </div>
  )
})

function ClearLayer({ effect, visible }: { effect: ClearEffect; visible: (hit: Position) => boolean }) {
  const { rows, columns, lineCells, waves, combo, linePoints, clearBonus } = effect
  const { tier, banner, title } = cheer(effect)
  const points = linePoints + waves.reduce((sum, wave) => sum + wave.points, 0)
  const style = {
    '--sweep': `${SWEEP_MS}ms`,
    '--power': tier,
    '--combo': Math.min(10, combo),
  } as CSSProperties
  const lone = !title && combo < 2 && !banner
  const column = columns[0]
  const scorePosition: CSSProperties = !lone ? { gridArea: '1 / 1 / -1 / -1' }
    : rows.length ? { gridRow: rows[0] + 1, gridColumn: '1/-1' }
    : { gridColumn: column + 1, gridRow: '1/-1',
        justifySelf: column === 0 ? 'start' : column === BOARD_SIZE - 1 ? 'end' : 'center' }

  return (
    <div className={`fx-board fx-tier-${tier}`} aria-hidden="true" style={style}>
      {(rows.length + columns.length >= 2 || clearBonus > 0) && <i className="fx-halo" />}
      {rows.map(row => <Beam key={`r${row}`} index={row} />)}
      {columns.map(col => <Beam key={`c${col}`} index={col} vertical />)}
      {lineCells.filter(visible).map(hit => (
        <Shard key={cellIndex(hit)} hit={hit} delay={fractureTime(effect, hit)} />
      ))}
      <div className="fx-callout" style={scorePosition}>
        {combo >= 2 && <b className="fx-combo">COMBO ×{combo}</b>}
        {title && <b className="fx-title">{title}</b>}
        <strong className="fx-points">+{points}</strong>
      </div>
      {banner && (
        <div className={rows.some(row => row < 2) ? 'fx-banner fx-banner-low' : 'fx-banner'}>
          <img src={mascot} alt="" />
          {banner}
        </div>
      )}
      {waves.map(({ centers, cells }, index) => {
        const delay = blastTime(index, effect)
        return (
          <div className="fx-wave" key={index}>
            {centers.map(center => (
              <i key={cellIndex(center)} className={`fx-charge fx-${center.bomb}`}
                style={at(center, delay)}>
                {visible(center) && <BombIcon kind={center.bomb} />}
              </i>
            ))}
            {cells.filter(visible).map(hit => (
              <Shard key={cellIndex(hit)} hit={hit} delay={delay} />
            ))}
          </div>
        )
      })}
    </div>
  )
}
