import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, PointerEvent as ReactPointerEvent, RefObject } from 'react'
import { createPortal } from 'react-dom'
import {
  BOARD_SIZE,
  BOMB_INTERVAL,
  PIECES,
  PALETTE,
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
  getRotatedCells,
  playMove,
  resolvePlacement,
} from './game/game'
import { BoardEffects, BombIcon, bombName, useClearEffects } from './BoardEffects'
import { lineLabel } from './game/feedback'
import { GameSound } from './game/sound'
import { loadGameData, saveGameData, type LocalGameData } from './storage/localSave'

type Screen = 'start' | 'playing' | 'game-over'

type DragState = {
  pieceId: string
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

type BoardMetrics = {
  originX: number
  originY: number
  cellWidth: number
  cellHeight: number
  stepX: number
  stepY: number
  gapX: number
  gapY: number
  left: number
  top: number
  right: number
  bottom: number
}

type DragVisual = {
  pieceId: string
  x: number
  y: number
  cellWidth: number
  cellHeight: number
  gapX: number
  gapY: number
  snapped: boolean
  valid: boolean
}

const DRAG_THRESHOLD = 3
const BOARD_MAGNET = 18
const tileStyle = (color: string) => ({
  '--tile-color': color,
  '--tile-highlight': PALETTE[color],
} as CSSProperties)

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

const getPieceDimensions = (piece: Piece) => {
  const cells = getRotatedCells(piece)
  return {
    rows: Math.max(...cells.map((cell) => cell.row)) + 1,
    columns: Math.max(...cells.map((cell) => cell.column)) + 1,
  }
}

const getDropPositionFromCell = (piece: Piece, cell: Position): Position => {
  const { rows, columns } = getPieceDimensions(piece)
  const desiredRow = cell.row - Math.floor((rows - 1) / 2)
  const desiredColumn = cell.column - Math.floor((columns - 1) / 2)
  return {
    row: clamp(desiredRow, 0, Math.max(0, BOARD_SIZE - rows)),
    column: clamp(desiredColumn, 0, Math.max(0, BOARD_SIZE - columns)),
  }
}

const measureBoard = (boardElement: HTMLDivElement | null): BoardMetrics | null => {
  if (!boardElement) return null
  const first = boardElement.querySelector<HTMLElement>('[data-cell-index="0"]')
  const right = boardElement.querySelector<HTMLElement>('[data-cell-index="1"]')
  const below = boardElement.querySelector<HTMLElement>(`[data-cell-index="${BOARD_SIZE}"]`)
  if (!first || !right || !below) return null

  const firstRect = first.getBoundingClientRect()
  const rightRect = right.getBoundingClientRect()
  const belowRect = below.getBoundingClientRect()
  const gridRect = boardElement.getBoundingClientRect()
  const stepX = rightRect.left - firstRect.left
  const stepY = belowRect.top - firstRect.top

  if (firstRect.width <= 0 || firstRect.height <= 0 || stepX <= 0 || stepY <= 0) return null

  return {
    originX: firstRect.left,
    originY: firstRect.top,
    cellWidth: firstRect.width,
    cellHeight: firstRect.height,
    stepX,
    stepY,
    gapX: Math.max(0, rightRect.left - firstRect.right),
    gapY: Math.max(0, belowRect.top - firstRect.bottom),
    left: gridRect.left,
    top: gridRect.top,
    right: gridRect.right,
    bottom: gridRect.bottom,
  }
}

const getDropTarget = (metrics: BoardMetrics, clientX: number, clientY: number, piece: Piece) => {
  const nearBoard = (
    clientX >= metrics.left - BOARD_MAGNET
    && clientX <= metrics.right + BOARD_MAGNET
    && clientY >= metrics.top - BOARD_MAGNET
    && clientY <= metrics.bottom + BOARD_MAGNET
  )
  if (!nearBoard) return null

  const column = clamp(Math.floor((clientX - metrics.originX) / metrics.stepX), 0, BOARD_SIZE - 1)
  const row = clamp(Math.floor((clientY - metrics.originY) / metrics.stepY), 0, BOARD_SIZE - 1)
  return getDropPositionFromCell(piece, { row, column })
}

function touchAnchor(y: number, rows: number, metrics: BoardMetrics) {
  const lift = clamp(metrics.stepY * (rows / 2 + .6), 48, 100)
  // In landscape the finger can reach the screen edge before the ghost reaches
  // the bottom row. Taper the offset below row two only when space is tight.
  const lastCenter = metrics.originY + (BOARD_SIZE - 1) * metrics.stepY + metrics.cellHeight / 2
  const limit = window.innerHeight - 12
  const shortage = Math.max(0, lastCenter + lift - limit)
  const start = metrics.originY + 1.5 * metrics.stepY + lift
  return y - lift + shortage * clamp((y - start) / Math.max(1, limit - start), 0, 1)
}

const getDragVisual = (
  piece: Piece,
  clientX: number,
  clientY: number,
  board: Board,
  boardElement: HTMLDivElement | null,
  touch: boolean,
): { position: Position | null; visual: DragVisual | null } => {
  const metrics = measureBoard(boardElement)
  if (!metrics) return { position: null, visual: null }

  const { rows, columns } = getPieceDimensions(piece)
  // The visual, the highlighted footprint and pointer-up use this same anchor.
  if (touch) clientY = touchAnchor(clientY, rows, metrics)
  const position = getDropTarget(metrics, clientX, clientY, piece)
  if (position) {
    return {
      position,
      visual: {
        pieceId: piece.instanceId,
        x: metrics.originX + position.column * metrics.stepX,
        y: metrics.originY + position.row * metrics.stepY,
        cellWidth: metrics.cellWidth,
        cellHeight: metrics.cellHeight,
        gapX: metrics.gapX,
        gapY: metrics.gapY,
        snapped: true,
        valid: canPlacePiece(board, piece, position),
      },
    }
  }

  const ghostWidth = columns * metrics.cellWidth + Math.max(0, columns - 1) * metrics.gapX
  const ghostHeight = rows * metrics.cellHeight + Math.max(0, rows - 1) * metrics.gapY
  return {
    position: null,
    visual: {
      pieceId: piece.instanceId,
      x: clientX - ghostWidth / 2,
      y: clientY - ghostHeight / 2,
      cellWidth: metrics.cellWidth,
      cellHeight: metrics.cellHeight,
      gapX: metrics.gapX,
      gapY: metrics.gapY,
      snapped: false,
      valid: true,
    },
  }
}

function returnToSlot(drag: DragState, visual: DragVisual) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const shape = drag.captureTarget.querySelector<HTMLElement>('.piece-shape')
  if (!shape) return
  const box = shape.getBoundingClientRect()
  const size = shape.querySelector('.piece-shape-cell')!.getBoundingClientRect().width
  const scale = visual.cellWidth / size
  if (!Number.isFinite(scale)) return
  shape.animate([
    { transform: `translate(${visual.x - box.left}px, ${visual.y - box.top}px) scale(${scale})`, opacity: .9 },
    { transform: 'translate(0,0) scale(1)', opacity: 1 },
  ], { duration: 205, easing: 'cubic-bezier(.2,.76,.32,1)', composite: 'replace' })
}

function ArrowUpRightIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 17 17 7M8 7h9v9" />
    </svg>
  )
}

function RotateIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M20 11a8 8 0 1 0 .2 4" />
      <path d="M20 4v7h-7" />
    </svg>
  )
}

function RestartIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 12a8 8 0 1 0 2.3-5.7L4 8.6" />
      <path d="M4 4v4.6h4.6" />
    </svg>
  )
}

function SoundOnIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 10v4h3l4 3V7L8 10H5Z" />
      <path d="M15 9.5a4 4 0 0 1 0 5M17.5 7a7.5 7.5 0 0 1 0 10" />
    </svg>
  )
}

function SoundOffIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 10v4h3l4 3V7L8 10H5Z" />
      <path d="m16 10 4 4m0-4-4 4" />
    </svg>
  )
}

function Brand({ detail = '无尽模式 · 困难' }: { detail?: string }) {
  return (
    <div className="brand">
      <span className="brand-mark" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </span>
      <span className="brand-copy">
        <strong>拉海洛方块</strong>
        <small>{detail}</small>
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

function GameBoard({
  board,
  boardRef,
  selectedPiece,
  previewPosition,
  effects,
  onCellClick,
}: {
  board: Board
  boardRef: RefObject<HTMLDivElement | null>
  selectedPiece: Piece | null
  previewPosition: Position | null
  effects: ClearEffect[]
  onCellClick: (position: Position) => void
}) {
  const previewCells = useMemo(() => {
    if (!selectedPiece || !previewPosition) return new Set<string>()
    return new Set(getPieceCellsAt(selectedPiece, previewPosition).map((cell) => `${cell.row}:${cell.column}`))
  }, [previewPosition, selectedPiece])
  const previewValid = selectedPiece && previewPosition
    ? canPlacePiece(board, selectedPiece, previewPosition)
    : false
  const preview = useMemo(() => {
    if (!selectedPiece || !previewPosition || !previewValid) return null
    return resolvePlacement(board, selectedPiece, previewPosition)
  }, [board, previewPosition, previewValid, selectedPiece])
  const bombCount = preview?.waves.reduce((sum, wave) => sum + wave.centers.length, 0) ?? 0
  const lastEffect = effects.at(-1)

  return (
    <div className="board-frame">
      <div
        ref={boardRef}
        className="board-grid"
        role="grid"
        aria-label="游戏棋盘"
        style={selectedPiece ? { '--preview-color': selectedPiece.color } as CSSProperties : undefined}
      >
        {board.flatMap((row, rowIndex) => row.map((cell, columnIndex) => {
          const key = `${rowIndex}:${columnIndex}`
          const isPreview = previewCells.has(key)
          const willClear = preview?.rows.includes(rowIndex) || preview?.columns.includes(columnIndex)
          const inBlast = preview?.blastArea.has(rowIndex * BOARD_SIZE + columnIndex)
          return (
            <button
              className={[
                'board-cell',
                cell ? 'board-cell-filled' : '',
                isPreview && previewValid ? 'board-cell-preview-valid' : '',
                isPreview && !previewValid ? 'board-cell-preview-invalid' : '',
                willClear ? 'board-cell-line-preview' : '',
                inBlast ? 'board-cell-blast-preview' : '',
                inBlast && cell?.bomb ? 'board-cell-armed' : '',
              ].filter(Boolean).join(' ')}
              key={key}
              type="button"
              role="gridcell"
              data-cell-index={rowIndex * BOARD_SIZE + columnIndex}
              aria-label={`${rowIndex + 1}行${columnIndex + 1}列，${cell?.bomb ? bombName(cell.bomb) : cell ? '已有方块' : '空位'}`}
              onClick={() => onCellClick({ row: rowIndex, column: columnIndex })}
              style={cell ? tileStyle(cell.color) : undefined}
            >
              {cell && <span className="tile-face">{cell.bomb && <BombIcon kind={cell.bomb} />}</span>}
            </button>
          )
        }))}
        {effects.map(effect => (
          <BoardEffects key={effect.id} board={board} effect={effect} />
        ))}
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
}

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

function DragGhost({ piece, visual }: { piece: Piece; visual: DragVisual }) {
  return (
    <div
      className={[
        'drag-ghost',
        visual.snapped ? 'drag-ghost-snapped' : '',
        visual.snapped && !visual.valid ? 'drag-ghost-invalid' : '',
      ].filter(Boolean).join(' ')}
      style={{
        left: `${visual.x}px`,
        top: `${visual.y}px`,
        '--piece-cell-width': `${visual.cellWidth}px`,
        '--piece-cell-height': `${visual.cellHeight}px`,
        '--piece-gap-x': `${visual.gapX}px`,
        '--piece-gap-y': `${visual.gapY}px`,
      } as CSSProperties}
      aria-hidden="true"
    >
      <PieceShape piece={piece} className="drag-ghost-shape" />
      {visual.snapped && (
        <span className="drag-ghost-label">{visual.valid ? '松开放置' : '位置被占用'}</span>
      )}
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
        <Brand detail="LAHAI BLOCKS" />
        <span className="nav-chip">无尽挑战 / 困难</span>
      </header>

      <section className="landing-main">
        <div className="hero-copy">
          <div className="hero-kicker"><span className="kicker-spark" /> 无尽模式 · 困难</div>
          <h1>拉海洛<span>方块</span></h1>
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
          <div className="demo-status"><span /> 双消升级炸弹</div>
        </div>
      </section>

      <footer className="landing-footer">
        <span>LAHAI BLOCKS</span>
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
          <span />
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
            <span className="button-icon"><RestartIcon /></span>
          </button>
          <button className="secondary-button" type="button" onClick={onHome}>返回首页</button>
        </div>
      </section>
    </main>
  )
}

function ScoreHud({ game, target, best }: { game: Game; target: number; best: number }) {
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
  return (
    <div className="hud" aria-label="对局信息">
      <div className="hud-item hud-item-primary">
        <span>分数</span>
        <strong key={game.moves} className={game.moves ? 'score-gain' : undefined}>{formatScore(shown)}</strong>
        {game.moves > 0 && <b key={`gain-${game.moves}`} className="place-points">+{game.placementPoints}</b>}
      </div>
      <div className={`hud-item hud-best${record ? ' is-record' : ''}`}>
        <span>最高分</span>
        <strong>{formatScore(Math.max(best, shown))}</strong>
        {record && <b className="record-flash" role="status">新纪录</b>}
      </div>
      <div className="hud-item hud-combo" title={combo ? `消线奖励 ×${comboMultiplier(combo).toFixed(1)}，再过 ${COMBO_WINDOW - comboMisses} 步断连` : '三步内再次消线即可连击'}>
        <span>连击</span>
        <strong>{combo ? `×${combo}` : '—'}</strong>
        {combo > 0 && (
          <div className="combo-window" aria-label={`剩 ${COMBO_WINDOW - comboMisses} 步可续连击`}>
            {Array.from({ length: COMBO_WINDOW }, (_, i) => <i key={i} className={i < COMBO_WINDOW - comboMisses ? 'lit' : ''} />)}
          </div>
        )}
      </div>
      <div className="hud-item">
        <span>消除</span>
        <strong>{game.lines}</strong>
      </div>
    </div>
  )
}

function PlayingScreen({
  game,
  selectedPieceId,
  previewPosition,
  effects,
  displayScore,
  highScore,
  soundEnabled,
  boardRef,
  dragVisual,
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
  previewPosition: Position | null
  effects: ClearEffect[]
  displayScore: number
  highScore: number
  soundEnabled: boolean
  boardRef: RefObject<HTMLDivElement | null>
  dragVisual: DragVisual | null
  onPiecePointerDown: (event: ReactPointerEvent<HTMLButtonElement>, piece: Piece) => void
  onPieceLostPointerCapture: (event: ReactPointerEvent<HTMLButtonElement>) => void
  onPieceClick: (piece: Piece) => void
  onCellClick: (position: Position) => void
  onRotate: () => void
  onRestart: () => void
  onToggleSound: () => void
}) {
  const { board, pieces, lineScore, moves, starReady } = game
  const selectedPiece = pieces.find((piece) => piece.instanceId === selectedPieceId) ?? null
  const draggingPiece = dragVisual ? pieces.find((piece) => piece.instanceId === dragVisual.pieceId) ?? null : null
  const draggingPieceId = dragVisual?.pieceId ?? null
  const { stage, stageCount, label, fraction, round } = getDifficulty(moves, lineScore)
  const progress = Math.round(100 * (stage + fraction) / stageCount)
  const untilBomb = BOMB_INTERVAL - moves % BOMB_INTERVAL

  return (
    <main className="screen game-screen">
      <div className="geometric-grid" aria-hidden="true" />
      <div className="aurora aurora-a" aria-hidden="true" />
      <div className="aurora aurora-b" aria-hidden="true" />

      <header className="game-topbar">
        <Brand />
        <ScoreHud game={game} target={displayScore} best={highScore} />
        <div className="header-actions">
          <button
            className={`icon-button ${soundEnabled ? 'icon-button-active' : ''}`}
            type="button"
            aria-label={soundEnabled ? '关闭音效' : '打开音效'}
            title={soundEnabled ? '关闭音效' : '打开音效'}
            onClick={onToggleSound}
          >
            {soundEnabled ? <SoundOnIcon /> : <SoundOffIcon />}
          </button>
          <button className="icon-button" type="button" aria-label="重新开始" title="重新开始" onClick={onRestart}>
            <RestartIcon />
          </button>
        </div>
      </header>

      <section className="play-stage" inert={game.over}>
        <aside className="control-panel" aria-label="操作面板">
          <div className="panel-card rotate-card">
            <span className="panel-label">旋转</span>
            <button
              className="rotate-button"
              type="button"
              onClick={onRotate}
              disabled={!selectedPieceId || draggingPieceId !== null}
            >
              <span className="rotate-icon"><RotateIcon /></span>
              <span className="rotate-copy">
                <strong>旋转方块</strong>
                <small>右键 / R 键</small>
              </span>
            </button>
          </div>

          <div className="panel-card guide-card">
            <span className="panel-label">如何游玩</span>
            <ul className="guide-list">
              <li>
                <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 4h14M3 10h14M3 16h14M4 3v14M10 3v14M16 3v14" /></svg>
                <span>填满整行或整列消除</span>
              </li>
              <li><BombIcon kind="normal" /><span>消线引爆周围 3×3 格，可连锁引爆</span></li>
              <li><BombIcon kind="star" /><span>双消升级下一颗炸弹至 5×5</span></li>
              <li><span className="guide-plus">+</span><span>每格 {POINTS_PER_CELL} 分，三步内再消可连击。全清再奖 {formatScore(CLEAR_BONUS)} 分</span></li>
            </ul>
          </div>

          <div className="panel-card stage-card">
            <div className="stage-card-head">
              <span className="panel-label">难度进度</span>
              <b>{progress}%</b>
            </div>
            <div className="stage-track" role="progressbar" aria-label="难度进度" aria-valuenow={progress}>
              <span style={{ width: `${progress}%` }} />
            </div>
            <p>第 {round} 回合 · 消线分 {formatScore(lineScore)}</p>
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
            selectedPiece={selectedPiece}
            previewPosition={previewPosition}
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
        <span>青色预览消除行列，金色预览爆炸范围</span>
        <span>最高分仅保存在当前浏览器</span>
      </footer>

      {draggingPiece && dragVisual && createPortal(
        <DragGhost piece={draggingPiece} visual={dragVisual} />,
        document.body,
      )}
    </main>
  )
}

function App() {
  const [screen, setScreen] = useState<Screen>('start')
  const [saveData, setSaveData] = useState<LocalGameData>(() => loadGameData())
  const [game, setGame] = useState(() => createGame())
  const [selectedPieceId, setSelectedPieceId] = useState<string | null>(null)
  const [previewPosition, setPreviewPosition] = useState<Position | null>(null)
  const [dragVisual, setDragVisual] = useState<DragVisual | null>(null)
  const { effects, pendingPoints, resetEffects, showEffect } = useClearEffects()
  const [roundStartHighScore, setRoundStartHighScore] = useState(0)
  const [sound] = useState(() => new GameSound())

  const boardRef = useRef<HTMLDivElement>(null)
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

  const startGame = useCallback(() => {
    if (saveData.soundEnabled) sound.enable()
    dragRef.current = null
    suppressClickRef.current = false
    suppressContextMenuRef.current = false
    setDragVisual(null)
    setPreviewPosition(null)
    commit(createGame())
    setSelectedPieceId(null)
    selectedPieceIdRef.current = null
    resetEffects()
    setRoundStartHighScore(saveData.highScore)
    setScreen('playing')
  }, [commit, resetEffects, saveData.highScore, saveData.soundEnabled, sound])

  const resolvePlacedPiece = useCallback((piece: Piece, position: Position) => {
    if (screen !== 'playing') return
    const previous = gameRef.current
    const move = playMove(previous, piece.instanceId, position)
    if (!move) return
    const { next, effect } = move
    commit(next)
    dragRef.current = null
    setSelectedPieceId(null)
    selectedPieceIdRef.current = null
    setPreviewPosition(null)
    setDragVisual(null)
    if (effect) showEffect(effect)
    if (next.score > roundStartHighScore || effect || next.over) {
      updateSaveData(current => ({
        ...current,
        highScore: Math.max(current.highScore, next.score),
        bestCombo: Math.max(current.bestCombo, next.bestCombo),
        totalLines: current.totalLines + (next.over ? next.lines : 0),
      }))
    }
    sound.place(effect, previous.score <= roundStartHighScore && next.score > roundStartHighScore)
  }, [commit, roundStartHighScore, screen, showEffect, sound, updateSaveData])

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
    if (drag && drag.pieceId === pieceId && drag.moved) {
      const { position, visual } = getDragVisual(
        rotatedPiece,
        drag.lastX,
        drag.lastY,
        gameRef.current.board,
        boardRef.current,
        drag.touch,
      )
      setPreviewPosition(position)
      setDragVisual(visual)
    }
  }, [commit, sound])

  const handleRotate = useCallback(() => {
    const pieceId = selectedPieceIdRef.current
    if (!pieceId) return
    rotatePiece(pieceId)
  }, [rotatePiece])

  const selectPiece = useCallback((piece: Piece) => {
    selectedPieceIdRef.current = piece.instanceId
    setSelectedPieceId(piece.instanceId)
    setPreviewPosition(null)
  }, [])

  const handlePiecePointerDown = useCallback((event: ReactPointerEvent<HTMLButtonElement>, piece: Piece) => {
    if (dragRef.current || gameRef.current.over) return
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.querySelector('.piece-shape')?.getAnimations().forEach(a => a.cancel())
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // Pointer capture can be unavailable in older embedded browsers.
    }
    selectedPieceIdRef.current = piece.instanceId
    setSelectedPieceId(piece.instanceId)
    setPreviewPosition(null)
    setDragVisual(null)
    dragRef.current = {
      pieceId: piece.instanceId,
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
  }, [])

  const handlePieceClick = useCallback((piece: Piece) => {
    if (dragRef.current || gameRef.current.over) return
    selectPiece(piece)
  }, [selectPiece])

  const clearDrag = useCallback(() => {
    const drag = dragRef.current
    if (!drag) return
    dragRef.current = null
    if (drag.captureTarget.hasPointerCapture?.(drag.pointerId)) {
      drag.captureTarget.releasePointerCapture(drag.pointerId)
    }
    setDragVisual(null)
    setPreviewPosition(null)
  }, [])

  const handlePieceLostPointerCapture = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.pointerId === dragRef.current?.pointerId && event.buttons === 0) clearDrag()
  }, [clearDrag])

  const handleCellClick = useCallback((position: Position) => {
    const pieceId = selectedPieceIdRef.current
    if (!pieceId || dragRef.current) return
    const piece = gameRef.current.pieces.find((candidate) => candidate.instanceId === pieceId)
    if (!piece) return
    resolvePlacedPiece(piece, getDropPositionFromCell(piece, position))
  }, [resolvePlacedPiece])

  useEffect(() => {
    if (screen !== 'playing') return

    const finishDrag = (event: MouseEvent) => {
      const drag = dragRef.current
      clearDrag()
      if (!drag?.moved) return

      suppressClickRef.current = true
      const piece = gameRef.current.pieces.find((candidate) => candidate.instanceId === drag.pieceId)
      if (!piece) return
      const { position, visual } = getDragVisual(piece, event.clientX, event.clientY, gameRef.current.board, boardRef.current, drag.touch)
      if (position && visual?.valid) resolvePlacedPiece(piece, position)
      else if (visual) returnToSlot(drag, visual)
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
      if (event.button !== 2 || event.pointerType !== 'mouse' || gameRef.current.over) return
      const drag = dragRef.current
      if (drag) {
        if (drag.pointerId !== event.pointerId || drag.rightHeld) return
        drag.rightHeld = true
      } else {
        if (!(event.target instanceof Element)) return
        const card = event.target.closest<HTMLElement>('[data-piece-id]')
        if (card) {
          const piece = gameRef.current.pieces.find((candidate) => candidate.instanceId === card.dataset.pieceId)
          if (!piece) return
          selectPiece(piece)
        } else if (!event.target.closest('.board-grid') || !selectedPieceIdRef.current) return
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
          rotatePiece(drag.pieceId)
          if (drag.moved) return // rotatePiece already refreshed the preview at lastX/lastY.
        }
      }
      if (drag.moved && event.cancelable) event.preventDefault()
      if (!drag.moved) {
        const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY)
        if (distance < DRAG_THRESHOLD) return
        drag.moved = true
      }
      const piece = gameRef.current.pieces.find((candidate) => candidate.instanceId === drag.pieceId)
      if (!piece) return
      const { position, visual } = getDragVisual(piece, drag.lastX, drag.lastY, gameRef.current.board, boardRef.current, drag.touch)
      setPreviewPosition(current => current?.row === position?.row && current?.column === position?.column ? current : position)
      setDragVisual(visual)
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
      window.removeEventListener('blur', clearDrag)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [clearDrag, handleRotate, resolvePlacedPiece, rotatePiece, screen, selectPiece])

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
        setPreviewPosition(null)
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
      previewPosition={previewPosition}
      effects={effects}
      displayScore={displayScore}
      highScore={roundStartHighScore}
      soundEnabled={saveData.soundEnabled}
      boardRef={boardRef}
      dragVisual={dragVisual}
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
