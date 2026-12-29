import { SITE } from "../src/site.ts"
import { type FormPlace, type FromCard, type MountedCard, mountCard, type Theme, type ToCard } from "../src/stripe.ts"

declare global {
  interface Window { stripeTestKey?: string }
}

const STAND_IN = "Test card form: no Stripe key is set, so Pay simulates a payment."
const form = document.getElementById("form")!
const fromPage = (origin: string) => SITE.pageOrigins.some((page) => origin === page || (import.meta.env.DEV && origin.startsWith(`${page}:`)))
const keysOf = (): string[] => import.meta.env.DEV ? [import.meta.env.VITE_STRIPE_KEY ?? window.stripeTestKey ?? ""].filter((key) => key) : SITE.stripeKeys

let page: string | null = null
let card: MountedCard | null = null
let dark = false
const followers = new Set<(dark: boolean) => void>()
const theme: Theme = {
  dark: () => dark,
  watch: (follow) => {
    followers.add(follow)
    return () => { followers.delete(follow) }
  },
}

const send = (message: FromCard) => { if (page) parent.postMessage(message, page) }

function shade(next: boolean): void {
  dark = next
  document.documentElement.classList.toggle("dark", dark)
  for (const follow of followers) follow(dark)
}

function standIn(): MountedCard {
  const field = (text: string, value: string) => {
    const label = document.createElement("label")
    label.className = "f"
    label.append(Object.assign(document.createElement("span"), { textContent: text }), Object.assign(document.createElement("div"), { className: "box", textContent: value }))
    return label
  }
  const cols = Object.assign(document.createElement("div"), { className: "cols" })
  cols.append(field("Expiry", "12 / 30"), field("CVC", "123"), field("Country", "Portugal"))
  const box = Object.assign(document.createElement("div"), { className: "stand-in" })
  box.append(Object.assign(document.createElement("p"), { className: "label", textContent: STAND_IN }), field("Card number", "4242 4242 4242 4242"), cols)
  form.append(box)
  return { confirm: async () => ({ kind: "submitted" }), destroy: () => box.remove() }
}

async function mount({ clientSecret }: Extract<ToCard, { type: "mount" }>): Promise<void> {
  const keys = keysOf()
  const standing = import.meta.env.DEV && keys.length === 0
  card = standing ? standIn() : await mountCard(keys, clientSecret, form, theme)
  send(!card ? { type: "failed" } : standing ? { type: "mounted", standIn: true } : { type: "mounted" })
}

async function confirm({ top, left, width }: FormPlace): Promise<void> {
  if (!card) return
  Object.assign(form.style, { position: "fixed", top: `${top}px`, left: `${left}px`, width: `${width}px` })
  const outcome = await card.confirm()
  form.style.cssText = ""
  send(outcome.kind === "submitted" ? { type: "paid" } : outcome.kind === "invalid" ? { type: "invalid" }
    : outcome.kind === "error" ? { type: "declined", message: outcome.message } : { type: "failed" })
}

const isPlace = (p: unknown): p is FormPlace => typeof p === "object" && p !== null
  && [(p as FormPlace).top, (p as FormPlace).left, (p as FormPlace).width].every(Number.isFinite)

const isToCard = (m: unknown): m is ToCard => typeof m === "object" && m !== null && "type" in m && (
  (m.type === "mount" && "clientSecret" in m && typeof m.clientSecret === "string" && "dark" in m && typeof m.dark === "boolean")
  || (m.type === "theme" && "dark" in m && typeof m.dark === "boolean") || (m.type === "confirm" && "at" in m && isPlace(m.at)))

addEventListener("message", (e: MessageEvent<unknown>) => {
  const m = e.data
  if (e.source !== parent || !fromPage(e.origin) || !isToCard(m)) return
  if (m.type === "mount") {
    if (page !== null) return
    page = e.origin
    shade(m.dark)
    void mount(m)
    return
  }
  if (m.type === "confirm" && !card) return parent.postMessage({ type: "failed" }, e.origin)
  if (e.origin !== page) return
  if (m.type === "theme") shade(m.dark)
  else void confirm(m.at)
})

new ResizeObserver(() => send({ type: "height", px: Math.ceil(form.getBoundingClientRect().height) })).observe(form)
