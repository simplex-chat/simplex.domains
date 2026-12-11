// The router: one page per route, redrawn on navigation.
import { countPage, startAnalytics } from "./analytics.ts"
import { loadConfig, loadedSite, modeOf, presaleStarted, refreshSale, saleOf } from "./config.ts"
import { el } from "./dom.ts"
import { pageMode, setPageMode } from "./mode.ts"
import { setTesting } from "./session.ts"
import { checkoutStepOf, EDIT_PATH, fromOrder, IN_PAGE_LINK, orderReference, panelOf, routePath, viewOf } from "./screens/routes.ts"
import { checkoutPage } from "./views/checkout.ts"
import { movedLine, saleLine, setUpChrome } from "./views/chrome.ts"
import { countdownPage } from "./views/countdown.ts"
import { cancelPage, checkCodePage, editPage, historyPage, trademarksPage } from "./views/names.ts"
import { orderPage } from "./views/order.ts"
import { searchPage } from "./views/search.ts"
import { followServedMode, reloadedForRoute } from "./views/served-mode.ts"
import { go, historyMoved, nextRoute, setRenderer } from "./views/shell.ts"

const MOVED_TO: string = import.meta.env.VITE_MOVED_TO ?? ""

let configRead = false
let rendersOnRead = false
const config = loadConfig().then(() => { configRead = true })

function renderOnRead(): void {
  if (rendersOnRead) return
  rendersOnRead = true
  void config.then(() => {
    rendersOnRead = false
    render()
  })
}

function render(): void {
  if (keepTesting() && configRead) setPageMode(modeOf(loadedSite()))
  const query = new URLSearchParams(location.search)
  const [hashPath, hashQuery = ""] = location.hash.replace(/^#/, "").split("?")
  const path = routePath(location.pathname, hashPath)
  const view = viewOf(query, path)
  countPage(view, path)
  if (view !== "home" && !configRead) return renderOnRead()
  nextRoute()
  switch (view) {
    case "home": {
      const sale = saleOf(loadedSite())
      if (!configRead) renderOnRead()
      else if (!panelOf(path) && sale && presaleStarted(sale)) return searchPage(new URLSearchParams(hashQuery))
      return countdownPage(panelOf(path), query, new URLSearchParams(hashQuery))
    }
    case "order": return orderPage(query.get("order"), query.get("registration"))
    case "checkout": return checkoutPage(checkoutStepOf(path))
    case "names": return historyPage()
    case "trademarks": return trademarksPage()
    case "code": return checkCodePage(fromOrder(new URLSearchParams(hashQuery)), orderReference(new URLSearchParams(hashQuery)))
    case "cancel": return cancelPage()
    case "edit": return void editPage(EDIT_PATH.exec(path)![1])
    case "search": return searchPage(new URLSearchParams(hashQuery))
  }
}

const TESTING_LINK = /^#token=([A-Za-z0-9_-]{22,})(?:&opens=(\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?Z))?$/

function keepTesting(): boolean {
  const link = TESTING_LINK.exec(location.hash)
  const opensAt = link?.[2] ? Math.floor(Date.parse(link[2]) / 1000) : undefined
  if (!link || (opensAt !== undefined && !Number.isFinite(opensAt))) return false
  setTesting(opensAt === undefined ? { token: link[1] } : { token: link[1], opensAt })
  history.replaceState(history.state, "", `${location.pathname}${location.search}`)
  return true
}

const SALE_READ_MS = 60_000

async function readSale(): Promise<void> {
  if (document.visibilityState !== "visible") return
  await refreshSale()
  const mode = modeOf(loadedSite())
  if (mode === pageMode()) return
  setPageMode(mode)
  const [hashPath] = location.hash.replace(/^#/, "").split("?")
  const view = viewOf(new URLSearchParams(location.search), routePath(location.pathname, hashPath))
  if (view === "home" || view === "search") render()
}

function followSale(): void {
  setInterval(() => { if (loadedSite()?.sale) void readSale() }, SALE_READ_MS)
}

function start(): void {
  keepTesting()
  setRenderer(render)
  window.addEventListener("hashchange", () => { if (TESTING_LINK.test(location.hash)) render() })
  // The worker keeps this build for opening offline, registered after load so it does not slow the first visit; the dev server has none.
  if (import.meta.env.PROD && "serviceWorker" in navigator) {
    addEventListener("load", () => {
      // checked for updates past the HTTP cache, which could keep a returning reader on an old worker
      navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch((e: unknown) => console.warn("This page will not open offline:", e))
    })
  }
  if (MOVED_TO) document.querySelector("body > header")!.after(movedLine(MOVED_TO))
  document.querySelector("body > main")!.before(saleLine(config))
  setUpChrome()
  window.addEventListener("popstate", (e) => {
    if (historyMoved(e) && !reloadedForRoute()) render()
  })
  // The second click of a double click is dropped everywhere: an action that redraws the page or opens a popup puts
  // another control under the pointer, where it would land (a checkbox, a payment method, the popup's backdrop).
  document.addEventListener("click", (e) => {
    if (e.detail <= 1) return
    e.preventDefault()
    e.stopImmediatePropagation()
  }, true)
  document.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse") return
    const tapped = (e.target as Element | null)?.closest(".tipped")
    document.querySelectorAll(".tipped.tapped").forEach((shown) => { if (shown !== tapped) shown.classList.remove("tapped") })
    tapped?.classList.add("tapped")
  })
  document.addEventListener("keydown", (e) => {
    if (e.key !== " " || !(e.target instanceof Element) || !e.target.matches('a[role="button"]')) return
    e.preventDefault()
    if (!e.repeat) (e.target as HTMLElement).click()
  })
  // A link from /?order=… to /#/… would load a new document, dropping what this page holds in memory, so its views switch in place.
  document.addEventListener("click", (e) => {
    const a = (e.target as Element | null)?.closest("a")
    const href = a?.getAttribute("href")
    if (!a || !href || a.target || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    if (!IN_PAGE_LINK.test(href)) return
    e.preventDefault()
    go(href)
  })
  startAnalytics()
  render()
  void config.then(followServedMode)
  void config.then(followSale)
}

if (window.top !== window.self) {
  document.body.replaceChildren(el("p", { class: "own-tab" }, "This page can be used only in its own tab. Please ",
    el("a", { href: location.href, target: "_blank", rel: "noopener" }, "open it in a new tab"), "."))
} else start()
