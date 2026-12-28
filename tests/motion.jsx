import { StrictMode, createRef, useImperativeHandle, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { GameBoard, ScoreHud } from '../src/App'
import { paintImpact } from '../src/impact'
import { blastTime, SWEEP_MS } from '../src/game/feedback'
import { useBoardEffects } from '../src/BoardEffects'
import { PIECES, createEmptyBoard, createGame, playMove } from '../src/game/game'

// Drive the real board, timers and placement rules with reproducible endgames.
function Scene({ initial, controls }) {
  const [board, setBoard] = useState(initial)
  const grid = useRef(null)
  const { placement, effects, showPlacement } = useBoardEffects()
  useImperativeHandle(controls, () => ({
    grid,
    place(id, move) {
      setBoard(move.next.board)
      showPlacement(id, move.effect)
    },
  }))
  return <GameBoard board={board} boardRef={grid} placement={placement} effects={effects} onCellClick={() => {}} />
}

function scenario(name, lines, chain = false, perfect = false, rapid = false) {
  const board = createEmptyBoard()
  const old = bomb => ({ pieceId: 'old', color: '#44b6c0', bomb })
  for (let r = 0; r < lines; r++) board[r].fill(old(), 0, perfect ? 6 : 7)
  if (!perfect) board[7][0] = old()
  if (chain) {
    board[0][2] = old('normal')
    board[1][3] = old('normal')
    board[2][4] = old('normal')
  }
  if (rapid) {
    board[0][1] = old('normal') // The older explosion outlasts the next clear.
    for (const r of [4, 5]) board[r].fill(old(), 0, 7)
  }
  const line = (length, slot, vertical) => ({
    ...PIECES.find(p => p.id === 'line-' + length), color: '#fccc68',
    slot, instanceId: 'step-' + slot, rotation: vertical ? 1 : 0,
  })
  const pieces = [line(lines + 1, 0, !perfect), line(rapid ? 3 : 2, 1, rapid), line(2, 2, false)]
  const game = { ...createGame(() => .25), board, pieces }
  return { name, game, lines, chain, perfect, rapid, controls: createRef() }
}

export async function checkBoardMotion(check, report) {
  const reused = scenario('同一行连续消除', 1)
  for (const piece of reused.game.pieces.slice(1)) Object.assign(piece, PIECES.find(p => p.id === 'line-4'))
  const high = scenario('四连击和星形炸弹', 1)
  high.game.combo = 3
  high.game.board[0][3] = { ...high.game.board[0][3], bomb: 'star' }
  const scenes = [reused, high,
    scenario('双消', 2), scenario('三消', 3), scenario('炸弹连爆', 1, true),
    scenario('全清', 1, false, true), scenario('连续双消', 2, false, false, true),
  ]
  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;left:-400px;top:0;width:317px;pointer-events:none'
  document.body.append(host)
  const root = createRoot(host)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const events = []
  const animate = Element.prototype.animate
  Element.prototype.animate = function (...args) {
    const a = animate.apply(this, args)
    if (host.contains(this)) events.push({ target: this, animation: a, id: a.id })
    return a
  }
  const cssStarts = []
  host.addEventListener('animationstart', e => {
    if (e.target.matches('.board-paint, .board-paint > .tile-face, .board-cell')) cssStarts.push(e.animationName)
  })
  const geometry = s => JSON.stringify(s.controls.current.grid.current.measure())
  const run = (s, row, column, lines) => {
    const id = s.game.pieces[0].instanceId
    const move = playMove(s.game, id, { row, column })
    const effect = move.effect
    check(move.next.lines - s.game.lines === lines, s.name + ' 场景消线数错误')
    if (!s.game.moves) {
      if (s.chain) check(effect.waves.length === 3, '连爆场景未触发三波爆炸')
      check(!!effect.clearBonus === s.perfect, s.name + ' 全清状态错误')
    }
    s.game = move.next
    const eventOffset = events.length
    flushSync(() => s.controls.current.place(id, move))
    const current = events.slice(eventOffset)
    check(!current.some(e => e.target === s.paint), s.name + ' 绘制层不应有震动动画')
    const land = current.filter(e => e.id === 'land')
    const fresh = [...s.paint.querySelectorAll('[data-tile-piece]')].filter(t => t.dataset.tilePiece === id)
    check(fresh.length === move.next.placementPoints / 10, '遗漏新放下或即刻消除的格子')
    check(land.length === (reduced ? 0 : fresh.length) && land.every((e, i) =>
      e.target === fresh[i] && e.animation.effect.getTiming().duration === 150),
    s.name + ' 未仅对新放下的方块回弹一次')
    const impact = current.filter(e => e.id === 'impact')
    const strong = lines >= 2 || effect?.combo >= 3 || effect?.clearBonus || s.chain
    check(impact.length === (!reduced && strong ? 1 : 0), s.name + ' 外框冲击次数错误')
    if (impact.length) {
      const { target, animation } = impact[0]
      const timing = animation.effect.getTiming()
      check(target.matches('.board-rim') && timing.duration >= 160 && timing.duration <= 220 &&
        timing.iterations === 1 && target.getAnimations().length === 1, '外框冲击未隔离或有叠加')
      animation.currentTime = timing.duration * .16
      const dy = new DOMMatrix(getComputedStyle(target).transform).m42
      check(dy >= 1.9 && dy <= 5, s.name + ' 外框冲击幅度错误 ' + dy)
    }
    check(getComputedStyle(s.paint).transform === 'none' && geometry(s) === s.geometry, '消除改变棋盘坐标')
    for (const tile of s.paint.querySelectorAll(':scope > .tile-face')) {
      if (tile.dataset.tilePiece === id) continue
      check(getComputedStyle(tile).transform === 'none' && !tile.getAnimations().length, '旧格出现回弹或闪光')
    }
    if (!lines) return
    const fx = s.paint.querySelector('.fx-board:last-child')
    check(fx.querySelectorAll('.fx-beam').length === lines, '光束数量错误')
    check(!!fx.querySelector('.fx-halo') === (lines >= 2 || !!effect.clearBonus), '内圈脉冲条件错误')
    const shards = [...fx.querySelectorAll(':scope > .fx-shard')]
    check(shards.length === lines * 8, '缺少待炸裂的砖面')
    const combo = fx.querySelector('.fx-combo')
    check(effect.combo < 2 ? !combo : combo?.textContent === 'COMBO ×' + effect.combo, '连击徽章错误')
    check(!!fx.querySelector('.fx-banner') === (effect.combo >= 4 || lines >= 3 || !!effect.clearBonus), '吉祥物显示条件错误')
    if (s.chain) check(fx.querySelector('.fx-title')?.textContent === '连爆 ×3', '连爆次数错误')
    if (reduced) {
      check(!s.paint.querySelector('.fx-debris').clientWidth && !fx.getAnimations({ subtree: true }).length &&
        getComputedStyle(fx.querySelector('.fx-points')).opacity === '1', '减少动态效果时未降级为静态计分')
      return
    }
    const beam = fx.querySelector('.fx-beam')
    const start = getComputedStyle(beam, '::before'), end = getComputedStyle(beam, '::after')
    check(start.animationName === 'rim-light' && parseFloat(start.animationDelay) === 0 &&
      parseFloat(end.animationDelay) > 0 && parseFloat(end.animationDelay) < .15, '边框没有依次点亮两端')
    const fracture = shards.map(node => node.firstElementChild.getAnimations()[0])
    for (const animation of fracture) {
      const { delay, duration } = animation.effect.getTiming()
      check(delay >= 45 && delay + duration <= 180, '砖面炸裂时间不正确')
      animation.currentTime = delay + duration * .53
      check(new DOMMatrix(getComputedStyle(animation.effect.target).transform).a >= 1.11, '砖面未鼓胀')
      animation.currentTime = 180
      check(getComputedStyle(animation.effect.target).opacity === '0', '炸裂后仍残留旧砖面')
    }
    check(s.paint.querySelector('.fx-debris').width > 0, '没有碎片绘制层')
    const pop = fx.querySelector('.fx-points').getAnimations()[0].effect.getKeyframes()
    check(pop[0].transform === 'scale(0.45)' && pop[1].transform === 'scale(1.22)' &&
      pop.at(-1).transform === 'scale(1)', '加分弹性缩放错误')
    for (const [i, charge] of [...fx.querySelectorAll('.fx-charge')].entries()) {
      const ignite = charge.querySelector('img').getAnimations()[0].effect.getTiming()
      check(ignite.duration === 90 && Math.abs(ignite.delay + ignite.duration - blastTime(i, effect)) < .01,
        '蓄能与冲击波时间不同步')
    }
  }
  try {
    flushSync(() => root.render(<StrictMode>{scenes.map(s =>
      <Scene key={s.name} initial={s.game.board} controls={s.controls} />
    )}<ScoreHud game={{ ...scenes[0].game, moves: 300 }} target={0} best={0}
        effect={{ id: 1, rows: [1], columns: [], combo: 8, waves: [], clearBonus: 0 }} /></StrictMode>))
    check(!events.length, '加载棋盘时旧方块不应回弹')
    check(host.querySelector('.stage-track').ariaValueNow === '100' && host.querySelector('.stage-check.reached'), '挑战阶段没有达标')
    check(host.querySelector('.praise').textContent === 'Combo!', '高阶连击缺少好评')
    const layers = host.querySelectorAll('.board-paint')
    for (const [i, s] of scenes.entries()) {
      s.paint = layers[i]
      s.geometry = geometry(s)
      run(s, 0, s.perfect ? 6 : 7, s.lines)
      if (s.rapid) run(s, 4, 7, 2)
      if (s === reused) {
        run(s, 0, 0, 0)
        run(s, 0, 4, 1)
        check(s.paint.querySelectorAll('.fx-shard').length === 8, '同一区域再次消除时旧砖面重新出现')
      }
      if (s.perfect) run(s, 0, 0, 0) // Reuse cleared cells before the callout expires.
    }
    const remaining = scenes.find(s => s.perfect).paint.querySelectorAll('.fx-shard')
    check(remaining.length === 6 && [...remaining].every(el => Number(el.style.gridColumnStart) > 2), '已复用格子仍被旧砖面覆盖')
    check(host.querySelectorAll('.fx-board').length === 9, '快速连续消除没有重叠播放')
    for (const s of scenes) check(s.paint.querySelectorAll('canvas').length === 1, '叠加消除重复分配画布')
    const count = events.length
    await new Promise(resolve => setTimeout(resolve, 930))
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    check(!host.querySelector('.fx-board'), '消除结束后仍残留特效')
    check(events.length === count && !cssStarts.length, '消除卸载时重播了落地或震动')
    for (const s of scenes) {
      const canvas = s.paint.querySelector('canvas')
      if (!reduced) {
        const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
        check(!pixels.data.some(Boolean), '消除结束后画布仍残留像素')
      }
      check(!s.paint.closest('.board-frame').getAnimations({ subtree: true }).length, s.name + ' 结束后仍有动画')
      check(geometry(s) === s.geometry && getComputedStyle(s.paint).transform === 'none', '消除后棋盘位移')
      for (const tile of s.paint.querySelectorAll('.tile-face')) {
        const style = getComputedStyle(tile)
        check(style.transform === 'none' && style.filter === 'none', s.name + ' 残留格仍在跳动或闪光')
        const cell = s.paint.parentElement.querySelector('[data-cell-index="' + tile.dataset.tileIndex + '"]')
        const a = cell.getBoundingClientRect(), b = tile.getBoundingClientRect()
        check(['x','y','width','height'].every(k => Math.abs(a[k] - b[k]) < .05), '绘制层和落点格子不重合')
      }
    }
    if (!reduced) checkImpact(check)
    report('通过 · 双消、三消、三波连爆、全清后复用和连续双消，星弹、落地独立回弹、外框单次冲击和格点静止')
  } finally {
    Element.prototype.animate = animate
    root.unmount()
    host.remove()
  }
}

// Sample pixels, not wall-clock animation progress, so slow and high-refresh
// devices check the same flash, sweep, charged core and expanding ring.
function checkImpact(check) {
  const canvas = document.createElement('canvas')
  const pitch = 40
  canvas.width = canvas.height = 9 * pitch
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const draw = (time, effect) => {
    ctx.resetTransform()
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    paintImpact(ctx, effect, 2, time, pitch)
  }
  const alpha = (x, y) => ctx.getImageData(x * pitch, y * pitch, 1, 1).data[3]
  const lines = { rows: [2], columns: [4], waves: [] }
  draw(15, lines)
  for (let i = 1; i <= 8; i++) check(alpha(i, 3) > 200 && alpha(5, i) > 200, '缺少满线爆闪')
  check(SWEEP_MS >= 70 && SWEEP_MS <= 160, '扫光时长错误')
  draw(SWEEP_MS / 2, lines)
  check(alpha(7.5, 3) > 220 && alpha(5, 7.5) > 220 && alpha(2, 3) < 10 && alpha(5, 2) < 10,
    '光束未沿行列先快后收')
  draw(SWEEP_MS, lines)
  check(!alpha(7.5, 3) && !alpha(5, 7.5), '光束没有按时消退')
  for (const bomb of ['normal', 'star']) {
    const effect = { rows: [], columns: [], waves: [{ centers: [{ row: 3, column: 3, bomb }] }] }
    const at = blastTime(0, effect)
    draw(at + 33, effect)
    check(alpha(4, 4) > 240 && !alpha(1, 1), '爆闪中心偏移')
    draw(at + 135, effect)
    const radius = bomb === 'star' ? 1.85 : 1.15
    check(alpha(4 + radius, 4) > 60 && alpha(4, 4) < 25, '普通或星形炸弹冲击环范围错误')
  }
}
