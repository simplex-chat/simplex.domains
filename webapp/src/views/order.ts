// An order's page (?order=<invoice>) or a code registration's (?registration=<id>): payment, registration, and every ending.
import * as api from "../api.ts"
import { loadedSite, namesSite, readSite, refreshSale, saleOf } from "../config.ts"
import { alertBox, announce, btn, codeDisplay, copyButton, el, gradName, icon, type Kid, link, nameCodeQr, nameText, refill, setAction, tippedAction, type Tone, waitOut, withTip } from "../dom.ts"
import * as flow from "../flow.ts"
import { bonusDays, bonusHint, clock, dateOf, dollars, freeDays, methodName, SEP, termEnd, timeOf } from "../format.ts"
import { methodMark } from "../icons.ts"
import { paymentUri, qrSvg } from "../qr.ts"
import {
  closedBalance, type ClosedCase, closedCase, coinOf, costOf, failedAlert, failedLead, finished, supportCase, type SupportCase, initialState, type Note, type OrderEvent, type OrderKind,
  type OrderState, readToSign, reduce, refusalsOf, RETRY_MS, retryDue, REVEAL_ATTEMPTS, revealDue, revealKey, screenOf, stalledAt, unpaidOrClosed, unreadDelay, wakeAt, askAgainDue, termsAskedAgain, termsToAgree,
} from "../screens/order.ts"
import { METHODS, openMethods } from "../screens/checkout.ts"
import { LIMITED_LEAD } from "../screens/hold.ts"
import { termsToSign, ticked } from "../screens/terms.ts"
import { CODES_ONLY, codesOnly } from "../mode.ts"
import type { LinkKind } from "../names.ts"
import { checkoutUrl, CODE_URL, codeFromOrderUrl, editUrl, SEARCH_URL } from "../screens/routes.ts"
import { hasLinks, linksAction } from "../screens/names.ts"
import * as session from "../session.ts"
import * as store from "../store.ts"
import { type MountedCard, mountCard, publishableKey } from "../stripe.ts"
import { saleWords } from "./chrome.ts"
import { CODES_ONLY_LINE, CODES_ONLY_TITLE } from "./codes.ts"
import { linkChat } from "./links.ts"
import { NAME_KEY_NOTE, seenRegistered } from "./names.ts"
import { holdEnd, holdEnder, holdFrom, holdNotice, tabHold } from "./hold.ts"
import { loadNextRouteAfresh, UNKEPT_TICKS } from "./served-mode.ts"
import { NO_ORDERS, rowName, termsBox } from "./terms.ts"
import {
  asStep, type Builder, contactSupport, currentRoute, draw, drawLoading, focusOn, go, historyPlace, isRedraw, isRoute, kept, keptLive, outcome, pageTheme, redirect, referenceLine, refresh, screen,
  searchLink, showRefund, whenDropped, whenLeaving,
} from "./shell.ts"

// the count stays with its word on one line; a payment taken on first sight waits for no confirmation at all
const confirmations = (n: number) => (n === 1 ? "Waiting for 1\u00a0confirmation" : n > 1 ? `Waiting for ${n}\u00a0confirmations` : "Waiting for the payment to settle")

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

const ORDER_NOTE = "order-note"
const warning = (text: string): Note => ({ tone: "warn", icon: "alert", title: null, text })
const termsUnavailable = (e: unknown) => e instanceof api.ApiError && e.code === "terms_unavailable"
const NO_ORDERS_NOTE = warning(`${NO_ORDERS}. Please try again later.`)

let state: OrderState = initialState("", null)
let opened = 0
let pageRoute = -1
let reads = 0
let wakes: ReturnType<typeof setTimeout> | undefined
let held: store.OrderRecord | undefined
const heldSigner = () => flow.signerOf(held!.ownerCode)

export function orderPage(invoiceId: string | null, registrationId: string | null): void {
  const mine = currentRoute()
  const reference = invoiceId ?? registrationId!
  const redraw = isRedraw()
  if (!redraw || state.reference !== reference) {
    opened += 1
    // A reveal on its way outlasts the page, so the same order opened again does not sign it twice.
    state = initialState(reference, tabHold(), state.reference === reference ? state.reveal : null)
  }
  pageRoute = mine
  const polls = new AbortController()
  // another tab cancelling or paying this order changes what it is; other orders' changes leave this page, and a card form, alone
  const onStorage = (e: StorageEvent) => {
    const registration = state.view?.id ?? registrationId
    // a card paid in another tab, for an order this browser may have no record of, changes it too
    const ours = state.notHeld || (registration && e.key === store.orderKey(registration)) || (invoiceId && e.key === store.cardKey(invoiceId))
    if (ours && isRoute(mine)) refresh()
  }
  window.addEventListener("storage", onStorage)
  whenLeaving(() => { polls.abort(); clearTimeout(wakes); window.removeEventListener("storage", onStorage) })
  if (!redraw) whenDropped(() => { dropCard(); stopWatchingName(); instead = null })
  // the same order drawn again stays on screen until it is read, rather than blanking to a loading line
  if (redraw) document.querySelector("main")?.setAttribute("aria-busy", "true")
  else drawLoading("Opening the order…", asStep)
  void follow(mine, invoiceId, registrationId, polls.signal)
}

function dispatch(event: OrderEvent): void {
  const before = state
  state = reduce(state, event)
  if (!isRoute(pageRoute)) return
  const kind = screenOf(state)
  document.querySelector("main")?.removeAttribute("aria-busy")
  if (cardStays(before, kind)) showCard()
  else draw(kind, (signal) => asStep(BUILDERS[kind](state, signal)))
  if (kind !== "pay-card") dropCard()
  if (!checksName(state)) stopWatchingName()
  if (kind === "registered") seenRegistered(state.view!, state.invoice)
  if (revealDue(state)) reveal(state.view!, state.record!)
  else if (askAgainDue(state) && askingAgain !== opened) askAgain(state.record!)
  else if (retryDue(state)) retryLapsed(state.view!)
  wakeOnTime()
}

function wakeOnTime(): void {
  clearTimeout(wakes)
  const at = wakeAt(state)
  if (at !== null) wakes = setTimeout(() => dispatch({ type: "tick", now: api.serviceNow() }), at - api.serviceNow())
}

const isOpen = (gen: number) => gen === opened && isRoute(pageRoute)

const answer = (gen: number, event: OrderEvent) => { if (isOpen(gen)) dispatch(event) }
const reread = (gen: number) => { if (isOpen(gen)) refresh() }

function holdOn(e: unknown, lead: string, gen: number): boolean {
  if (!holdFrom(e)) return false
  if (isOpen(gen)) dispatch({ type: "hold-started", until: holdEnd(), lead })
  return true
}

const holdEnds = (signal: AbortSignal) => holdEnder(signal, () => dispatch({ type: "hold-ended" }))

const cardSubmittedAt = (invoice: api.InvoiceView | null, record: store.OrderRecord | undefined) =>
  record?.cardSubmittedAt ?? (invoice ? store.cardSubmittedAt(invoice.invoiceId) : undefined) ?? null

async function follow(mine: number, invoiceId: string | null, registrationId: string | null, signal: AbortSignal): Promise<void> {
  held = (invoiceId ? store.orderByInvoice(invoiceId) : undefined) ?? (registrationId ? store.orderByRegistration(registrationId) : undefined)
  if (!held) return dispatch({ type: "not-held" })
  const signer = heldSigner()
  let invoice: api.InvoiceView | null = null
  let view: api.RegistrationView | null = null
  let drawn = ""
  let drawnRecord = ""
  // siblings that could not be read are asked again even when the order's own answer has not changed
  let again = false
  let codeChecked = false
  let unreadReads = 0
  let status: api.Found["type"] | null | undefined
  // forgetting the last answer makes the next read answer at once
  const forget = () => {
    invoice = null
    view = null
  }
  while (isRoute(mine)) {
    const asked = Date.now()
    const seq = ++reads
    try {
      await namesSite()
      if (invoiceId) {
        invoice = await api.readInvoice(signer, invoiceId, invoice ? api.seenOf(invoice) : undefined, signal)
        view = invoice.registration
      } else {
        view = await api.readRegistration(signer, registrationId!, view?.version, signal)
      }
    } catch (e) {
      if (!isRoute(mine)) return
      if (e instanceof api.ApiError && e.code === "not_found") {
        // The service forgets an unpaid order some time after it closes; this browser may know what replaced it, or its
        // code may find it.
        const known = registrationId ? store.orderByRegistration(registrationId) : invoiceId ? store.orderByInvoice(invoiceId) : undefined
        if (known?.replacedBy) return redirect(known.replacedBy)
        let newer: store.OrderRecord | null
        try {
          newer = known ? await flow.newerOrder(known) : null
        } catch (e) {
          // the code's orders could not be asked for now; the link may still work, so the page asks again
          if (!isRoute(mine)) return
          const wait = api.retryDelay(e, RETRY_MS)
          if (wait === null) return dispatch({ type: "not-found" })
          dispatch({ type: "read-failed" })
          await sleep(wait)
          continue
        }
        if (!isRoute(mine)) return
        return newer ? redirect(store.orderUrl(newer)) : dispatch({ type: "not-found" })
      }
      dispatch({ type: "read-failed" })
      await sleep(e instanceof api.ApiError && e.retryAfter ? e.retryAfter * 1000 : RETRY_MS)
      continue
    }
    if (!isRoute(mine)) return
    const pause = api.toSignOf(view)?.type === "unread" ? unreadDelay(unreadReads++) : null
    if (pause === null) unreadReads = 0
    const paced = async () => {
      if (pause === null) return false
      await sleep(pause)
      forget()
      return true
    }
    const answered = JSON.stringify(invoice ?? view)
    if (answered === drawn && !again) {
      // one answered unchanged at once would otherwise poll in a tight loop
      if (!await paced() && Date.now() - asked < RETRY_MS) await sleep(RETRY_MS)
      continue
    }
    again = false
    const known = store.orderByRegistration(view.id) ?? (invoiceId ? store.orderByInvoice(invoiceId) : undefined)
    let record = known && await flow.syncRecord(known, view)
    if (!isRoute(mine)) return
    if (!record) return dispatch({ type: "not-held" })
    const made = view.payment.type === "invoice" ? view.payment.invoiceId : undefined
    if (!invoiceId && !record.invoiceId && made) {
      store.updateOrder(record.registrationId, { invoiceId: made })
      return redirect(store.invoiceUrl(made))
    }
    // A late payment to a replaced invoice keeps its page, which says that it is kept as the order's balance.
    let unread: number | null = null
    try {
      const closedEmpty = invoice !== null && api.closedEmpty(invoice)
      let replacement = closedEmpty ? record?.replacedBy : undefined
      // another browser may have made a newer invoice that this one never opened
      if (!replacement && closedEmpty && record) {
        const newer = await flow.newerOrder(record)
        replacement = newer ? store.orderUrl(newer) : undefined
      }
      if (!isRoute(mine)) return
      if (replacement) return redirect(replacement)
    } catch (e) {
      // a sibling's invoice could not be read; the page shows the order as this browser knows it and reads it again
      unread = api.retryDelay(e, RETRY_MS)
    }
    if (!isRoute(mine)) return
    if (view.phase.type !== "failed") codeChecked = false
    if (view.phase.type !== "taken") status = undefined
    if (invoice && invoice.status !== "open") store.clearCardSubmitted(invoice.invoiceId)
    if (invoice && invoice.status !== "open" && record?.cardSubmittedAt) {
      store.updateOrder(record.registrationId, { cardSubmittedAt: undefined })
      record = { ...record, cardSubmittedAt: undefined }
    }
    record = (record && store.orderByRegistration(record.registrationId)) ?? record
    const recorded = JSON.stringify(record ?? null)
    if (answered !== drawn || recorded !== drawnRecord) {
      drawn = answered
      drawnRecord = recorded
      if (view.phase.type === "taken" && status === undefined) {
        status = await statusNow(view, record ?? null)
        if (!isRoute(mine)) return
      }
      dispatch({ type: "answered", seq, now: api.serviceNow(), invoice, view, record: record ?? null, cardSubmittedAt: cardSubmittedAt(invoice, record), nameStatus: status ?? null })
    }
    // A failed order is drawn before its code is checked, saying nothing of the code until the check answers; a rate
    // limit is waited out, counting down, as often as it is met.
    if (view.phase.type === "failed" && !codeChecked && !invoice && record?.prepaidCode && !record.codeRefusal) {
      codeChecked = true
      let spent = await codeSpent(record.prepaidCode)
      while (typeof spent === "object" && spent !== null) {
        if (!isRoute(mine)) return
        const wait = spent.checkAgainIn * 1000
        dispatch({ type: "code-check-due", at: api.serviceNow() + wait })
        await sleep(wait)
        if (!isRoute(mine)) return
        spent = await codeSpent(record.prepaidCode)
      }
      if (!isRoute(mine)) return
      if (state.codeCheckAt !== null && spent !== false) dispatch({ type: "code-check-due", at: null })
      if (spent) {
        store.updateOrder(record.registrationId, { codeRefusal: "code_used" })
        record = store.orderByRegistration(record.registrationId) ?? record
        drawnRecord = JSON.stringify(record)
        dispatch({ type: "record-changed", record, cardSubmittedAt: cardSubmittedAt(invoice, record) })
      } else if (spent === false) dispatch({ type: "code-checked" })
    }
    // a finished order whose siblings could not be read is read once more before the page stops following it
    if (finished(invoice, view) && unread === null) return
    if (await paced()) continue
    if (unread !== null && invoice?.status !== "open") {
      await sleep(unread)
      forget()
      again = true
    }
  }
}

async function statusNow(view: api.RegistrationView, record: store.OrderRecord | null): Promise<api.Found["type"] | null> {
  const label = labelOf(view, record)
  if (label === null) return null
  const answer = await api.searchName(view.labelHash, label.length, readSite().chainId).catch(() => null)
  return answer?.found.type ?? null
}

function reveal(view: api.RegistrationView, record: store.OrderRecord): void {
  const key = revealKey(view)
  const reference = state.reference
  dispatch({ type: "reveal-sent", key })
  flow.revealOrder(view, record).catch((e) => {
    const refused = e instanceof api.ApiError && e.code === "bad_request"
    setTimeout(() => {
      dispatch({ type: refused ? "reveal-refused" : "reveal-failed", key })
      if (isRoute(pageRoute) && state.reference === reference) refresh()
    }, e instanceof api.ApiError && e.retryAfter ? e.retryAfter * 1000 : RETRY_MS)
  })
}

function retryLapsed(view: api.RegistrationView): void {
  const gen = opened
  dispatch({ type: "retry-started" })
  api.retry(heldSigner(), view.id).then(() => reread(gen), (e) => {
    if (holdOn(e, "", gen)) return
    setTimeout(() => {
      answer(gen, { type: "retry-ended", note: null })
      reread(gen)
    }, api.retryDelay(e, RETRY_MS) ?? RETRY_MS)
  })
}

// Terms of the name's kind that changed on chain since the order are agreed to again before the owner signs their
// acceptance at the reveal.
let askingAgain: number | null = null
function askAgain(record: store.OrderRecord): void {
  const gen = opened
  askingAgain = gen
  const done = () => { if (askingAgain === gen) askingAgain = null }
  // after a pause, a search that failed for now is made again, and after terms the service no longer has for the view's
  // hash, the view is read again
  const later = (delay: number, again: () => void) => setTimeout(() => { done(); again() }, delay)
  const tick = () => answer(gen, { type: "tick", now: api.serviceNow() })
  const { chainId } = readSite()
  api.searchName(state.view!.labelHash, record.label.length, chainId).then(async (searched) => {
    const terms = await api.currentTermsOf(readToSign(state.view!)!.acceptance.termsHash, chainId).catch(() => null)
    if (!isOpen(gen) || !askAgainDue(state)) return done()
    if (terms === null) return later(RETRY_MS, () => reread(gen))
    done()
    askTerms(gen, record.label, { terms, community: searched.community }, true)
    // the notice is focused only while the focus is on the page, not in the header, the footer or a dialog
    const active = document.activeElement
    if (active === document.body || active?.closest("body > main")) focusOn("reveal")
  // a refusal is no answer about the name, so the search is made again after a pause as well
  }, (e) => later(api.retryDelay(e, RETRY_MS) ?? RETRY_MS, tick))
}

// holdsFor is the screen's signal where the screen holds an action for the tab's wait
const noteLink = (link: NonNullable<Note["link"]>): Kid => "support" in link ? [...contactSupport("Please contact", link.support), "."] : [el("a", { href: link.href }, link.text), link.after]
const noteText = (note: Note): Kid => note.link ? [note.text, noteLink(note.link)] : note.text
export const noteBox = (note: Note) => alertBox(note.tone, note.icon, note.title, noteText(note))

function noteOf({ hold, note, codeCheckAt }: OrderState, holdsFor: AbortSignal | null): HTMLElement | null {
  if (holdsFor && hold) return holdNotice(hold, holdsFor)
  if (note || !holdsFor || codeCheckAt === null) return note && noteBox(note)
  const line = el("span", {})
  const notice = alertBox("warn", "clock", "Too many attempts", line)
  waitOut(line, Math.max(1, Math.ceil((codeCheckAt - api.serviceNow()) / 1000)), (left) => `Checking again in ${left}.`, () => undefined, holdsFor)
  return notice
}

const actionNote = (s: OrderState, holdsFor: AbortSignal | null) => keptLive(ORDER_NOTE, undefined, noteOf(s, holdsFor))

function buildUnreadable({ reference }: OrderState): HTMLElement {
  return outcome({ tone: "warn", icon: "alert", title: "The order could not be loaded now", text: "Loading again in a few seconds.", reference })
}

function buildUnknownLink(): HTMLElement {
  return outcome({ tone: "info", icon: "link", title: "This link does not work", text: "No order has this reference. Please check the link.",
    action: btn("Search a name", "", () => go(SEARCH_URL)) })
}

const row = (what: string, value: Kid, cls?: string) => el("div", { class: `trow${cls ? ` ${cls}` : ""}` }, el("span", {}, what), el("span", {}, value))

const BONUS_HINT = "bonus-hint"
const HUSHED = "hushed"

// The free days before the paid years start, with a hint saying why, which shows over the page on hover, focus or tap
// and Escape hides.
function term(years: number, termStart: number, now: number): Kid {
  const free = freeDays(termStart, now)
  if (free === 0) return `${years} years`
  const days = el("button", { class: "days", type: "button", "aria-describedby": BONUS_HINT, "data-focus": "bonus" }, bonusDays(free))
  const bonus = el("span", { class: "bonus" }, days, el("span", { class: "tip", id: BONUS_HINT, role: "tooltip" }, bonusHint(years, termStart)))
  days.addEventListener("keydown", (e) => { if (e.key === "Escape") bonus.classList.add(HUSHED) })
  days.addEventListener("blur", () => bonus.classList.remove(HUSHED))
  bonus.addEventListener("mouseleave", () => bonus.classList.remove(HUSHED))
  return [`${years} years `, bonus]
}

interface CardOrder { label: string; tld: string; community: api.Community | null; links: api.Links; years: number; termStart: number; total: string | null; hint: string | null }

export function orderCardOf(o: CardOrder): HTMLElement {
  const now = api.serviceNow() / 1000
  const name = `${o.label}.${o.tld}`
  const chats = api.LINK_KINDS.filter((kind) => o.links[kind]).map((kind) => linkChat(o.links[kind], kind, name, `chat-${kind}`))
  const side = chats.length ? el("span", { class: "chats" }, chats) : null
  return el("section", { class: "card order" },
    el("div", { class: "row" }, rowName(o.label, o.tld, o.community, "community"), side),
    el("div", { class: "table" },
      row("Name active for", term(o.years, o.termStart, now)),
      row("until", dateOf(termEnd(o.years, o.termStart, now))),
      o.total === null ? el("div", { class: "trow total" }, el("span", {}, "Free SimpleX name")) : row("Total", o.total, "total"),
      o.hint === null ? null : el("p", { class: "hint" }, o.hint)))
}

export function methodRadios(chosen: api.Method, unavailable: api.Method[], disabled: boolean, choose: (m: api.Method) => void): HTMLElement {
  // one Tab stop for the group, as a radio group has; arrows move between the methods open to choose
  const keyed = (e: KeyboardEvent, m: api.Method) => {
    const open = METHODS.filter((other) => !unavailable.includes(other))
    const by = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0
    if (e.key === "Enter" || e.key === " ") choose(m)
    else if (by && open.length) choose(open[(open.indexOf(m) + by + open.length) % open.length])
    else if (!by) return
    e.preventDefault()
  }
  const radios = METHODS.map((m) => {
    const off = unavailable.includes(m)
    const radio = el("div", { class: "method", role: "radio", "data-method": m, "data-focus": `method-${m}`, "aria-checked": String(m === chosen && !off), "aria-disabled": off || disabled ? "true" : undefined,
      tabindex: m === chosen ? "0" : "-1", onclick: () => choose(m), onkeydown: (e: Event) => keyed(e as KeyboardEvent, m) },
    methodMark(m), el("b", {}, methodName(m)))
    return off ? withTip(radio, `method-${m}-tip`, `${unavailableNow(m)}.`) : radio
  })
  return el("div", { class: "methods", role: "radiogroup", "aria-label": "Pay with" }, ...radios)
}

function offMethods(): api.Method[] {
  const open = openMethods(loadedSite())
  return METHODS.filter((m) => !open.includes(m))
}

const unavailableNow = (method: api.Method) => `${methodName(method)} is unavailable right now`

const newMethodOf = (s: OrderState): api.Method => s.invoice?.cryptoCurrency ?? "card"

const unavailableNote = (method: api.Method, label: string): Note => ({ tone: "warn", icon: "alert", title: unavailableNow(method),
  text: "Please ", link: { text: "order again", href: searchLink(label), after: " to pay another way." } })

function withMethodNote(s: OrderState): OrderState {
  const method = newMethodOf(s)
  return s.note || !offMethods().includes(method) ? s : { ...s, note: unavailableNote(method, s.record?.label ?? "") }
}

function waitingNote(s: OrderState): [string, string, string] {
  const words = saleWords(saleOf(loadedSite()))
  if (s.view!.phase.type !== "waiting" || !words) return ["", "", ""]
  return [words.lead, words.time, words.time ? "." : ""]
}

function buildWaiting(s: OrderState, signal: AbortSignal): HTMLElement {
  const phase = s.view!.phase
  const parts = [el("span", {}), el("span", { class: "time" }), el("span", {})]
  const tick = () => waitingNote(s).forEach((text, i) => { if (parts[i].textContent !== text) parts[i].textContent = text })
  tick()
  const timer = setInterval(tick, 1000)
  signal.addEventListener("abort", () => clearInterval(timer), { once: true })
  holdEnds(signal)(s.hold !== null)
  const record = s.record!
  const method = s.view!.payment.type === "invoice" ? s.view!.payment.method : null
  const disabled = phase.type !== "waiting" || s.busy !== null || s.hold !== null
  const off = offMethods()
  const choose = (m: api.Method) => {
    if (disabled || m === method || off.includes(m)) return
    changeMethod(m)
    focusOn(`method-${m}`)
  }
  return screen({ title: "Your order is in the queue", alt: phase.type === "waiting" ? cancelLink(s, "Cancel this order", cancelWaiting) : null },
    el("div", { class: "review" },
      orderCardOf({ label: record.label, tld: readSite().tld, community: s.view!.community, links: record, years: api.termYears(s.view!.community, s.view!.years), termStart: readSite().termStart,
        total: dollars(s.view!.price), hint: null }),
      method && el("section", { class: "pay-with" }, methodRadios(method, off, disabled, choose)),
      el("div", { class: "queue" }, phase.type !== "waiting" && el("p", { class: "queue-place" }, "The invoice is being prepared"), el("p", {}, ...parts),
        el("p", { class: "lead" }, "Please keep this page open, the invoice will be shown here."))),
    actionNote(s, signal),
    referenceLine(s.view!.id))
}

function buildWaitingClosed({ view, record }: OrderState): HTMLElement {
  if (record?.cancelled) return outcome({ tone: "info", icon: "info", title: "This order is cancelled", text: "Nothing was paid for it.",
    action: btn("Search a name", "", () => go(searchLink(""))), reference: view!.id })
  return outcome({ tone: "info", icon: "link", title: "This name is no longer available", text: "This name was reserved before this invoice was ready.",
    action: btn("Search a name", "", () => go(searchLink(""))), reference: view!.id })
}

function buildWaitingUnavailable({ view, record }: OrderState): HTMLElement {
  const label = labelOf(view!, record)
  return outcome({ tone: "info", icon: "info", title: "This name is no longer available",
    text: label ? [nameText(label, readSite().tld), " is no longer available."] : "The name is no longer available.",
    action: btn("Search another name", "", () => go(searchLink(""))), reference: view!.id })
}

function buildPaidByInvoice({ view, record }: OrderState): HTMLElement {
  return outcome({ tone: "info", icon: "link", title: "This order is paid by invoice", text: "Its page is the payment link it was made with.",
    action: record?.invoiceId ? btn("Open its payment", "", () => go(store.orderUrl(record))) : btn("Search a name", "quiet", () => go(searchLink(""))),
    reference: view!.id })
}

// a browser without the order's record learns the name only once it is revealed on chain
const labelOf = (view: api.RegistrationView, record: store.OrderRecord | null) => view.label ?? record?.label ?? null
const UNKNOWN_NAME = "The name shows once it is registered"

// what the order is for and what it cost, after its name where the screen has not said it already
function termLine({ view, invoice }: OrderState): Kid[] {
  const cost = costOf(view!, invoice)
  const years = api.termYears(view!.community, view!.years)
  if (cost === null) return [el("span", { class: "nowrap" }, `${years} years`), SEP, "With a code"]
  return [el("span", { class: "nowrap" }, `${dollars(cost)} / ${years} years`)]
}

// the order in one line, the lead of each screen that pays or registers it
function orderLine(s: OrderState): Kid[] {
  const label = labelOf(s.view!, s.record)
  return [label ? nameText(label, readSite().tld) : UNKNOWN_NAME, SEP, ...termLine(s)]
}

// under the action of each screen that takes the payment
const keepNote = () => el("span", { class: "note keep-note" }, "Keep the page open until the name is registered.")

const TICKER: Record<"btc" | "xmr", string> = { btc: "BTC", xmr: "XMR" }
const WALLET = "Open in wallet"

// the invoice an earlier try made, which a checkout opened in place of paying as it chose; said until its page is left
let instead: string | null = null
export const openedInstead = (invoiceId: string) => { instead = invoiceId }
const insteadWords = (invoice: api.InvoiceView) => instead !== invoice.invoiceId ? null : "You already have an open invoice for this name."
const insteadLine = (invoice: api.InvoiceView) => {
  const words = insteadWords(invoice)
  return words && el("p", { class: "note" }, words)
}

function copyField(label: string, value: string): HTMLElement {
  // A long value, as an address, may break between any two letters, which the field's balance evens out: WebKit
  // balances only between the breaks it is given, Firefox only in a word that breaks anywhere (.word).
  const shown = [...value].flatMap((ch, i) => i ? [el("wbr"), ch] : [ch])
  return el("div", { class: "copy-field" }, el("span", { class: "label" }, label),
    el("div", { class: "val" }, el("span", { class: "word" }, ...shown), copyButton(value, "field-copy", `Copy ${label}`)))
}

function validLine(invoice: api.InvoiceView, signal: AbortSignal): HTMLElement {
  const left = () => (Date.parse(invoice.expiresAt) - api.serviceNow()) / 1000
  const time = el("span", { class: "time" })
  onTheSecond(left, () => { time.textContent = clock(left()) }, signal)
  return el("span", {}, "Invoice valid for ", time)
}

// Someone may register the name before an unpaid invoice is paid, so its pay page checks the name as it opens and
// every few minutes. A browser without the order's record does not know the name's length, which the search needs.
const NAME_CHECK_MS = 5 * 60_000
const NAME_NOTE = "name-note"
let nameCheck: { invoiceId: string; taken: boolean; at: number } | null = null
let nameWatch: { invoiceId: string; timer?: ReturnType<typeof setTimeout> } | null = null
// the payment's details on the pay page in view, which a name taken meanwhile turns off
let payDetails: HTMLElement | null = null

const checksName = (s: OrderState) => (screenOf(s) === "pay-crypto" || screenOf(s) === "pay-card") && !partlyPaid(s.invoice!) && labelOf(s.view!, s.record) !== null
const nameTaken = () => nameCheck !== null && nameCheck.invoiceId === state.invoice?.invoiceId && nameCheck.taken

function watchName(s: OrderState): void {
  const invoiceId = s.invoice!.invoiceId
  if (nameWatch?.invoiceId === invoiceId) return
  stopWatchingName()
  const { labelHash } = s.view!
  const { length } = labelOf(s.view!, s.record)!
  const watch: NonNullable<typeof nameWatch> = { invoiceId }
  nameWatch = watch
  const check = async () => {
    let next = NAME_CHECK_MS
    try {
      const answer = await api.searchName(labelHash, length, readSite().chainId)
      if (nameWatch !== watch) return
      nameCheck = { invoiceId, taken: answer.found.type === "registered" || answer.found.type === "taken", at: Date.now() }
      showNameCheck()
    } catch (e) {
      next = api.retryDelay(e, RETRY_MS) ?? NAME_CHECK_MS
    }
    if (nameWatch === watch) watch.timer = setTimeout(check, next)
  }
  void check()
}

function stopWatchingName(): void {
  clearTimeout(nameWatch?.timer)
  nameWatch = null
  nameCheck = null
  payDetails = null
}

// The note holds both sentences in one cell, the one not in force hidden, so it keeps its height as one replaces the
// other; it is hidden until the first check answers. The card page's note is its one notice (cardWords).
function nameNote(s: OrderState): HTMLElement {
  if (checksName(s)) watchName(s)
  const note = kept(NAME_NOTE, () => el("div", { class: "notice name-check unchecked", role: "status" }))
  fillNameNote(note, s)
  return note
}

// What the card page says above its form, other than its name's check, by priority under a taken name: what an action
// met, that this browser cannot remember a card payment, that an earlier try's invoice opened. It says one thing there,
// in the room held for the name's note, so nothing reaches Pay.
function cardWords(s: OrderState): { tone: Note["tone"] | null; words: Kid[] }[] {
  const opened = insteadWords(s.invoice!)
  return [
    s.note && { tone: s.note.tone, words: [s.note.title && [el("b", {}, `${s.note.title}.`), " "], noteText(s.note)] },
    store.canPersist() ? null : { tone: "warn" as const, words: [el("b", {}, "This order cannot be saved in this browser."), " Please keep this page open until the payment is confirmed."] },
    opened === null ? null : { tone: null, words: [opened] },
  ].filter((said) => said !== null)
}

function fillNameNote(note: HTMLElement, s: OrderState): void {
  const card = screenOf(s) === "pay-card"
  const others = card ? cardWords(s) : []
  const other = others[0] ?? null
  const shown = JSON.stringify([nameCheck, card, others.length, card && s.note, other?.tone ?? null])
  if (note.dataset.shown === shown) return
  note.dataset.shown = shown
  const taken = nameTaken()
  const time = timeOf(nameCheck?.at ?? Date.now())
  const dontPay = "Please don't pay: cancel this invoice and choose another name."
  // the card page says them in brief, so Stripe's form fits above Pay with a name of 63 letters
  const free: Kid[] = [el("b", {}, card ? "Available" : "The name is available"), ` at ${time}.`]
  const gone: Kid[] = [el("b", {}, "Taken"), ` at ${time}. ${dontPay}`]
  const said = taken ? gone : other?.words ?? free
  note.replaceChildren(...[free, gone, ...others.map((o) => o.words)].map((words) => {
    const sentence = el("span", {}, ...words)
    sentence.classList.toggle("sizer", words !== said)
    return sentence
  }))
  const tone = taken ? "danger" : other?.tone
  note.classList.toggle("danger", tone === "danger")
  note.classList.toggle("warn", tone === "warn")
  note.classList.toggle("unchecked", nameCheck === null && !other)
}

function refillNameNote(s: OrderState): void {
  const note = document.querySelector<HTMLElement>("body > main .name-check")
  if (note) fillNameNote(note, s)
}

// what a check answered shows in place, so the card form keeps what was typed
function showNameCheck(): void {
  if (!isRoute(pageRoute) || !checksName(state)) return
  refillNameNote(state)
  if (payDetails) turnOff(payDetails, nameTaken())
  if (payButton) setAction(payButton, state.busy === "card", card === null || nameTaken())
}

function turnOff<T extends HTMLElement>(details: T, off: boolean): T {
  details.classList.toggle("off", off)
  details.inert = off
  return details
}

const PART_SEEN = "Part of the payment was received."
const restAsked = (invoice: api.InvoiceView, coin: "btc" | "xmr") => `Please send the remaining ${invoice.cryptoAmountDue} ${TICKER[coin]} to the same address.`
const INVOICE_EXPIRED = "The invoice expired before the full amount arrived. Don't send more; what you sent is kept as your balance."

// A part-paid invoice stays open past its rate window until it closes, and past the window asks for no more: of its
// payment controls only the address stays. When the window ends in view, the words and controls that ask for more are
// hidden in place, so nothing on the screen moves.
function partLines(invoice: api.InvoiceView, coin: "btc" | "xmr", payMore: (HTMLElement | null)[], signal: AbortSignal): { notice: Kid; rate: HTMLElement; ended: boolean } {
  const left = () => (Date.parse(invoice.expiresAt) - api.serviceNow()) / 1000
  if (left() <= 0) return { notice: PART_SEEN, rate: el("span", {}, INVOICE_EXPIRED), ended: true }
  const rest = el("span", {}, restAsked(invoice, coin))
  const time = el("span", {})
  const held = el("span", {}, "Waiting for the rest of the payment", SEP, "Invoice valid for ", time)
  const expired = el("span", { class: "sizer" }, INVOICE_EXPIRED)
  onTheSecond(left, () => {
    if (left() > 0) time.textContent = clock(left())
    else if (expired.classList.contains("sizer")) {
      for (const node of [rest, held, ...payMore]) node?.classList.add("sizer")
      expired.classList.remove("sizer")
    }
  }, signal)
  return { notice: [PART_SEEN, " ", rest], rate: el("span", { class: "sized" }, held, expired), ended: false }
}

function cancelLink(s: OrderState, text = "Cancel this invoice", act = cancelInvoice): HTMLAnchorElement {
  const working = s.busy === "cancel"
  const cancel = link(working ? "Cancelling…" : text, () => void act())
  cancel.classList.add("danger-link")
  cancel.dataset.focus = "cancel"
  if (working) cancel.setAttribute("aria-disabled", "true")
  return cancel
}

function buildPayCrypto(s: OrderState, signal: AbortSignal): HTMLElement {
  const inv = s.invoice!
  const coin = coinOf(inv)!
  const partial = Number(inv.cryptoAmountPaid ?? "0") > 0
  const due = partial ? inv.cryptoAmountDue! : inv.cryptoAmount!
  const uri = paymentUri(coin, inv.address!, due)
  holdEnds(signal)(s.hold !== null)
  // the QR's link shows on a laptop only, as styles.css draws the phone's layout without the QR
  const qr = uri ? el("div", { class: "qr" }, qrSvg(uri, `${methodName(coin)} payment`), el("a", { href: paymentUri(coin, inv.address!, due, true)! }, WALLET)) : null
  // labels in sentence case, as their copy buttons say them; the label style draws them in capitals
  const amount = copyField(`${partial ? "rest to send" : "amount"} in ${TICKER[coin]}`, due)
  const address = copyField(`${methodName(coin)} address`, inv.address!)
  const wallet = uri ? el("a", { class: "wallet", href: uri }, WALLET) : null
  const part = partial ? partLines(inv, coin, [qr, amount, wallet], signal) : null
  const waiting = el("span", { class: "waiting" }, el("i", { class: "dot", "aria-hidden": "true" }), "Waiting for payment")
  const note = part ? alertBox("warn", "alert", null, part.notice) : checksName(s) ? nameNote(s) : null
  // a phone opens its wallet from the link under the address, a laptop from the QR's
  payDetails = el("div", { class: "card pay" },
    part?.ended ? address : el("div", { class: "qr-grid" }, qr, el("div", { class: "copy-fields" }, amount, address)),
    part?.ended ? null : wallet,
    el("div", { class: "pay-status" }, part ? part.rate : waiting, part ? null : validLine(inv, signal), el("span", { class: "ref" }, "Reference ", el("span", { class: "mono" }, inv.invoiceId))))
  return screen({ title: `Pay with ${methodName(coin)}`, lead: orderLine(s), alt: partial ? null : cancelLink(s) },
    note,
    insteadLine(inv),
    turnOff(payDetails, nameTaken()),
    keepNote(),
    partial ? nameKey(s) : null,
    // a wait the tab is in shows why the link does nothing until it is over
    actionNote(s, partial ? null : signal))
}

// The Stripe frame reloads, losing what was typed, whenever its form moves in the page; so while the card screen stays
// for the same invoice, a change shows on Pay and its note where they are, as the badge store's card form does.
let card: MountedCard | null = null
// the form a card is mounted in, or being mounted in; a mount that answers after it was dropped is destroyed
let cardIn: HTMLElement | null = null
let cardMounts = 0
let payButton: HTMLButtonElement | null = null
// without a Stripe key in development, Pay does what a submitted card does; the mock's controls settle it
const STAND_IN: MountedCard = { confirm: async () => ({ kind: "submitted" }), destroy: () => undefined }

function dropCard(): void {
  cardMounts += 1
  card?.destroy()
  card = null
  cardIn?.replaceChildren()
  cardIn = null
  payButton = null
}

function mountInto(form: HTMLElement, invoice: api.InvoiceView): void {
  const mine = ++cardMounts
  cardIn = form
  const key = publishableKey()
  if (!key && import.meta.env.DEV) {
    cardStandIn(form)
    card = STAND_IN
    return
  }
  void mountCard(key, invoice.clientSecret ?? "", form, pageTheme).then((mounted) => {
    if (mine !== cardMounts) return mounted?.destroy()
    if (!mounted) return dispatch({ type: "card-failed" })
    card = mounted
    showCard()
  })
}

const cardStays = (before: OrderState, kind: OrderKind) =>
  payButton !== null && kind === "pay-card" && screenOf(before) === "pay-card" && before.invoice?.invoiceId === state.invoice?.invoiceId

function showCard(): void {
  if (!payButton) return
  setAction(payButton, state.busy === "card", card === null || nameTaken())
  document.querySelector('body > main [data-focus="cancel"]')?.replaceWith(cancelLink(state))
  refillNameNote(state)
}

async function payByCard(): Promise<void> {
  if (state.busy || !card) return
  const gen = opened
  const { invoice, record } = state
  dispatch({ type: "card-started" })
  const confirmed = await card.confirm()
  if (!isOpen(gen)) return
  if (confirmed.kind !== "submitted") return dispatch({ type: "card-refused", note: confirmed.kind === "error" ? { tone: "danger", icon: "alert", title: null, text: confirmed.message } : null })
  // The page knows the card was submitted without asking the service, so it shows that at once, in an outage too.
  const at = new Date(api.serviceNow()).toISOString()
  store.markCardSubmitted(invoice!.invoiceId, at)
  if (record) store.updateOrder(record.registrationId, { cardSubmittedAt: at })
  dispatch({ type: "card-submitted", at })
}

const STRIPE_NOTE = "The card form is provided by Stripe. Your card will be charged only when you press Pay."

function buildPayCard(s: OrderState): HTMLElement {
  const invoice = s.invoice!
  const form = kept("stripe-form", () => el("div", { class: "stripe" }))
  if (cardIn !== form) mountInto(form, invoice)
  const notice = nameNote(s)
  payDetails = turnOff(form, nameTaken())
  payButton = setAction(btn(`Pay ${dollars(invoice.amount)}`, "", () => void payByCard()), s.busy === "card", card === null || nameTaken())
  payButton.dataset.focus = "pay"
  // Stripe's note is under Pay and Cancel, so the form fits above Pay
  const alt = el("span", {}, cancelLink(s), el("span", { class: "note stripe-note" }, STRIPE_NOTE), keepNote())
  return screen({ title: "Pay by card", lead: orderLine(s), action: payButton, alt }, notice, form)
}

function cardStandIn(form: HTMLElement): void {
  const f = (text: string, value: string) => el("label", { class: "f" }, el("span", {}, text), el("div", { class: "box" }, value))
  form.append(el("p", { class: "label" }, "Test card form: no Stripe key is set, so Pay simulates a payment."),
    f("Card number", "4242 4242 4242 4242"), el("div", { class: "cols" }, f("Expiry", "12 / 30"), f("CVC", "123"), f("Country", "Portugal")))
}

// in codes-only mode a prepaid code is the only way to a name: nothing here orders or pays again
const codeAction = () => btn("Register with code", "", () => go(CODE_URL))
// a page opened before the service took codes only, refused a new invoice
const CODES_ONLY_NOTE: Note = { tone: "warn", icon: "key", title: CODES_ONLY_TITLE, text: `${CODES_ONLY_LINE} `, link: { text: "Enter a code", href: CODE_URL, after: "." } }

const CLOSED_TITLE = "Invoice closed"
const partlyPaid = (invoice: api.InvoiceView) => Number(invoice.cryptoAmountPaid ?? "0") > 0

function buildClosed(s: OrderState, signal: AbortSignal): HTMLElement {
  const inv = s.invoice!
  const closed = closedCase(s)!
  if (closed === "reversed") return outcome({ tone: "info", icon: "alert", title: CLOSED_TITLE, text: "The payment for this order was reversed, so the order is cancelled.", reference: inv.invoiceId,
    action: btn("Search a name", "quiet", () => go(searchLink(""))) })
  const [tone, text] = closedWords(closed, inv, s.view!)
  const kept = closedBalance(s)
  // only a new invoice is held for the tab's wait
  const reorders = !codesOnly() && (kept === "offer" || ((closed === "received" || closed === "expired") && !s.record!.replacedBy))
  holdEnds(signal)(s.hold !== null)
  const replaced = kept === "replaced" ? el("p", { class: "note" }, "What reached this invoice is kept as your balance.") : null
  return outcome({ tone, icon: "alert", title: CLOSED_TITLE, text, reference: inv.invoiceId,
    extra: [replaced, api.holdsPayment(inv) ? nameKey(s) : null, actionNote(reorders ? withMethodNote(s) : s, reorders ? signal : null)], agreement: reorders ? agreement(s, "reorder") : null,
    ...kept === "offer" ? balanceActions(s, newInvoiceButton(s, "", reorder)) : { action: closedAction(s, closed) } })
}

function agreement({ ask, view, busy, reveal }: OrderState, focus: string): HTMLElement | null {
  if (!ask) return null
  const agree = (agreed: boolean) => dispatch({ type: "terms-agreed", agreed, now: api.serviceNow() })
  const accept = (accepted: boolean) => dispatch({ type: "terms-accepted", accepted, now: api.serviceNow() })
  // a reveal on its way has signed the ticked terms already
  const signing = reveal?.sending === true && reveal.key === revealKey(view!)
  const box = termsBox({ ...ask, tld: readSite().tld, chainId: readSite().chainId, disabled: busy !== null || signing }, agree, focus, accept)
  box.setAttribute(UNKEPT_TICKS, "")
  return box
}

const unagreed = ({ ask }: OrderState) => ask !== null && !ticked(ask)

// the box takes focus as it comes; the notice of changed terms takes the button's
function askTerms(gen: number, label: string, quote: Pick<flow.Quote, "terms" | "community">, changed = state.ask?.label === label): void {
  answer(gen, { type: "terms-asked", label, terms: quote.terms, community: quote.community, changed })
  if (!changed && isOpen(gen)) focusOn("agreed")
}

function termsOrAsk(gen: number, record: store.OrderRecord, signed: string | null | undefined, quote: flow.Quote): string | null {
  const terms = termsToSign(record.label, api.currentTerms(quote), signed, state.ask)
  if (terms === null) askTerms(gen, record.label, quote)
  return terms
}

// nothing is cancelled before the buyer has agreed to the terms the new invoice would sign
async function agreedFirst(gen: number, record: store.OrderRecord, invoice: api.InvoiceView): Promise<boolean> {
  try {
    const quote = await flow.quoteOf(record.label)
    if (!quote) return true
    return termsOrAsk(gen, record, api.signedTermsOf(invoice.registration.terms), quote) !== null
  } catch (e) {
    if (!holdOn(e, LIMITED_LEAD, gen)) {
      answer(gen, { type: "reorder-failed", note: termsUnavailable(e) ? NO_ORDERS_NOTE : warning("A new invoice was not created. Please try again in a moment.") })
    }
    return false
  }
}

// a late credit the service cannot make by itself, which support makes by hand
const creditBySupport = (reference: string): Kid[] => [" To have it credited, please ", ...contactSupport("contact", reference), "."]

const KEPT_ONCE: Record<Exclude<api.LateWait, "support">, string> = { confirming: "It will be added to your balance once confirmed.", crediting: "It will be added to your balance shortly." }

function closedWords(closed: Exclude<ClosedCase, "reversed">, inv: api.InvoiceView, view: api.RegistrationView): [Tone, Kid] {
  const waiting = view.latePayment
  const kept = (lead: string): Kid => waiting === "support" ? [lead, creditBySupport(inv.invoiceId)] : `${lead} ${waiting ? KEPT_ONCE[waiting] : "It is in your balance."}`
  switch (closed) {
    case "paid-late": return ["warn", kept("The payment was received after the invoice closed.")]
    case "cancelled": return ["info", "This invoice is closed. No payment was received."]
    case "received": {
      const coin = coinOf(inv)
      return ["warn", kept(coin && partlyPaid(inv) && !inv.paidInFull ? `${inv.cryptoAmountPaid} ${TICKER[coin]} was received, which is not the full amount.` : "The payment was received after the invoice closed.")]
    }
    case "expired": return ["info", "This invoice is closed. No payment was received."]
  }
}

// a new invoice is a new order of this order's name code, which only the browser holding it can make
function closedAction(s: OrderState, closed: ClosedCase): HTMLElement {
  const record = s.record!
  if (record.replacedBy) return btn("Open the new invoice", "quiet", () => go(record.replacedBy!))
  if (codesOnly()) return codeAction()
  if (closed === "paid-late") return btn("Search a name", "quiet", () => go(searchLink("")))
  if (closed === "cancelled") {
    const again = setAction(btn("Order again", "", () => void orderAgain(record)), s.busy === "reorder", s.hold !== null)
    again.dataset.focus = "reorder"
    return again
  }
  return newInvoiceButton(s, closed === "received" && !record.cancelled ? "quiet" : "", reorder)
}

// A cancelled order is ordered again on Check your order, with the same name code and the same links.
async function orderAgain(record: store.OrderRecord): Promise<void> {
  const gen = opened
  dispatch({ type: "reorder-started" })
  let quote: Awaited<ReturnType<typeof flow.quoteOf>>
  try {
    quote = await flow.quoteOf(record.label)
  } catch (e) {
    if (holdOn(e, LIMITED_LEAD, gen)) return
    return answer(gen, { type: "reorder-failed", note: termsUnavailable(e) ? NO_ORDERS_NOTE : warning("A new invoice was not created. Please try again in a moment.") })
  }
  if (!isOpen(gen)) return
  if (!quote) return go(searchLink(record.label))
  session.setCheckout({
    label: record.label, price: quote.price, years: quote.years, termStart: readSite().termStart, chain: flow.chainOf(readSite()), contact: record.contact, channel: record.channel,
    terms: quote.terms, community: quote.community,
    method: record.method === "code" ? "btc" : record.method, code: null, ownerCode: record.ownerCode, agreed: false, searchAt: historyPlace(), step: "review",
  })
  go(checkoutUrl("review"))
}

function newInvoiceButton(s: OrderState, cls: string, get: () => void): HTMLElement {
  const method = newMethodOf(s)
  const off = offMethods().includes(method)
  const again = setAction(btn("Get a new invoice", cls, get), s.busy === "reorder", s.hold !== null || unagreed(s) || off)
  again.dataset.focus = "reorder"
  return off ? tippedAction(again, "reorder-tip", `${unavailableNow(method)}.`) : again
}

// A card never submitted is on this screen only because its form failed to load.
function buildCardUnconfirmed(s: OrderState, signal: AbortSignal): HTMLElement {
  const inv = s.invoice!
  const formFailed = s.cardSubmittedAt === null
  const reorders = formFailed && !codesOnly()
  holdEnds(signal)(s.hold !== null)
  return outcome({ tone: "warn", icon: "alert", title: "Card payment not confirmed", reference: inv.invoiceId,
    text: formFailed ? "The card form did not load, so your card was not charged. Please reload the page."
      : "Please check this page later. If the payment is still not confirmed, enter the card again.",
    extra: [api.holdsPayment(inv) ? nameKey(s) : null, actionNote(s, reorders ? signal : null)], agreement: reorders ? agreement(s, "reorder") : null, action: cardAction(s, formFailed),
    alt: reorders ? coinLinks(s) : null })
}

// a card form that did not load leaves the coins: each cancels the card invoice and orders the name again paid with it
function coinLinks(s: OrderState): HTMLElement {
  const off = offMethods()
  const coin = (method: "btc" | "xmr") => {
    const pay = link(`Pay with ${methodName(method)}`, () => { if (!off.includes(method)) void reorderAfterCancel(method) })
    if (s.busy !== null || s.hold !== null || unagreed(s) || off.includes(method)) pay.setAttribute("aria-disabled", "true")
    return off.includes(method) ? withTip(pay, `coin-${method}-tip`, `${unavailableNow(method)}.`) : pay
  }
  return el("span", {}, coin("btc"), SEP, coin("xmr"))
}

// Once the service has seen a card payment, entering the card again could charge twice.
function cardAction(s: OrderState, formFailed: boolean): HTMLElement | null {
  if (formFailed) return codesOnly() ? codeAction() : newInvoiceButton(s, "", () => void reorderAfterCancel())
  return s.invoice!.amountPaid ? null : btn("Enter the card again", "", enterCardAgain)
}

async function reorderAfterCancel(method: api.Method = "card"): Promise<void> {
  if (state.busy || state.hold || unagreed(state)) return
  const gen = opened
  const signer = heldSigner()
  const invoice = state.invoice!
  const record = store.orderByInvoice(invoice.invoiceId)
  dispatch({ type: "reorder-started" })
  if (record && !await agreedFirst(gen, record, invoice)) return
  if (await cancelBeforeReorder(invoice, gen, signer)) return newInvoice(invoice, record, gen, signer, method)
  if (store.orderByInvoice(invoice.invoiceId)?.cancelled) reread(gen)
}

// The old invoice is cancelled before a new one is ordered; true when ordering again cannot charge twice.
async function cancelBeforeReorder(invoice: api.InvoiceView, gen: number, signer: api.Signer): Promise<boolean> {
  const say = (text: string) => answer(gen, { type: "reorder-failed", note: warning(text) })
  let after: api.InvoiceView
  try {
    after = await api.cancelInvoice(signer, invoice.invoiceId)
    const record = store.orderByInvoice(invoice.invoiceId)
    if (record && after.status !== "paid") store.updateOrder(record.registrationId, { cancelled: true })
  } catch (e) {
    const code = e instanceof api.ApiError ? e.code : "network"
    if (holdOn(e, LIMITED_LEAD, gen)) return false
    if (code !== "not_open") {
      say(code === "funded" ? "A payment was received, so the invoice cannot be cancelled." : "The invoice was not cancelled. Please try again in a moment.")
      return false
    }
    try {
      after = await api.readInvoice(signer, invoice.invoiceId)
    } catch {
      say("The invoice could not be read now. Try again in a moment.")
      return false
    }
  }
  if (after.status === "paid" && !unpaidOrClosed(after.registration)) {
    if (isOpen(gen)) go(store.invoiceUrl(after.invoiceId))
    return false
  }
  if (after.status === "paid" || !api.holdsPayment(after)) return true
  say("A payment was received, so the invoice cannot be cancelled. Quote the reference below.")
  return false
}

async function cancelWaiting(): Promise<void> {
  if (state.busy || state.hold) return
  const gen = opened
  const record = state.record!
  dispatch({ type: "cancel-started" })
  store.updateOrder(record.registrationId, { cancelled: true })
  try {
    await api.cancelWaiting(heldSigner(), record.registrationId)
    answer(gen, { type: "cancel-answered" })
    void refreshSale()
    reread(gen)
  } catch (e) {
    if (e instanceof api.ApiError) store.updateOrder(record.registrationId, { cancelled: false })
    if (e instanceof api.ApiError && e.code === "registration_changed") {
      answer(gen, { type: "cancel-answered" })
      return reread(gen)
    }
    if (holdOn(e, LIMITED_LEAD, gen)) return
    answer(gen, { type: "cancel-failed", note: warning("The order was not cancelled. Please try again in a moment.") })
  }
}

async function cancelInvoice(): Promise<void> {
  if (state.busy || state.hold) return
  const gen = opened
  const { invoice, record } = state
  dispatch({ type: "cancel-started" })
  try {
    const after = await api.cancelInvoice(heldSigner(), invoice!.invoiceId)
    if (record && after.status !== "paid") store.updateOrder(record.registrationId, { cancelled: true })
    answer(gen, { type: "cancel-answered" })
    reread(gen)
  } catch (e) {
    // an invoice that closed meanwhile, or an order another request changed first, is shown as it is now
    if (e instanceof api.ApiError && (e.code === "not_open" || e.code === "registration_changed")) {
      answer(gen, { type: "cancel-answered" })
      return reread(gen)
    }
    if (e instanceof api.ApiError && e.code === "funded") return answer(gen, { type: "cancel-failed", note: warning("A payment was received, so the invoice cannot be cancelled.") })
    if (holdOn(e, LIMITED_LEAD, gen)) return
    answer(gen, { type: "cancel-failed", note: warning("The invoice was not cancelled. Please try again in a moment.") })
  }
}

function buildConfirming(s: OrderState): HTMLElement {
  const invoice = s.invoice!
  const coin = coinOf(invoice)
  const notice = coin
    ? alertBox("info", "clock", confirmations(invoice.requiredConfirmations ?? 1), "Payment received. Waiting for network confirmations.")
    : alertBox("info", "clock", "Waiting for Stripe to\u00a0confirm", "Payment received. Waiting for Stripe, usually under a minute.")
  // a card Stripe has not confirmed can still be cancelled while nothing is paid, as an unpaid crypto invoice can
  const cancel = !coin && !invoice.amountPaid ? cancelLink(s) : null
  return screen({ title: coin ? "Confirming your payment" : "Paying by card", lead: orderLine(s), alt: cancel }, notice, referenceLine(invoice.invoiceId),
    api.holdsPayment(invoice) ? nameKey(s) : null, actionNote(s, null))
}

// a paid order's name key, shown on a tap; the same node through the page's draws, so it stays as the buyer left it
function nameKey(s: OrderState): HTMLElement | null {
  const code = s.record?.ownerCode
  if (!code) return null
  return kept("name-key", () => {
    const key = el("div", { hidden: true }, el("p", { class: "note center" }, NAME_KEY_NOTE), codeDisplay(code, "owner-code"))
    const toggle = link("Show name key", () => {
      key.hidden = !key.hidden
      toggle.textContent = key.hidden ? "Show name key" : "Hide name key"
    })
    return el("div", { class: "name-key center" }, store.canPersist() ? null : el("span", { class: "bad" }, "Browser storage disabled. "), toggle, key)
  })
}

function enterCardAgain(): void {
  const { invoice, record } = state
  store.clearCardSubmitted(invoice!.invoiceId)
  if (record) store.updateOrder(record.registrationId, { cardSubmittedAt: undefined })
  dispatch({ type: "record-changed", record: record && { ...record, cardSubmittedAt: undefined }, cardSubmittedAt: null })
}

function reorder(): void {
  if (unagreed(state)) return
  const gen = opened
  const { invoice, record } = state
  dispatch({ type: "reorder-started" })
  void newInvoice(invoice!, record ?? undefined, gen, heldSigner())
}

function buildPriceChanged({ record, invoice, price }: OrderState): HTMLElement {
  const { label } = record!
  return outcome({ tone: "warn", icon: "alert", title: "The price changed", text: `The total for this order changed to ${dollars(price!)}.`,
    action: btn("Search again", "", () => go(searchLink(label))), reference: invoice!.invoiceId })
}

async function newInvoice(invoice: api.InvoiceView, record: store.OrderRecord | undefined, gen: number, signer: api.Signer, method: api.Method = invoice.cryptoCurrency ?? "card"): Promise<void> {
  if (!isOpen(gen) || !record) return
  try {
    // the invoice as it is now: one still open, or paid into a registration, is the order; one paid after it closed
    // registered nothing, so the name is ordered again and the late payment is kept as the old order's balance
    const now = await api.readInvoice(signer, invoice.invoiceId)
    if (now.status === "open" || (now.status === "paid" && !unpaidOrClosed(now.registration))) {
      if (isOpen(gen)) go(store.invoiceUrl(invoice.invoiceId))
      return
    }
    // a new invoice is a new order of the same name code, at the price this one was made for
    await placeAgain(gen, record, api.signedTermsOf(now.registration.terms), method, invoice.amount)
  } catch (e) {
    await orderFailed(e, gen, record, method)
  }
}

function changeMethod(method: api.Method): void {
  const { view, record } = state
  if (state.busy || state.hold || !view || !record) return
  const gen = opened
  dispatch({ type: "reorder-started" })
  void placeAgain(gen, record, api.signedTermsOf(view.terms), method, view.price).catch((e: unknown) => orderFailed(e, gen, record, method))
}

async function placeAgain(gen: number, record: store.OrderRecord, signed: ReturnType<typeof api.signedTermsOf>, method: api.Method, price: number): Promise<void> {
  const quote = await flow.quoteOf(record.label)
  if (!quote) {
    if (isOpen(gen)) go(searchLink(record.label))
    return
  }
  const terms = termsOrAsk(gen, record, signed, quote)
  if (terms === null) return
  const built = await flow.orderRequest(flow.draftAgain(record, quote, terms, method))
  const res = await api.createOrder(flow.signerOf(record.ownerCode), built.request, method, price, readSite().chainId, session.testing())
  const ids = res.type === "invoice" ? { invoiceId: res.invoice.invoiceId, registrationId: res.invoice.registration.id } : { invoiceId: null, registrationId: res.registrationId }
  const next = store.orderUrl(ids)
  // the old record is the stored owner code until the new one is stored too
  store.saveOrder({ ...record, request: built.request, terms, ...ids, ...(res.type === "invoice" ? flow.paidWith(res.invoice) : { method, paid: price }), cancelled: false, cardSubmittedAt: undefined, replacedBy: undefined, createdAt: new Date(api.serviceNow()).toISOString() })
  // Your names lists the old order only while money it received needs its reference; its page leads to the new one
  if (ids.registrationId !== record.registrationId) store.updateOrder(record.registrationId, { replacedBy: next })
  if (next === store.orderUrl(record)) {
    answer(gen, { type: "reorder-answered" })
    return reread(gen)
  }
  if (isOpen(gen)) go(next)
}

async function orderFailed(e: unknown, gen: number, record: store.OrderRecord, method: api.Method): Promise<void> {
  if (!isOpen(gen)) {
    holdFrom(e)
    return
  }
  if (e instanceof api.ApiError && e.code === "name_taken") return go(searchLink(record.label))
  if (e instanceof api.ApiError && e.code === "order_exists") {
    const own = await flow.ownOrderFor(record.ownerCode, record.request.labelHash).catch(() => null)
    if (own && isOpen(gen)) return go(store.orderUrl(own))
  }
  if (e instanceof api.ApiError && e.code === "catalog_changed" && typeof e.body.price === "number") return dispatch({ type: "price-changed", price: e.body.price })
  if (e instanceof api.TermsChanged) return askTerms(gen, record.label, e, true)
  if (termsUnavailable(e)) return dispatch({ type: "reorder-failed", note: NO_ORDERS_NOTE })
  if (e instanceof api.ApiError && e.code === CODES_ONLY) {
    loadNextRouteAfresh()
    return dispatch({ type: "reorder-failed", note: CODES_ONLY_NOTE })
  }
  const waiting = screenOf(state) === "waiting"
  if (e instanceof api.ApiError && e.code === "provider_unavailable") {
    return dispatch({ type: "reorder-failed", note: waiting ? warning(`${methodName(method)} is unavailable right now. Please choose another way to pay.`) : unavailableNote(method, record.label) })
  }
  if (holdOn(e, LIMITED_LEAD, gen)) return
  dispatch({ type: "reorder-failed", note: waiting ? warning("The payment method was not changed. Please try again in a moment.")
    : { tone: "warn", icon: "alert", title: "The order could not be placed", text: "A new invoice was not created. Please try again in a moment." } })
}

type StageState = "done" | "active" | "failed" | ""
const STAGES = [
  { going: "Committing", done: "Committed" },
  { going: "Waiting", done: "Waiting" },
  { going: "Registering", done: "Registered" },
]

// `ended` names the last stage in place of its own word, as "Taken" for a name registered by someone else first
function stages(states: StageState[], ended?: string): HTMLElement {
  return el("ol", { class: "stages", role: "list" }, ...STAGES.map((stage, i) => el("li", { class: `stage ${states[i]}`.trim() },
    el("b", {}, i === STAGES.length - 1 && ended ? ended : states[i] === "done" ? stage.done : stage.going))))
}

// the stage a registration is at, said once as it is reached, never each second of its wait
let saidStage = ""
function sayStage(view: api.RegistrationView, states: StageState[]): void {
  const at = states.indexOf("active")
  const stage = `${view.id} ${at}`
  if (at < 0 || stage === saidStage) return
  saidStage = stage
  announce(STAGES[at].going)
}

const stagesOf = (view: api.RegistrationView): StageState[] => view.phase.type === "registering" ? ["done", "done", "active"] : view.phase.type === "committed" ? ["done", "active", ""] : ["active", "", ""]

function headingOf({ view, record }: OrderState): Kid {
  const label = labelOf(view!, record)
  return label ? ["Registering ", gradName(label, readSite().tld)] : "Registering the name"
}

const WAIT_NOTE = "It will take a few minutes and will continue automatically."
const LAPSED_NOTE = "The name was not signed in time"
const STALL_NOTE = "This is taking longer than usual. It will continue automatically."

function buildRegistering(s: OrderState, signal: AbortSignal): HTMLElement {
  const view = s.view!
  const states = stagesOf(view)
  sayStage(view, states)
  const refused = refusalsOf(s) >= REVEAL_ATTEMPTS
  const steps = stages(states)
  const stalled = stalledAt(s)
  const lapsed = api.lapsedOf(view)
  const clockNode = el("b", {})
  const note = el("span", {})
  const tryAgain = () => {
    dispatch({ type: "reveal-retried" })
    refresh()
  }
  const say = (node: HTMLElement, text: string) => { if (node.textContent !== text) node.textContent = text }
  // the wait's time, its line and the words under it move on each second between the screen's own changes
  const tick = () => {
    if (view.phase.type === "committed") fillWait(steps.children[1] as HTMLElement, view)
    const left = waitLeft(view)
    if (view.phase.type === "committed" && left > 0) {
      say(clockNode, clock(left))
      return say(note, WAIT_NOTE)
    }
    if (!clockNode.querySelector("svg")) clockNode.replaceChildren(icon("clock"))
    if (lapsed) return say(note, LAPSED_NOTE)
    if (stalled !== null && api.serviceNow() >= stalled) return say(note, STALL_NOTE)
    if (view.phase.type !== "committed") return say(note, WAIT_NOTE)
    waitsSeen.delete(view.id)
    if (view.label === null && (refused || termsToAgree(s))) say(note, "The registration is not signed yet.")
    else say(note, WAIT_NOTE)
  }
  onTheSecond(() => waitLeft(view), tick, signal)
  return screen({ title: headingOf(s), lead: "Keep this page open until the name is registered.", action: refused ? btn("Try again", "", tryAgain) : null },
    steps,
    // the note keeps the height of its longest words, so the page keeps still as they change
    el("div", { class: "countdown" }, clockNode, el("p", {}, note, el("span", { class: "sizer", "aria-hidden": "true" }, STALL_NOTE))),
    refused ? alertBox("danger", "alert", "The name could not be signed", "Please try again.") : null,
    referenceLine(s.invoice?.invoiceId ?? view.id),
    nameKey(s),
    termsAskedAgain(s) ? agreement(s, "reveal") : null)
}

const waitsSeen = new Map<string, number>()
// a timed wait's bar starts this full, so as it becomes active it reads apart from the stages still to come
const WAIT_FILL_START = 0.08
const waitLeft = (view: api.RegistrationView) => (api.committedOf(view)?.revealAfter ?? 0) - api.serviceNow() / 1000
function fillWait(stage: HTMLElement, view: api.RegistrationView): void {
  const now = api.serviceNow()
  const end = (api.committedOf(view)?.revealAfter ?? 0) * 1000
  if (!waitsSeen.has(view.id)) waitsSeen.set(view.id, now)
  const start = waitsSeen.get(view.id)!
  const done = end > start ? Math.min(1, (now - start) / (end - start)) : 1
  stage.style.setProperty("--done", String(Math.max(WAIT_FILL_START, done)))
}

const TURN_SLACK_MS = 20
function onTheSecond(left: () => number, f: () => void, signal: AbortSignal): void {
  if (signal.aborted) return
  let id: ReturnType<typeof setTimeout> | undefined
  const next = () => {
    clearTimeout(id)
    f()
    const l = left()
    id = setTimeout(next, l > 0 ? (l % 1) * 1000 + TURN_SLACK_MS : 1000)
  }
  signal.addEventListener("abort", () => clearTimeout(id), { once: true })
  next()
}

export const REFUSED_LINK: Record<LinkKind, string> = {
  contact: "The contact link is not a SimpleX short link to a contact.",
  channel: "The channel link is not a SimpleX short link to a channel.",
}

export const REPLACE_LINK = "Replace or remove it to register the name."

function buildNotOnDevice({ reference }: OrderState): HTMLElement {
  return outcome({ tone: "info", icon: "key", title: "The name key is not in this browser", text: "Please enter the name key you saved for this order.",
    action: btn("Enter your name key", "", () => go(codeFromOrderUrl(reference))), reference })
}

function buildRegistered(s: OrderState): HTMLElement {
  const view = s.view!
  const label = labelOf(view, s.record)
  const code = s.record?.ownerCode ?? null
  // the code's QR is under everything, there only while the code is shown
  const qr = el("div", { class: "code-qr" })
  const { tld } = readSite()
  return screen({ title: [label ? gradName(label, tld) : "The name", " is\u00a0registered"], lead: registeredLead(view) },
    code ? [el("div", { class: "card use" }, el("h2", {}, "Use your name in the app"),
      el("p", {}, "In SimpleX, open Your SimpleX address, tap Set SimpleX name and enter ", nameText(label ?? "", tld, "."), " For a channel, set it in the channel's profile.")),
    el("p", { class: "note center" }, NAME_KEY_NOTE),
    codeDisplay(code, "owner-code", true, (shown) => refill(qr, shown && nameCodeQr(code))),
    // under the code and over its QR, so showing the code moves it and nothing above it
    el("div", { class: "yours-edit center" }, btn(linksAction(hasLinks(s.record!, null)), "quiet small", () => go(editUrl(view.id)))), qr] : null)
}

function registeredLead(view: api.RegistrationView): string {
  const expiresAt = api.expiresAtOf(view)
  const until = expiresAt ? dateOf(expiresAt) : ""
  return `Registered until ${until}.`
}

function buildEnded({ view, record, invoice }: OrderState): HTMLElement {
  const label = labelOf(view!, record)
  return outcome({ tone: "warn", icon: "alert", title: "Registration cancelled",
    text: ["The registration of ", label ? nameText(label, readSite().tld) : "the name", " was cancelled because its payment was disputed or refunded."],
    action: codesOnly() ? codeAction() : btn("Search a name", "", () => go(searchLink(""))), reference: invoice?.invoiceId ?? view!.id })
}

// An order taken first keeps its payment or its code: a name is selected for the order, or support refunds the payment;
// only the browser holding the code asks for either. An order refunded since is shown as such.
function buildTaken(s: OrderState): HTMLElement {
  const { view: taken, record, invoice } = s
  const view = taken!
  const label = labelOf(view, record)
  const uses = codesOnly() ? " You can ask for a refund." : " Please choose another name, or ask for a refund."
  const note = !invoice ? null : api.paymentKept(view)
    ? el("div", { class: "notice plain" }, el("b", {}, "What you paid is in your balance."), uses)
    : el("div", { class: "notice plain" }, el("b", {}, "What you paid went to your balance."), " It has been refunded since; Your names shows it.")
  const reserved = s.nameStatus === "reserved"
  const title = label ? [gradName(label, readSite().tld), reserved ? " is\u00a0reserved" : " is no longer available"] : reserved ? "The name is reserved" : "The name is no longer available"
  return screen({ title, lead: reserved ? "It was reserved meanwhile, so it can't be registered." : undefined,
    ...balanceActions(s) },
    api.takenByOrder(view) ? stages(["failed", "", ""]) : stages(["done", "done", "failed"], reserved ? "Reserved" : "Taken"),
    note,
    referenceLine(invoice?.invoiceId ?? view.id),
    nameKey(s))
}

const REFUND = "refund"

// A name is selected for a taken code order, or a taken paid order whose payment is kept, and a closed one is given a new invoice for its own
// name by `same`; support refunds the payment kept. Only the browser holding the code asks for either. Otherwise another
// name is searched as usual.
function balanceActions({ view, invoice, record }: OrderState, same?: HTMLElement): { action: HTMLElement; alt: HTMLElement | null } {
  const kept = same !== undefined || api.paymentKept(view!)
  const another = () => go(searchLink("", api.selectable(view!) ? view!.id : undefined))
  const refund = record && kept ? link("Get a refund", () => showRefund(invoice?.invoiceId ?? view!.id, REFUND)) : null
  refund?.setAttribute("data-focus", REFUND)
  refund?.setAttribute("aria-haspopup", "dialog")
  if (codesOnly() && invoice) return { action: codeAction(), alt: refund }
  if (!same) return { action: btn("Choose another name", "", another), alt: refund }
  return { action: same, alt: refund }
}

function buildFailed(s: OrderState, signal: AbortSignal): HTMLElement {
  const { view: failed, invoice } = s
  const view = failed!
  const settled = supportCase(s)
  const continued = setAction(btn("Continue", "", () => void continueOrder()), s.busy === "continue", s.hold !== null)
  // with a code refused for good the order registers no name, so the page offers another search as the other endings do
  const action = settled === "unread" ? continued
    : s.codeRefused ? btn("Search a name", "quiet", () => go(searchLink(""))) : null
  holdEnds(signal)(s.hold !== null)
  const failedAt: StageState[] = view.commitTx === null ? ["failed", "", ""] : ["done", "done", "failed"]
  const reference = invoice?.invoiceId ?? view.id
  return screen({ title: invoice ? "Paid, not registered" : "Not registered", lead: settled ? undefined : failedLead(s), action },
    el("p", { class: "note center" }, ...orderLine(s)),
    stages(failedAt),
    alertBox("danger", "alert", failedAlert(s), settled ? supportText(settled, view, reference) : [...contactSupport("Please contact", reference), "."]),
    actionNote(s, signal),
    referenceLine(reference),
    nameKey(s))
}

function supportText(settled: SupportCase, view: api.RegistrationView, reference: string): Kid[] {
  const code = view.payment.type === "code"
  const contact = contactSupport("contact", reference)
  if (settled === "signatureRefused") return [`${code ? "Your code is kept" : "Your payment is kept"}. Please `, ...contact, "."]
  if (settled === "unread") {
    const until = view.phase.type === "failed" && view.phase.heldUntil ? dateOf(Date.parse(view.phase.heldUntil) / 1000) : ""
    return [`Please choose Continue before ${until} to finish the registration, or `, ...contact, "."]
  }
  return code
    ? ["Your code is released. Use it for another name. If it has expired, please ", ...contact, "."]
    : ["Your payment is in your balance. Please choose another name, or for a refund, ", ...contact, "."]
}

async function continueOrder(): Promise<void> {
  const gen = opened
  const record = state.record!
  const view = state.view!
  dispatch({ type: "continue-started" })
  try {
    await api.reveal(flow.signerOf(record.ownerCode), view.id, await flow.revealFor(record, view.duration, await api.signFor(view.labelHash, view.owner)))
    reread(gen)
  } catch (e) {
    if (holdOn(e, LIMITED_LEAD, gen)) return
    answer(gen, { type: "continue-failed", note: warning("That did not work. Please try again in a moment.") })
    reread(gen)
  }
}

// Another order may have spent the code since this one failed, which Continue would only find out. A code revoked or
// expired may still be held by this registration, whose Continue the service then takes, so only a spent one is refused.
// A code the service does not know (code_invalid), or revoked, was not spent; null when the service did not answer, and
// the seconds to wait when it refused the check for its rate limit.
async function codeSpent(code: string): Promise<boolean | null | { checkAgainIn: number }> {
  try {
    return (await api.checkCode(code)).state === "used"
  } catch (e) {
    if (!(e instanceof api.ApiError)) return null
    if (e.code === "code_invalid") return false
    return e.code === "rate_limited" ? { checkAgainIn: e.retryAfter ?? api.LIMITED_WAIT_S } : null
  }
}

const BUILDERS: Record<OrderKind, Builder<OrderState>> = {
  waiting: buildWaiting,
  "status:waiting-closed": buildWaitingClosed,
  "status:waiting-unavailable": buildWaitingUnavailable,
  "pay-crypto": buildPayCrypto,
  "pay-card": buildPayCard,
  confirming: buildConfirming,
  registering: buildRegistering,
  registered: buildRegistered,
  ended: buildEnded,
  taken: buildTaken,
  failed: buildFailed,
  "not-on-device": buildNotOnDevice,
  "status:closed": buildClosed,
  "status:card-unconfirmed": buildCardUnconfirmed,
  "status:paid-by-invoice": buildPaidByInvoice,
  "status:unreadable": buildUnreadable,
  "status:unknown-link": buildUnknownLink,
  "status:price-changed": buildPriceChanged,
}
