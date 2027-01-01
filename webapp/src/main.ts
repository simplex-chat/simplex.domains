// The router: one page per route, redrawn on navigation.
import { startAnalytics } from "./analytics.ts"
import { loadConfig } from "./config.ts"
import { el } from "./dom.ts"
import { checkoutStepOf, EDIT_PATH, fromOrder, IN_PAGE_LINK, orderReference, routePath, viewOf } from "./screens/routes.ts"
import { appOrderPage } from "./views/app-order.ts"
import { checkoutPage } from "./views/checkout.ts"
import { movedLine, setUpChrome } from "./views/chrome.ts"
import { wefunderLinks } from "./views/countdown.ts"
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
  const query = new URLSearchParams(location.search)
  const [hashPath, hashQuery = ""] = location.hash.replace(/^#/, "").split("?")
  const path = routePath(location.pathname, hashPath)
  const view = viewOf(query, path)
  if (!configRead) return renderOnRead()
  nextRoute()
  switch (view) {
    case "home": {
      searchPage(new URLSearchParams(hashQuery))
      return wefunderLinks(query, new URLSearchParams(hashQuery))
    }
    case "order": return orderPage(query.get("order"), query.get("registration"))
    case "checkout": return checkoutPage(checkoutStepOf(path))
    case "names": return historyPage()
    case "trademarks": return trademarksPage()
    case "code": return checkCodePage(fromOrder(new URLSearchParams(hashQuery)), orderReference(new URLSearchParams(hashQuery)))
    case "cancel": return cancelPage()
    case "edit": return void editPage(EDIT_PATH.exec(path)![1])
    case "search": return searchPage(new URLSearchParams(hashQuery))
    case "pay": return appOrderPage(new URLSearchParams(hashQuery))
  }
}

function start(): void {
  setRenderer(render)
  // The worker keeps this build for opening offline, registered after load so it does not slow the first visit; the dev server has none.
  if (import.meta.env.PROD && "serviceWorker" in navigator) {
    addEventListener("load", () => {
      // checked for updates past the HTTP cache, which could keep a returning reader on an old worker
      navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch((e: unknown) => console.warn("This page will not open offline:", e))
    })
  }
  if (MOVED_TO) document.querySelector("body > header")!.after(movedLine(MOVED_TO))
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
}

if (window.top !== window.self) {
  document.body.replaceChildren(el("p", { class: "own-tab" }, "This page can be used only in its own tab. Please ",
    el("a", { href: location.href, target: "_blank", rel: "noopener" }, "open it in a new tab"), "."))
} else start()
