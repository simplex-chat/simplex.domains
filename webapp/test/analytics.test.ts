import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { countPage, startAnalytics } from "../src/analytics.ts"
import { routePath, viewOf } from "../src/screens/routes.ts"

const ENDPOINT = "https://api.simplex.chat/api/event"

type Listener = (event: unknown) => void
type Sent = { n: string; u: string; d: string; r?: string | null; p?: Record<string, string> }

const listeners = new Map<string, Listener[]>()
const requests: { url: string; body: string }[] = []
const fetch = vi.fn(async (url: string, init: { body: string }) => {
  requests.push({ url, body: init.body })
  return new Response(null, { status: 202 })
})
const page = {
  addEventListener: (type: string, listener: Listener) => listeners.set(type, [...listeners.get(type) ?? [], listener]),
  body: {},
  documentElement: {},
  hasFocus: () => true,
  referrer: "",
  visibilityState: "visible",
}

function openAt(href: string, { framed = false, referrer = "" } = {}): void {
  const url = new URL(href)
  const tab: Record<string, unknown> = { navigator: {}, localStorage: {}, innerHeight: 900, scrollY: 0, fetch, addEventListener: () => undefined }
  tab.top = framed ? {} : tab
  vi.stubGlobal("window", tab)
  vi.stubGlobal("location", { href: url.href, origin: url.origin, protocol: url.protocol, host: url.host, hostname: url.hostname, pathname: url.pathname })
  page.referrer = referrer
}

function render(href: string, options?: { framed?: boolean; referrer?: string }): void {
  openAt(href, options)
  const url = new URL(href)
  const [hashPath] = url.hash.replace(/^#/, "").split("?")
  const path = routePath(url.pathname, hashPath)
  countPage(viewOf(url.searchParams, path), path)
}

function click(href: string): void {
  const url = new URL(href)
  const link = { tagName: "A", href: url.href, host: url.host, parentNode: null }
  for (const listener of listeners.get("click") ?? []) listener({ type: "click", target: link })
}

const sent = () => requests.map((r) => JSON.parse(r.body) as Sent)
const pageViews = () => sent().filter((e) => e.n === "pageview")

beforeAll(() => {
  vi.stubGlobal("fetch", fetch)
  vi.stubGlobal("document", page)
  vi.stubGlobal("ResizeObserver", class { observe() {} })
  openAt("https://simplex.domains/")
  startAnalytics()
})

beforeEach(() => {
  requests.length = 0
})

describe("page views", () => {
  it("are not sent from a frame, the dev server, the tests' servers or another host", () => {
    render("https://simplex.domains/?order=inv-framed", { framed: true })
    click("https://simplex.chat/contact")
    render("http://127.0.0.1:5173/names")
    render("http://127.0.0.1:4173/code")
    render("http://localhost:5173/cancel")
    render("https://names.example/#/trademarks")
    click("https://simplex.chat/contact")
    expect(requests).toEqual([])
  })

  it("name each screen by a fixed path, without the order, registration, name or code in its address", () => {
    const routes: [string, string][] = [
      ["https://simplex.domains/?order=inv-secret1", "/order"],
      ["https://simplex.domains/register#?name=secretname&order=reg-secret2", "/register"],
      ["https://simplex.domains/#/checkout/links", "/checkout/links"],
      ["https://simplex.domains/#/checkout/community", "/checkout/community"],
      ["https://simplex.domains/#/checkout", "/checkout"],
      ["https://simplex.domains/?registration=reg-secret3", "/order"],
      ["https://simplex.domains/code#?from=order&reference=ref-secret4", "/code"],
      ["https://simplex.domains/#/edit/reg-secret5", "/edit"],
      ["https://simplex.domains/names", "/names"],
      ["https://simplex.domains/#/trademarks", "/trademarks"],
      ["https://simplex.domains/cancel", "/cancel"],
      ["https://simplex.domains/#/secret6", "/register"],
      ["https://simplex.domains/?utm_source=secret7#invest", "/"],
      ["https://simplex.domains/#/names", "/names"],
    ]
    for (const [href] of routes) render(href)
    expect(requests.every((r) => r.url === ENDPOINT)).toBe(true)
    expect(pageViews().map((e) => [e.d, e.u])).toEqual(routes.map(([, path]) => ["simplex.domains", `https://simplex.domains${path}`]))
    expect(sent().filter((e) => e.n === "engagement").length, "each page left").toBe(routes.length - 1)
    for (const r of requests) expect(r.body).not.toMatch(/secret|[?#]/)
  })

  it("are sent once for a screen redrawn, or opened again for another order", () => {
    render("https://simplex.domains/?order=inv-a")
    render("https://simplex.domains/?order=inv-a")
    render("https://simplex.domains/?order=inv-b")
    render("https://simplex.domains/?registration=reg-c")
    render("https://simplex.domains/register")
    expect(pageViews().map((e) => e.u)).toEqual(["https://simplex.domains/order", "https://simplex.domains/register"])
  })

  it("name only the origin of the page that linked to this one", () => {
    render("https://simplex.domains/names", { referrer: "https://simplex.domains/?order=inv-secret8" })
    render("https://simplex.domains/code", { referrer: "https://simplex.chat/blog/secret9?x=secret10#secret11" })
    expect(pageViews().map((e) => e.r)).toEqual(["https://simplex.domains", "https://simplex.chat"])
  })
})

describe("clicks on links to other sites", () => {
  it("name the page's fixed path and the link's origin and path, without its query and hash", () => {
    render("https://simplex.domains/#/edit/reg-secret12")
    requests.length = 0
    click("https://smp6.simplex.im/a#secret13")
    click("https://wefunder.com/simplex.chat?utm_source=domains")
    click("https://simplex.domains/names")
    expect(sent().map((e) => [e.n, e.u, e.p])).toEqual([
      ["Outbound Link: Click", "https://simplex.domains/edit", { url: "https://smp6.simplex.im/a" }],
      ["Outbound Link: Click", "https://simplex.domains/edit", { url: "https://wefunder.com/simplex.chat" }],
    ])
  })
})
