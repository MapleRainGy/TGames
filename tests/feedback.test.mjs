import test from 'node:test'
import assert from 'node:assert/strict'
import { blastTime, cheer, clearPitch, EFFECT_MS, SWEEP_MS, fractureTime, lineLabel } from '../src/game/feedback.ts'
import { fragments, FLIGHT_MS } from '../src/game/fragments.ts'
import { GameSound } from '../src/game/sound.ts'
import { loadGameData, saveGameData } from '../src/storage/localSave.ts'

const effect = (count, combo = 1, bombs = 0, clearBonus = 0) => ({
  rows: Array.from({ length: count }, (_, i) => i), columns: [],
  id: 1, lineCells: [{ row: 0, column: 2, color: '#44b6c0' }], combo, clearBonus, waves: Array.from({ length: bombs }, () => ({ cells: [], centers: [{ row: 0, column: 7, bomb: 'normal' }] })),
})

test('多线、连锁、高连击与完美全清分级，最长连爆在 850 毫秒内结束', () => {
  assert.deepEqual([1, 2, 3, 4].map(n => cheer(effect(n)).tier), [1, 2, 3, 4])
  assert.equal(cheer(effect(1)).praise, 'Nice!')
  assert.equal(cheer(effect(2)).praise, 'Great!')
  assert.equal(cheer(effect(1, 2)).praise, 'Combo!')
  assert.equal(cheer(effect(1, 3)).banner, null)
  assert.equal(cheer(effect(1, 4)).banner, '超神连击')
  assert.equal(cheer(effect(2, 10, 3, 1200)).banner, '完美全清 +1200')
  assert.ok(cheer(effect(3)).banner)
  assert.equal(cheer(effect(1)).title, null)
  assert.equal(cheer(effect(2)).title, '双线齐消')
  assert.equal(cheer(effect(3)).title, '三线连爆')
  assert.equal(cheer(effect(4)).title, '四线齐消')
  assert.equal(lineLabel(1, 1), '十字双消')
  assert.equal(cheer(effect(1, 1, 3)).title, '连爆 ×3')
  assert.deepEqual([1, 2, 3, 4].map(n => cheer(effect(n)).impact), [0, 2, 3, 4])
  assert.deepEqual([2, 3, 4, 10].map(n => cheer(effect(1, n)).impact), [0, 2, 3, 5])
  assert.equal(cheer(effect(1, 1, 0, 1200)).impact, 5)
  for (let length = 1; length <= 64; length++) {
    const ev = effect(2, 3, length)
    assert.ok(EFFECT_MS < 850 && blastTime(length - 1, ev) + FLIGHT_MS <= EFFECT_MS)
    assert.equal(blastTime(0, ev), 100)
    for (let i = 1; i < length; i++) assert.ok(blastTime(i - 1, ev) < blastTime(i, ev))
  }
})

test('光浪先快后收，交叉格只按较早的方向爆开', () => {
  const ev = { rows: [2], columns: [5] }
  assert.ok(SWEEP_MS >= 70 && SWEEP_MS <= 160)
  const burst = Array.from({ length: 8 }, (_, row) => fractureTime(ev, { row, column: 5 }))
  assert.equal(burst[0], 80)
  assert.ok(burst[7] + FLIGHT_MS <= 520)
  assert.ok(burst[3] - burst[0] < burst[7] - burst[4])
  for (let column = 0; column < 8; column++) {
    assert.equal(fractureTime(ev, { row: 2, column }), burst[column === 5 ? 2 : column])
    if (column) assert.ok(burst[column] > burst[column - 1])
  }
})

test('每格五至七颗碎片，原色砖、星芒、空心框、像素块和光丝，星弹与连爆逐级增强', () => {
  const piece = effect(1)
  const dust = fragments(piece)
  assert.deepEqual(dust.map(p => p.kind), ['brick', 'star', 'frame', 'cube', 'ray'])
  assert.equal(dust[0].color, '#44b6c0')
  assert.ok(dust.some(p => p.dx < 0) && dust.some(p => p.dx > 0))
  assert.ok(dust.some(p => p.dy < 0) && dust.some(p => p.dy > 0))
  assert.deepEqual(dust, fragments(piece))
  assert.deepEqual([1, 2, 3, 4].map(n => fragments(effect(n)).length), [5, 6, 7, 7])
  const normal = effect(1, 1, 1)
  const star = effect(1, 1, 1)
  star.waves[0].centers[0].bomb = 'star'
  assert.ok(cheer(star).impact > cheer(normal).impact)
  assert.ok(fragments(star).length > fragments(normal).length)
  const ev = effect(1, 1, 3)
  const chain = fragments(ev)
  assert.deepEqual(ev.waves.map((_, i) => chain.filter(p => p.start === blastTime(i, ev)).length), [10, 12, 14])
})

test('音效随连击升调，多线、连爆、破纪录、全清分层，静音和重开可取消', () => {
  const hits = []
  const envelopes = []
  class AudioStub {
    currentTime = 0
    sampleRate = 44100
    createGain() {
      const peaks = []
      envelopes.push(peaks)
      return {
        gain: { setValueAtTime() {}, linearRampToValueAtTime: v => peaks.push(v), exponentialRampToValueAtTime() {} },
        connect() {}, disconnect() { hits.push('disconnect') },
      }
    }
    createOscillator() {
      return {
        frequency: { setValueAtTime: f => hits.push(f), exponentialRampToValueAtTime() {} },
        start() {}, stop() {}, connect: node => node,
      }
    }
    createBiquadFilter() { return { ...this.createOscillator(), connect: node => node } }
    createBuffer() { return { getChannelData: () => new Float32Array(1) } }
    createBufferSource() { return { connect: node => node, start: time => hits.push({ burst: time }) } }
    async close() {}
  }
  globalThis.AudioContext = AudioStub
  try {
    const sound = new GameSound()
    sound.enable()
    const play = (ev, record = false) => {
      hits.length = 0
      envelopes.length = 0
      sound.place(ev, record)
      return hits.slice()
    }
    const wood = play(null)
    assert.ok(wood.some(hit => hit.burst === 0) && wood.includes(315) && wood.includes(870))
    assert.ok(play(null, true).length > wood.length)
    const basic = play(effect(1))
    assert.ok([1, 1.25, 1.5].every(ratio => basic.includes(clearPitch(1) * ratio)))
    assert.ok(clearPitch(3) > clearPitch(1) && play(effect(1, 3)).includes(clearPitch(3)))
    let previous = basic.length
    for (const n of [2, 3, 4]) {
      const notes = play(effect(n))
      assert.ok(notes.length > previous && notes.includes(138))
      assert.equal(envelopes.filter(e => e.length > 1).length, n - 1)
      previous = notes.length
    }
    const chain = effect(1, 1, 3)
    const bangs = play(chain).filter(x => x.burst >= .1)
    assert.deepEqual(bangs.map(x => x.burst), chain.waves.map((_, i) => blastTime(i, chain) / 1000))
    assert.ok(play(effect(1, 1, 0, 1200)).length > basic.length)
    sound.enable()
    assert.equal(hits.at(-1), 'disconnect')
    sound.mute()
    assert.deepEqual(play(effect(4), true), [])
    sound.dispose()
  } finally {
    delete globalThis.AudioContext
  }
})

test('沿用旧存档键，实时最高分、连击、消线和静音设置可回读', () => {
  const old = { highScore: 2620, bestCombo: 3, totalLines: 27, soundEnabled: false }
  const store = new Map([['lahai-blocks-save', JSON.stringify(old)]])
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => store.get(key), setItem: (key, value) => store.set(key, value),
  } })
  try {
    assert.deepEqual(loadGameData(), old)
    saveGameData({ ...loadGameData(), highScore: 2630 })
    assert.deepEqual(loadGameData(), { ...old, highScore: 2630 })
    assert.equal(store.size, 1)
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else delete globalThis.localStorage
  }
})
