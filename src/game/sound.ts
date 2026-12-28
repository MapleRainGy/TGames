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

  private hit(delay: number, from: number, to: number, duration: number, volume: number,
    type: OscillatorType = 'sine', shimmer = false) {
    const ctx = this.context
    if (!ctx || !this.output) return
    const start = ctx.currentTime + delay
    const oscillator = ctx.createOscillator()
    oscillator.type = type
    oscillator.frequency.setValueAtTime(from, start)
    oscillator.frequency.exponentialRampToValueAtTime(to, start + duration * .75)
    const envelope = ctx.createGain()
    envelope.gain.setValueAtTime(0, start)
    envelope.gain.linearRampToValueAtTime(volume, start + .005)
    if (shimmer) {
      // Short, decaying tremolo on the upper partial only.
      for (let i = 1; i <= 6; i++) {
        const peak = i % 2 ? .19 : .88
        envelope.gain.linearRampToValueAtTime(volume * peak * (1 - i / 8), start + duration * i / 9)
      }
    }
    envelope.gain.exponentialRampToValueAtTime(.0001, start + duration)
    oscillator.connect(envelope).connect(this.output)
    oscillator.start(start)
    oscillator.stop(start + duration)
  }

  private burst(delay: number, power: number, duration = .36, cutoff = 3400) {
    const ctx = this.context
    if (!ctx || !this.output) return
    if (!this.noise) {
      this.noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * .4), ctx.sampleRate)
      const data = this.noise.getChannelData(0)
      // Sound settings must not change which pieces are dealt.
      let seed = 137
      for (let i = 0; i < data.length; i++) {
        seed = Math.imul(seed, 16807) | 0
        data[i] = seed / 2147483648
      }
    }
    const source = ctx.createBufferSource()
    source.buffer = this.noise
    const start = ctx.currentTime + delay
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(cutoff, start)
    filter.frequency.exponentialRampToValueAtTime(140, start + duration * .75)
    const envelope = ctx.createGain()
    envelope.gain.setValueAtTime(power, start)
    envelope.gain.exponentialRampToValueAtTime(.0001, start + duration)
    source.connect(filter).connect(envelope).connect(this.output)
    source.start(start, 0, duration)
  }

  rotate() {
    this.hit(0, 580, 920, .075, .13)
  }

  place(effect: ClearEffect | null, record = false) {
    if (!this.output) return
    // A short tap, a hollow body and a hard, inharmonic acrylic edge.
    this.burst(0, .095, .032, 5600)
    this.hit(0, 315, 148, .14, .32)
    this.hit(.002, 870, 690, .065, .13, 'triangle')
    if (record) {
      this.hit(.06, 1040, 1380, .12, .09)
      this.hit(.16, 1510, 1960, .24, .085)
    }
    if (!effect) return
    const level = Math.min(4, effect.rows.length + effect.columns.length)
    const pitch = clearPitch(effect.combo)
    // Initial crack, then a rising major chord over the shattering tiles.
    this.burst(.008, .24, .095, 8200)
    this.hit(.01, 1650, 385, .065, .2, 'triangle')
    this.hit(.016, 190, 78, .16, .29)
    this.hit(.046, pitch, pitch, .26, .21, 'triangle')
    this.hit(.074, pitch * 1.25, pitch * 1.25, .28, .15)
    this.hit(.103, pitch * 1.5, pitch * 1.5, .32, .14)
    if (level >= 2) {
      this.hit(.074, 138, 65 - level * 6, .18 + level * .054, .12 + level * .06)
      this.hit(.115, pitch * 2, pitch * 2.02, .26 + level * .04, .052 + level * .012, 'sine', true)
    }
    if (level >= 3) {
      this.burst(.095, .15, .19, 5900)
      this.hit(.163, pitch * 3, pitch * 3.02, .34, .065, 'sine', true)
    }
    if (level >= 4) this.hit(.22, pitch * 4, pitch * 4.01, .38, .047, 'sine', true)
    if (effect.clearBonus) {
      this.hit(.26, 460, 1360, .3, .17)
      this.hit(.38, 1870, 2750, .33, .085)
    }
    // Limit concurrent low-frequency bursts without skipping the first or last impact.
    const stride = Math.max(1, Math.ceil((effect.waves.length - 1) / 4))
    effect.waves.forEach((wave, index) => {
      if (index % stride && index !== effect.waves.length - 1) return
      const at = blastTime(index, effect) / 1000
      const star = wave.centers.some(center => center.bomb === 'star')
      const lift = Math.min(index, 5) * 60
      this.hit(at - .09, 410 + lift, 1050 + lift, .09, .11)
      this.hit(at, 170 + lift / 3, star ? 36 : 56, star ? .45 : .32, star ? .65 : .5)
      this.burst(at, star ? .58 : .4, star ? .39 : .31, 3800 + lift * 8)
      this.hit(at + .012, 1350 + lift * 3, 305, star ? .17 : .11, .13, 'triangle')
    })
  }
}
