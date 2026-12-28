// node tests/simulate.mjs [games per strategy] [round limit] [strategies...]
import {
  BOARD_SIZE, PIECES_PER_ROUND, createGame, findSolution, legalPlacements, playMove,
} from '../src/game/game.ts'

const [, , gamesArg = '200', roundsArg = '1000', ...requested] = process.argv
const games = Number(gamesArg), rounds = Number(roundsArg)
const policies = ['random', 'first', 'clear', 'pack', 'plan']
if (![games, rounds].every(n => Number.isSafeInteger(n) && n > 0) ||
    requested.some(name => !policies.includes(name))) {
  throw new Error('请指定正整数局数、回合数和可选策略 ' + policies.join(' / '))
}

function seeded(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2 ** 32
  }
}

// Pick uniformly among equal candidates. Only "plan" sees the solver's answer.
function pick({ board, pieces }, policy, random) {
  const rows = Array(BOARD_SIZE).fill(0), cols = rows.slice()
  if (policy === 'clear' || policy === 'pack') {
    board.forEach((line, i) => line.forEach((cell, j) => {
      if (!cell) { rows[i]++; cols[j]++ }
    }))
  }
  let best = -1, ties = 0, choice
  for (const p of pieces) {
    for (const { shape, row, column, rotation } of legalPlacements(board, p)) {
      const step = { pieceId: p.instanceId, row, column, rotation }
      if (policy === 'first') return step
      let weight = 0
      if (policy !== 'random') {
        for (let i = 0; i < shape.height; i++) weight += rows[row + i] === shape.rowSizes[i]
        for (let i = 0; i < shape.width; i++) weight += cols[column + i] === shape.columnSizes[i]
      }
      if (policy === 'pack') {
        weight *= 100
        for (const cell of shape.cells) {
          const x = row + cell.row, y = column + cell.column
          weight += (x === 0 || !!board[x - 1][y]) + (x === BOARD_SIZE - 1 || !!board[x + 1][y]) +
            (y === 0 || !!board[x][y - 1]) + (y === BOARD_SIZE - 1 || !!board[x][y + 1])
        }
      }
      if (weight > best) { best = weight; ties = 0 }
      if (weight === best && (++ties === 1 || random() < 1 / ties)) choice = step
    }
  }
  return choice
}

function simulate(policy, index) {
  // The dealer's random stream must be independent of tie-breaking.
  const deal = seeded(1270982 + Math.imul(index, 1372883))
  const tie = seeded(301203 + Math.imul(index, 122109))
  let game = createGame(deal), path, hands = 0, partial = 0
  while (!game.over && game.moves < rounds * PIECES_PER_ROUND) {
    if (game.pieces.length === PIECES_PER_ROUND) {
      hands++
      path = findSolution(game.board, game.pieces)
      if (!path) partial++
    }
    const step = policy === 'plan' && path
      ? path[game.moves % PIECES_PER_ROUND]
      : pick(game, policy === 'plan' ? 'first' : policy, tie)
    const p = game.pieces.find(p => p.instanceId === step.pieceId)
    p.rotation = step.rotation
    game = playMove(game, p.instanceId, step, deal).next
  }
  return { moves: game.moves, hands, partial, capped: !game.over, deadDeal: game.over && game.pieces.length === PIECES_PER_ROUND }
}

for (const policy of requested.length ? requested : policies) {
  const results = Array.from({ length: games }, (_, i) => simulate(policy, i)).sort((a, b) => a.moves - b.moves)
  const median = (results[Math.floor((games - 1) / 2)].moves + results[Math.floor(games / 2)].moves) / 2
  const sum = key => results.reduce((total, game) => total + game[key], 0)
  const reached = {}
  for (const n of [5, 15, 30, 60, 100, 200, 500, 1000]) {
    if (n <= rounds) reached[n] = results.filter(game => game.moves >= n * PIECES_PER_ROUND).length
  }
  console.log(JSON.stringify({ policy, games, rounds, median, reached, capped: sum('capped'),
    hands: sum('hands'), partial: sum('partial'), deadDeals: sum('deadDeal') }))
}
