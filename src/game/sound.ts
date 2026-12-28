import type { ClearEffect } from './game'
import { blastTime, clearPitch } from './feedback.ts'

// A short pitch envelope gives each hit a distinct attack. All sources stop
// themselves, and disconnecting the shared output cancels queued blasts on mute.
export class GameSound {
  private context?: AudioContext
  private output?: GainNode
  private noise?: AudioBuffer

  enable() {
    if (typeof AudioContext === 'undefined') return
    try {
      const ctx = this.context ??= new AudioContext()
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
      this.mute()
      this.output = ctx.createGain()
      this.output.gain.value = 0.45
      this.output.connect(ctx.destination)
    } catch {
      // Audio may be unavailable in embedded browsers.
      this.mute()
    }
  }

  mute() {
    this.output?.disconnect()
    this.output = undefined
  }

  dispose() {
    this.mute()
    void this.context?.close().catch(() => {})
    this.context = undefined
    this.noise = undefined
  }

  private hit(delay: number, from: number, to: number, duration: number, volume: number) {
    const ctx = this.context
    if (!ctx || !this.output) return
    const start = ctx.currentTime + delay
    const oscillator = ctx.createOscillator()
    oscillator.frequency.setValueAtTime(from, start)
    oscillator.frequency.exponentialRampToValueAtTime(to, start + duration * .75)
    const envelope = ctx.createGain()
    envelope.gain.setValueAtTime(0, start)
    envelope.gain.linearRampToValueAtTime(volume, start + .005)
    envelope.gain.exponentialRampToValueAtTime(.0001, start + duration)
    oscillator.connect(envelope).connect(this.output)
    oscillator.start(start)
    oscillator.stop(start + duration)
  }

  private burst(delay: number, power: number) {
    const ctx = this.context
    if (!ctx || !this.output) return
    if (!this.noise) {
      this.noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * .4), ctx.sampleRate)
      const data = this.noise.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    }
    const source = ctx.createBufferSource()
    source.buffer = this.noise
    const start = ctx.currentTime + delay
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(3400, start)
    filter.frequency.exponentialRampToValueAtTime(140, start + .25)
    const envelope = ctx.createGain()
    envelope.gain.setValueAtTime(power, start)
    envelope.gain.exponentialRampToValueAtTime(.0001, start + .36)
    source.connect(filter).connect(envelope).connect(this.output)
    source.start(start)
  }

  rotate() {
    this.hit(0, 580, 920, .075, .13)
  }

  place(effect: ClearEffect | null, record = false) {
    if (!this.output) return
    this.hit(0, 270, 90, .095, .28)
    if (record) {
      this.hit(.06, 1040, 1380, .12, .09)
      this.hit(.16, 1510, 1960, .24, .085)
    }
    if (!effect) return
    const level = Math.min(4, effect.rows.length + effect.columns.length)
    const pitch = clearPitch(effect.combo)
    this.hit(.035, pitch, pitch * 1.35, .19, .22)
    this.hit(.052, pitch * 2.05, pitch * 2.6, .12, .065)
    if (level >= 2) this.hit(.12, pitch * 1.35, pitch * 1.9, .25, .19)
    if (level >= 3) {
      this.hit(.12, 195, 48, .32, .37)
      this.burst(.12, .21)
    }
    if (level >= 4) this.hit(.19, 1100, 2400, .34, .14)
    if (effect.clearBonus) {
      this.hit(.26, 460, 1360, .3, .17)
      this.hit(.38, 1870, 2750, .33, .085)
    }
    // Limit concurrent low-frequency bursts without skipping the first or last impact.
    const stride = Math.max(1, Math.ceil((effect.waves.length - 1) / 4))
    effect.waves.forEach((wave, index) => {
      if (index % stride && index !== effect.waves.length - 1) return
      const at = blastTime(index, effect.waves.length) / 1000
      const star = wave.centers.some(center => center.bomb === 'star')
      const lift = Math.min(index, 5) * 60
      this.hit(at - .09, 410 + lift, 1050 + lift, .09, .11)
      this.hit(at, 170 + lift / 3, star ? 36 : 56, star ? .45 : .32, .55)
      this.burst(at, star ? .65 : .45)
    })
  }
}
