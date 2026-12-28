import {
  BOMB_INTERVAL, canAnyPieceBePlaced, canPlacePiece, createEmptyBoard, resolvePlacement,
  type BlastWave, type Board, type Hit, type Piece, type Position,
} from './board.ts'
import { generatePieces } from './deal.ts'

export * from './board.ts'
export * from './deal.ts'

export type ClearEffect = {
  id: number
  rows: number[]
  columns: number[]
  lineCells: Hit[]
  waves: BlastWave[]
  combo: number
  linePoints: number
  clearBonus: number
}

export type Game = {
  board: Board
  pieces: Piece[]
  moves: number
  score: number
  placementPoints: number
  lineScore: number
  lines: number
  combo: number
  comboMisses: number
  bestCombo: number
  starReady: boolean
  over: boolean
}

export const POINTS_PER_CELL = 10
export const CLEAR_BONUS = 1200
export const COMBO_WINDOW = 3

export const comboMultiplier = (combo: number) => 1 + Math.min(10, Math.max(0, combo - 1)) / 5

export const calculateScore = (lines: number, combo: number): number => {
  if (!lines) return 0
  const base = 200 + (lines - 1) * (350 + 50 * (lines - 2))
  return Math.round(base * comboMultiplier(combo))
}

export function createGame(random = Math.random): Game {
  const board = createEmptyBoard()
  return {
    board, pieces: generatePieces(board, 0, 0, false, random),
    moves: 0, score: 0, placementPoints: 0, lineScore: 0, combo: 0, comboMisses: 0, bestCombo: 0, lines: 0,
    starReady: false, over: false,
  }
}

export const playMove = (
  game: Game, pieceId: string, position: Position, random = Math.random,
): { next: Game; effect: ClearEffect | null } | null => {
  const piece = game.pieces.find(candidate => candidate.instanceId === pieceId)
  if (game.over || !piece || !canPlacePiece(game.board, piece, position)) return null

  const { clearedBoard: board, rows, columns, lineCells, waves } = resolvePlacement(game.board, piece, position)
  const count = rows.length + columns.length
  const misses = count ? 0 : game.comboMisses + 1
  const combo = count ? game.combo + 1 : misses < COMBO_WINDOW ? game.combo : 0
  const linePoints = calculateScore(count, combo)
  const lineScore = game.lineScore + linePoints
  const clearBonus = count && board.every(row => row.every(cell => !cell)) ? CLEAR_BONUS : 0
  const placementPoints = piece.cells.length * POINTS_PER_CELL
  const score = game.score + placementPoints + linePoints + clearBonus
    + waves.reduce((sum, wave) => sum + wave.points, 0)
  const moves = game.moves + 1
  let pieces = game.pieces.filter(candidate => candidate !== piece)
  let starReady = game.starReady || count >= 2
  if (!pieces.length) {
    pieces = generatePieces(board, lineScore, moves, starReady, random)
    if (moves % BOMB_INTERVAL === 0) starReady = false
  }
  const next: Game = {
    board, pieces, moves, score, placementPoints, lineScore, combo, comboMisses: combo ? misses : 0, starReady,
    lines: game.lines + count, bestCombo: Math.max(game.bestCombo, combo),
    over: !canAnyPieceBePlaced(board, pieces),
  }
  const effect = count ? { id: moves, rows, columns, lineCells, waves, combo, linePoints, clearBonus } : null
  return { next, effect }
}
