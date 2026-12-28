import { memo, useLayoutEffect, useRef } from 'react'
import { paintImpact, prepareGlows } from './impact'
import { faces } from './art'
import { BOARD_SIZE, type ClearEffect } from './game/game'
import { cheer } from './game/feedback'
import { FLIGHT_MS, fragments, type Fragment } from './game/fragments'
import mascot from './assets/art/stickers/mascot-cheer.png'
import star from './assets/art/vfx/spark-star.png'
import frame from './assets/art/vfx/pixel-frame.png'
import cube from './assets/art/vfx/pixel-cube.png'

const sprites = new Map<string, HTMLImageElement>()
for (const [key, src] of Object.entries({ star, frame, cube, mascot, ...faces })) {
  const image = new Image()
  image.src = src
  sprites.set(key, image)
  // Do not wait for I/O on a placement. drawImage can still use the image if decode rejects.
  void image.decode().catch(() => {})
}

type Volley = { start: number; tier: number; particles: Fragment[] }

function paint(ctx: CanvasRenderingContext2D, ray: CanvasGradient, volleys: Map<ClearEffect, Volley>, time: number) {
  const width = ctx.canvas.width
  const pitch = width / (BOARD_SIZE + 1)
  ctx.resetTransform()
  ctx.clearRect(0, 0, width, width)
  let pending = false
  for (const [effect, { start, tier, particles }] of volleys) {
    paintImpact(ctx, effect, tier, Math.max(0, time - start), pitch)
    for (const p of particles) {
      const t = (time - start - p.start) / FLIGHT_MS
      if (t >= 1) continue
      pending = true
      if (t <= 0) continue
      const x = p.column + 1 + p.dx * t
      const y = p.row + 1 + p.dy * t + 1.45 * t * t
      const angle = p.angle + t * p.spin
      const size = pitch * p.size * (1.13 - .72 * t * t)
      const a = size * Math.cos(angle), b = size * Math.sin(angle)
      ctx.setTransform(a, b, -b, a, x * pitch, y * pitch)
      ctx.globalAlpha = Math.min(1, t * 12, (1 - t) * 2.2)
      if (p.kind === 'ray') {
        ctx.fillStyle = ray
        ctx.fillRect(-.5, -.025, 1, .05)
      } else {
        const sprite = sprites.get(p.kind === 'brick' ? p.color ?? 'cube' : p.kind)
        if (sprite?.naturalWidth) ctx.drawImage(sprite, -.5, -.5, 1, 1)
      }
    }
  }
  return pending
}

// One transparent surface per board, including overlapping clears. ResizeObserver
// supplies the half-cell bleed size without synchronously laying out new shards.
export const Debris = memo(function Debris({ effects }: { effects: ClearEffect[] }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const update = useRef<((effects: ClearEffect[]) => void) | null>(null)

  useLayoutEffect(() => {
    const canvas = ref.current!
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    let raf = 0
    const volleys = new Map<ClearEffect, Volley>()
    const resize = new ResizeObserver(([{ contentRect }]) => {
      const width = Math.round(contentRect.width * Math.min(2, window.devicePixelRatio))
      if (width && (width !== canvas.width || width !== canvas.height)) canvas.width = canvas.height = width
    })
    const configure = () => {
      cancelAnimationFrame(raf)
      raf = 0
      volleys.clear()
      update.current = null
      resize.disconnect()
      if (reduced.matches) {
        canvas.width = canvas.height = 0
        return
      }
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      resize.observe(canvas)
      prepareGlows()
      const ray = ctx.createLinearGradient(-.5, 0, .5, 0)
      ray.addColorStop(0, '#ffffff00')
      ray.addColorStop(.75, '#ffffff')
      ray.addColorStop(1, '#fff3a5')
      const draw = (time: number) => {
        raf = paint(ctx, ray, volleys, time) ? requestAnimationFrame(draw) : 0
      }
      update.current = effects => {
        for (const effect of volleys.keys()) {
          if (!effects.includes(effect)) volleys.delete(effect)
        }
        for (const effect of effects) {
          if (volleys.has(effect)) continue
          volleys.set(effect, { start: performance.now(), tier: cheer(effect).tier, particles: fragments(effect) })
          if (!raf) raf = requestAnimationFrame(draw)
        }
        if (!effects.length && raf) {
          cancelAnimationFrame(raf)
          raf = 0
          ctx.resetTransform()
          ctx.clearRect(0, 0, canvas.width, canvas.height)
        }
      }
    }
    configure()
    reduced.addEventListener('change', configure)
    return () => {
      cancelAnimationFrame(raf)
      resize.disconnect()
      reduced.removeEventListener('change', configure)
      update.current = null
    }
  }, [])
  useLayoutEffect(() => update.current?.(effects), [effects])
  return <canvas className="fx-debris" ref={ref} />
})
