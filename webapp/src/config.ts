// What differs between deployments, which the service answers at GET /api/config, so the same build serves every one.
// index.html preloads it, so its answer is normally in before the page's modules have loaded.
import { apiOrigin, ApiError, type ChainInfo, type Method, serviceSeconds } from "./api.ts"
import { type Mode, setPageMode } from "./mode.ts"
import { METHODS } from "./screens/checkout.ts"
import { testing } from "./session.ts"
import { setPublishableKey } from "./stripe.ts"

export const CONFIG_PATH = "/api/config"

export interface Sale {
  presaleAt: number
  opensAt: number
  open: boolean
  waiting: number
}

export interface NamesSite extends ChainInfo {
  codesOnly: boolean
  termStart: number
  sale?: Sale
  stripePublishableKey?: string
  methods?: Method[]
}

export interface SiteConfig { stripePublishableKey: string; names: NamesSite | null }

const isText = (v: unknown) => typeof v === "string"
const isSeconds = (v: unknown) => Number.isInteger(v) && (v as number) >= 0
const isSale = (v: unknown): v is Sale => typeof v === "object" && v !== null && isSeconds((v as Sale).presaleAt) && isSeconds((v as Sale).opensAt)
  && typeof (v as Sale).open === "boolean" && isSeconds((v as Sale).waiting)
const isMethods = (v: unknown) => v === undefined || (Array.isArray(v) && v.every(isText))
const isNamesSite = (v: unknown): v is NamesSite => typeof v === "object" && v !== null && typeof (v as NamesSite).codesOnly === "boolean"
  && isSeconds((v as NamesSite).chainId) && isText((v as NamesSite).resolver) && isText((v as NamesSite).sponsor) && isText((v as NamesSite).tld) && isSeconds((v as NamesSite).termStart)
  && ((v as NamesSite).sale === undefined || isSale((v as NamesSite).sale)) && isMethods((v as NamesSite).methods)

export function configOf(body: unknown): SiteConfig | null {
  if (typeof body !== "object" || body === null || !("stripePublishableKey" in body) || !("names" in body)) return null
  const { names } = body as Record<string, unknown>
  if (names !== null && !isNamesSite(names)) return null
  const key = names?.stripePublishableKey
  const listed = names?.methods
  return { stripePublishableKey: typeof key === "string" ? key.trim() : "", names: names && { ...names, methods: listed && METHODS.filter((m) => listed.includes(m)) } }
}

export async function readConfig(init?: RequestInit): Promise<SiteConfig | null> {
  try {
    const res = await fetch(`${apiOrigin()}${CONFIG_PATH}`, init)
    return res.ok ? configOf(await res.json()) : null
  } catch {
    return null
  }
}

let site: NamesSite | null = null
let methodsReadAt = 0

export const presaleStarted = (sale: Sale | undefined) => sale === undefined || serviceSeconds() >= sale.presaleAt

// a tester's page shows the presale as started and the sale opening at the time of its testing link
export function saleOf(names: NamesSite | null): Sale | undefined {
  const sale = names?.sale
  const t = testing()
  if (!sale || !t || sale.open) return sale
  const now = serviceSeconds()
  const opensAt = t.opensAt ?? now
  return { ...sale, presaleAt: Math.min(sale.presaleAt, now), opensAt, open: now >= opensAt }
}

export const modeOf = (names: NamesSite | null): Mode => names?.codesOnly || !presaleStarted(saleOf(names)) ? "codes" : "open"

// Unread, the page stays in open mode with no card form, as a page with nothing to pay with, until namesSite reads it.
export async function loadConfig(): Promise<void> {
  const config = await readConfig()
  if (!config) return
  site = config.names
  methodsReadAt = Date.now()
  setPageMode(modeOf(site))
  setPublishableKey(config.stripePublishableKey)
}

async function refreshed(take: (names: NamesSite) => Partial<NamesSite>): Promise<void> {
  const config = await readConfig({ cache: "no-store" })
  if (!config?.names || !site) return
  site = { ...site, ...take(config.names) }
}

export const refreshSale = () => refreshed(({ sale }) => ({ sale }))

export const METHODS_READ_MS = 30_000
const METHODS_FRESH_MS = 15_000

export function watchMethods(signal: AbortSignal, wanted: () => boolean, read: () => void): void {
  const again = () => {
    if (document.visibilityState !== "visible" || !wanted() || Date.now() - methodsReadAt < METHODS_FRESH_MS) return
    methodsReadAt = Date.now()
    void refreshed(({ methods }) => ({ methods })).then(() => { if (!signal.aborted) read() })
  }
  again()
  const timer = setInterval(again, METHODS_READ_MS)
  document.addEventListener("visibilitychange", again)
  signal.addEventListener("abort", () => {
    clearInterval(timer)
    document.removeEventListener("visibilitychange", again)
  }, { once: true })
}

export async function namesSite(): Promise<NamesSite> {
  if (!site) await loadConfig()
  if (!site) throw new ApiError("network", 0, null, {})
  return site
}

export const loadedSite = (): NamesSite | null => site

export function readSite(): NamesSite {
  if (!site) throw new Error("the names deployment is unread")
  return site
}
