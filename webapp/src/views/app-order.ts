import * as api from "../api.ts"
import { type AppOrder, appOrderOf, appSigner, revealFor, yearsOf } from "../app-order.ts"
import { loadedSite } from "../config.ts"
import { alertBox, btn, el, type Kid, setAction } from "../dom.ts"
import { dollars, methodName } from "../format.ts"
import { paymentUri, qrSvg } from "../qr.ts"
import { coinOf } from "../screens/order.ts"
import { APP_ORDER_URL } from "../screens/routes.ts"
import { METHODS, openMethods } from "../screens/checkout.ts"
import { type MountedCard, mountCard, publishableKey } from "../stripe.ts"
import { copyField, methodRadios } from "./order.ts"
import { asStep, currentRoute, draw, isRoute, kept, outcome, pageTheme, screen, whenLeaving } from "./shell.ts"

export const APP_ORDER_PATH = "/#/pay"

const TICKER: Record<"btc" | "xmr", string> = { btc: "BTC", xmr: "XMR" }
const WALLET = "Open in wallet"
const POLL_PAUSE_MS = 3000
const STAND_IN: MountedCard = { confirm: async () => ({ kind: "submitted" }), destroy: () => undefined }

type Stage =
  | { kind: "missing" }
  | { kind: "choose"; method: api.Method; busy: boolean; error: string | null }
  | { kind: "queued"; registrationId: string }
  | { kind: "pay"; invoice: api.InvoiceView; busy: boolean; submitted: boolean; error: string | null }
  | { kind: "paid"; invoice: api.InvoiceView }
  | { kind: "expired"; invoice: api.InvoiceView }

let link: AppOrder | null = null
let stage: Stage = { kind: "missing" }
let route = -1
let card: MountedCard | null = null
let cardFor: string | null = null

const offMethods = () => {
  const open = openMethods(loadedSite())
  return METHODS.filter((m) => !open.includes(m))
}

const firstOpen = (): api.Method => METHODS.find((m) => !offMethods().includes(m)) ?? "card"

const errorText = (e: unknown) => e instanceof api.ApiError && e.code === "network"
  ? "The connection to the service failed. Please try again."
  : "The service refused this order. Please tap Pay in browser in SimpleX again."

export function appOrderPage(hashQuery: URLSearchParams): void {
  route = currentRoute()
  if (hashQuery.has("order")) {
    link = appOrderOf(hashQuery)
    history.replaceState(history.state, "", APP_ORDER_PATH)
    stage = link ? { kind: "choose", method: firstOpen(), busy: false, error: null } : { kind: "missing" }
  } else if (!link) stage = { kind: "missing" }
  const polls = new AbortController()
  whenLeaving(() => { polls.abort(); dropCard() })
  show()
  if (stage.kind === "queued" || stage.kind === "pay") void follow(polls.signal)
}

function set(next: Stage, signal?: AbortSignal): void {
  stage = next
  if (!isRoute(route)) return
  show()
  if (signal && (next.kind === "queued" || next.kind === "pay")) void follow(signal)
}

function show(): void {
  if (stage.kind !== "pay" || coinOf(stage.invoice)) dropCard()
  draw(`app-order-${stage.kind}`, (signal) => asStep(build(signal)))
}

function build(signal: AbortSignal): HTMLElement {
  switch (stage.kind) {
    case "missing": return missing()
    case "choose": return choose(link!, stage, signal)
    case "queued": return queued()
    case "pay": return coinOf(stage.invoice) ? payCrypto(stage.invoice) : payCard(stage)
    case "paid": return paid(link!, stage.invoice)
    case "expired": return expired(stage.invoice)
  }
}

const missing = () => outcome({
  tone: "warn", icon: "alert", title: "No order to pay",
  text: "This page holds no order from SimpleX, or it was reloaded. In SimpleX, tap Pay in browser again.",
})

function choose(o: AppOrder, s: Extract<Stage, { kind: "choose" }>, signal: AbortSignal): HTMLElement {
  const years = yearsOf(o)
  const total = el("section", { class: "card order" }, el("div", { class: "table" },
    el("div", { class: "trow total" }, el("span", {}, "Total"), el("span", {}, dollars(o.price)))))
  const pick = (method: api.Method) => { if (!s.busy) set({ ...s, method }) }
  const action = setAction(btn(`Pay ${dollars(o.price)} with ${methodName(s.method)}`, "", () => void order(o, s, signal)), s.busy, offMethods().includes(s.method))
  action.dataset.focus = "pay"
  return screen({ title: "Pay for your SimpleX name", lead: `One SimpleX name, for ${years} ${years === 1 ? "year" : "years"}.`, action },
    total,
    el("p", { class: "label" }, "Pay with"),
    methodRadios(s.method, offMethods(), s.busy, pick),
    s.error === null ? null : alertBox("danger", "alert", null, s.error))
}

async function order(o: AppOrder, s: Extract<Stage, { kind: "choose" }>, signal: AbortSignal): Promise<void> {
  if (s.busy) return
  set({ ...s, busy: true, error: null })
  try {
    const res = await api.createSignedOrder(appSigner(o), o.order, revealFor(o, s.method), s.method, o.price)
    const polls = new AbortController()
    whenLeaving(() => polls.abort())
    if (res.type === "invoice") set(stageOf(res.invoice), polls.signal)
    else set({ kind: "queued", registrationId: res.registrationId }, polls.signal)
  } catch (e) {
    if (!signal.aborted) set({ ...s, busy: false, error: errorText(e) })
  }
}

function stageOf(invoice: api.InvoiceView): Stage {
  if (invoice.status === "paid" || invoice.paidInFull === true) return { kind: "paid", invoice }
  if (invoice.status === "expired") return { kind: "expired", invoice }
  const before = stage.kind === "pay" && stage.invoice.invoiceId === invoice.invoiceId ? stage : null
  return { kind: "pay", invoice, busy: before?.busy ?? false, submitted: before?.submitted ?? false, error: before?.error ?? null }
}

async function follow(signal: AbortSignal): Promise<void> {
  const signer = appSigner(link!)
  while (!signal.aborted && (stage.kind === "queued" || stage.kind === "pay")) {
    try {
      if (stage.kind === "queued") {
        const view = await api.readRegistration(signer, stage.registrationId, undefined, signal)
        const invoiceId = view.payment.type === "invoice" ? view.payment.invoiceId : undefined
        if (invoiceId) set(stageOf(await api.readInvoice(signer, invoiceId, undefined, signal)))
        else await pause(signal)
      } else {
        const invoice = await api.readInvoice(signer, stage.invoice.invoiceId, api.seenOf(stage.invoice), signal)
        if (!signal.aborted) set(stageOf(invoice))
      }
    } catch {
      await pause(signal)
    }
  }
}

const pause = (signal: AbortSignal) => new Promise<void>((done) => {
  const t = setTimeout(done, POLL_PAUSE_MS)
  signal.addEventListener("abort", () => { clearTimeout(t); done() }, { once: true })
})

const queued = () => screen({ title: "Pay for your SimpleX name", lead: "Your order waits for its turn. The payment opens here when it comes." })

const waiting = () => el("span", { class: "waiting" }, el("i", { class: "dot", "aria-hidden": "true" }), "Waiting for payment")

function payCrypto(invoice: api.InvoiceView): HTMLElement {
  const coin = coinOf(invoice)!
  const due = Number(invoice.cryptoAmountPaid ?? "0") > 0 ? invoice.cryptoAmountDue! : invoice.cryptoAmount!
  const uri = paymentUri(coin, invoice.address!, due)
  const qr = uri ? el("div", { class: "qr" }, qrSvg(uri, `${methodName(coin)} payment`), el("a", { href: paymentUri(coin, invoice.address!, due, true)! }, WALLET)) : null
  return screen({ title: `Pay with ${methodName(coin)}`, lead: `${dollars(invoice.amount)} for one SimpleX name.` },
    el("div", { class: "card pay" },
      el("div", { class: "qr-grid" }, qr, el("div", { class: "copy-fields" }, copyField(`amount in ${TICKER[coin]}`, due), copyField(`${methodName(coin)} address`, invoice.address!))),
      uri ? el("a", { class: "wallet", href: uri }, WALLET) : null,
      el("div", { class: "pay-status" }, waiting(), el("span", { class: "ref" }, "Reference ", el("span", { class: "mono" }, invoice.invoiceId)))),
    el("span", { class: "note keep-note" }, "Keep the page open until the payment is received."))
}

function dropCard(): void {
  card?.destroy()
  card = null
  cardFor = null
}

function payCard(s: Extract<Stage, { kind: "pay" }>): HTMLElement {
  const form = kept("app-stripe-form", () => el("div", { class: "stripe" }))
  if (cardFor !== s.invoice.invoiceId) {
    dropCard()
    cardFor = s.invoice.invoiceId
    if (!publishableKey() && import.meta.env.DEV) {
      form.replaceChildren(el("p", { class: "label" }, "Test card form: no Stripe key is set, so Pay simulates a payment."))
      card = STAND_IN
    } else void mountCard(publishableKey(), s.invoice.clientSecret ?? "", form, pageTheme).then((mounted) => {
      if (cardFor !== s.invoice.invoiceId) return mounted?.destroy()
      if (!mounted) return set({ ...s, error: "The card form failed to load. Please reload the page from SimpleX." })
      card = mounted
      show()
    })
  }
  const action = setAction(btn(`Pay ${dollars(s.invoice.amount)}`, "", () => void payByCard(s)), s.busy, card === null || s.submitted)
  action.dataset.focus = "pay"
  const note: Kid = s.submitted ? alertBox("info", "clock", null, "Confirming your payment.") : s.error === null ? null : alertBox("danger", "alert", null, s.error)
  return screen({ title: "Pay by card", lead: `${dollars(s.invoice.amount)} for one SimpleX name.`, action, alt: el("span", { class: "note stripe-note" }, "The card form is provided by Stripe. Your card will be charged only when you press Pay.") },
    note, form)
}

async function payByCard(s: Extract<Stage, { kind: "pay" }>): Promise<void> {
  if (s.busy || !card) return
  set({ ...s, busy: true, error: null })
  const confirmed = await card.confirm()
  if (stage.kind !== "pay") return
  if (confirmed.kind === "submitted") set({ ...stage, busy: false, submitted: true })
  else set({ ...stage, busy: false, error: confirmed.kind === "error" ? confirmed.message : null })
}

function paid(o: AppOrder, invoice: api.InvoiceView): HTMLElement {
  const text = o.linkReturns ? "Go back to SimpleX: it registers your name." : "Go back to SimpleX on your computer: it registers your name."
  return outcome({ tone: "ok", icon: "check", title: "Payment received", text, reference: invoice.invoiceId,
    action: o.linkReturns ? el("a", { class: "btn", href: APP_ORDER_URL, "data-focus": "open-app" }, "Open in SimpleX") : null })
}

function expired(invoice: api.InvoiceView): HTMLElement {
  const paidPart = api.holdsPayment(invoice)
  return outcome({ tone: paidPart ? "danger" : "warn", icon: "alert", title: "The invoice expired",
    text: paidPart ? "Part of the payment arrived after the invoice expired. Please contact SimpleX support with the reference." : "Nothing was charged. In SimpleX, tap Pay in browser to pay again.",
    reference: paidPart ? invoice.invoiceId : undefined })
}
