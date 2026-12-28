import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PIECES, calculateScore, canAnyPieceBePlaced, createEmptyBoard, createGame,
  generatePieces, getDifficulty, getRotatedCells, playMove, resolvePlacement,
  CLEAR_BONUS, POINTS_PER_CELL, PALETTE,
} from '../src/game/game.ts'

const piece = id => ({ ...PIECES.find(p => p.id === id), instanceId: id, rotation: 0, slot: 0, color: Object.keys(PALETTE)[0] })
const tile = bomb => ({ color: '#aaa', pieceId: 'old', bomb })
const bombs = pieces => pieces.flatMap(p => p.cells.map(c => c.bomb).filter(Boolean))
const domino = () => .04
const at = (row, column) => ({ row, column })

test('首组与之后每九块一颗，避开单格，不改变模板和下组', () => {
  for (const value of [0, .2, .5, .99]) {
    for (let moves = 0; moves <= 36; moves += 3) {
      const pieces = generatePieces(createEmptyBoard(), 1800, moves, false, () => value)
      assert.equal(pieces.length, 3)
      assert.deepEqual(bombs(pieces), moves % 9 ? [] : ['normal'])
      const singles = pieces.filter(p => p.id === 'single')
      assert.ok(singles.length <= 1)
      assert.deepEqual(bombs(singles), [])
    }
  }
  assert.deepEqual(bombs(PIECES), [])
})

test('旋转时炸弹随原始格子移动，方形也可以换引爆位置', () => {
  const block = piece('square-2')
  block.cells = block.cells.map((cell, i) => i ? cell : { ...cell, bomb: 'star' })
  for (const [rotation, pos] of [at(0, 0), at(0, 1), at(1, 1), at(1, 0), at(0, 0)].entries()) {
    assert.deepEqual(getRotatedCells({ ...block, rotation }).find(c => c.bomb), { ...pos, bomb: 'star' })
  }
})

test('不消线时只埋弹，不扣多块或重复落子', () => {
  const game = createGame(domino)
  const id = game.pieces[0].instanceId
  const { next, effect } = playMove(game, id, at(0, 0))
  assert.equal(next.board[0][0].bomb, 'normal')
  assert.equal(game.board[0][0], null)
  assert.equal(effect, null)
  assert.equal(next.score, POINTS_PER_CELL * 2)
  assert.equal(playMove(next, id, at(2, 0)), null)
  assert.equal(playMove(next, next.pieces[0].instanceId, at(0, 1)), null)
  assert.equal(playMove(next, next.pieces[0].instanceId, at(1, 7)), null)
  assert.equal(next.moves, 1)
})

test('单行触发 3×3、斜邻 5×5、再诱爆，按波去重，预览与落子一致', () => {
  const game = createGame(domino)
  const b = game.board
  for (let c = 0; c < 7; c++) b[1][c] = tile()
  b[1][1] = tile('normal')
  b[1][2] = tile('normal')
  b[2][2] = tile('star')
  b[4][4] = tile('normal')
  b[5][5] = tile()
  b[6][5] = tile()
  const preview = resolvePlacement(b, piece('single'), at(1, 7))
  const { next, effect } = playMove({ ...game, pieces: [piece('single')] }, 'single', at(1, 7), () => .99)
  assert.deepEqual(effect.waves, preview.waves)
  assert.deepEqual(next.board, preview.clearedBoard)
  assert.equal(effect.lineCells.length, 8)
  assert.deepEqual(effect.waves.map(w => [w.centers.length, w.points]), [[2, 200], [1, 175], [1, 150]])
  assert.equal(preview.blastArea.has(5 * 8 + 5), true)
  assert.equal(preview.blastArea.has(6 * 8 + 5), false)
  assert.equal(next.board.flat().filter(Boolean).length, 1)
  assert.equal(next.score, 735)
  assert.equal(next.lineScore, 200)
  assert.equal(getDifficulty(next.moves, next.lineScore).stage, 0)
  assert.equal(next.combo, 1)
  assert.equal(next.starReady, false)
  assert.equal(b[4][4].bomb, 'normal')
})

test('普通和星形爆炸在中心、边角的范围正确，不跨边界', () => {
  for (const [kind, full, corner] of [['normal', 9, 4], ['star', 25, 9]]) {
    for (const pos of [at(3, 3), at(0, 0), at(7, 7)]) {
      const b = createEmptyBoard()
      b[pos.row].fill(tile())
      b[pos.row][pos.column] = tile(kind)
      const col = pos.column === 0 ? 7 : 0
      b[pos.row][col] = null
      const result = resolvePlacement(b, piece('single'), at(pos.row, col))
      assert.equal(result.blastArea.size, pos.row === 3 ? full : corner)
      assert.ok([...result.blastArea].every(i => i >= 0 && i < 64))
    }
  }
})

test('交叉双消只清 15 格，结算一次，待升级保留至下一颗且不增发', () => {
  const game = createGame(domino)
  for (let i = 1; i < 8; i++) game.board[0][i] = game.board[i][0] = tile()
  const block = piece('single')
  block.cells = [{ ...at(0, 0), bomb: 'normal' }]
  const { next, effect } = playMove({ ...game, moves: 2, pieces: [block] }, 'single', at(0, 0), domino)
  assert.equal(effect.lineCells.length, 15)
  assert.equal(effect.waves.length, 1)
  assert.equal(effect.waves[0].centers.length, 1)
  assert.equal(next.lines, 2)
  assert.equal(next.lineScore, 550)
  assert.equal(next.score, 660 + CLEAR_BONUS)
  assert.equal(effect.clearBonus, 1200)
  assert.equal(next.starReady, true)
  assert.deepEqual(bombs(next.pieces), [])
  const last = { ...next, moves: 8, pieces: [piece('single')] }
  const { next: upgraded } = playMove(last, 'single', at(0, 0), domino)
  assert.deepEqual(bombs(upgraded.pieces), ['star'])
  assert.equal(upgraded.starReady, false)
  assert.equal(upgraded.combo, 1)
  assert.equal(upgraded.comboMisses, 1)
  assert.equal(upgraded.bestCombo, 1)
  assert.equal(upgraded.score, 670 + CLEAR_BONUS)
  assert.deepEqual(bombs(playMove({ ...game, moves: 8, pieces: [block] }, 'single', at(0, 0), domino).next.pieces), ['star'])
})

test('多线奖励和连击倍率最高三倍，落子分与全清分独立', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(n => calculateScore(n, 1)), [0, 200, 550, 1000, 1550])
  assert.deepEqual([1, 2, 3, 4, 10, 11, 15].map(n => calculateScore(1, n)), [200, 240, 280, 320, 560, 600, 600])
  for (let n = 1; n <= 15; n++) {
    assert.ok(calculateScore(2, n) > calculateScore(1, n) + calculateScore(1, n + 1))
  }
  for (const shape of PIECES) {
    const { next, effect } = playMove({ ...createGame(), pieces: [piece(shape.id)] }, shape.id, at(0, 0))
    assert.equal(next.score, shape.cells.length * 10)
    assert.equal(next.lineScore, 0)
    assert.equal(effect, null)
  }
})

test('两次铺垫仍可接续连击，第三次未消才重置，非法操作不计入', () => {
  let g = createGame()
  const put = (row, clear) => {
    if (clear) for (let col = 0; col < 7; col++) g.board[row][col] = tile()
    const { next, effect } = playMove({ ...g, pieces: [piece('single')] }, 'single', at(row, 7), domino)
    g = next
    return effect
  }
  assert.equal(put(0, true).clearBonus, 1200)
  put(1, false)
  put(2, false)
  assert.equal(g.comboMisses, 2)
  assert.equal(playMove(g, g.pieces[0].instanceId, at(1, 7)), null)
  const effect = put(3, true)
  assert.equal(effect.clearBonus, 0)
  assert.equal(effect.linePoints, 240)
  assert.equal(g.lineScore, 440)
  assert.equal(g.combo, 2)
  assert.equal(g.comboMisses, 0)
  put(3, false)
  put(4, false)
  put(5, false)
  assert.equal(g.combo, 0)
  assert.equal(put(6, true).combo, 1)
  assert.equal(g.bestCombo, 2)
})

test('炸弹连锁完成全清，落子、消线、爆炸和全清奖励各结算一次', () => {
  const game = createGame()
  for (let c = 1; c < 8; c++) game.board[0][c] = tile()
  game.board[0][1] = tile('normal')
  game.board[1][2] = tile('star')
  game.board[3][4] = tile()
  const { next, effect } = playMove({ ...game, pieces: [piece('single')] }, 'single', at(0, 0))
  assert.equal(effect.waves.length, 2)
  assert.equal(effect.clearBonus, 1200)
  assert.equal(next.score, 10 + 200 + 100 + 175 + 1200)
  assert.equal(next.lineScore, 200)
  assert.deepEqual(next.board, createEmptyBoard())
})

test('无路可走才结束，旋转可放、爆炸后有空位时继续', () => {
  const board = createEmptyBoard()
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) if ((r + c) % 2) board[r][c] = tile()
  }
  const pieces = [piece('single'), piece('line-2')]
  assert.equal(canAnyPieceBePlaced(board, pieces.slice(1)), false)
  const { next } = playMove({ ...createGame(), board, pieces }, 'single', at(0, 0))
  assert.equal(next.over, true)
  assert.equal(playMove(next, 'line-2', at(0, 0)), null)
  const vertical = createEmptyBoard().map(row => row.fill(tile()))
  vertical[5][0] = vertical[6][0] = null
  assert.equal(canAnyPieceBePlaced(vertical, pieces.slice(1)), true)
  board[0].fill(tile())
  board[0][2] = tile('normal')
  board[0][0] = null
  const cleared = playMove({ ...createGame(), board, pieces: [piece('single'), piece('square-2')] }, 'single', at(0, 0))
  assert.equal(cleared.next.over, false)
})
