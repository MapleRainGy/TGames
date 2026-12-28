import { createRef, memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, PointerEvent as ReactPointerEvent, RefObject } from 'react'
import { flushSync } from 'react-dom'
import { clickPosition, dragLayout, measureBoard, projectDrag, type BoardMetrics, type DragLayout } from './drag'
import {
  BOARD_SIZE,
  BOMB_INTERVAL,
  PIECES,
  PIECES_PER_ROUND,
  CLEAR_BONUS,
  POINTS_PER_CELL,
  COMBO_WINDOW,
  comboMultiplier,
  type Board,
  type ClearEffect,
  type Game,
  type Piece,
  type Position,
  canPlacePiece,
  createGame,
  getDifficulty,
  getPieceCellsAt,
  playMove,
  resolvePlacement,
} from './game/game'
import { BoardEffects, useBoardEffects, useBoardMotion, type Placement } from './BoardEffects'
import { BombIcon, bombName, tileStyle } from './art'
import logo from './assets/art/ui/logo-mark.svg'
import rotate from './assets/art/ui/icon-rotate.svg'
import restart from './assets/art/ui/icon-restart.svg'
import soundOn from './assets/art/ui/icon-sound-on.svg'
import soundOff from './assets/art/ui/icon-sound-off.svg'
import trophy from './assets/art/ui/icon-trophy.svg'
import check from './assets/art/ui/icon-check.svg'
import avatar from './assets/art/stickers/avatar-hud.png'
import controller from './assets/art/stickers/badge-1.png'
import crown from './assets/art/stickers/badge-2.png'
import { cheer, HIGH_COMBO, lineLabel } from './game/feedback'
import { GameSound } from './game/sound'
import { loadGameData, saveGameData, type LocalGameData } from './storage/localSave'

type Screen = 'start' | 'playing' | 'game-over'

type Preview = { piece: Piece; position: Position }
type BoardHandle = {
  measure: () => BoardMetrics | null
  setPreview: (preview: Preview | null) => void
}

type DragLayer = {
  pieceId: string
  metrics: BoardMetrics
  element: RefObject<HTMLDivElement | null>
}

type DragState = {
  piece: Piece
  layer: DragLayer
  layout: DragLayout
  target: (Position & { valid: boolean }) | null
  frame: number | null
  pointerId: number
  mouse: boolean
  touch: boolean
  rightHeld: boolean
  startX: number
  startY: number
  lastX: number
  lastY: number
  moved: boolean
  captureTarget: HTMLButtonElement
}

const DRAG_THRESHOLD = 3

const demoShape = PIECES.find(piece => piece.id === 't-4')!
const DEMO_PIECE: Piece = {
  ...demoShape,
  color: '#fccc68',
  slot: 0,
  cells: demoShape.cells.map((cell, i) => i === 0 ? { ...cell, bomb: 'star' } : cell),
  instanceId: 'hero-demo-piece',
  rotation: 1,
}
const DEMO_ROWS = [
  '........',
  '..YY....',
  '..YY..I.',
  'TTT.R.I.',
  '..T.RRII',
  'RR..R.OO',
  '.RR.V.OO',
  'YYYYVVV.',
]
const DEMO_COLORS: Record<string, string> = {
  Y: '#fccc68', R: '#e93b75', T: '#44b6c0', O: '#ec642f', V: '#953ff1', I: '#5b69ee',
}
const DEMO_BOARD = DEMO_ROWS.flatMap((row) => Array.from(row, (cell) => DEMO_COLORS[cell] ?? null))

const formatScore = (score: number) => score.toLocaleString('zh-CN')

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

function cancelDragFrame(drag: DragState) {
  if (drag.frame !== null) cancelAnimationFrame(drag.frame)
  drag.frame = null
}

function returnToSlot(drag: DragState, x: number, y: number) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const shape = drag.captureTarget.querySelector<HTMLElement>('.piece-shape')
  if (!shape) return
  // Read the slot once on release. Rotation can change its thumbnail scale.
  const box = shape.getBoundingClientRect()
  if (!box.width || !box.height) return
  const scaleX = drag.layout.width / box.width
  const scaleY = drag.layout.height / box.height
  shape.animate([
    { transform: `translate3d(${x - box.left}px, ${y - box.top}px, 0) scale(${scaleX}, ${scaleY})` },
    { transform: 'translate3d(0,0,0) scale(1)' },
  ], { duration: 205, easing: 'cubic-bezier(.2,.76,.32,1)' })
}

function ArrowUpRightIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 17 17 7M8 7h9v9" />
    </svg>
  )
}

const GAME_NAME = 'Crush Block'

function Brand({ detail }: { detail?: string }) {
  return (
    <div className="brand">
      <img className="brand-mark" src={logo} alt="" draggable={false} />
      <span className="brand-copy">
        <strong lang="en">{GAME_NAME}</strong>
        {detail && <small>{detail}</small>}
      </span>
    </div>
  )
}

function PieceShape({ piece, className = '' }: { piece: Piece; className?: string }) {
  const cells = getPieceCellsAt(piece, { row: 0, column: 0 })
  const rows = Math.max(...cells.map((cell) => cell.row)) + 1
  const columns = Math.max(...cells.map((cell) => cell.column)) + 1
  const filledCells = new Map(cells.map(cell => [cell.row * columns + cell.column, cell]))

  return (
    <span
      className={`piece-shape ${className}`}
      style={{
        ...tileStyle(piece.color),
        gridTemplateColumns: `repeat(${columns}, var(--piece-cell-width))`,
        gridTemplateRows: `repeat(${rows}, var(--piece-cell-height))`,
      }}
      data-rows={rows}
      data-columns={columns}
    >
      {Array.from({ length: rows * columns }, (_, index) => {
        const filled = filledCells.get(index)
        return (
          <span
            key={index}
            className={`piece-shape-cell ${filled ? 'piece-shape-cell-filled' : ''}`}
          >
            {filled && <span className="tile-face">{filled.bomb && <BombIcon kind={filled.bomb} />}</span>}
          </span>
        )
      })}
    </span>
  )
}

export const GameBoard = memo(function GameBoard({
  board,
  boardRef,
  placement,
  effects,
  onCellClick,
}: {
  board: Board
  boardRef: RefObject<BoardHandle | null>
  placement: Placement | null
  effects: ClearEffect[]
  onCellClick: (position: Position) => void
}) {
  const gridRef = useRef<HTMLDivElement>(null)
  const paintRef = useBoardMotion(placement)
  const [target, setPreview] = useState<Preview | null>(null)
  useImperativeHandle(boardRef, () => ({
    measure: () => measureBoard(gridRef.current),
    setPreview,
  }), [])
  const preview = useMemo(() => {
    if (!target) return null
    const { piece, position } = target
    const cells = new Set(getPieceCellsAt(piece, position).map(c => c.row * BOARD_SIZE + c.column))
    return { ...resolvePlacement(board, piece, position), cells }
  }, [board, target])
  const bombCount = preview?.waves.reduce((sum, wave) => sum + wave.centers.length, 0) ?? 0
  const lastEffect = effects.at(-1)

  return (
    <div className="board-frame">
      <div className="board-rim" aria-hidden="true" />
      <div
        ref={gridRef}
        className="board-grid"
        role="grid"
        aria-label="游戏棋盘"
        style={target ? { '--preview-color': target.piece.color } as CSSProperties : undefined}
      >
        {board.flatMap((row, rowIndex) => row.map((cell, columnIndex) => {
          const key = `${rowIndex}:${columnIndex}`
          const isPreview = preview?.cells.has(rowIndex * BOARD_SIZE + columnIndex)
          const willClear = preview?.rows.includes(rowIndex) || preview?.columns.includes(columnIndex)
          const inBlast = preview?.blastArea.has(rowIndex * BOARD_SIZE + columnIndex)
          return (
            <button
              className={[
                'board-cell',
                cell ? 'board-cell-filled' : '',
                isPreview ? 'board-cell-preview-valid' : '',
                willClear ? 'board-cell-line-preview' : '',
                inBlast ? 'board-cell-blast-preview' : '',
              ].filter(Boolean).join(' ')}
              key={key}
              type="button"
              role="gridcell"
              data-cell-index={rowIndex * BOARD_SIZE + columnIndex}
              aria-label={`${rowIndex + 1}行${columnIndex + 1}列，${cell?.bomb ? bombName(cell.bomb) : cell ? '已有方块' : '空位'}`}
              onClick={() => onCellClick({ row: rowIndex, column: columnIndex })}
            >
              {isPreview && <span className="drop-outline" aria-hidden="true" />}
            </button>
          )
        }))}
        <div ref={paintRef} className="board-paint" aria-hidden="true">
          {board.flatMap((row, r) => row.map((cell, c) => {
            if (!cell) return null
            const index = r * BOARD_SIZE + c
            const lit = preview?.rows.includes(r) || preview?.columns.includes(c)
            const armed = cell.bomb && preview?.blastArea.has(index)
            return (
              <span
                key={index}
                className={`tile-face${lit ? ' tile-lit' : ''}${armed ? ' board-cell-armed' : ''}`}
                data-tile-index={index}
                data-tile-piece={cell.pieceId}
                style={{ ...tileStyle(cell.color), gridRow: r + 1, gridColumn: c + 1 }}
              >
                {cell.bomb && <BombIcon kind={cell.bomb} />}
              </span>
            )
          }))}
          <BoardEffects board={board} effects={effects} />
        </div>
      </div>
      {preview && preview.lineCells.length > 0 && (
        <div className={`outcome-preview ${bombCount ? 'outcome-explosive' : ''}`}>
          {lineLabel(preview.rows.length, preview.columns.length)}
          {bombCount > 0 && ` · 引爆 ${bombCount} 颗`}
        </div>
      )}
      <span className="sr-only" role="status">
        {lastEffect && `${lineLabel(lastEffect.rows.length, lastEffect.columns.length)}，获得${lastEffect.linePoints + lastEffect.clearBonus}分${lastEffect.waves.map(wave => `，引爆${wave.centers.length}颗，加${wave.points}分`).join('')}`}
      </span>
    </div>
  )
})

function PieceCard({
  piece,
  index,
  selected,
  dragging,
  onPointerDown,
  onLostPointerCapture,
  onClick,
}: {
  piece: Piece
  index: number
  selected: boolean
  dragging: boolean
  onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => void
  onLostPointerCapture: (event: ReactPointerEvent<HTMLButtonElement>) => void
  onClick: () => void
}) {
  const bomb = piece.cells.find(cell => cell.bomb)?.bomb
  return (
    <button
      className={`piece-card ${selected ? 'piece-card-selected' : ''} ${dragging ? 'piece-card-dragging' : ''}`}
      type="button"
      data-piece-id={piece.instanceId}
      aria-label={`选择${piece.label}${piece.label.endsWith('方块') ? '' : '方块'}${bomb ? '，带' + bombName(bomb) : ''}`}
      aria-pressed={selected}
      draggable={false}
      onPointerDown={onPointerDown}
      onLostPointerCapture={onLostPointerCapture}
      onClick={onClick}
    >
      <span className="piece-card-index" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
      <span className="piece-card-shape">
        <PieceShape piece={piece} />
      </span>
      <span className="piece-card-name">{piece.label}{bomb && <b> · {bomb === 'star' ? '星形 5×5' : '炸弹 3×3'}</b>}</span>
    </button>
  )
}

function DragGhost({ piece, layer }: { piece: Piece; layer: DragLayer }) {
  const { stepX, stepY, gapX, gapY } = layer.metrics
  return (
    <div
      ref={layer.element}
      className="drag-ghost"
      style={{
        '--piece-cell-width': `${stepX - gapX}px`,
        '--piece-cell-height': `${stepY - gapY}px`,
        '--piece-gap-x': `${gapX}px`,
        '--piece-gap-y': `${gapY}px`,
      } as CSSProperties}
      aria-hidden="true"
    >
      <PieceShape piece={piece} />
    </div>
  )
}

function StartScreen({ highScore, onStart }: { highScore: number; onStart: () => void }) {
  return (
    <main className="screen start-screen">
      <div className="geometric-grid" aria-hidden="true" />
      <div className="aurora aurora-a" aria-hidden="true" />
      <div className="aurora aurora-b" aria-hidden="true" />

      <header className="landing-nav">
        <Brand />
        <span className="nav-chip">无尽挑战 / 困难</span>
      </header>

      <section className="landing-main">
        <div className="hero-copy">
          <div className="hero-kicker"><span className="kicker-spark" /> 无尽模式 · 困难</div>
          <h1 lang="en">Crush <span>Block</span></h1>
          <p className="hero-lede">旋转方块，埋下炸弹，找准时机一次引爆。</p>

          <div className="feature-row" aria-label="游戏特性">
            <span>8 × 8 棋盘</span>
            <span>行列消除</span>
            <span>连锁爆炸</span>
            <span>全清 +{formatScore(CLEAR_BONUS)}</span>
          </div>

          <div className="hero-actions">
            <button className="primary-button hero-start" type="button" onClick={onStart}>
              <span>开始挑战</span>
              <span className="button-icon"><ArrowUpRightIcon /></span>
            </button>
            <div className="landing-best">
              <span>个人最佳</span>
              <strong>{formatScore(highScore)}</strong>
              <small>保存在当前浏览器</small>
            </div>
          </div>

          <p className="hero-footnote">每格 +{POINTS_PER_CELL} 分，三步内再消可连击。一次消除两线及以上，下一颗炸弹升级为星形。</p>
        </div>

        <div className="hero-art" aria-hidden="true">
          <div className="portal-ring ring-one" />
          <div className="portal-ring ring-two" />
          <div className="portal-core" />
          <div className="demo-board">
            <div className="demo-board-grid">
              {DEMO_BOARD.map((color, index) => (
                <span
                  key={index}
                  className={color ? 'demo-cell demo-cell-filled' : 'demo-cell'}
                  style={color ? tileStyle(color) : undefined}
                >
                  {color && <span className="tile-face">{(index === 18 || index === 37) && <BombIcon kind="normal" />}</span>}
                </span>
              ))}
            </div>
          </div>
          <div className="demo-floating-piece">
            <PieceShape piece={DEMO_PIECE} />
          </div>
          <div className="demo-status"><BombIcon kind="star" /> 双消升级炸弹</div>
        </div>
      </section>

      <footer className="landing-footer">
        <span lang="en">{GAME_NAME}</span>
        <span>拖动 · 旋转 · 消除</span>
      </footer>
    </main>
  )
}

function GameOverScreen({
  score,
  highScore,
  lines,
  combo,
  isNewRecord,
  onRestart,
  onHome,
}: {
  score: number
  highScore: number
  lines: number
  combo: number
  isNewRecord: boolean
  onRestart: () => void
  onHome: () => void
}) {
  return (
    <main className="screen result-screen">
      <div className="geometric-grid" aria-hidden="true" />
      <div className="aurora aurora-a" aria-hidden="true" />
      <div className="aurora aurora-b" aria-hidden="true" />

      <section className="result-card">
        <div className={`result-emblem ${isNewRecord ? 'result-emblem-record' : ''}`} aria-hidden="true">
          <img src={trophy} alt="" />
        </div>
        <div className="hero-kicker"><span className="kicker-spark" /> {isNewRecord ? '新的纪录' : '本局结束'}</div>
        <h1>{isNewRecord ? '刷新最高分' : '无处可放了'}</h1>
        <p className="result-lede">
          {isNewRecord ? '这次布局很漂亮，下一局再来刷新它。' : '棋盘已经放不下任何方块，调整布局再试一次。'}
        </p>

        <div className="result-score">
          <span>本局得分</span>
          <strong>{formatScore(score)}</strong>
        </div>

        <div className="result-stats">
          <div><span>历史最高</span><strong>{formatScore(highScore)}</strong></div>
          <div><span>消除线数</span><strong>{lines}</strong></div>
          <div><span>最大连击</span><strong>{combo}</strong></div>
        </div>

        <div className="result-actions">
          <button className="primary-button" type="button" onClick={onRestart}>
            <span>再来一局</span>
            <span className="button-icon"><img src={restart} alt="" /></span>
          </button>
          <button className="secondary-button" type="button" onClick={onHome}>返回首页</button>
        </div>
      </section>
    </main>
  )
}

export function ScoreHud({ game, target, best, effect }: {
  game: Game; target: number; best: number; effect?: ClearEffect
}) {
  const [shown, setShown] = useState(target)
  const current = useRef(target)
  useEffect(() => {
    const from = current.current
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (target <= from || reduced) {
      current.current = target
      setShown(target)
      return
    }
    const start = performance.now()
    const duration = Math.min(330, 130 + Math.sqrt(target - from) * 4)
    let frame: number
    const tick = (time: number) => {
      const t = clamp((time - start) / duration, 0, 1)
      current.current = from + Math.round((target - from) * (1 - (1 - t) ** 3))
      setShown(current.current)
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [target])
  const record = game.score > best
  const { combo, comboMisses } = game
  const remaining = combo ? COMBO_WINDOW - comboMisses : 0
  const energy = Math.min(combo / HIGH_COMBO, 1) * remaining / COMBO_WINDOW
  const { stage, stageCount, fraction } = getDifficulty(game.moves, game.lineScore)
  const reached = stage === stageCount - 1
  const progress = reached ? 100 : Math.floor(100 * (stage + fraction) / (stageCount - 1))
  return (
    <div className="hud" aria-label="对局信息">
      <div className="hud-item hud-item-primary">
        <img className="avatar" src={avatar} alt="" />
        <span className="score-caption">当前分数</span>
        {effect && <b className="praise" key={`praise-${effect.id}`} role="status">{cheer(effect).praise}</b>}
        {record && <b className="record-flash" role="status" aria-label="新纪录">New!</b>}
        <strong className={record ? 'score-record' : undefined} data-long={shown >= 100000 ? true : undefined}>{formatScore(shown)}</strong>
        {game.moves > 0 &&
          <b key={`gain-${game.moves}`} className="place-points">+{game.placementPoints}</b>}
        <div className="combo-window" style={{ '--energy': energy } as CSSProperties}
          title={combo ? `消线奖励 ×${comboMultiplier(combo).toFixed(1)}，还有 ${remaining} 步可续连击` : '三步内再次消线即可连击'}>
          <i className="combo-fill" />
          {effect && <i className="combo-flash" key={effect.id} />}
        </div>
        <div className="hud-stats"><span>连击 ×{combo}</span><span>消除 {game.lines} 线</span></div>
      </div>
      <div className="hud-item hud-best">
        <img src={trophy} alt="" /><span>最高纪录</span>
        <strong>{formatScore(Math.max(best, shown))}</strong>
      </div>
      <div className="hud-item stage-card" title="进入第六阶段「挑战」即达标">
        <div className="stage-card-head">
          <span>挑战进度</span><b>{progress}%</b>
          <img className={`stage-check${reached ? ' reached' : ''}`} src={check} alt={reached ? '已达标' : '未达标'} />
        </div>
        <div className="stage-track" role="progressbar" aria-label="难度进度" aria-valuenow={progress}>
          <span style={{ width: `${progress}%` }} />
        </div>
        <p>消线分 {formatScore(game.lineScore)}</p>
      </div>
    </div>
  )
}

function PlayingScreen({
  game,
  selectedPieceId,
  placement,
  effects,
  displayScore,
  highScore,
  soundEnabled,
  boardRef,
  dragLayer,
  onPiecePointerDown,
  onPieceLostPointerCapture,
  onPieceClick,
  onCellClick,
  onRotate,
  onRestart,
  onToggleSound,
}: {
  game: Game
  selectedPieceId: string | null
  placement: Placement | null
  effects: ClearEffect[]
  displayScore: number
  highScore: number
  soundEnabled: boolean
  boardRef: RefObject<BoardHandle | null>
  dragLayer: DragLayer | null
  onPiecePointerDown: (event: ReactPointerEvent<HTMLButtonElement>, piece: Piece) => void
  onPieceLostPointerCapture: (event: ReactPointerEvent<HTMLButtonElement>) => void
  onPieceClick: (piece: Piece) => void
  onCellClick: (position: Position) => void
  onRotate: () => void
  onRestart: () => void
  onToggleSound: () => void
}) {
  const { board, pieces, lineScore, moves, starReady } = game
  const draggingPiece = dragLayer ? pieces.find((piece) => piece.instanceId === dragLayer.pieceId) ?? null : null
  const draggingPieceId = dragLayer?.pieceId ?? null
  const { stage, stageCount, label, round } = getDifficulty(moves, lineScore)
  const untilBomb = BOMB_INTERVAL - moves % BOMB_INTERVAL

  return (
    <main className="screen game-screen">
      <div className="geometric-grid" aria-hidden="true" />
      <div className="aurora aurora-a" aria-hidden="true" />
      <div className="aurora aurora-b" aria-hidden="true" />

      <header className="game-topbar">
        <Brand detail="无尽模式 · 困难" />
        <div className="header-actions">
          <button
            className="icon-button"
            type="button"
            aria-label={soundEnabled ? '关闭音效' : '打开音效'}
            title={soundEnabled ? '关闭音效' : '打开音效'}
            onClick={onToggleSound}
          >
            <img src={soundEnabled ? soundOn : soundOff} alt="" />
          </button>
          <button className="icon-button" type="button" aria-label="重新开始" title="重新开始" onClick={onRestart}>
            <img src={restart} alt="" />
          </button>
        </div>
      </header>

      <section className="play-stage" inert={game.over}>
        <aside className="control-panel" aria-label="操作面板">
          <ScoreHud game={game} target={displayScore} best={highScore} effect={effects.at(-1)} />
          <div className="rotate-card">
            <button
              className="rotate-button"
              type="button"
              onClick={onRotate}
              disabled={!selectedPieceId || draggingPieceId !== null}
            >
              <span className="rotate-icon"><img src={rotate} alt="" /></span>
              <span className="rotate-copy">
                <strong>旋转方块</strong>
                <small>右键 / R 键</small>
              </span>
            </button>
          </div>

          <div className="guide-card">
            <div><BombIcon kind="normal" />普通炸弹 · 3×3</div>
            <div><BombIcon kind="star" />星形炸弹 · 5×5</div>
          </div>
        </aside>

        <div className="board-column">
          <div className="board-head">
            <div>
              <span className="panel-label">困难 · 无尽</span>
              <strong>第 {round} 回合</strong>
            </div>
            <div className="board-tags">
              <span className="stage-pill">{label} · {stage + 1}/{stageCount}</span>
              <span className={`bomb-pill ${starReady ? 'bomb-pill-ready' : ''}`} title="双消升级下一颗炸弹">
                <BombIcon kind={starReady ? 'star' : 'normal'} />
                再放 {untilBomb} 块 · {starReady ? '星形' : '炸弹'}
              </span>
            </div>
          </div>

          <GameBoard
            board={board}
            boardRef={boardRef}
            placement={placement}
            effects={effects}
            onCellClick={onCellClick}
          />

          <p className="board-hint">
            <span className="hint-dot" />
            <span className="mouse-hint">右键旋转方块，松开左键放置</span>
            <span className="touch-hint">点选方块后可用旋转按钮，拖到棋盘松手放置</span>
          </p>
        </div>

        <aside className="piece-dock" aria-label="待选方块">
          <img className="badge badge-crown" src={crown} alt="" draggable={false} />
          <img className="badge badge-pad" src={controller} alt="" draggable={false} />
          <div className="dock-head">
            <div>
              <span className="panel-label">待选方块</span>
              <strong>拖动或点击选择</strong>
            </div>
            <span className="dock-count">{pieces.length}<small>/{PIECES_PER_ROUND}</small></span>
          </div>

          <div className="dock-list">
            {Array.from({ length: PIECES_PER_ROUND }, (_, index) => {
              const piece = pieces.find(candidate => candidate.slot === index)
              if (!piece) return <div className="piece-slot" key={index} aria-hidden="true"><i /></div>
              return <PieceCard
                key={piece.instanceId}
                piece={piece}
                index={index}
                selected={piece.instanceId === selectedPieceId}
                dragging={piece.instanceId === draggingPieceId}
                onPointerDown={(event) => onPiecePointerDown(event, piece)}
                onLostPointerCapture={onPieceLostPointerCapture}
                onClick={() => onPieceClick(piece)}
              />
            })}
          </div>

          <div className="dock-note"><span className="dock-note-dot" />
            {starReady ? '已升级 · 下一颗爆炸范围 5×5' : '双消升级下一颗炸弹至 5×5'}
          </div>
        </aside>
      </section>

      <footer className="game-footer">
        <span>填满行列即可消除，三步内再消可连击。全清 +{formatScore(CLEAR_BONUS)}</span>
        <span>最高分仅保存在当前浏览器</span>
      </footer>

      {draggingPiece && dragLayer && <DragGhost piece={draggingPiece} layer={dragLayer} />}
    </main>
  )
}

function App() {
  const [screen, setScreen] = useState<Screen>('start')
  const [saveData, setSaveData] = useState<LocalGameData>(() => loadGameData())
  const [game, setGame] = useState(() => createGame())
  const [selectedPieceId, setSelectedPieceId] = useState<string | null>(null)
  const [dragLayer, setDragLayer] = useState<DragLayer | null>(null)
  const { placement, effects, pendingPoints, resetEffects, showPlacement } = useBoardEffects()
  const [roundStartHighScore, setRoundStartHighScore] = useState(0)
  const [sound] = useState(() => new GameSound())

  const boardRef = useRef<BoardHandle>(null)
  const dragRef = useRef<DragState | null>(null)
  const suppressClickRef = useRef(false)
  const suppressContextMenuRef = useRef(false)
  const gameRef = useRef(game)
  const selectedPieceIdRef = useRef(selectedPieceId)

  // Native pointer events can arrive before React paints the previous move.
  const commit = useCallback((next: Game) => {
    gameRef.current = next
    setGame(next)
  }, [])

  const updateSaveData = useCallback((updater: (current: LocalGameData) => LocalGameData) => {
    setSaveData((current) => {
      const updated = updater(current)
      saveGameData(updated)
      return updated
    })
  }, [])

  const clearDrag = useCallback(() => {
    const drag = dragRef.current
    if (!drag) return
    dragRef.current = null
    cancelDragFrame(drag)
    if (drag.captureTarget.hasPointerCapture?.(drag.pointerId)) {
      drag.captureTarget.releasePointerCapture(drag.pointerId)
    }
    setDragLayer(null)
    boardRef.current?.setPreview(null)
  }, [])

  const paintDrag = useCallback((drag: DragState, inFrame = false) => {
    const layer = drag.layer.element.current
    if (!layer || drag !== dragRef.current) return
    const { x, y, position } = projectDrag(drag.layout, drag.lastX, drag.lastY)
    layer.style.transform = `translate3d(${x}px,${y}px,0)`

    const previous = drag.target
    if (position.row === previous?.row && position.column === previous.column) return
    const { piece } = drag
    const valid = canPlacePiece(gameRef.current.board, piece, position)
    drag.target = { ...position, valid }
    if (!valid && previous?.valid === false) return
    const update = () => boardRef.current?.setPreview(valid ? { piece, position } : null)
    // A frame callback runs just before paint. Commit a changed footprint in
    // that same frame, without rendering the HUD, tray or floating layer.
    if (inFrame) flushSync(update)
    else update()
  }, [])

  useLayoutEffect(() => {
    const drag = dragRef.current
    if (drag && drag.layer === dragLayer) paintDrag(drag)
  }, [dragLayer, paintDrag])

  const startGame = useCallback(() => {
    if (saveData.soundEnabled) sound.enable()
    clearDrag()
    suppressClickRef.current = false
    suppressContextMenuRef.current = false
    commit(createGame())
    setSelectedPieceId(null)
    selectedPieceIdRef.current = null
    resetEffects()
    setRoundStartHighScore(saveData.highScore)
    setScreen('playing')
  }, [clearDrag, commit, resetEffects, saveData.highScore, saveData.soundEnabled, sound])

  const resolvePlacedPiece = useCallback((piece: Piece, position: Position) => {
    if (screen !== 'playing') return
    const previous = gameRef.current
    const move = playMove(previous, piece.instanceId, position)
    if (!move) return
    const { next, effect } = move
    commit(next)
    setSelectedPieceId(null)
    selectedPieceIdRef.current = null
    showPlacement(piece.instanceId, effect)
    if (next.score > roundStartHighScore || effect || next.over) {
      updateSaveData(current => ({
        ...current,
        highScore: Math.max(current.highScore, next.score),
        bestCombo: Math.max(current.bestCombo, next.bestCombo),
        totalLines: current.totalLines + (next.over ? next.lines : 0),
      }))
    }
    sound.place(effect, previous.score <= roundStartHighScore && next.score > roundStartHighScore)
  }, [commit, roundStartHighScore, screen, showPlacement, sound, updateSaveData])

  useEffect(() => {
    if (screen === 'playing' && game.over && !effects.length) setScreen('game-over')
  }, [screen, game.over, effects.length])

  useEffect(() => () => sound.dispose(), [sound])

  const rotatePiece = useCallback((pieceId: string) => {
    if (gameRef.current.over) return
    const currentPieces = gameRef.current.pieces
    const targetPiece = currentPieces.find((piece) => piece.instanceId === pieceId)
    if (!targetPiece) return

    const rotatedPiece = { ...targetPiece, rotation: (targetPiece.rotation + 1) % 4 }
    const nextPieces = currentPieces.map((piece) => (
      piece.instanceId === pieceId ? rotatedPiece : piece
    ))
    commit({ ...gameRef.current, pieces: nextPieces })
    sound.rotate()

    const drag = dragRef.current
    if (drag && drag.piece.instanceId === pieceId) {
      cancelDragFrame(drag)
      drag.piece = rotatedPiece
      drag.layout = dragLayout(rotatedPiece, drag.layer.metrics, drag.touch)
      drag.target = null
      if (drag.moved) paintDrag(drag)
    }
  }, [commit, paintDrag, sound])

  const handleRotate = useCallback(() => {
    const pieceId = selectedPieceIdRef.current
    if (!pieceId) return
    rotatePiece(pieceId)
  }, [rotatePiece])

  const selectPiece = useCallback((piece: Piece) => {
    selectedPieceIdRef.current = piece.instanceId
    setSelectedPieceId(piece.instanceId)
  }, [])

  const handlePiecePointerDown = useCallback((event: ReactPointerEvent<HTMLButtonElement>, piece: Piece) => {
    if (dragRef.current || gameRef.current.over) return
    if (event.button !== 0) return
    const metrics = boardRef.current?.measure()
    if (!metrics) return
    event.preventDefault()
    event.currentTarget.querySelector('.piece-shape')?.getAnimations().forEach(a => a.cancel())
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // Pointer capture can be unavailable in older embedded browsers.
    }
    selectPiece(piece)
    dragRef.current = {
      piece,
      layer: { pieceId: piece.instanceId, metrics, element: createRef<HTMLDivElement>() },
      layout: dragLayout(piece, metrics, event.pointerType === 'touch'),
      target: null,
      frame: null,
      pointerId: event.pointerId,
      mouse: event.pointerType === 'mouse',
      touch: event.pointerType === 'touch',
      rightHeld: false,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      moved: false,
      captureTarget: event.currentTarget,
    }
  }, [selectPiece])

  const handlePieceClick = useCallback((piece: Piece) => {
    if (dragRef.current || gameRef.current.over) return
    selectPiece(piece)
  }, [selectPiece])

  const handlePieceLostPointerCapture = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.pointerId === dragRef.current?.pointerId && event.buttons === 0) clearDrag()
  }, [clearDrag])

  const handleCellClick = useCallback((position: Position) => {
    const pieceId = selectedPieceIdRef.current
    if (!pieceId || dragRef.current) return
    const piece = gameRef.current.pieces.find((candidate) => candidate.instanceId === pieceId)
    if (!piece) return
    resolvePlacedPiece(piece, clickPosition(piece, position))
  }, [resolvePlacedPiece])

  useEffect(() => {
    if (screen !== 'playing') return

    const finishDrag = (event: MouseEvent) => {
      const drag = dragRef.current
      clearDrag()
      if (!drag?.moved) return

      suppressClickRef.current = true
      // A release may arrive before the queued animation frame. Always use
      // the final pointer coordinates, with the same layout as the preview.
      const { position, x, y } = projectDrag(drag.layout, event.clientX, event.clientY)
      if (canPlacePiece(gameRef.current.board, drag.piece, position)) resolvePlacedPiece(drag.piece, position)
      else returnToSlot(drag, x, y)
    }

    const handleResize = () => {
      const drag = dragRef.current
      if (!drag) return
      const metrics = boardRef.current?.measure()
      if (!metrics) return clearDrag()
      cancelDragFrame(drag)
      drag.layer = { ...drag.layer, metrics }
      drag.layout = dragLayout(drag.piece, metrics, drag.touch)
      drag.target = null
      if (drag.moved) setDragLayer(drag.layer)
    }

    const handleClick = (event: MouseEvent) => {
      if (suppressClickRef.current && event.detail > 0 && event.target instanceof Element
        && event.target.closest('[data-piece-id], .board-grid')) {
        suppressClickRef.current = false
        event.stopPropagation()
      }
    }
    const handlePointerDown = (event: PointerEvent) => {
      suppressClickRef.current = false
      suppressContextMenuRef.current = false
      const target = event.target instanceof Element ? event.target : null
      const grid = target?.closest('.board-grid')
      const card = target?.closest<HTMLElement>('[data-piece-id]')
      // R and Escape reveal :focus-visible on the last focused button. Keep
      // cell focus for keyboard navigation only, even when a drag captures input.
      if (grid || card) {
        const focused = document.activeElement
        if (focused instanceof HTMLElement && focused.matches('.board-cell')) focused.blur()
        if (grid) event.preventDefault()
      }
      if (event.button !== 2 || event.pointerType !== 'mouse' || gameRef.current.over) return
      const drag = dragRef.current
      if (drag) {
        if (drag.pointerId !== event.pointerId || drag.rightHeld) return
        drag.rightHeld = true
      } else {
        if (card) {
          const piece = gameRef.current.pieces.find((candidate) => candidate.instanceId === card.dataset.pieceId)
          if (!piece) return
          selectPiece(piece)
        } else if (!grid || !selectedPieceIdRef.current) return
      }
      event.preventDefault()
      suppressContextMenuRef.current = true
      handleRotate()
    }

    const handlePointerMove = (event: PointerEvent) => {
      const drag = dragRef.current
      if (!drag || event.pointerId !== drag.pointerId) return
      drag.lastX = event.clientX
      drag.lastY = event.clientY
      // With multiple mouse buttons, only the first press and last release are
      // pointerdown/up. The other button transitions arrive as pointermove.
      if (drag.mouse) {
        if ((event.buttons & 1) === 0) {
          finishDrag(event)
          return
        }
        const rightHeld = (event.buttons & 2) !== 0
        const rotate = rightHeld && !drag.rightHeld
        drag.rightHeld = rightHeld
        if (rotate) {
          event.preventDefault()
          suppressContextMenuRef.current = true
          rotatePiece(drag.piece.instanceId)
          if (drag.moved) return // rotatePiece already refreshed the preview at lastX/lastY.
        }
      }
      if (drag.moved && event.cancelable) event.preventDefault()
      if (!drag.moved) {
        const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY)
        if (distance < DRAG_THRESHOLD) return
        drag.moved = true
        setDragLayer(drag.layer)
        return
      }
      if (drag.frame === null) {
        drag.frame = requestAnimationFrame(() => {
          drag.frame = null
          paintDrag(drag, true)
        })
      }
    }

    const handlePointerUp = (event: PointerEvent) => {
      const drag = dragRef.current
      if (!drag || event.pointerId !== drag.pointerId) return
      if (drag.mouse && (event.buttons & 1) !== 0) {
        drag.rightHeld = (event.buttons & 2) !== 0
        return
      }
      finishDrag(event)
    }
    const handleMouseUp = (event: MouseEvent) => {
      if (dragRef.current?.mouse && event.button === 0) finishDrag(event)
    }
    const handlePointerCancel = (event: PointerEvent) => {
      if (event.pointerId === dragRef.current?.pointerId) clearDrag()
    }
    const handleVisibilityChange = () => {
      if (document.hidden) clearDrag()
    }
    const handleContextMenu = (event: MouseEvent) => {
      // Windows can dispatch the menu after both releases and removal of the card.
      if (suppressContextMenuRef.current || dragRef.current ||
        (event.target instanceof Element && event.target.closest('[data-piece-id], .board-grid'))) {
        event.preventDefault()
        suppressContextMenuRef.current = false
      }
    }

    window.addEventListener('click', handleClick, true)
    window.addEventListener('pointerdown', handlePointerDown, true)
    window.addEventListener('pointermove', handlePointerMove, { passive: false })
    window.addEventListener('pointerup', handlePointerUp)
    window.addEventListener('mouseup', handleMouseUp)
    window.addEventListener('pointercancel', handlePointerCancel)
    window.addEventListener('contextmenu', handleContextMenu, true)
    window.addEventListener('resize', handleResize)
    window.addEventListener('blur', clearDrag)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      window.removeEventListener('click', handleClick, true)
      window.removeEventListener('pointerdown', handlePointerDown, true)
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', handlePointerUp)
      window.removeEventListener('mouseup', handleMouseUp)
      window.removeEventListener('pointercancel', handlePointerCancel)
      window.removeEventListener('contextmenu', handleContextMenu, true)
      window.removeEventListener('resize', handleResize)
      window.removeEventListener('blur', clearDrag)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [clearDrag, handleRotate, paintDrag, resolvePlacedPiece, rotatePiece, screen, selectPiece])

  useEffect(() => {
    if (screen !== 'playing') return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === 'r' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault()
        handleRotate()
      }
      if (event.key === 'Escape') {
        clearDrag()
        selectedPieceIdRef.current = null
        setSelectedPieceId(null)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [clearDrag, handleRotate, screen])

  const toggleSound = () => {
    if (saveData.soundEnabled) sound.mute()
    else {
      sound.enable()
      sound.rotate()
    }
    updateSaveData(current => ({ ...current, soundEnabled: !current.soundEnabled }))
  }

  if (screen === 'start') return <StartScreen highScore={saveData.highScore} onStart={startGame} />
  if (screen === 'game-over') {
    return (
      <GameOverScreen
        score={game.score}
        highScore={saveData.highScore}
        lines={game.lines}
        combo={game.bestCombo}
        isNewRecord={game.score > roundStartHighScore && game.score > 0}
        onRestart={startGame}
        onHome={() => setScreen('start')}
      />
    )
  }

  const displayScore = game.score - pendingPoints
  return (
    <PlayingScreen
      game={game}
      selectedPieceId={selectedPieceId}
      placement={placement}
      effects={effects}
      displayScore={displayScore}
      highScore={roundStartHighScore}
      soundEnabled={saveData.soundEnabled}
      boardRef={boardRef}
      dragLayer={dragLayer}
      onPiecePointerDown={handlePiecePointerDown}
      onPieceLostPointerCapture={handlePieceLostPointerCapture}
      onPieceClick={handlePieceClick}
      onCellClick={handleCellClick}
      onRotate={handleRotate}
      onRestart={startGame}
      onToggleSound={toggleSound}
    />
  )
}

export default App
