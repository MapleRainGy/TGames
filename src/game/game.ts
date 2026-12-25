export const BOARD_SIZE = 8
export const PIECES_PER_ROUND = 3

export type Position = {
  row: number
  column: number
}

export type Cell = {
  color: string
  pieceId: string
} | null

export type Board = Cell[][]

export type PieceDefinition = {
  id: string
  label: string
  cells: Position[]
  color: string
  stage: 1 | 2 | 3
}

export type Piece = PieceDefinition & {
  instanceId: string
  rotation: number
}

export type PlacementResult = {
  placedBoard: Board
  clearedBoard: Board
  clearedCells: Position[]
  clearedLines: number
  clearedRows: number
  clearedColumns: number
}

export const PIECES: PieceDefinition[] = [
  { id: 'single', label: '单格', cells: [{ row: 0, column: 0 }], color: '#7ce5ff', stage: 1 },
  { id: 'line-2', label: '二连', cells: [{ row: 0, column: 0 }, { row: 0, column: 1 }], color: '#77d6ff', stage: 1 },
  { id: 'line-3', label: '三连', cells: [{ row: 0, column: 0 }, { row: 0, column: 1 }, { row: 0, column: 2 }], color: '#65c7ff', stage: 1 },
  { id: 'line-4', label: '四连', cells: [{ row: 0, column: 0 }, { row: 0, column: 1 }, { row: 0, column: 2 }, { row: 0, column: 3 }], color: '#4cb7ff', stage: 2 },
  { id: 'line-5', label: '五连', cells: [{ row: 0, column: 0 }, { row: 0, column: 1 }, { row: 0, column: 2 }, { row: 0, column: 3 }, { row: 0, column: 4 }], color: '#42a9ef', stage: 3 },
  { id: 'square-2', label: '方块', cells: [{ row: 0, column: 0 }, { row: 0, column: 1 }, { row: 1, column: 0 }, { row: 1, column: 1 }], color: '#9d8cff', stage: 1 },
  { id: 'rectangle-3x2', label: '矩形', cells: [{ row: 0, column: 0 }, { row: 0, column: 1 }, { row: 0, column: 2 }, { row: 1, column: 0 }, { row: 1, column: 1 }, { row: 1, column: 2 }], color: '#a78bfa', stage: 2 },
  { id: 'l-3', label: 'L形', cells: [{ row: 0, column: 0 }, { row: 1, column: 0 }, { row: 2, column: 0 }, { row: 2, column: 1 }], color: '#ffad6b', stage: 2 },
  { id: 'l-4', label: '长L', cells: [{ row: 0, column: 0 }, { row: 1, column: 0 }, { row: 2, column: 0 }, { row: 3, column: 0 }, { row: 3, column: 1 }], color: '#ff9561', stage: 3 },
  { id: 't-4', label: 'T形', cells: [{ row: 0, column: 0 }, { row: 0, column: 1 }, { row: 0, column: 2 }, { row: 1, column: 1 }], color: '#ff7eaa', stage: 2 },
  { id: 's-4', label: 'S形', cells: [{ row: 0, column: 1 }, { row: 0, column: 2 }, { row: 1, column: 0 }, { row: 1, column: 1 }], color: '#82d78e', stage: 3 },
  { id: 'z-4', label: 'Z形', cells: [{ row: 0, column: 0 }, { row: 0, column: 1 }, { row: 1, column: 1 }, { row: 1, column: 2 }], color: '#b7d66d', stage: 3 },
  { id: 'cross-5', label: '十字', cells: [{ row: 0, column: 1 }, { row: 1, column: 0 }, { row: 1, column: 1 }, { row: 1, column: 2 }, { row: 2, column: 1 }], color: '#ffd166', stage: 3 },
  { id: 'square-3', label: '大方块', cells: [
    { row: 0, column: 0 }, { row: 0, column: 1 }, { row: 0, column: 2 },
    { row: 1, column: 0 }, { row: 1, column: 1 }, { row: 1, column: 2 },
    { row: 2, column: 0 }, { row: 2, column: 1 }, { row: 2, column: 2 },
  ], color: '#ff6f91', stage: 3 },
]

const cloneBoard = (board: Board): Board => board.map((row) => row.map((cell) => cell ? { ...cell } : null))

export const createEmptyBoard = (): Board => Array.from(
  { length: BOARD_SIZE },
  () => Array<Cell>(BOARD_SIZE).fill(null),
)

const normalizeCells = (cells: Position[]): Position[] => {
  const minRow = Math.min(...cells.map((cell) => cell.row))
  const minColumn = Math.min(...cells.map((cell) => cell.column))
  return cells
    .map((cell) => ({ row: cell.row - minRow, column: cell.column - minColumn }))
    .sort((a, b) => a.row - b.row || a.column - b.column)
}

export const rotateCells = (cells: Position[], turns = 1): Position[] => {
  let rotated = cells.map((cell) => ({ ...cell }))
  const count = ((turns % 4) + 4) % 4
  for (let index = 0; index < count; index += 1) {
    const maxRow = Math.max(...rotated.map((cell) => cell.row))
    const maxColumn = Math.max(...rotated.map((cell) => cell.column))
    const size = Math.max(maxRow, maxColumn) + 1
    rotated = rotated.map((cell) => ({
      row: cell.column,
      column: size - 1 - cell.row,
    }))
    rotated = normalizeCells(rotated)
  }
  return normalizeCells(rotated)
}

export const getRotatedCells = (piece: Piece): Position[] => rotateCells(piece.cells, piece.rotation)

export const getDifficultyStage = (score: number): 1 | 2 | 3 => {
  if (score < 500) return 1
  if (score < 1500) return 2
  return 3
}

const pieceWeight = (piece: PieceDefinition) => piece.id === 'single' ? 0.25 : 1

const pickPiece = (pool: PieceDefinition[], random: () => number, singleUsed: boolean): PieceDefinition => {
  const eligible = pool.filter((piece) => piece.id !== 'single' || !singleUsed)
  const totalWeight = eligible.reduce((sum, piece) => sum + pieceWeight(piece), 0)
  let ticket = random() * totalWeight
  for (const piece of eligible) {
    ticket -= pieceWeight(piece)
    if (ticket < 0) return piece
  }
  return eligible[eligible.length - 1]
}

export const generatePieces = (
  score: number,
  random: () => number = Math.random,
  roundId = `${Date.now()}-${Math.floor(random() * 1_000_000)}`,
): Piece[] => {
  const stage = getDifficultyStage(score)
  const pool = PIECES.filter((piece) => piece.stage <= stage)
  let singleUsed = false
  return Array.from({ length: PIECES_PER_ROUND }, (_, index) => {
    const definition = pickPiece(pool, random, singleUsed)
    if (definition.id === 'single') singleUsed = true
    return {
      ...definition,
      instanceId: `${roundId}-${index}-${definition.id}`,
      rotation: 0,
    }
  })
}

export const getPieceCellsAt = (piece: Piece, position: Position): Position[] => getRotatedCells(piece)
  .map((cell) => ({ row: position.row + cell.row, column: position.column + cell.column }))

export const canPlacePiece = (board: Board, piece: Piece, position: Position): boolean => getPieceCellsAt(piece, position)
  .every(({ row, column }) => (
    row >= 0 && row < BOARD_SIZE && column >= 0 && column < BOARD_SIZE && !board[row][column]
  ))

export const placePiece = (board: Board, piece: Piece, position: Position): Board => {
  const nextBoard = cloneBoard(board)
  for (const cell of getPieceCellsAt(piece, position)) {
    nextBoard[cell.row][cell.column] = { color: piece.color, pieceId: piece.instanceId }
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

export const clearCompletedLines = (
  board: Board,
  rows: number[],
  columns: number[],
): { board: Board; cells: Position[] } => {
  const cleared = new Set<string>()
  for (const row of rows) {
    for (let column = 0; column < BOARD_SIZE; column += 1) cleared.add(`${row}:${column}`)
  }
  for (const column of columns) {
    for (let row = 0; row < BOARD_SIZE; row += 1) cleared.add(`${row}:${column}`)
  }
  const nextBoard = cloneBoard(board)
  for (const key of cleared) {
    const [row, column] = key.split(':').map(Number)
    nextBoard[row][column] = null
  }
  return {
    board: nextBoard,
    cells: Array.from(cleared, (key) => {
      const [row, column] = key.split(':').map(Number)
      return { row, column }
    }),
  }
}

export const resolvePlacement = (board: Board, piece: Piece, position: Position): PlacementResult => {
  const placedBoard = placePiece(board, piece, position)
  const { rows, columns } = findCompletedLines(placedBoard)
  const cleared = clearCompletedLines(placedBoard, rows, columns)
  return {
    placedBoard,
    clearedBoard: cleared.board,
    clearedCells: cleared.cells,
    clearedLines: rows.length + columns.length,
    clearedRows: rows.length,
    clearedColumns: columns.length,
  }
}

export const calculateScore = (clearedCells: number, clearedLines: number, combo: number): number => {
  if (clearedLines === 0) return 0
  return clearedCells * 10 + clearedLines ** 2 * 50 + combo * 100
}

export const canAnyPieceBePlaced = (board: Board, pieces: Piece[]): boolean => pieces.some((piece) => {
  for (let rotation = 0; rotation < 4; rotation += 1) {
    const rotatedPiece = { ...piece, rotation }
    for (let row = 0; row < BOARD_SIZE; row += 1) {
      for (let column = 0; column < BOARD_SIZE; column += 1) {
        if (canPlacePiece(board, rotatedPiece, { row, column })) return true
      }
    }
  }
  return false
})
