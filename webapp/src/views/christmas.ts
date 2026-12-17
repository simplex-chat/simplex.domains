import { el, reducedMotion } from "../dom.ts"
import type { Theme } from "../stripe.ts"

const SEASON_END = new Date(2027, 0, 8)
const LONGEST_DELAY_MS = 2 ** 31 - 1
const BASE_FLAKES = 10
const AREA_PER_FLAKE = 30_000
const FRAME_MS = 32
const LONGEST_STEP_S = 0.05
const MARGIN = 40
const SHAPE_WIDTH = 22
const ARM = "M0 0 V-10 M0 -5.5 L-3.2 -8.4 M0 -5.5 L3.2 -8.4"

export const isChristmas = (now: Date) => now < SEASON_END

let decorating = false
export const decorated = () => decorating

export function decorate(theme: Theme, ended: () => void): () => void {
  const stopSnow = startSnow(theme)
  const stop = () => {
    clearTimeout(end)
    stopSnow()
    decorating = false
  }
  const end = setTimeout(() => {
    stop()
    ended()
  }, Math.min(SEASON_END.getTime() - Date.now(), LONGEST_DELAY_MS))
  decorating = true
  return stop
}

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

function startSnow(theme: Theme): () => void {
  const canvas = document.body.appendChild(el("canvas", { class: "snow", "aria-hidden": "true" }))
  const context = canvas.getContext("2d")!
  const shape = flakeShape()
  const flakes: Flake[] = []
  let colour = getComputedStyle(canvas).color
  let width = 0
  let height = 0
  let time = 0
  let last: number | null = null
  let frame = 0

  function paint(): void {
    context.clearRect(0, 0, width, height)
    context.strokeStyle = colour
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
    width = canvas.width = canvas.clientWidth
    height = canvas.height = canvas.clientHeight
    const count = Math.round(BASE_FLAKES + width * height / AREA_PER_FLAKE)
    flakes.splice(count)
    while (flakes.length < count) flakes.push(newFlake(random(0, height)))
    paint()
  }

  function recolour(): void {
    colour = getComputedStyle(canvas).color
    paint()
  }

  function fall(now: number): void {
    frame = requestAnimationFrame(fall)
    if (last !== null && now - last < FRAME_MS) return
    const step = last === null ? 0 : Math.min(LONGEST_STEP_S, (now - last) / 1000)
    last = now
    time += step
    for (const [i, flake] of flakes.entries()) {
      flake.y += flake.speed * step
      if (flake.y > height + MARGIN) flakes[i] = newFlake(-MARGIN)
    }
    paint()
  }

  const sizes = new ResizeObserver(resize)
  sizes.observe(canvas)
  const unwatch = theme.watch(recolour)
  if (!reducedMotion()) frame = requestAnimationFrame(fall)
  return () => {
    cancelAnimationFrame(frame)
    sizes.disconnect()
    unwatch()
    canvas.remove()
  }
}
