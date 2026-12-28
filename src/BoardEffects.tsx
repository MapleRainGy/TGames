import { memo, useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { BOMB_RADIUS, type Bomb, type Board, type ClearEffect, type Hit, type Position } from './game/game'
import { blastTime, cheer, effectDuration } from './game/feedback'
import './effects.css'

export const bombName = (kind: Bomb) => kind === 'star' ? '星形炸弹' : '普通炸弹'

export function BombIcon({ kind }: { kind: Bomb }) {
  return (
    <svg className={`bomb-icon bomb-${kind}`} viewBox="0 0 32 32" aria-hidden="true">
      {kind === 'star' ? (
        <>
          <path fill="#522451" stroke="#fff4b6" strokeWidth="1.8"
            d="m16 1 4.6 9.1 10.1 1.6-7.3 7.2 1.7 10.2-9.1-4.8-9.1 4.8 1.7-10.2-7.3-7.2 10.1-1.6Z" />
          <path fill="#ffe072" stroke="none" d="m16 7 2.2 6.6L25 15l-6.8 2.1L16 24l-2.2-6.9L7 15l6.8-1.4Z" />
        </>
      ) : (
        <>
          <path stroke="#302051" strokeWidth="3" d="m19 11 1.4-4.2Q21 4 25 5" />
          <circle cx="14" cy="19" r="10.9" fill="#2c2051" stroke="#fff" strokeWidth="1.6" />
          <path d="M8 18a6 6 0 0 1 5-5" stroke="#b6f1ff" strokeWidth="2.6" />
          <path fill="#fff29d" stroke="none" d="m26 0 1.6 4.4L32 6l-4.4 1.6L26 12l-1.6-4.4L20 6l4.4-1.6Z" />
        </>
      )}
    </svg>
  )
}

const at = ({ row, column }: Position, delay: number): CSSProperties => ({
  gridRow: row + 1,
  gridColumn: column + 1,
  '--delay': `${delay}ms`,
} as CSSProperties)

function Shard({ hit, delay }: { hit: Hit; delay: number }) {
  return (
    <i className="fx-shard" style={{ ...at(hit, delay), '--tile-color': hit.color } as CSSProperties}>
      <i /><i /><i />
    </i>
  )
}

// Only the display is delayed. Gameplay, difficulty and the saved best score
// already include this turn, even if the page closes mid-animation.
export function useClearEffects() {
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
    setEffects([])
    setPendingPoints(0)
  }, [cancel])

  const showEffect = useCallback((effect: ClearEffect) => {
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
      schedule(blastTime(index, effect.waves.length), () => setPendingPoints(current => current - points))
    })
    schedule(effectDuration(effect), () => setEffects(current => current.filter(item => item !== effect)))
  }, [])
  return { effects, pendingPoints, resetEffects, showEffect }
}

export const BoardEffects = memo(function BoardEffects({ effect, board }: {
  effect: ClearEffect
  board: Board
}) {
  const { rows, columns, lineCells, waves, combo, linePoints, clearBonus } = effect
  const { tier, label, chain, shake } = cheer(effect)
  const visible = (hit: Hit) => !hit.bomb && !board[hit.row][hit.column]
  const blastPoints = waves.reduce((sum, wave) => sum + wave.points, 0)
  return (
    <div className={`fx-board fx-tier-${tier}${shake ? ' fx-impact' : ''}${clearBonus ? ' fx-perfect' : ''}`} aria-hidden="true">
      {tier >= 2 && <i className="fx-flare" />}
      {rows.map(row => <i key={`r${row}`} className="fx-beam" style={{ gridRow: row + 1, gridColumn: '1/-1' }} />)}
      {columns.map(col => <i key={`c${col}`} className="fx-beam fx-beam-column" style={{ gridColumn: col + 1, gridRow: '1/-1' }} />)}
      {lineCells.filter(visible).map(hit => (
        <Shard key={`${hit.row}-${hit.column}`} hit={hit}
          delay={(rows.includes(hit.row) ? hit.column : hit.row) * 17} />
      ))}
      <div className="fx-points">
        {combo > 1 && <small>连击 ×{combo}</small>}
        <b>{label}</b>
        <strong>+{linePoints}</strong>
        {(chain > 0 || clearBonus > 0) && (
          <span className="fx-bonuses">
            {chain > 0 && <span className="fx-blast-points">{chain > 1 ? `连爆 ×${chain}` : '引爆'} +{blastPoints}</span>}
            {clearBonus > 0 && <span className="fx-clear-bonus">全清 +{clearBonus}</span>}
          </span>
        )}
      </div>
      {waves.map(({ centers, cells }, index) => {
        const delay = blastTime(index, waves.length)
        return (
          <div className="fx-wave" key={index}>
            {centers.map(center => (
              <i key={`${center.row}-${center.column}`}
                className={`fx-charge fx-${center.bomb}`}
                style={{ ...at(center, delay), '--diameter': 2 * BOMB_RADIUS[center.bomb] + 1 } as CSSProperties}>
                {!board[center.row][center.column] && <BombIcon kind={center.bomb} />}
                <i className="fx-ring" />
              </i>
            ))}
            {cells.filter(visible).map(hit => (
              <Shard key={`${hit.row}-${hit.column}`} hit={hit} delay={delay + 16} />
            ))}
          </div>
        )
      })}
    </div>
  )
})
