import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PALETTE, PIECES, canAnyPieceBePlaced, canPlacePiece, createEmptyBoard, createGame,
  findSolution, generatePieces, getDifficulty, playMove, resolvePlacement,
} from '../src/game/game.ts'

function seeded(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 2 ** 32
  }
}
const tile = bomb => ({ pieceId: 'old', color: '#aaa', bomb })
const piece = id => ({ ...PIECES.find(p => p.id === id), instanceId: id, color: '#aaa', rotation: 0 })
const islands = () => createEmptyBoard().map((row, i) => row.map((_, j) => (i + j) % 2 ? tile() : null))
const handOn = (board, random = () => .98) => generatePieces(board, 16000, 90, true, random)

// Replay the witness through the public placement API so an optimistic search
// that forgets rotations or fails to simulate a blast can't silently pass.
function replay(board, hand) {
  const steps = findSolution(board, hand)
  assert.equal(steps?.length, 3)
  const remaining = new Map(hand.map(p => [p.instanceId, p]))
  for (const step of steps) {
    const p = { ...remaining.get(step.pieceId), rotation: step.rotation }
    assert.ok(remaining.delete(step.pieceId))
    assert.ok(canPlacePiece(board, p, step))
    board = resolvePlacement(board, p, step).clearedBoard
  }
  return board
}

test('必须换序，先消一行引爆星形炸弹才能塞下大方块', () => {
  const board = islands()
  board[0].fill(tile())
  board[0][0] = null
  const hand = [piece('square-3'), piece('line-5'), piece('single')]
  assert.equal(findSolution(board, hand), null)
  board[0][3] = tile('star')
  board[2][5] = tile('normal')
  const before = structuredClone(board)
  assert.equal(findSolution(board, hand)[0].pieceId, 'single')
  replay(board, hand)
  assert.deepEqual(board, before)
  // Even a hostile random source must not prevent the catalogue search.
  for (const v of [0, .5, .999]) {
    const deal = handOn(board, () => v)
    assert.ok(deal.some(p => p.id === 'single'))
    assert.equal(deal.flatMap(p => p.cells).filter(c => c.bomb === 'star').length, 1)
    replay(board, deal)
  }
})

test('仅一格或两块可放时给出最长可走组合，彻底无空位才无牌可下', () => {
  const one = islands()
  const first = handOn(one)
  assert.equal(first.filter(p => p.id === 'single').length, 1)
  assert.equal(findSolution(one, first), null)
  assert.ok(canAnyPieceBePlaced(one, first))
  const two = islands()
  two[0][1] = null
  const second = handOn(two)
  assert.equal(findSolution(two, second), null)
  assert.ok(second.some((_, i) => findSolution(two, second.filter((_, j) => i !== j))))
  const full = createEmptyBoard().map(row => row.fill(tile()))
  assert.equal(canAnyPieceBePlaced(full, handOn(full)), false)
})

test('1200 轮半满、碎片化、拥挤、带弹残局，逐手重放完整解', () => {
  const rng = seeded(765)
  for (let i = 0; i < 1200; i++) {
    const density = [.42, .58, .76, .92][i % 4]
    const board = createEmptyBoard().map((row, r) => row.map((_, c) =>
      c === (r + i) % 8 || rng() > density ? null : tile(rng() < .08 ? (rng() < .6 ? 'normal' : 'star') : undefined)))
    // Three vertical dominoes fit as a last resort. The dealer can choose any shapes.
    const r = i % 7, c = i % 6
    for (const line of [r, r + 1]) board[line].fill(null, c, c + 3)
    const original = structuredClone(board)
    const hand = generatePieces(board, i * 25, (i % 80) * 3, i % 2 === 0, rng)
    assert.ok(canAnyPieceBePlaced(board, hand))
    assert.ok(hand.filter(p => p.id === 'single').length <= 1)
    assert.equal(new Set(hand.map(p => p.color)).size, 3)
    replay(board, hand)
    assert.deepEqual(board, original)
  }
})

test('6000 轮不预留矩形空区的随机残局，含只有消线后才有相邻空格的局面', () => {
  const rng = seeded(9286)
  let forced = 0
  for (let i = 0; i < 6000; i++) {
    const density = [.45, .65, .78, .95][i % 4]
    // Leave one hole per row and column to model a board after line resolution.
    const board = createEmptyBoard().map((row, r) => row.map((_, c) =>
      r === c || rng() > density ? null : tile()))
    const hand = generatePieces(board, 4500, 3 * (i % 90), i % 2 === 0, rng)
    assert.ok(canAnyPieceBePlaced(board, hand))
    if (!canAnyPieceBePlaced(board, [piece('line-2')])) {
      forced++
      assert.equal(hand.filter(p => p.id === 'single').length, 1)
    }
    replay(board, hand)
  }
  assert.ok(forced > 0)
})

test('连续实玩 600 轮，每次发牌读取清空后的棋盘，开局五轮可多次消线', () => {
  const rng = seeded(471)
  let lines = 0, multi = 0, combos = 0
  for (let i = 0; i < 60; i++) {
    let game = createGame(rng)
    for (let round = 0; round < 10; round++) {
      const steps = findSolution(game.board, game.pieces)
      assert.equal(steps?.length, 3)
      for (const step of steps) {
        const p = game.pieces.find(p => p.instanceId === step.pieceId)
        p.rotation = step.rotation
        const { next, effect } = playMove(game, p.instanceId, step, rng)
        assert.ok(next.score >= game.score + p.cells.length * 10)
        assert.equal(next.over, false)
        if (round < 5 && effect) {
          lines += next.lines - game.lines
          if (next.lines - game.lines > 1) multi++
          if (next.combo > 1) combos++
        }
        game = next
      }
    }
  }
  assert.ok(lines >= 60 * 3 && multi > 0 && combos > 60, JSON.stringify({ lines, multi, combos }))
})

test('同轮六色无放回抽取，单格、二连、三连都能独立呈现全部颜色', () => {
  const rng = seeded(23)
  const board = createEmptyBoard()
  const colors = Object.keys(PALETTE)
  assert.equal(colors.length, 6)
  assert.equal(new Set(Object.values(PALETTE)).size, 6)
  const samples = { single: new Set(), 'line-2': new Set(), 'line-3': new Set() }
  let singles = 0
  for (let i = 0; i < 1800; i++) {
    const hand = generatePieces(board, 0, 0, false, rng)
    assert.equal(new Set(hand.map(p => p.color)).size, 3)
    for (const p of hand) {
      assert.ok(PALETTE[p.color])
      samples[p.id]?.add(p.color)
      if (p.id === 'single') singles++
    }
  }
  assert.ok(singles < 180)
  for (const set of Object.values(samples)) assert.deepEqual(set, new Set(colors))
})

test('前五轮保护、平滑难度、开放棋盘逐步增加大块，碎片化时减少大块并倾向补线', () => {
  for (let moves = 0; moves < 15; moves++) assert.equal(getDifficulty(moves, 999999).stage, 0)
  assert.deepEqual([0, 15, 42, 90].map(m => getDifficulty(m, 0).stage), [0, 1, 2, 3])
  assert.ok(getDifficulty(30, 1800).fraction > getDifficulty(30, 0).fraction)
  for (const n of [500, 1500]) {
    assert.ok(getDifficulty(29, n).fraction - getDifficulty(29, n - 1).fraction < .001)
  }
  function sample(board, moves) {
    const rng = seeded(95)
    const counts = { large: 0, small: 0, single: 0, two: 0 }
    for (let i = 0; i < 400; i++) {
      for (const p of generatePieces(board, 5000, moves, false, rng)) {
        if (p.cells.length >= 5 || ['s-4', 'z-4'].includes(p.id)) counts.large++
        if (p.cells.length <= 3) counts.small++
        if (p.id === 'single') counts.single++
        if (p.id === 'line-2') counts.two++
      }
    }
    return counts
  }
  const open = createEmptyBoard()
  const early = sample(open, 12), mid = sample(open, 32), late = sample(open, 150)
  assert.equal(early.large, 0)
  assert.ok(mid.large > 0 && late.large > mid.large)
  assert.equal(late.single, 0)
  const broken = createEmptyBoard()
  for (const r of [2, 5]) for (const c of [2, 5]) broken[r][c] = tile()
  const tight = sample(broken, 150)
  assert.ok(tight.large < late.large / 3 && tight.small > late.small)
  const hole = createEmptyBoard()
  hole[0].fill(tile(), 0, 6)
  assert.ok(sample(hole, 150).two > late.two)
})
