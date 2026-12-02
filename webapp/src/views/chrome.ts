// The header's parts that change: the phone's menu, which its button opens over the page, and the tab's active code.
import { el } from "../dom.ts"
import { dollars } from "../format.ts"
import { CODE_URL, viewOf } from "../screens/routes.ts"
import { codeCover } from "../screens/search.ts"
import * as session from "../session.ts"
import * as store from "../store.ts"
import { onDrawn, onPageLeft, refresh } from "./shell.ts"

const menuButton = () => document.querySelector<HTMLButtonElement>(".menu-button")!
const menu = () => document.querySelector<HTMLElement>("#menu")!
const PHONE = "(max-width: 520px)"
const COVERED = "body > .moved, body > main, body > .invest, body > footer"

function setMenu(open: boolean): void {
  menu().hidden = !open
  for (const part of document.querySelectorAll<HTMLElement>(COVERED)) part.inert = open
  menuButton().setAttribute("aria-expanded", String(open))
  menuButton().setAttribute("aria-label", open ? "Close menu" : "Menu")
}

function closeMenu(): void {
  if (!menu().hidden) setMenu(false)
}

function keepFocusIn(e: KeyboardEvent): void {
  const stops = [menuButton(), ...menu().querySelectorAll<HTMLElement>("a, button")]
  const [edge, next] = e.shiftKey ? [stops[0], stops.at(-1)!] : [stops.at(-1)!, stops[0]]
  if (document.activeElement !== edge) return
  e.preventDefault()
  next.focus()
}

const chip = () => document.querySelector<HTMLElement>(".code-chip")!

function choosingFor(): store.OrderRecord | null {
  const [path, query] = location.hash.slice(1).split("?")
  const id = viewOf(new URLSearchParams(), path) === "search" && query ? new URLSearchParams(query).get("order") : null
  return id ? store.orderByRegistration(id) ?? null : null
}

function orderWords(order: store.OrderRecord): (Node | string)[] {
  const cover = codeCover(order)
  if (!cover) return [`${dollars(order.paid)} / ${order.years} years`]
  return [el("span", { class: "code-word" }, "Code: "), cover.minLength === null ? `${cover.years} years` : `${cover.minLength}+ letters, ${cover.years} years`]
}

// the active code takes the place of Check your code, with what it pays
function showChip(): void {
  const order = choosingFor()
  const code = session.activeCode()
  chip().hidden = order === null && code === null
  document.querySelector<HTMLElement>(".check-link")!.hidden = !chip().hidden
  chip().querySelector<HTMLElement>(".unlink")!.hidden = order !== null
  const what = chip().querySelector(".what")!
  if (order) what.replaceChildren(...orderWords(order))
  else if (code) what.replaceChildren(el("span", { class: "code-word" }, "Code: "), `${code.minLength}+ letters, ${code.years} years`)
}

// a code taken off leaves the checkout it pays for too, unless its order is on its way
function removeChip(): void {
  const code = session.activeCode()
  session.setActiveCode(null)
  const c = session.checkout()
  if (c && !session.isSending(c) && c.code && c.code.display === code?.display) session.updateCheckout(c.label, { code: null })
  refresh()
}

function markCurrent(): void {
  const here = location.search ? null : location.hash.split("?")[0]
  for (const a of document.querySelectorAll<HTMLAnchorElement>(".top-links a, .menu a")) {
    if (a.getAttribute("href")?.slice(1) === here) a.setAttribute("aria-current", "page")
    else a.removeAttribute("aria-current")
  }
}

export function movedLine(site: string): HTMLElement {
  return el("p", { class: "moved" }, "The names page is now at ", el("a", { href: site }, new URL(site).host),
    ". To see your names there, copy each name code from ", el("a", { href: "/#/names" }, "Your names"),
    " and enter it in ", el("a", { href: `${site}${CODE_URL}` }, "Check your code"), ".")
}

export function setUpChrome(): void {
  chip().querySelector("button")!.addEventListener("click", removeChip)
  onDrawn(showChip)
  onDrawn(markCurrent)
  menuButton().addEventListener("click", () => setMenu(menu().hidden))
  // a link in the menu leaves it closed behind the page it opens, as does any other page reached meanwhile
  menu().addEventListener("click", (e) => { if ((e.target as Element).closest("a")) closeMenu() })
  document.addEventListener("keydown", (e) => {
    if (menu().hidden) return
    if (e.key === "Tab") return keepFocusIn(e)
    if (e.key !== "Escape") return
    closeMenu()
    menuButton().focus()
  })
  onPageLeft(closeMenu)
  matchMedia(PHONE).addEventListener("change", (e) => { if (!e.matches) closeMenu() })
}
