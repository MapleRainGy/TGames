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
  color: string
  stage: 1 | 2 | 3
}

export type Piece = PieceDefinition & {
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

export type ClearEffect = {
  id: number
  rows: number[]
  columns: number[]
  lineCells: Hit[]
  waves: BlastWave[]
  combo: number
  linePoints: number
}

export type Game = {
  board: Board
  pieces: Piece[]
  moves: number
  score: number
  lineScore: number
  lines: number
  combo: number
  bestCombo: number
  starReady: boolean
  over: boolean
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
  lineScore: number,
  moves: number,
  starReady: boolean,
  random: () => number = Math.random,
): Piece[] => {
  const stage = getDifficultyStage(lineScore)
  const pool = PIECES.filter((piece) => piece.stage <= stage)
  let singleUsed = false
  const pieces: Piece[] = Array.from({ length: PIECES_PER_ROUND }, (_, index) => {
    const definition = pickPiece(pool, random, singleUsed)
    if (definition.id === 'single') singleUsed = true
    return {
      ...definition,
      instanceId: `${moves}-${index}-${definition.id}`,
      rotation: 0,
    }
  })
  if (moves % BOMB_INTERVAL === 0) {
    const candidates = pieces.filter(piece => piece.cells.length > 1)
    const piece = candidates[Math.floor(random() * candidates.length)]
    const cellIndex = Math.floor(random() * piece.cells.length)
    piece.cells = piece.cells.map((cell, i) => i === cellIndex
      ? { ...cell, bomb: starReady ? 'star' : 'normal' }
      : cell)
  }
  return pieces
}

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

export const calculateScore = (lines: number, combo: number): number => {
  if (!lines) return 0
  // Each additional line is worth 350, 450, 550, ... points.
  const base = 200 + (lines - 1) * (350 + 50 * (lines - 2))
  return base + Math.min(3, Math.max(0, combo - 1)) * 40
}

// Preview and drop share exactly the same resolution, including indirect explosions.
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

export const canAnyPieceBePlaced = (board: Board, pieces: Piece[]): boolean => pieces.some((piece) => {
  for (let rotation = 0; rotation < 4; rotation += 1) {
    const cells = rotateCells(piece.cells, rotation)
    for (let row = 0; row < BOARD_SIZE; row += 1) {
      for (let column = 0; column < BOARD_SIZE; column += 1) {
        if (cells.every(cell => board[row + cell.row]?.[column + cell.column] === null)) return true
      }
    }
  }
  return false
})

export const createGame = (random = Math.random): Game => ({
  board: createEmptyBoard(),
  pieces: generatePieces(0, 0, false, random),
  moves: 0, score: 0, lineScore: 0, combo: 0, bestCombo: 0, lines: 0,
  starReady: false, over: false,
})

export const playMove = (
  game: Game, pieceId: string, position: Position, random = Math.random,
): { next: Game; effect: ClearEffect | null } | null => {
  const piece = game.pieces.find(candidate => candidate.instanceId === pieceId)
  if (game.over || !piece || !canPlacePiece(game.board, piece, position)) return null

  const { clearedBoard: board, rows, columns, lineCells, waves } = resolvePlacement(game.board, piece, position)
  const count = rows.length + columns.length
  const combo = count ? game.combo + 1 : 0
  const linePoints = calculateScore(count, combo)
  const lineScore = game.lineScore + linePoints
  const score = game.score + linePoints + waves.reduce((sum, wave) => sum + wave.points, 0)
  const moves = game.moves + 1
  let pieces = game.pieces.filter(candidate => candidate !== piece)
  let starReady = game.starReady || count >= 2
  if (!pieces.length) {
    pieces = generatePieces(lineScore, moves, starReady, random)
    if (moves % BOMB_INTERVAL === 0) starReady = false
  }
  const next: Game = {
    board, pieces, moves, score, lineScore, combo, starReady,
    lines: game.lines + count, bestCombo: Math.max(game.bestCombo, combo),
    over: !canAnyPieceBePlaced(board, pieces),
  }
  const effect = count ? { id: moves, rows, columns, lineCells, waves, combo, linePoints } : null
  return { next, effect }
}
