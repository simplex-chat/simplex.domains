import { el, reducedMotion } from "../dom.ts"
import type { Theme } from "../stripe.ts"

const SEASON_END = new Date(2027, 0, 8)
const BASE_FLAKES = 10
const AREA_PER_FLAKE = 30_000
const LONGEST_STEP_S = 0.05
const MARGIN = 40
const SHAPE_WIDTH = 22
const ARM = "M0 0 V-10 M0 -5.5 L-3.2 -8.4 M0 -5.5 L3.2 -8.4"

export const isChristmas = (now: Date) => now < SEASON_END

interface Flake {
  x: number
  y: number
  size: number
  speed: number
  sway: number
  swayRate: number
  phase: number
  turn: number
  spin: number
  alpha: number
}

const random = (from: number, to: number) => from + Math.random() * (to - from)

const newFlake = (y: number): Flake => ({
  x: Math.random(),
  y,
  size: 10 + Math.random() * Math.random() * 22,
  speed: random(9, 24),
  sway: random(8, 30),
  swayRate: random(0.15, 0.45),
  phase: random(0, 2 * Math.PI),
  turn: random(0, Math.PI / 3),
  spin: random(-0.3, 0.3),
  alpha: random(0.45, 0.9),
})

function flakeShape(): Path2D {
  const shape = new Path2D()
  for (let arm = 0; arm < 6; arm++) shape.addPath(new Path2D(ARM), new DOMMatrix().rotate(arm * 60))
  return shape
}

export function startSnow(theme: Theme): () => void {
  const canvas = el("canvas", { class: "snow", "aria-hidden": "true" })
  const context = canvas.getContext("2d")!
  const shape = flakeShape()
  const flakes: Flake[] = []
  let time = 0
  let last: number | null = null
  let frame = 0

  function paint(): void {
    const width = canvas.clientWidth
    context.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0)
    context.clearRect(0, 0, width, canvas.clientHeight)
    context.strokeStyle = getComputedStyle(canvas).color
    context.lineCap = "round"
    for (const flake of flakes) {
      const scale = flake.size / SHAPE_WIDTH
      context.save()
      context.translate(flake.x * width + Math.sin(time * flake.swayRate + flake.phase) * flake.sway, flake.y)
      context.rotate(flake.turn + time * flake.spin)
      context.scale(scale, scale)
      context.globalAlpha = flake.alpha
      context.lineWidth = flake.size < 16 ? 1.9 : 1.5
      context.stroke(shape)
      context.restore()
    }
  }

  function resize(): void {
    const { clientWidth: width, clientHeight: height } = canvas
    canvas.width = Math.round(width * devicePixelRatio)
    canvas.height = Math.round(height * devicePixelRatio)
    const count = Math.round(BASE_FLAKES + width * height / AREA_PER_FLAKE)
    flakes.splice(count)
    while (flakes.length < count) flakes.push(newFlake(random(0, height)))
    paint()
  }

  function fall(now: number): void {
    const step = last === null ? 0 : Math.min(LONGEST_STEP_S, (now - last) / 1000)
    const bottom = canvas.clientHeight + MARGIN
    last = now
    time += step
    for (const [i, flake] of flakes.entries()) {
      flake.y += flake.speed * step
      if (flake.y > bottom) flakes[i] = newFlake(-MARGIN)
    }
    paint()
    frame = requestAnimationFrame(fall)
  }

  document.body.append(canvas)
  const sizes = new ResizeObserver(resize)
  sizes.observe(canvas)
  const unwatch = theme.watch(paint)
  if (!reducedMotion()) frame = requestAnimationFrame(fall)
  return () => {
    cancelAnimationFrame(frame)
    sizes.disconnect()
    unwatch()
    canvas.remove()
  }
}
