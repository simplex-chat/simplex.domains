import { el } from "../dom.ts"

const WEFUNDER = "https://wefunder.com/simplex.chat"
const DEFAULT_SOURCE = "domains"
const SOURCE = /^[\w.-]{1,40}$/

const pad = (n: number) => String(n).padStart(2, "0")

function sourceOf(query: URLSearchParams, hashQuery: URLSearchParams): string {
  const source = hashQuery.get("utm_source") ?? query.get("utm_source")
  return source && SOURCE.test(source) ? source : DEFAULT_SOURCE
}

const wefunder = (source: string) => `${WEFUNDER}?utm_source=${source}`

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

export function wefunderLinks(query: URLSearchParams, hashQuery: URLSearchParams): void {
  const source = sourceOf(query, hashQuery)
  for (const link of document.querySelectorAll<HTMLAnchorElement>(`a[href^="${WEFUNDER}"]`)) link.href = wefunder(source)
}
