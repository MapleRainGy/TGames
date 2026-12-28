import test from 'node:test'
import assert from 'node:assert/strict'
import { dragLayout, projectDrag } from '../src/drag.ts'
import { BOARD_SIZE, PIECES, canPlacePiece, createEmptyBoard, getRotatedCells } from '../src/game/game.ts'

// Fractional origins, different horizontal/vertical pitch and a nonzero gap
// expose rounding errors that an integer-sized square board can hide.
const grid = {
  originX: 31.125, originY: 43.625, stepX: 42.625, stepY: 43.75,
  gapX: 2, gapY: 2, viewportHeight: 840,
}
const piece = (id, rotation = 0) => ({ ...PIECES.find(p => p.id === id), rotation })
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`)

test('所有形状和四个朝向均以浮层左上角就近取整，越界一格不吸回', () => {
  const empty = createEmptyBoard()
  for (const template of PIECES) {
    for (let rotation = 0; rotation < 4; rotation++) {
      const p = { ...template, rotation }
      const cells = getRotatedCells(p)
      const rows = Math.max(...cells.map(c => c.row)) + 1
      const cols = Math.max(...cells.map(c => c.column)) + 1
      const layout = dragLayout(p, grid, false)
      const width = cols * grid.stepX - grid.gapX, height = rows * grid.stepY - grid.gapY
      for (let r = -1; r <= BOARD_SIZE - rows + 1; r++) {
        for (let c = -1; c <= BOARD_SIZE - cols + 1; c++) {
          const x = grid.originX + (c + .49) * grid.stepX
          const y = grid.originY + (r - .49) * grid.stepY
          const result = projectDrag(layout, x + width / 2, y + height / 2)
          close(result.x, x)
          close(result.y, y)
          close(result.position.row, r)
          close(result.position.column, c)
          assert.equal(canPlacePiece(empty, p, result.position),
            r >= 0 && c >= 0 && r + rows <= BOARD_SIZE && c + cols <= BOARD_SIZE)
        }
      }
    }
  }
})

test('偶数宽高只在跨过半格时切换落点，亚像素移动保持一比一', () => {
  for (const id of ['line-2', 'square-2', 'line-4', 'rectangle-3x2']) {
    const layout = dragLayout(piece(id), grid, false)
    const x = grid.originX + layout.width / 2 + 2.5 * grid.stepX
    const y = grid.originY + layout.height / 2 + 3.5 * grid.stepY
    const a = projectDrag(layout, x - .125, y - .125)
    const b = projectDrag(layout, x + .125, y + .125)
    assert.deepEqual(a.position, { row: 3, column: 2 })
    assert.deepEqual(b.position, { row: 4, column: 3 })
    close(b.x - a.x, .25)
    close(b.y - a.y, .25)
  }
})

test('触屏抬升不改变水平对齐，矮屏底部可达且能继续拖出棋盘', () => {
  const short = { ...grid, viewportHeight: 408 }
  for (const rotation of [0, 1]) {
    const layout = dragLayout(piece('line-2', rotation), short, true)
    const x = grid.originX + layout.width / 2
    const top = projectDrag(layout, x, grid.originY + layout.height / 2 + layout.lift)
    close(top.x, grid.originX)
    close(top.y, grid.originY)
    const last = projectDrag(layout, x, short.viewportHeight - 12)
    assert.equal(last.position.row, rotation ? 6 : 7)
    const mid = projectDrag(layout, x - 1.25, short.viewportHeight - 120.75)
    close(last.x - mid.x, 1.25)
    close(last.y - mid.y, 108.75)
    const outside = projectDrag(layout, x, short.viewportHeight - 12 + grid.stepY)
    assert.equal(outside.position.row, last.position.row + 1)
  }
})
