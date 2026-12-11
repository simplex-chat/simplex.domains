import { describe, expect, it } from "vitest"
import { type CheckoutStep, checkoutStepOf, checkoutUrl, CODE_FROM_ORDER_URL, CODE_URL, EDIT_PATH, editUrl, fromOrder, HOME_URL, IN_PAGE_LINK, panelOf, panelUrl, routePath, SEARCH_URL, searchUrl, type View, viewOf } from "../src/screens/routes.ts"

describe("viewOf", () => {
  const cases: [string, string, View][] = [
    ["?order=inv1", "/", "order"],
    ["?registration=reg1", "/names", "order"],
    ["", "/checkout", "checkout"],
    ["", "/checkout/links", "checkout"],
    ["", "/checkout/code", "checkout"],
    ["", "/checkout/review", "search"],
    ["", "/checkout/", "search"],
    ["", "/names", "names"],
    ["", "/restore", "search"],
    ["", "/trademarks", "trademarks"],
    ["", "/code", "code"],
    ["", "/code/x", "search"],
    ["", "/cancel", "cancel"],
    ["", "/edit/reg-1_a", "edit"],
    ["", "/", "search"],
    ["", "/register", "search"],
    ["", "", "home"],
    ["?utm_source=app_ios", "", "home"],
    ["", "invest", "home"],
    ["", "trademarks", "home"],
    ["", "testing", "home"],
    ["", "updates", "home"],
    ["", "investor", "home"],
    ["", "utm_source=blog", "home"],
    ["", "/edit/", "search"],
    ["", "/unknown", "search"],
  ]
  for (const [query, path, view] of cases) {
    it(`reads ${view} from query "${query}" and path "${path}"`, () => {
      expect(viewOf(new URLSearchParams(query), path)).toBe(view)
    })
  }
})

describe("the home's panels", () => {
  it("are opened by the countdown's own links, which the home route reads back", () => {
    for (const panel of ["invest", "trademarks", "updates"] as const) {
      const path = panelUrl(panel).slice("#".length)
      expect(panelOf(path)).toBe(panel)
      expect(viewOf(new URLSearchParams(), path)).toBe("home")
    }
    expect(panelOf("")).toBeNull()
    expect(panelOf("/trademarks")).toBeNull()
    expect(panelOf("testing"), "the test names' panel, retired; its address opens the home").toBeNull()
  })

  it("leave the home for the search at its own address", () => {
    expect(viewOf(new URLSearchParams(), routePath(HOME_URL, ""))).toBe("home")
    expect(viewOf(new URLSearchParams(), routePath(SEARCH_URL, ""))).toBe("search")
  })
})

describe("the pages with paths of their own", () => {
  const cases: [string, string, View][] = [
    ["/register", "", "search"],
    ["/code", "", "code"],
    ["/names", "", "names"],
    ["/cancel", "", "cancel"],
    ["/", "", "home"],
    ["/registers", "", "home"],
    ["/register", "/checkout", "checkout"],
    ["/code", "/names", "names"],
  ]
  for (const [pathname, hashPath, view] of cases) {
    it(`read ${view} from "${pathname}" and the hash "${hashPath}"`, () => {
      expect(viewOf(new URLSearchParams(), routePath(pathname, hashPath))).toBe(view)
    })
  }

  it("are drawn in place when a link of the page leads to them, as are the routes after the hash and the query", () => {
    for (const link of ["/", "/register", "/code", "/names", "/cancel", "/register#?name=x", "/code#?from=order", "/#/checkout", "/?order=inv1"]) expect(IN_PAGE_LINK.test(link), link).toBe(true)
    for (const link of ["/registers", "/register/", "/sw.js", "#invest", "https://simplex.chat/contact"]) expect(IN_PAGE_LINK.test(link), link).toBe(false)
  })

  it("keep the search's name and order after the hash, and Check your code's from an order's page", () => {
    const url = new URL(searchUrl(new URLSearchParams({ name: "bakery", order: "reg-1" })), "https://simplex.domains")
    expect([url.pathname, url.search, url.hash]).toEqual(["/register", "", "#?name=bakery&order=reg-1"])
    const code = new URL(CODE_FROM_ORDER_URL, "https://simplex.domains")
    expect([code.pathname, code.search, code.hash]).toEqual(["/code", "", "#?from=order"])
  })
})

describe("checkoutStepOf and checkoutUrl", () => {
  const steps: [string, CheckoutStep][] = [["/checkout/links", "links"], ["/checkout/community", "community"], ["/checkout", "review"]]
  for (const [path, step] of steps) {
    it(`reads the ${step} step from "${path}", and its link leads back to that path`, () => {
      expect(checkoutStepOf(path)).toBe(step)
      expect(checkoutUrl(step)).toBe(`/#${path}`)
    })
  }
  it("reads the review from the name code step's former path", () => {
    expect(checkoutStepOf("/checkout/code")).toBe("review")
  })
})

describe("Check your code's links", () => {
  // as main.ts reads a link: the page's path, and the path and the query after the hash
  const read = (link: string) => {
    const url = new URL(link, "https://simplex.domains")
    const [hashPath, query = ""] = url.hash.replace(/^#/, "").split("?")
    return { view: viewOf(url.searchParams, routePath(url.pathname, hashPath)), fromOrder: fromOrder(new URLSearchParams(query)) }
  }
  it("opens Check your code from the header's link, and from an order's page saying so", () => {
    expect(read(CODE_URL)).toEqual({ view: "code", fromOrder: false })
    expect(read(CODE_FROM_ORDER_URL)).toEqual({ view: "code", fromOrder: true })
  })
})

describe("editUrl", () => {
  it("opens Edit links of the order, which the edit route reads back", () => {
    const url = editUrl("reg-1_A")
    expect(url).toBe("/#/edit/reg-1_A")
    const path = url.slice("/#".length)
    expect(viewOf(new URLSearchParams(), path)).toBe("edit")
    expect(EDIT_PATH.exec(path)?.[1]).toBe("reg-1_A")
  })
})
