import { BOARD_SIZE, getRotatedCells, type Piece, type Position } from './game/board.ts'

export type BoardMetrics = {
  originX: number
  originY: number
  stepX: number
  stepY: number
  gapX: number
  gapY: number
  viewportHeight: number
}

// Average the fractional tracks across the whole grid. The grid's own box
// includes padding, so the first playable cell defines the origin.
export function measureBoard(grid: HTMLDivElement | null): BoardMetrics | null {
  const first = grid?.querySelector('[data-cell-index="0"]')
  const last = grid?.querySelector(`[data-cell-index="${BOARD_SIZE ** 2 - 1}"]`)
  if (!grid || !first || !last) return null
  const a = first.getBoundingClientRect()
  const b = last.getBoundingClientRect()
  const style = getComputedStyle(grid)
  const gapX = parseFloat(style.columnGap)
  const gapY = parseFloat(style.rowGap)
  if (!a.width || !a.height) return null
  return {
    originX: a.left, originY: a.top,
    stepX: (b.right - a.left + gapX) / BOARD_SIZE,
    stepY: (b.bottom - a.top + gapY) / BOARD_SIZE,
    gapX, gapY, viewportHeight: window.innerHeight,
  }
}

function dimensions(piece: Piece) {
  const cells = getRotatedCells(piece)
  return {
    rows: 1 + Math.max(...cells.map(c => c.row)),
    columns: 1 + Math.max(...cells.map(c => c.column)),
  }
}

// A keyboard/click selection targets the centre of a cell directly.
export function clickPosition(piece: Piece, cell: Position): Position {
  const { rows, columns } = dimensions(piece)
  return {
    row: Math.round(cell.row - (rows - 1) / 2),
    column: Math.round(cell.column - (columns - 1) / 2),
  }
}

export function dragLayout(piece: Piece, board: BoardMetrics, touch: boolean) {
  const { rows, columns } = dimensions(piece)
  const width = columns * board.stepX - board.gapX
  const height = rows * board.stepY - board.gapY
  // Pick a fixed lift that also lets the finger reach the last row on short
  // screens. Changing the offset while moving would change the drag speed.
  const lastCenter = board.originY + (BOARD_SIZE - rows) * board.stepY + height / 2
  const available = Math.max(0, board.viewportHeight - 12 - lastCenter)
  const lift = touch ? Math.min(available, 100, Math.max(48, board.stepY * (rows / 2 + .6))) : 0
  return { board, width, height, lift }
}

export type DragLayout = ReturnType<typeof dragLayout>

// Both painting and pointer-up use the unsnapped top-left of the full shape.
// Rounding affects only the candidate cell. Bounds and collisions are checked
// against the complete rotated piece by the game.
export function projectDrag(layout: DragLayout, clientX: number, clientY: number) {
  const { board, width, height, lift } = layout
  const x = clientX - width / 2
  const y = clientY - lift - height / 2
  const position = {
    row: Math.round((y - board.originY) / board.stepY),
    column: Math.round((x - board.originX) / board.stepX),
  }
  return { x, y, position }
}
