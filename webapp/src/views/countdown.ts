import { el, icon, type Kid } from "../dom.ts"
import { externalMark } from "../icons.ts"
import { HOME_URL, type Panel } from "../screens/routes.ts"
import { CONTACT_EMAIL, POPUP_TITLE, redirect, showDialog, SIMPLEX_SUPPORT } from "./shell.ts"

const WEFUNDER = "https://wefunder.com/simplex.chat"
const DEFAULT_SOURCE = "domains"
const SOURCE = /^[\w.-]{1,40}$/
const SIGNUP = "https://chat.us2.list-manage.com/subscribe/post?u=ddd892b258ae36e5438e6d4e1&id=ad6037a2fe&f_id=0018f8e3f0"
const NEWS = "https://simplex.chat/news/"

const pad = (n: number) => String(n).padStart(2, "0")

function sourceOf(query: URLSearchParams, hashQuery: URLSearchParams): string {
  const source = hashQuery.get("utm_source") ?? query.get("utm_source")
  return source && SOURCE.test(source) ? source : DEFAULT_SOURCE
}

const wefunder = (source: string) => `${WEFUNDER}?utm_source=${source}`
const outside = (href: string, cls: string, ...kids: Kid[]) => el("a", { class: cls, href, target: "_blank", rel: "noopener" }, ...kids)

export function clock(secondsLeft: () => number, startsAt: () => number, signal: AbortSignal): HTMLElement {
  const days = el("span", { class: "cd-big" }, "--")
  const daysLabel = el("span", { class: "cd-lbl" }, "days")
  const hours = el("span", { class: "cd-big" }, "--")
  const minutes = el("span", { class: "cd-big" }, "--")
  const secs = el("span", { class: "cd-big" }, "--")
  const sep = () => el("span", { class: "cd-sep", "aria-hidden": "true" }, el("i"), el("i"))
  const group = (big: HTMLElement, label: HTMLElement) => el("div", { class: "cd-grp" }, big, label)
  const when = el("span", {})
  let shownStart = NaN
  const tick = () => {
    const start = startsAt()
    if (start !== shownStart) {
      shownStart = start
      when.textContent = new Date(start).toLocaleString([], { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "short" })
    }
    const left = secondsLeft()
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
  return el("div", { class: "cd-clock" },
    el("p", { class: "cd-saleline" }, "Registration opens on ", when, ", in"),
    el("div", { class: "cd-count", "aria-label": "Time until launch" },
      group(days, daysLabel), sep(), group(hours, el("span", { class: "cd-lbl" }, "hrs")), sep(),
      group(minutes, el("span", { class: "cd-lbl" }, "min")), sep(), group(secs, el("span", { class: "cd-lbl" }, "sec"))))
}

const heading = (text: string) => el("h2", { id: POPUP_TITLE }, text)
const cta = (href: string, text: string) => outside(href, "cd-pill cd-panel-cta", text)
const panelLink = (href: string, text: string) => outside(href, "cd-panel-link", text, externalMark())

function panelKids(panel: Panel, source: string): Kid[] {
  switch (panel) {
    case "invest":
      return [heading("Invest to claim your name before launch"),
        el("p", {}, "If you invest $500 or more in the SimpleX Chat crowdfunding, you will receive ", el("strong", {}, "a free SimpleX domain as a perk"), ", and will be able to register it before launch."),
        el("p", {}, "You will control this name with your own key, and can point it to your channel, business or contact address in SimpleX Network."),
        el("div", { class: "cd-eyebrow" }, "Free SimpleX domain registration period"),
        el("div", { class: "cd-terms" },
          el("div", { class: "cd-term" }, el("span", {}, "Early bird"), el("span", {}, "5 years")),
          el("div", { class: "cd-term" }, el("span", {}, "After that"), el("span", {}, "3 years"))),
        cta(wefunder(source), "Learn more on Wefunder")]
    case "trademarks":
      return [heading("Own a trademark?"),
        el("p", {}, "You can reserve the matching SimpleX domain before launch. Email us at ", el("a", { href: `mailto:${CONTACT_EMAIL}` }, CONTACT_EMAIL),
          " or ", outside(SIMPLEX_SUPPORT, "", "connect in the SimpleX Chat app"), ".")]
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

const showPanel = (panel: Panel, source: string) => showDialog((close) => el("div", { class: "cd-panel" },
  el("button", { class: "cd-close", type: "button", "aria-label": "Close", onclick: close }, icon("close")),
  ...panelKids(panel, source)), () => redirect(`${HOME_URL}${location.search}`))

export function homePanel(panel: Panel | null, query: URLSearchParams, hashQuery: URLSearchParams): void {
  const source = sourceOf(query, hashQuery)
  for (const link of document.querySelectorAll<HTMLAnchorElement>(`a[href^="${WEFUNDER}"]`)) link.href = wefunder(source)
  if (panel) showPanel(panel, source)
}
