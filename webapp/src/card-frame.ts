import { el } from "./dom.ts"
import { SITE } from "./site.ts"
import { CONFIRM_FAILED, type ConfirmOutcome, type FromCard, type MountedCard, type Theme, type ToCard } from "./stripe.ts"

export const CARD_FRAME_TIMEOUT_MS = 25_000
const WIDE_COLUMN_PX = 599

const isFromCard = (m: unknown): m is FromCard => typeof m === "object" && m !== null && "type" in m && (
  (m.type === "mounted" && (!("standIn" in m) || m.standIn === true)) || m.type === "paid" || m.type === "invalid" || m.type === "failed"
  || (m.type === "height" && "px" in m && typeof m.px === "number" && Number.isFinite(m.px) && m.px >= 0)
  || (m.type === "declined" && "message" in m && typeof m.message === "string"))

const outcomeOf = (m: FromCard): ConfirmOutcome => m.type === "paid" ? { kind: "submitted" } : m.type === "invalid" ? { kind: "invalid" }
  : { kind: "error", message: m.type === "declined" ? m.message : CONFIRM_FAILED }

export function mountCardFrame(clientSecret: string, target: HTMLElement, theme: Theme): Promise<MountedCard | null> {
  const frame = el("iframe", { src: `${SITE.cardOrigin}/`, title: "Card form" })
  const post = (message: ToCard) => frame.contentWindow?.postMessage(message, SITE.cardOrigin)
  let answer: ((m: FromCard) => void) | null = null
  let unwatch: () => void = () => undefined
  let formPx = 0
  let loads = 0
  const markWide = () => target.classList.toggle("wide", target.clientWidth >= WIDE_COLUMN_PX)
  const widths = new ResizeObserver(markWide)
  const cover = (on: boolean) => {
    target.style.minHeight = on ? `${target.offsetHeight}px` : ""
    document.documentElement.style.paddingRight = on ? `${innerWidth - document.documentElement.clientWidth}px` : ""
    frame.classList.toggle("covering", on)
    frame.style.height = on ? "" : `${formPx}px`
  }
  const stop = () => {
    removeEventListener("message", onMessage)
    unwatch()
    widths.disconnect()
    answer?.({ type: "failed" })
    frame.remove()
  }
  const card: MountedCard = {
    confirm: () => new Promise<ConfirmOutcome>((done) => {
      if (loads > 1) return done({ kind: "lost" })
      cover(true)
      const { top, left, width } = target.getBoundingClientRect()
      answer = (m) => {
        answer = null
        cover(false)
        done(loads > 1 ? { kind: "lost" } : outcomeOf(m))
      }
      post({ type: "confirm", at: { top, left, width } })
    }),
    destroy: stop,
  }
  let settle: (result: MountedCard | null) => void = () => undefined
  function onMessage(e: MessageEvent<unknown>): void {
    const m = e.data
    if (e.origin !== SITE.cardOrigin || e.source !== frame.contentWindow || !isFromCard(m)) return
    if (m.type === "height") {
      formPx = m.px
      if (answer === null) frame.style.height = `${m.px}px`
    } else if (m.type === "mounted") {
      target.classList.toggle("stand-in", m.standIn === true)
      settle(card)
    } else if (m.type === "failed" && answer === null) settle(null)
    else answer?.(m)
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => settle(null), CARD_FRAME_TIMEOUT_MS)
    settle = (result) => {
      settle = () => undefined
      clearTimeout(timer)
      if (result === null) stop()
      resolve(result)
    }
    addEventListener("message", onMessage)
    frame.addEventListener("load", () => {
      loads += 1
      if (loads === 1) post({ type: "mount", clientSecret, dark: theme.dark() })
      else answer?.({ type: "failed" })
    })
    unwatch = theme.watch((dark) => post({ type: "theme", dark }))
    target.append(frame)
    queueMicrotask(markWide)
    widths.observe(target)
  })
}
