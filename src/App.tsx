import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, PointerEvent as ReactPointerEvent, RefObject } from 'react'
import { createPortal } from 'react-dom'
import {
  BOARD_SIZE,
  PIECES,
  type Board,
  type Piece,
  type Position,
  canAnyPieceBePlaced,
  canPlacePiece,
  calculateScore,
  createEmptyBoard,
  findCompletedLines,
  generatePieces,
  getDifficultyStage,
  getPieceCellsAt,
  getRotatedCells,
  placePiece,
  resolvePlacement,
} from './game/game'
import { loadGameData, saveGameData, type LocalGameData } from './storage/localSave'

type Screen = 'start' | 'playing' | 'game-over'

type DragState = {
  pieceId: string
  pointerId: number
  mouse: boolean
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

type DropTarget = {
  position: Position
  metrics: BoardMetrics
}

const DRAG_THRESHOLD = 5
const BOARD_MAGNET = 18
const CLICK_SUPPRESS_MS = 280
const STAGE_LABELS: Record<1 | 2 | 3, string> = {
  1: '基础',
  2: '进阶',
  3: '高压',
}
const STAGE_NOTES: Record<1 | 2 | 3, string> = {
  1: '用基础形状熟悉棋盘布局',
  2: '组合形状开始混入方块池',
  3: '高复杂度方块持续增加压力',
}
const DEMO_PIECE: Piece = {
  ...PIECES.find((piece) => piece.id === 't-4')!,
  instanceId: 'hero-demo-piece',
  rotation: 1,
}
const DEMO_ROWS = [
  '........',
  '..CC....',
  '.CCCC...',
  '.CCCC...',
  '....VVV.',
  '...VVVV.',
  'AA..VV..',
  'AA......',
]
const DEMO_COLORS: Record<string, string> = {
  C: '#73ddff',
  V: '#9b84ff',
  A: '#ffb16e',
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

const getDropTarget = (
  boardElement: HTMLDivElement | null,
  clientX: number,
  clientY: number,
  piece: Piece,
  measured?: BoardMetrics | null,
): DropTarget | null => {
  const metrics = measured ?? measureBoard(boardElement)
  if (!metrics) return null

  const nearBoard = (
    clientX >= metrics.left - BOARD_MAGNET
    && clientX <= metrics.right + BOARD_MAGNET
    && clientY >= metrics.top - BOARD_MAGNET
    && clientY <= metrics.bottom + BOARD_MAGNET
  )
  if (!nearBoard) return null

  const column = clamp(Math.floor((clientX - metrics.originX) / metrics.stepX), 0, BOARD_SIZE - 1)
  const row = clamp(Math.floor((clientY - metrics.originY) / metrics.stepY), 0, BOARD_SIZE - 1)
  return {
    position: getDropPositionFromCell(piece, { row, column }),
    metrics,
  }
}

const getDragVisual = (
  piece: Piece,
  clientX: number,
  clientY: number,
  board: Board,
  boardElement: HTMLDivElement | null,
): { position: Position | null; visual: DragVisual | null } => {
  const metrics = measureBoard(boardElement)
  if (!metrics) return { position: null, visual: null }

  const target = getDropTarget(boardElement, clientX, clientY, piece, metrics)
  if (target) {
    return {
      position: target.position,
      visual: {
        pieceId: piece.instanceId,
        x: target.metrics.originX + target.position.column * target.metrics.stepX,
        y: target.metrics.originY + target.position.row * target.metrics.stepY,
        cellWidth: target.metrics.cellWidth,
        cellHeight: target.metrics.cellHeight,
        gapX: target.metrics.gapX,
        gapY: target.metrics.gapY,
        snapped: true,
        valid: canPlacePiece(board, piece, target.position),
      },
    }
  }

  const { rows, columns } = getPieceDimensions(piece)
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
  const filledCells = new Set(cells.map((cell) => `${cell.row}:${cell.column}`))

  return (
    <span
      className={`piece-shape ${className}`}
      style={{
        gridTemplateColumns: `repeat(${columns}, var(--piece-cell-width))`,
        gridTemplateRows: `repeat(${rows}, var(--piece-cell-height))`,
      }}
    >
      {Array.from({ length: rows * columns }, (_, index) => {
        const row = Math.floor(index / columns)
        const column = index % columns
        const filled = filledCells.has(`${row}:${column}`)
        return (
          <span
            key={`${row}:${column}`}
            className={`piece-shape-cell ${filled ? 'piece-shape-cell-filled' : ''}`}
            style={filled ? { '--tile-color': piece.color } as CSSProperties : undefined}
          />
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
  clearingCells,
  onCellClick,
}: {
  board: Board
  boardRef: RefObject<HTMLDivElement | null>
  selectedPiece: Piece | null
  previewPosition: Position | null
  clearingCells: Set<string>
  onCellClick: (position: Position) => void
}) {
  const previewCells = useMemo(() => {
    if (!selectedPiece || !previewPosition) return new Set<string>()
    return new Set(getPieceCellsAt(selectedPiece, previewPosition).map((cell) => `${cell.row}:${cell.column}`))
  }, [previewPosition, selectedPiece])
  const previewValid = selectedPiece && previewPosition
    ? canPlacePiece(board, selectedPiece, previewPosition)
    : false
  const previewLines = useMemo(() => {
    if (!selectedPiece || !previewPosition || !previewValid) return null
    return findCompletedLines(placePiece(board, selectedPiece, previewPosition))
  }, [board, previewPosition, previewValid, selectedPiece])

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
          const willClear = previewLines?.rows.includes(rowIndex) || previewLines?.columns.includes(columnIndex)
          return (
            <button
              className={[
                'board-cell',
                cell ? 'board-cell-filled' : '',
                isPreview && previewValid ? 'board-cell-preview-valid' : '',
                isPreview && !previewValid ? 'board-cell-preview-invalid' : '',
                !isPreview && willClear ? 'board-cell-line-preview' : '',
                clearingCells.has(key) ? 'board-cell-clearing' : '',
              ].filter(Boolean).join(' ')}
              key={key}
              type="button"
              role="gridcell"
              data-cell-index={rowIndex * BOARD_SIZE + columnIndex}
              aria-label={`${rowIndex + 1}行${columnIndex + 1}列${cell ? '，已有方块' : '，空位'}`}
              onClick={() => onCellClick({ row: rowIndex, column: columnIndex })}
              style={cell ? { '--tile-color': cell.color } as CSSProperties : undefined}
            />
          )
        }))}
      </div>
    </div>
  )
}

function PieceCard({
  piece,
  index,
  selected,
  dragging,
  disabled,
  onPointerDown,
  onLostPointerCapture,
  onClick,
}: {
  piece: Piece
  index: number
  selected: boolean
  dragging: boolean
  disabled: boolean
  onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => void
  onLostPointerCapture: (event: ReactPointerEvent<HTMLButtonElement>) => void
  onClick: () => void
}) {
  return (
    <button
      className={`piece-card ${selected ? 'piece-card-selected' : ''} ${dragging ? 'piece-card-dragging' : ''}`}
      type="button"
      disabled={disabled}
      data-piece-id={piece.instanceId}
      aria-label={`选择${piece.label}方块`}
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
      <span className="piece-card-name">{piece.label}</span>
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
      <div className="cosmic-grid" aria-hidden="true" />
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
          <p className="hero-lede">在收紧的空间里，拼出下一道完整回路。</p>

          <div className="feature-row" aria-label="游戏特性">
            <span>8 × 8 棋盘</span>
            <span>行列消除</span>
            <span>动态难度</span>
            <span>本地最高分</span>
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

          <p className="hero-footnote">填满整行或整列自动消除。分数越高，方块组合越复杂。</p>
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
                  style={color ? { '--tile-color': color } as CSSProperties : undefined}
                />
              ))}
            </div>
          </div>
          <div className="demo-floating-piece">
            <PieceShape piece={DEMO_PIECE} />
          </div>
          <div className="demo-status"><span /> 连续消除中</div>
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
      <div className="cosmic-grid" aria-hidden="true" />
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

function PlayingScreen({
  board,
  pieces,
  selectedPieceId,
  previewPosition,
  clearingCells,
  score,
  highScore,
  combo,
  lines,
  soundEnabled,
  isResolving,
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
  board: Board
  pieces: Piece[]
  selectedPieceId: string | null
  previewPosition: Position | null
  clearingCells: Set<string>
  score: number
  highScore: number
  combo: number
  lines: number
  soundEnabled: boolean
  isResolving: boolean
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
  const selectedPiece = pieces.find((piece) => piece.instanceId === selectedPieceId) ?? null
  const draggingPiece = dragVisual ? pieces.find((piece) => piece.instanceId === dragVisual.pieceId) ?? null : null
  const draggingPieceId = dragVisual?.pieceId ?? null
  const stage = getDifficultyStage(score)

  return (
    <main className="screen game-screen">
      <div className="cosmic-grid" aria-hidden="true" />
      <div className="aurora aurora-a" aria-hidden="true" />
      <div className="aurora aurora-b" aria-hidden="true" />

      <header className="game-topbar">
        <Brand />
        <div className="hud" aria-label="对局信息">
          <div className="hud-item hud-item-primary">
            <span>分数</span>
            <strong>{formatScore(score)}</strong>
          </div>
          <div className="hud-item">
            <span>最高分</span>
            <strong>{formatScore(highScore)}</strong>
          </div>
          <div className="hud-item">
            <span>连击</span>
            <strong>{combo > 0 ? `×${combo}` : '—'}</strong>
          </div>
          <div className="hud-item">
            <span>消除</span>
            <strong>{lines}</strong>
          </div>
        </div>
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

      <section className="play-stage">
        <aside className="control-panel" aria-label="操作面板">
          <div className="panel-card rotate-card">
            <span className="panel-label">旋转</span>
            <button
              className="rotate-button"
              type="button"
              onClick={onRotate}
              disabled={!selectedPieceId || isResolving || draggingPieceId !== null}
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
              <li><b>01</b><span>拖动方块到棋盘</span></li>
              <li><b>02</b><span>拖动时点右键旋转</span></li>
              <li><b>03</b><span>填满整行或整列消除</span></li>
            </ul>
          </div>

          <div className="panel-card stage-card">
            <div className="stage-card-head">
              <span className="panel-label">难度阶段</span>
              <b>0{stage} / 03</b>
            </div>
            <div className="stage-track" aria-hidden="true">
              {[1, 2, 3].map((level) => <span key={level} className={level <= stage ? 'stage-segment-active' : ''} />)}
            </div>
            <p>{STAGE_NOTES[stage]}</p>
          </div>
        </aside>

        <div className="board-column">
          <div className="board-head">
            <div>
              <span className="panel-label">拉海洛方块</span>
              <strong>困难 · 无尽</strong>
            </div>
            <div className="board-tags">
              <span className="stage-pill">阶段 {stage} · {STAGE_LABELS[stage]}</span>
              <span className="line-pill">已消除 {lines} 线</span>
            </div>
          </div>

          <GameBoard
            board={board}
            boardRef={boardRef}
            selectedPiece={selectedPiece}
            previewPosition={previewPosition}
            clearingCells={clearingCells}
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
            <span className="dock-count">{pieces.length}<small>/3</small></span>
          </div>

          <div className="dock-list">
            {pieces.map((piece, index) => (
              <PieceCard
                key={piece.instanceId}
                piece={piece}
                index={index}
                selected={piece.instanceId === selectedPieceId}
                dragging={piece.instanceId === draggingPieceId}
                disabled={isResolving}
                onPointerDown={(event) => onPiecePointerDown(event, piece)}
                onLostPointerCapture={onPieceLostPointerCapture}
                onClick={() => onPieceClick(piece)}
              />
            ))}
          </div>

          <div className="dock-note"><span className="dock-note-dot" /> 分数提升后，方块会逐步变复杂</div>
        </aside>
      </section>

      <footer className="game-footer">
        <span>拖动时会高亮即将消除的行列</span>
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
  const [board, setBoard] = useState<Board>(() => createEmptyBoard())
  const [pieces, setPieces] = useState<Piece[]>(() => generatePieces(0))
  const [selectedPieceId, setSelectedPieceId] = useState<string | null>(null)
  const [previewPosition, setPreviewPosition] = useState<Position | null>(null)
  const [dragVisual, setDragVisual] = useState<DragVisual | null>(null)
  const [clearingCells, setClearingCells] = useState<Set<string>>(new Set())
  const [score, setScore] = useState(0)
  const [combo, setCombo] = useState(0)
  const [bestComboThisGame, setBestComboThisGame] = useState(0)
  const [lines, setLines] = useState(0)
  const [isResolving, setIsResolving] = useState(false)
  const [roundStartHighScore, setRoundStartHighScore] = useState(0)

  const boardRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<DragState | null>(null)
  const resolveTimerRef = useRef<number | null>(null)
  const lastDragEndRef = useRef(0)
  const suppressContextMenuRef = useRef(false)
  const piecesRef = useRef(pieces)
  const boardStateRef = useRef(board)
  const selectedPieceIdRef = useRef(selectedPieceId)
  const isResolvingRef = useRef(isResolving)

  piecesRef.current = pieces
  boardStateRef.current = board
  selectedPieceIdRef.current = selectedPieceId
  isResolvingRef.current = isResolving

  const updateSaveData = useCallback((updater: (current: LocalGameData) => LocalGameData) => {
    setSaveData((current) => {
      const updated = updater(current)
      saveGameData(updated)
      return updated
    })
  }, [])

  const clearResolveTimer = useCallback(() => {
    if (resolveTimerRef.current !== null) {
      window.clearTimeout(resolveTimerRef.current)
      resolveTimerRef.current = null
    }
  }, [])

  const startGame = useCallback(() => {
    clearResolveTimer()
    dragRef.current = null
    setDragVisual(null)
    setPreviewPosition(null)
    setBoard(createEmptyBoard())
    setPieces(generatePieces(0))
    setSelectedPieceId(null)
    selectedPieceIdRef.current = null
    setClearingCells(new Set())
    setScore(0)
    setCombo(0)
    setBestComboThisGame(0)
    setLines(0)
    setIsResolving(false)
    setRoundStartHighScore(saveData.highScore)
    setScreen('playing')
  }, [clearResolveTimer, saveData.highScore])

  const endGame = useCallback((finalScore: number, finalCombo: number, finalLines: number) => {
    updateSaveData((current) => ({
      ...current,
      highScore: Math.max(current.highScore, finalScore),
      bestCombo: Math.max(current.bestCombo, finalCombo),
      totalLines: current.totalLines + finalLines,
    }))
    setScreen('game-over')
  }, [updateSaveData])

  const resolvePlacedPiece = useCallback((piece: Piece, position: Position) => {
    if (isResolving || screen !== 'playing') return
    if (!canPlacePiece(board, piece, position)) return

    clearResolveTimer()
    const result = resolvePlacement(board, piece, position)
    const nextCombo = result.clearedLines > 0 ? combo + 1 : 0
    const scoreDelta = calculateScore(result.clearedCells.length, result.clearedLines, nextCombo)
    const nextScore = score + scoreDelta
    const remainingPieces = pieces.filter((candidate) => candidate.instanceId !== piece.instanceId)
    const nextPieces = remainingPieces.length > 0 ? remainingPieces : generatePieces(nextScore)
    const nextLines = lines + result.clearedLines
    const nextBestCombo = Math.max(bestComboThisGame, nextCombo)

    dragRef.current = null
    setSelectedPieceId(null)
    selectedPieceIdRef.current = null
    setPreviewPosition(null)
    setDragVisual(null)
    setScore(nextScore)
    setCombo(nextCombo)
    setBestComboThisGame(nextBestCombo)
    setLines(nextLines)
    updateSaveData((current) => ({
      ...current,
      highScore: Math.max(current.highScore, nextScore),
    }))

    if (result.clearedCells.length > 0) {
      setIsResolving(true)
      setBoard(result.placedBoard)
      setClearingCells(new Set(result.clearedCells.map((cell) => `${cell.row}:${cell.column}`)))
      resolveTimerRef.current = window.setTimeout(() => {
        resolveTimerRef.current = null
        setBoard(result.clearedBoard)
        setPieces(nextPieces)
        setClearingCells(new Set())
        setIsResolving(false)
        if (!canAnyPieceBePlaced(result.clearedBoard, nextPieces)) {
          endGame(nextScore, nextBestCombo, nextLines)
        }
      }, 300)
      return
    }

    setBoard(result.clearedBoard)
    setPieces(nextPieces)
    if (!canAnyPieceBePlaced(result.clearedBoard, nextPieces)) {
      endGame(nextScore, nextBestCombo, nextLines)
    }
  }, [bestComboThisGame, board, clearResolveTimer, combo, endGame, isResolving, lines, pieces, screen, score, updateSaveData])

  useEffect(() => () => clearResolveTimer(), [clearResolveTimer])

  const rotatePiece = useCallback((pieceId: string) => {
    const currentPieces = piecesRef.current
    const targetPiece = currentPieces.find((piece) => piece.instanceId === pieceId)
    if (!targetPiece) return

    const rotatedPiece = { ...targetPiece, rotation: (targetPiece.rotation + 1) % 4 }
    const nextPieces = currentPieces.map((piece) => (
      piece.instanceId === pieceId ? rotatedPiece : piece
    ))
    piecesRef.current = nextPieces
    setPieces(nextPieces)

    const drag = dragRef.current
    if (drag && drag.pieceId === pieceId && drag.moved) {
      const { position, visual } = getDragVisual(
        rotatedPiece,
        drag.lastX,
        drag.lastY,
        boardStateRef.current,
        boardRef.current,
      )
      setPreviewPosition(position)
      setDragVisual(visual)
    }
  }, [])

  const handleRotate = useCallback(() => {
    const pieceId = selectedPieceIdRef.current
    if (!pieceId || isResolvingRef.current) return
    rotatePiece(pieceId)
  }, [rotatePiece])

  const selectPiece = useCallback((piece: Piece) => {
    if (isResolving) return
    selectedPieceIdRef.current = piece.instanceId
    setSelectedPieceId(piece.instanceId)
    setPreviewPosition(null)
  }, [isResolving])

  const handlePiecePointerDown = useCallback((event: ReactPointerEvent<HTMLButtonElement>, piece: Piece) => {
    if (isResolving || dragRef.current) return
    if (event.button !== 0) return
    event.preventDefault()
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
      rightHeld: false,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      moved: false,
      captureTarget: event.currentTarget,
    }
  }, [isResolving])

  const handlePieceClick = useCallback((piece: Piece) => {
    if (isResolving || dragRef.current) return
    if (performance.now() - lastDragEndRef.current < CLICK_SUPPRESS_MS) return
    selectPiece(piece)
  }, [isResolving, selectPiece])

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
    if (isResolvingRef.current || !pieceId) return
    if (performance.now() - lastDragEndRef.current < CLICK_SUPPRESS_MS) return
    const piece = piecesRef.current.find((candidate) => candidate.instanceId === pieceId)
    if (!piece) return
    const targetPosition = getDropPositionFromCell(piece, position)
    if (canPlacePiece(boardStateRef.current, piece, targetPosition)) resolvePlacedPiece(piece, targetPosition)
  }, [resolvePlacedPiece])

  useEffect(() => {
    if (screen !== 'playing') return

    const finishDrag = (event: MouseEvent) => {
      const drag = dragRef.current
      clearDrag()
      if (!drag?.moved) return

      lastDragEndRef.current = performance.now()
      const piece = piecesRef.current.find((candidate) => candidate.instanceId === drag.pieceId)
      if (!piece) return
      const target = getDropTarget(boardRef.current, event.clientX, event.clientY, piece)
      if (target) resolvePlacedPiece(piece, target.position)
    }

    const handlePointerDown = (event: PointerEvent) => {
      suppressContextMenuRef.current = false
      if (event.button !== 2 || event.pointerType !== 'mouse' || isResolvingRef.current) return
      const drag = dragRef.current
      if (drag) {
        if (drag.pointerId !== event.pointerId || drag.rightHeld) return
        drag.rightHeld = true
      } else {
        if (!(event.target instanceof Element)) return
        const card = event.target.closest<HTMLElement>('[data-piece-id]')
        if (card) {
          const piece = piecesRef.current.find((candidate) => candidate.instanceId === card.dataset.pieceId)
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
      const piece = piecesRef.current.find((candidate) => candidate.instanceId === drag.pieceId)
      if (!piece) return
      const { position, visual } = getDragVisual(piece, drag.lastX, drag.lastY, boardStateRef.current, boardRef.current)
      setPreviewPosition(position)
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

    window.addEventListener('pointerdown', handlePointerDown, true)
    window.addEventListener('pointermove', handlePointerMove, { passive: false })
    window.addEventListener('pointerup', handlePointerUp)
    window.addEventListener('mouseup', handleMouseUp)
    window.addEventListener('pointercancel', handlePointerCancel)
    window.addEventListener('contextmenu', handleContextMenu, true)
    window.addEventListener('blur', clearDrag)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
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

  const toggleSound = () => updateSaveData((current) => ({
    ...current,
    soundEnabled: !current.soundEnabled,
  }))

  if (screen === 'start') return <StartScreen highScore={saveData.highScore} onStart={startGame} />
  if (screen === 'game-over') {
    return (
      <GameOverScreen
        score={score}
        highScore={saveData.highScore}
        lines={lines}
        combo={bestComboThisGame}
        isNewRecord={score > roundStartHighScore && score > 0}
        onRestart={startGame}
        onHome={() => setScreen('start')}
      />
    )
  }

  return (
    <PlayingScreen
      board={board}
      pieces={pieces}
      selectedPieceId={selectedPieceId}
      previewPosition={previewPosition}
      clearingCells={clearingCells}
      score={score}
      highScore={saveData.highScore}
      combo={combo}
      lines={lines}
      soundEnabled={saveData.soundEnabled}
      isResolving={isResolving}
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
