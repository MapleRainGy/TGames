import test from 'node:test'
import assert from 'node:assert/strict'
import { blastTime, cheer, clearPitch, effectDuration } from '../src/game/feedback.ts'
import { GameSound } from '../src/game/sound.ts'
import { loadGameData, saveGameData } from '../src/storage/localSave.ts'

const effect = (count, combo = 1, bombs = 0, clearBonus = 0) => ({
  rows: Array.from({ length: count }, (_, i) => i), columns: [],
  combo, clearBonus, waves: Array.from({ length: bombs }, () => ({ centers: [{ bomb: 'normal' }] })),
})

test('多线、连锁、高连击与完美全清分级，最长连爆在 850 毫秒内结束', () => {
  assert.deepEqual([1, 2, 3, 4].map(n => cheer(effect(n)).tier), [1, 2, 3, 4])
  assert.deepEqual([1, 2, 3].map(n => cheer(effect(n)).label), ['漂亮', '双线齐消', '三线连爆'])
  assert.equal(cheer(effect(1, 8)).label, '超神连击')
  assert.equal(cheer(effect(2, 10, 3, 1200)).label, '完美全清')
  assert.equal(cheer(effect(1)).shake, false)
  assert.ok(cheer(effect(1, 1, 2)).shake)
  for (let length = 1; length <= 64; length++) {
    const duration = effectDuration(effect(2, 3, length))
    assert.ok(duration < 850 && blastTime(length - 1, length) + 450 <= duration)
    for (let i = 1; i < length; i++) assert.ok(blastTime(i - 1, length) < blastTime(i, length))
  }
})

test('音效随连击升调，多线、连爆、破纪录、全清分层，静音和重开可取消', () => {
  const hits = []
  class AudioStub {
    currentTime = 0
    sampleRate = 44100
    createGain() {
      return {
        gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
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
    createBufferSource() { return { connect: node => node, start: () => hits.push('burst') } }
    async close() {}
  }
  globalThis.AudioContext = AudioStub
  try {
    const sound = new GameSound()
    sound.enable()
    const play = (ev, record = false) => {
      hits.length = 0
      sound.place(ev, record)
      return hits.slice()
    }
    assert.deepEqual(play(null), [270])
    assert.ok(play(null, true).length > 1)
    const basic = play(effect(1))
    assert.equal(basic[1], clearPitch(1))
    assert.ok(play(effect(1, 3))[1] > basic[1])
    assert.ok(play(effect(2)).length > basic.length)
    assert.equal(play(effect(1, 1, 3)).filter(x => x === 'burst').length, 3)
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
