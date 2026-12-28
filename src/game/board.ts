export const BOARD_SIZE = 8
export const PIECES_PER_ROUND = 3
export const BOMB_INTERVAL = PIECES_PER_ROUND * 3
export type Bomb = 'normal' | 'star'
export const BOMB_RADIUS = { normal: 1, star: 2 }

export type Position = {
  row: number
  column: number
}

export type PieceCell = Position & { bomb?: Bomb }

type Tile = {
  color: string
  pieceId: string
  bomb?: Bomb
}

export type Cell = Tile | null
export type Board = Cell[][]

export type PieceDefinition = {
  id: string
  label: string
  cells: PieceCell[]
}

export type Piece = PieceDefinition & {
  color: string
  slot: number
  instanceId: string
  rotation: number
}

export type Hit = Position & Tile
export type Explosion = Position & { bomb: Bomb }
export type BlastWave = {
  centers: Explosion[]
  cells: Hit[]
  points: number
}

export const createEmptyBoard = (): Board => Array.from(
  { length: BOARD_SIZE },
  () => Array<Cell>(BOARD_SIZE).fill(null),
)

const normalizeCells = (cells: PieceCell[]): PieceCell[] => {
  const minRow = Math.min(...cells.map((cell) => cell.row))
  const minColumn = Math.min(...cells.map((cell) => cell.column))
  return cells
    .map((cell) => ({ ...cell, row: cell.row - minRow, column: cell.column - minColumn }))
    .sort((a, b) => a.row - b.row || a.column - b.column)
}

export const rotateCells = (cells: PieceCell[], turns = 1): PieceCell[] => {
  let rotated = cells.map((cell) => ({ ...cell }))
  const count = ((turns % 4) + 4) % 4
  for (let index = 0; index < count; index += 1) {
    rotated = rotated.map((cell) => ({
      ...cell,
      row: cell.column,
      column: -cell.row,
    }))
  }
  return normalizeCells(rotated)
}

export const getRotatedCells = (piece: Piece) => rotateCells(piece.cells, piece.rotation)

export const getPieceCellsAt = (piece: Piece, position: Position): PieceCell[] => getRotatedCells(piece)
  .map((cell) => ({ ...cell, row: position.row + cell.row, column: position.column + cell.column }))

export const canPlacePiece = (board: Board, piece: Piece, position: Position): boolean => getPieceCellsAt(piece, position)
  .every(({ row, column }) => (
    row >= 0 && row < BOARD_SIZE && column >= 0 && column < BOARD_SIZE && !board[row][column]
  ))

export const placePiece = (board: Board, piece: Piece, position: Position): Board => {
  const nextBoard = board.map(row => row.slice())
  for (const cell of getPieceCellsAt(piece, position)) {
    nextBoard[cell.row][cell.column] = { color: piece.color, pieceId: piece.instanceId, bomb: cell.bomb }
  }
  return nextBoard
}

export const findCompletedLines = (board: Board) => {
  const rows = board
    .map((row, index) => row.every(Boolean) ? index : -1)
    .filter((index) => index >= 0)
  const columns = Array.from({ length: BOARD_SIZE }, (_, column) => (
    board.every((row) => Boolean(row[column])) ? column : -1
  )).filter((index) => index >= 0)
  return { rows, columns }
}

// Search, preview and drop share exactly the same resolution, including indirect explosions.
export const resolvePlacement = (board: Board, piece: Piece, position: Position) => {
  const clearedBoard = placePiece(board, piece, position)
  const { rows, columns } = findCompletedLines(clearedBoard)
  const lineCells: Hit[] = []
  const waves: BlastWave[] = []
  const blastArea = new Set<number>()
  let pending: Explosion[] = []

  // Removing on first contact also deduplicates intersections and overlapping bombs.
  const hit = (row: number, column: number, cells: Hit[]) => {
    const tile = clearedBoard[row][column]
    if (!tile) return
    clearedBoard[row][column] = null
    cells.push({ row, column, ...tile })
    if (tile.bomb) pending.push({ row, column, bomb: tile.bomb })
  }
  for (const row of rows) {
    for (let col = 0; col < BOARD_SIZE; col++) hit(row, col, lineCells)
  }
  for (const col of columns) {
    for (let row = 0; row < BOARD_SIZE; row++) hit(row, col, lineCells)
  }
  while (pending.length) {
    const centers = pending
    pending = []
    const cells: Hit[] = []
    let points = 0
    for (const center of centers) {
      points += (center.bomb === 'star' ? 150 : 100) + Math.min(3, waves.length) * 25
      const radius = BOMB_RADIUS[center.bomb]
      for (let r = Math.max(0, center.row - radius); r <= Math.min(BOARD_SIZE - 1, center.row + radius); r++) {
        for (let c = Math.max(0, center.column - radius); c <= Math.min(BOARD_SIZE - 1, center.column + radius); c++) {
          blastArea.add(r * BOARD_SIZE + c)
          hit(r, c, cells)
        }
      }
    }
    waves.push({ centers, cells, points })
  }
  return { clearedBoard, rows, columns, lineCells, waves, blastArea }
}

type Orientation = {
  rotation: number
  cells: PieceCell[]
  width: number
  height: number
  rowSizes: number[]
  columnSizes: number[]
}

// Templates stay immutable. A marked square needs four orientations even
// though all four have the same outline.
const cache = new WeakMap<PieceCell[], Orientation[]>()
const orientations = (cells: PieceCell[]) => {
  const cached = cache.get(cells)
  if (cached) return cached
  const seen = new Set<string>()
  const result: Orientation[] = []
  for (let rotation = 0; rotation < 4; rotation++) {
    const turned = rotateCells(cells, rotation)
    const key = turned.map(c => `${c.row}${c.column}${c.bomb ?? ''}`).join(',')
    if (seen.has(key)) continue
    seen.add(key)
    const rowSizes: number[] = []
    const columnSizes: number[] = []
    for (const { row, column } of turned) {
      rowSizes[row] = (rowSizes[row] ?? 0) + 1
      columnSizes[column] = (columnSizes[column] ?? 0) + 1
    }
    result.push({ rotation, cells: turned, width: columnSizes.length, height: rowSizes.length, rowSizes, columnSizes })
  }
  cache.set(cells, result)
  return result
}

export type Placement = Position & { rotation: number }

export function* legalPlacements(board: Board, piece: PieceDefinition) {
  for (const shape of orientations(piece.cells)) {
    for (let row = 0; row <= BOARD_SIZE - shape.height; row++) {
      for (let column = 0; column <= BOARD_SIZE - shape.width; column++) {
        if (shape.cells.every(c => !board[row + c.row][column + c.column])) {
          yield { row, column, rotation: shape.rotation, shape }
        }
      }
    }
  }
}

export const canAnyPieceBePlaced = (board: Board, pieces: Piece[]): boolean =>
  pieces.some(piece => !legalPlacements(board, piece).next().done)
