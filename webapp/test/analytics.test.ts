import { describe, expect, it, vi } from "vitest"
import { pageEvent } from "../src/analytics.ts"

function sentFrom(href: string, { framed = false, referrer = null as string | null } = {}) {
  const tab: Record<string, unknown> = {}
  tab.top = framed ? {} : tab
  vi.stubGlobal("window", tab)
  vi.stubGlobal("location", new URL(href))
  return pageEvent({ n: "pageview", u: href, d: "simplex.domains", r: referrer })
}

describe("a page view", () => {
  it("names only the page's path, without the query and the hash", () => {
    const paths: [string, string][] = [
      ["https://simplex.domains/?order=inv-1", "https://simplex.domains/"],
      ["https://simplex.domains/?registration=reg-1", "https://simplex.domains/"],
      ["https://simplex.domains/#/edit/reg-1", "https://simplex.domains/"],
      ["https://simplex.domains/register#?name=bakery&order=reg-1", "https://simplex.domains/register"],
      ["https://simplex.domains/code#?from=order&reference=ref-1", "https://simplex.domains/code"],
      ["https://simplex.domains/names", "https://simplex.domains/names"],
    ]
    for (const [href, url] of paths) expect(sentFrom(href)?.u, href).toBe(url)
  })

  it("names only the origin of the page that linked to this one", () => {
    expect(sentFrom("https://simplex.domains/names", { referrer: "https://simplex.domains/?order=inv-1" })?.r).toBe("https://simplex.domains")
    expect(sentFrom("https://simplex.domains/", { referrer: "https://simplex.chat/blog/post?x=1#y" })?.r).toBe("https://simplex.chat")
    expect(sentFrom("https://simplex.domains/")?.r).toBeNull()
  })

  it("is not sent from a frame, the dev server, the tests' servers or another host", () => {
    expect(sentFrom("https://simplex.domains/?order=inv-1", { framed: true })).toBeNull()
    for (const href of ["http://127.0.0.1:5173/", "http://localhost:5173/", "http://127.0.0.1:4173/names", "https://names.example/"]) expect(sentFrom(href), href).toBeNull()
  })
})
