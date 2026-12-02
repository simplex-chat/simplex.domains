import { el, icon, type Kid } from "../dom.ts"
import { externalMark, methodMark, simplexMark } from "../icons.ts"
import { CODE_URL, HOME_URL, type Panel, panelUrl } from "../screens/routes.ts"
import { CONTACT_EMAIL, draw, onPageLeft, redirect, SIMPLEX_SUPPORT } from "./shell.ts"

const SALE_START = Date.UTC(2026, 11, 12, 18, 0, 0)

const WEFUNDER = "https://wefunder.com/simplex.chat"
const DEFAULT_SOURCE = "domains"
const SOURCE = /^[\w.-]{1,40}$/
const PANEL_TITLE = "panel-title"
const LEFT = "left"
const SIGNUP = "https://chat.us2.list-manage.com/subscribe/post?u=ddd892b258ae36e5438e6d4e1&id=ad6037a2fe&f_id=0018f8e3f0"
const TEST_NAMES = "https://testing-names.simplex.chat"
const TEST_NAMES_GUIDE = "https://github.com/simplex-chat/simplex-chat/blob/master/docs/guide/register-simplex-name.md"
const NEWS = "https://simplex.chat/news/"

const pad = (n: number) => String(n).padStart(2, "0")

function sourceOf(query: URLSearchParams, hashQuery: URLSearchParams): string {
  const source = hashQuery.get("utm_source") ?? query.get("utm_source")
  return source && SOURCE.test(source) ? source : DEFAULT_SOURCE
}

const wefunder = (source: string) => `${WEFUNDER}?utm_source=${source}`
const outside = (href: string, cls: string, ...kids: Kid[]) => el("a", { class: cls, href, target: "_blank", rel: "noopener" }, ...kids)

function clock(signal: AbortSignal): HTMLElement {
  const days = el("span", { class: "cd-big" }, "--")
  const daysLabel = el("span", { class: "cd-lbl" }, "days")
  const hours = el("span", { class: "cd-big" }, "--")
  const minutes = el("span", { class: "cd-big" }, "--")
  const secs = el("span", { class: "cd-big" }, "--")
  const sep = () => el("span", { class: "cd-sep", "aria-hidden": "true" }, el("i"), el("i"))
  const group = (big: HTMLElement, label: HTMLElement) => el("div", { class: "cd-grp" }, big, label)
  const tick = () => {
    const left = Math.floor(Math.max(0, SALE_START - Date.now()) / 1000)
    const d = Math.floor(left / 86400)
    days.textContent = String(d)
    daysLabel.textContent = d === 1 ? "day" : "days"
    hours.textContent = pad(Math.floor((left % 86400) / 3600))
    minutes.textContent = pad(Math.floor((left % 3600) / 60))
    secs.textContent = pad(left % 60)
  }
  tick()
  const timer = setInterval(tick, 1000)
  signal.addEventListener("abort", () => clearInterval(timer))
  const when = new Date(SALE_START).toLocaleString([], { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "short" })
  return el("div", { class: "cd-clock" },
    el("p", { class: "cd-saleline" }, "Sale starts on ", el("span", {}, when), ", in"),
    el("div", { class: "cd-count", "aria-label": "Time until the public sale" },
      group(days, daysLabel), sep(), group(hours, el("span", { class: "cd-lbl" }, "hrs")), sep(),
      group(minutes, el("span", { class: "cd-lbl" }, "min")), sep(), group(secs, el("span", { class: "cd-lbl" }, "sec"))))
}

const payButton = (mark: SVGElement, name: string) => el("button", { class: "cd-pay-btn", type: "button", disabled: true }, mark, name)

function countdown(source: string, signal: AbortSignal): HTMLElement {
  return el("section", { class: "launch" },
    el("div", { class: "cd-space" }),
    el("div", { class: "cd-headline" },
      el("h1", {}, "Your SimpleX domain"),
      el("p", { class: "cd-sub" }, "One name for your public channel and contact address")),
    el("div", { class: "cd-space cd-cap" }),
    clock(signal),
    el("div", { class: "cd-space cd-cap" }),
    el("div", { class: "cd-cta" },
      el("a", { class: "cd-pill", href: panelUrl("invest") }, "Invest to claim your name"),
      el("p", { class: "cd-perk" }, "Invest in SimpleX Chat ", el("br", { class: "cd-perk-br" }), "to get a free name for 5 years"),
      el("a", { class: "cd-code-link", href: CODE_URL }, "Register with code")),
    el("div", { class: "cd-space" }),
    el("div", { class: "cd-foot" },
      el("div", { class: "cd-pay" },
        el("span", { class: "cd-pay-note" }, "Pay at launch with"),
        el("div", { class: "cd-pay-row" }, payButton(methodMark("xmr"), "Monero"), payButton(methodMark("btc"), "Bitcoin"), payButton(simplexMark(), "In-app"))),
      el("div", { class: "cd-links" },
        outside(wefunder(source), "", "Invest on Wefunder"),
        el("span", { class: "cd-dot" }, "·"),
        el("a", { href: panelUrl("trademarks") }, "Trademark owners"),
        el("span", { class: "cd-dot" }, "·"),
        el("a", { href: panelUrl("testing") }, "Register a test name"))))
}

const heading = (text: string) => el("h2", { id: PANEL_TITLE }, text)
const cta = (href: string, text: string) => outside(href, "cd-pill cd-panel-cta", text)
const panelLink = (href: string, text: string) => outside(href, "cd-panel-link", text, externalMark())

function panelKids(panel: Panel, source: string): Kid[] {
  switch (panel) {
    case "invest":
      return [heading("Invest to claim your name before the sale"),
        el("p", {}, "If you invest $500 or more in the SimpleX Chat crowdfunding, you will receive ", el("strong", {}, "a free SimpleX domain as a perk"), ", and will be able to register it before the sale starts."),
        el("p", {}, "You will control this name with your own key, and can point it to your channel, business or contact address in SimpleX Network."),
        el("div", { class: "cd-eyebrow" }, "Free SimpleX domain registration period"),
        el("div", { class: "cd-terms" },
          el("div", { class: "cd-term" }, el("span", {}, "Early bird"), el("span", {}, "5 years")),
          el("div", { class: "cd-term" }, el("span", {}, "After that"), el("span", {}, "3 years"))),
        cta(wefunder(source), "Learn more on Wefunder")]
    case "trademarks":
      return [heading("Own a trademark?"),
        el("p", {}, "You can reserve the matching SimpleX domain before the sale starts. Email us at ", el("a", { href: `mailto:${CONTACT_EMAIL}` }, CONTACT_EMAIL),
          " or ", outside(SIMPLEX_SUPPORT, "", "connect in the SimpleX Chat app"), ".")]
    case "testing":
      return [heading("Register a test SimpleX name"),
        el("p", {}, "You can register a free test name and use it with your channel or contact address in the SimpleX Chat app. Test names will stop working in the app when the SimpleX name sale starts."),
        el("p", {}, "You will need an Ethereum wallet and to pay a transaction fee."),
        cta(TEST_NAMES, "Register a test name"),
        panelLink(TEST_NAMES_GUIDE, "How to register a test name")]
    case "updates":
      return [heading("Get launch updates"),
        el("p", {}, "We will email you updates about SimpleX names launch and other SimpleX Network news."),
        el("form", { class: "cd-updates", action: SIGNUP, method: "post", target: "_blank" },
          el("input", { type: "email", name: "EMAIL", placeholder: "Enter your email", "aria-label": "Email address", required: true }),
          el("input", { type: "hidden", name: "SOURCE", value: source }),
          el("span", { class: "cd-bot-field", "aria-hidden": "true" }, el("input", { type: "text", name: "b_ddd892b258ae36e5438e6d4e1_ad6037a2fe", tabindex: "-1", value: "" })),
          el("input", { type: "submit", name: "subscribe", value: "Notify me" })),
        panelLink(NEWS, "Or join SimpleX channel")]
  }
}

let shownPanel: HTMLDialogElement | null = null
onPageLeft(() => shownPanel?.close(LEFT))

function showPanel(panel: Panel, source: string): void {
  const dialog = el("dialog", { class: "modal", "aria-labelledby": PANEL_TITLE })
  const close = () => dialog.close()
  dialog.append(el("div", { class: "modal-backdrop", onclick: close }),
    el("div", { class: "cd-panel" },
      el("button", { class: "cd-close", type: "button", "aria-label": "Close", onclick: close }, icon("close")),
      ...panelKids(panel, source)))
  dialog.addEventListener("close", () => {
    shownPanel = null
    dialog.remove()
    if (dialog.returnValue !== LEFT) redirect(`${HOME_URL}${location.search}`)
  })
  shownPanel = dialog
  document.body.append(dialog)
  dialog.showModal()
}

export function countdownPage(panel: Panel | null, query: URLSearchParams, hashQuery: URLSearchParams): void {
  const source = sourceOf(query, hashQuery)
  draw("home", (signal) => countdown(source, signal))
  if (panel) showPanel(panel, source)
}
