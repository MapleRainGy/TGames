import {
  BOARD_SIZE, BOMB_INTERVAL, PIECES_PER_ROUND, legalPlacements, resolvePlacement,
  type Board, type Bomb, type Piece, type PieceDefinition, type Placement,
} from './board.ts'

// Keyed by face colour so the same highlight follows a tile into every view.
export const PALETTE: Record<string, string> = {
  '#fccc68': '#ffe079',
  '#e93b75': '#f44a90',
  '#44b6c0': '#5ccbcd',
  '#ec642f': '#f97a3e',
  '#953ff1': '#a742f5',
  '#5b69ee': '#6f8ef9',
}

type Template = PieceDefinition & { weights: number[] }
const template = (id: string, label: string, rows: string[], weights: number[]): Template => ({
  id, label, weights,
  cells: rows.flatMap((line, row) => Array.from(line).flatMap((cell, column) =>
    cell === '#' ? [{ row, column }] : [])),
})

// Control points in effective rounds. Single-cell rescues are weighted separately.
const milestones = [0, 5, 14, 30, 50]
export const PIECES = [
  template('single', '单格', ['#'], [1, 0, 0, 0, 0]),
  template('line-2', '二连', ['##'], [12, 16, 12, 9, 7]),
  template('line-3', '三连', ['###'], [18, 20, 16, 12, 9]),
  template('line-4', '四连', ['####'], [28, 18, 13, 10, 8]),
  template('square-2', '方块', ['##', '##'], [30, 19, 14, 10, 8]),
  template('corner', '小拐角', ['#.', '##'], [8, 12, 12, 10, 8]),
  template('l-3', 'L 形', ['#.', '#.', '##'], [3, 7, 10, 10, 9]),
  template('t-4', 'T 形', ['###', '.#.'], [3, 7, 9, 10, 9]),
  template('rectangle-3x2', '矩形', ['###', '###'], [0, 0, 6, 9, 10]),
  template('line-5', '五连', ['#####'], [0, 0, 5, 8, 9]),
  template('s-4', 'S 形', ['.##', '##.'], [0, 0, 4, 7, 9]),
  template('z-4', 'Z 形', ['##.', '.##'], [0, 0, 4, 7, 9]),
  template('l-4', '长 L', ['#.', '#.', '#.', '##'], [0, 0, 2, 6, 9]),
  template('cross-5', '十字', ['.#.', '###', '.#.'], [0, 0, 1, 5, 8]),
  template('square-3', '大方块', ['###', '###', '###'], [0, 0, 1, 4, 7]),
]

const stages = ['热身', '成长', '策略', '高压']
const unit = (n: number) => Math.max(0, Math.min(1, n))
const smooth = (n: number) => unit(n) ** 2 * (3 - 2 * unit(n))

export function getDifficulty(moves: number, lineScore: number) {
  const rounds = moves / PIECES_PER_ROUND
  // A large early clear can never skip the opening five rounds.
  const progress = rounds + Math.min(lineScore / 1500, Math.max(0, rounds - 5) * .5)
  const stage = milestones.slice(1, -1).filter(n => progress >= n).length
  const fraction = unit((progress - milestones[stage]) / (milestones[stage + 1] - milestones[stage]))
  return { stage, label: stages[stage], fraction, round: Math.floor(rounds) + 1 }
}

type Choice = { template: Template; fits: number; clears: boolean; weight: number }

function assess(board: Board, moves: number, lineScore: number): Choice[] {
  const { stage, fraction } = getDifficulty(moves, lineScore)
  const t = smooth(fraction)
  const openRows = Array<number>(BOARD_SIZE).fill(0)
  const openCols = Array<number>(BOARD_SIZE).fill(0)
  let empty = 0
  board.forEach((line, row) => line.forEach((tile, column) => {
    if (!tile) { empty++; openRows[row]++; openCols[column]++ }
  }))
  const choices = PIECES.map(template => {
    let fits = 0
    let clears = 0
    for (const { shape, row, column } of legalPlacements(board, template)) {
      fits++
      // A legal footprint finishes a line iff it covers every remaining hole.
      let lines = 0
      for (let i = 0; i < shape.height; i++) if (openRows[row + i] === shape.rowSizes[i]) lines++
      for (let i = 0; i < shape.width; i++) if (openCols[column + i] === shape.columnSizes[i]) lines++
      clears = Math.max(clears, lines)
    }
    const w = template.weights
    return { template, fits, clears: clears > 0, weight: (w[stage] * (1 - t) + w[stage + 1] * t) * (clears > 1 ? 3 : 1) }
  })
  const spaces = choices.find(c => c.template.id === 'square-3')!.fits
  const fill = 1 - empty / (BOARD_SIZE ** 2)
  const pressure = Math.max(smooth((fill - .4) / .37), .82 * smooth(1 - spaces / 6))
  for (const choice of choices) {
    const { id, cells } = choice.template
    if (!choice.fits) choice.weight = 0
    else if (id === 'single') {
      // Rare in the opening. Later it only helps in fragmented or very full positions.
      if (pressure >= .8) choice.weight = (choice.clears ? 7 : 1.5) * pressure
    } else {
      if (cells.length <= 3) choice.weight *= 1 + pressure
      else if (cells.length >= 5 || id === 's-4' || id === 'z-4') choice.weight *= (1 - .9 * pressure) ** 2
      else if (id !== 'square-2') choice.weight *= 1 - .55 * pressure
      if (choice.clears) choice.weight *= 1.6 + 3 * pressure + (stage === 0 ? 6 * (1 - t) : 0)
    }
  }
  return choices
}

type Step = Placement & { pieceId: string }

// Try every order and distinct orientation. Only the last move needs no simulation.
export function findSolution(board: Board, pieces: Piece[]): Step[] | null {
  if (!pieces.length) return []
  const seen = new Set<Piece['cells']>()
  for (const piece of pieces) {
    if (seen.has(piece.cells)) continue
    seen.add(piece.cells)
    const rest = pieces.filter(other => other !== piece)
    for (const { row, column, rotation } of legalPlacements(board, piece)) {
      const step = { pieceId: piece.instanceId, row, column, rotation }
      if (!rest.length) return [step]
      const { clearedBoard } = resolvePlacement(board, { ...piece, rotation }, step)
      const suffix = findSolution(clearedBoard, rest)
      if (suffix) return [step, ...suffix]
    }
  }
  return null
}

function draw(choices: Choice[], selected: Template[], opening: number, random: () => number) {
  // Favour a simple eight-cell strip when the opening board has no direct clear.
  const regular = (p: Template) => p.id.startsWith('line-') || p.id === 'square-2'
  const squares = selected.length > 0 && selected.every(p => p.id === 'square-2')
  const strip = opening && !squares && selected.length === 2 && selected.every(regular) && !choices.some(c => c.clears)
  const width = (p: Template) => p.id === 'square-2' ? 2 : p.cells.length
  const gap = strip ? BOARD_SIZE - width(selected[0]) - width(selected[1]) : 0
  const weights = choices.map(({ template, weight, clears }) => {
    if (!selected.length && clears && template.id !== 'single') weight *= 1 + 5 * opening
    if (selected.includes(template)) weight *= template.id === 'single' ? 0 : .4
    // Don't strand a one-cell gap between a three and a four in a fresh strip.
    if (selected.length === 1 && regular(selected[0]) && regular(template)
      && !clears && width(selected[0]) + width(template) === BOARD_SIZE - 1) weight *= 1 - .94 * opening
    if (regular(template) && gap === width(template)) weight *= 1 + 36 * opening
    if (template.id === 'square-2' && squares) weight *= 1 + 8 * opening
    return weight
  })
  const total = weights.reduce((sum, w) => sum + w, 0)
  if (!total) return null
  let ticket = random() * total
  return choices.find((_, i) => (ticket -= weights[i]) < 0)?.template ?? null
}

function makePiece({ id, label, cells }: Template, moves: number, slot: number): Piece {
  return { id, label, cells, slot, instanceId: `${moves}-${slot}-${id}`, rotation: 0, color: '' }
}

function arm(piece: Piece, bomb: Bomb, random: () => number) {
  const index = Math.floor(random() * piece.cells.length)
  piece.cells = piece.cells.map((cell, i) => i === index ? { ...cell, bomb } : cell)
}

// A retry limit must never decide defeat. Search the whole catalogue, including
// unavailable-by-weight shapes, preferring a direct clear and then compact shapes.
// Once a line clears it contains room for both remaining dominoes, so a bomb on
// the first multi-cell piece cannot prevent a solution (it only opens more space).
function rescue(board: Board, choices: Choice[], moves: number, bomb: Bomb | undefined, random: () => number) {
  const lastResort = (choice: Choice) => choice.template.id === 'single' && !choice.weight
  const pool = choices.slice().sort((a, b) => Number(lastResort(a)) - Number(lastResort(b))
    || Number(b.clears) - Number(a.clears)
    || a.template.cells.length - b.template.cells.length)
  const path: Piece[] = []
  let best: Piece[] = []
  function search(current: Board, singleUsed: boolean, armed: boolean, cleared: boolean): boolean {
    if (path.length > best.length) best = path.slice()
    if (path.length === PIECES_PER_ROUND) return true
    for (const { template, fits } of pool) {
      if (!fits && !cleared) continue
      const single = template.id === 'single'
      if (single && singleUsed) continue
      const piece = makePiece(template, moves, path.length)
      if (bomb && !armed && !single) arm(piece, bomb, random)
      for (const { row, column, rotation } of legalPlacements(current, piece)) {
        path.push(piece)
        const { clearedBoard, lineCells } = resolvePlacement(current, { ...piece, rotation }, { row, column })
        if (search(clearedBoard, singleUsed || single, armed || !single, cleared || !!lineCells.length)) return true
        path.pop()
      }
    }
    return false
  }
  search(board, false, false, false)
  // Keep three slots even if only a prefix is physically playable.
  const domino = PIECES.find(p => p.id === 'line-2')!
  while (best.length < PIECES_PER_ROUND) best.push(makePiece(domino, moves, best.length))
  if (bomb && !best.some(p => p.cells.some(c => c.bomb))) arm(best.find(p => p.id !== 'single')!, bomb, random)
  return best
}

export function generatePieces(
  board: Board, lineScore: number, moves: number, starReady: boolean, random = Math.random,
): Piece[] {
  const choices = assess(board, moves, lineScore)
  const opening = 1 - smooth((moves / PIECES_PER_ROUND - 2) / 3)
  const bomb = moves % BOMB_INTERVAL === 0 ? (starReady ? 'star' : 'normal') : undefined
  let hand: Piece[] | undefined
  for (let attempt = 0; attempt < 4; attempt++) {
    const selected: Template[] = []
    while (selected.length < PIECES_PER_ROUND) {
      const next = draw(choices, selected, opening, random)
      if (!next) break
      selected.push(next)
    }
    if (selected.length < PIECES_PER_ROUND) break
    const pieces = selected.map((template, slot) => makePiece(template, moves, slot))
    if (bomb) {
      const candidates = pieces.filter(p => p.id !== 'single')
      arm(candidates[Math.floor(random() * candidates.length)], bomb, random)
    }
    if (findSolution(board, pieces)) {
      hand = pieces
      break
    }
  }
  hand ??= rescue(board, choices, moves, bomb, random)
  const colors = Object.keys(PALETTE)
  for (const piece of hand) {
    piece.color = colors.splice(Math.floor(random() * colors.length), 1)[0]
  }
  return hand
}
