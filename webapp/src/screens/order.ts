import { type Coin, committedOf, type Community, type FailReason, type Found, holdsPayment, type InvoiceView, lapsedOf, paidLate, type RegistrationView, reversedOrder, type Terms, toSignOf } from "../api.ts"
import { methodName } from "../format.ts"
import type { IconName } from "../icons.ts"
import type { CodeRefusal, OrderRecord } from "../store.ts"
import { type Hold, NO_LEAD } from "./hold.ts"
import { askFor, type TermsAsk, ticked } from "./terms.ts"

// a card payment Stripe has not confirmed after this long gets the "not confirmed" page
export const CARD_SLOW_MS = 10 * 60 * 1000
// refusals of the signed registration after which the page stops signing and says so
export const REVEAL_ATTEMPTS = 3
export const RETRY_MS = 3000
export const STALL_MARGIN_MS = 60_000
// a mainnet commit or register: a slow inclusion, then the service's 3 confirmations
export const TX_STALL_MS = 180_000
// A view whose chain reads failed is read again after these pauses, the last repeated while they fail: a held poll would
// wait for a change that a failed read never makes.
const UNREAD_PACING_MS = [5_000, 15_000, 30_000]
export const unreadDelay = (reads: number) => UNREAD_PACING_MS[Math.min(reads, UNREAD_PACING_MS.length - 1)]

export type OrderKind = "pay-crypto" | "pay-card" | "confirming" | "registering" | "registered" | "ended" | "taken" | "failed" | "not-on-device"
  | "status:closed" | "status:card-unconfirmed" | "status:paid-by-invoice" | "status:unreadable" | "status:unknown-link" | "status:price-changed"

export type ClosedCase = "paid-late" | "cancelled" | "received" | "expired" | "reversed"

type Action = "card" | "cancel" | "reorder" | "retry" | "continue"

export interface Note { tone: "warn" | "danger"; icon: IconName; title: string | null; text: string; link?: { text: string; href: string; after: string } | { support: string } }

interface Reveal { key: string; sending: boolean; refusals: number }

export interface OrderState {
  reference: string
  seq: number
  now: number
  invoice: InvoiceView | null
  view: RegistrationView | null
  record: OrderRecord | null
  cardSubmittedAt: string | null
  cardFailed: boolean
  reveal: Reveal | null
  busy: Action | null
  note: Note | null
  hold: Hold | null
  price: number | null
  gone: boolean
  codeRefused: boolean
  // the service said the order's code is unspent, which the failed page waits for before saying so
  codeKept: boolean
  // when the code, whose check met a rate limit, is checked again, on the service's clock
  codeCheckAt: number | null
  ask: TermsAsk | null
  // a taken or failed order's name, as one search answered it
  nameStatus: Found["type"] | null
  // when this page first saw the stage, or the buyer ticked changed terms in it, on the service's clock
  since: { stage: string; at: number } | null
}

export type OrderEvent =
  | { type: "answered"; seq: number; now: number; invoice: InvoiceView | null; view: RegistrationView; record: OrderRecord | null; cardSubmittedAt: string | null; nameStatus: Found["type"] | null }
  | { type: "record-changed"; record: OrderRecord | null; cardSubmittedAt: string | null }
  | { type: "read-failed" }
  | { type: "not-found" }
  | { type: "tick"; now: number }
  | { type: "card-started" }
  | { type: "card-submitted"; at: string }
  | { type: "card-failed" }
  | { type: "card-refused"; note: Note | null }
  | { type: "reveal-sent"; key: string }
  | { type: "reveal-refused"; key: string }
  | { type: "reveal-failed"; key: string }
  | { type: "reveal-retried" }
  | { type: "cancel-started" }
  | { type: "cancel-answered" }
  | { type: "cancel-failed"; note: Note }
  | { type: "reorder-started" }
  | { type: "reorder-failed"; note: Note }
  | { type: "price-changed"; price: number }
  | { type: "continue-started" }
  | { type: "continue-failed"; note: Note | null }
  | { type: "retry-started" }
  | { type: "retry-ended"; note: Note | null }
  | { type: "code-checked" }
  | { type: "code-check-due"; at: number | null }
  | { type: "terms-asked"; label: string; terms: Terms; community: Community | null; changed: boolean }
  | { type: "terms-agreed"; agreed: boolean; now: number }
  | { type: "terms-accepted"; accepted: boolean; now: number }
  | { type: "hold-started"; until: number; lead: string }
  | { type: "hold-ended" }

export function initialState(reference: string, hold: Hold | null, reveal: Reveal | null = null): OrderState {
  return { reference, seq: 0, now: 0, invoice: null, view: null, record: null, cardSubmittedAt: null, cardFailed: false, reveal, busy: null, note: null, hold, price: null, gone: false, codeRefused: false, codeKept: false, codeCheckAt: null, ask: null, nameStatus: null, since: null }
}

const stageOf = (view: RegistrationView) => `${view.id} ${view.phase.type}${view.phase.type === "committed" && view.label !== null ? " signed" : ""}`
const sinceOf = (since: OrderState["since"], view: RegistrationView, now: number) => since?.stage === stageOf(view) ? since : { stage: stageOf(view), at: now }

const start = (s: OrderState, action: Action): OrderState => ({ ...s, busy: action, note: null })
const askKept = (ask: TermsAsk | null, label: string | null) => ask && label !== null && label !== ask.label ? null : ask
const end = (s: OrderState, action: Action, change: Partial<OrderState>): OrderState => s.busy === action ? { ...s, busy: null, ...change } : s

function apply(s: OrderState, e: OrderEvent): OrderState {
  switch (e.type) {
    case "answered":
      if (e.seq <= s.seq) return s
      // a reveal the view shows as stored is no longer sending, so one the service clears is signed again under the same key
      return { ...s, seq: e.seq, now: e.now, invoice: e.invoice, view: e.view, record: e.record, cardSubmittedAt: e.cardSubmittedAt, ask: askKept(s.ask, e.record?.label ?? e.view.label),
        nameStatus: e.nameStatus, since: sinceOf(s.since, e.view, e.now), reveal: e.view.label !== null && s.reveal ? { ...s.reveal, sending: false } : s.reveal,
        busy: s.busy === "retry" && !lapsedOf(e.view) ? null : s.busy }
    case "record-changed": return { ...s, record: e.record, cardSubmittedAt: e.cardSubmittedAt, ask: askKept(s.ask, e.record?.label ?? null) }
    case "read-failed": return s
    case "not-found": return { ...s, gone: true }
    case "tick": return { ...s, now: e.now }
    case "card-submitted": return { ...s, cardSubmittedAt: e.at }
    case "card-failed": return { ...s, cardFailed: true }
    case "card-started": return start(s, "card")
    case "card-refused": return end(s, "card", { note: e.note })
    // at a reveal, the ask is kept only for the changed terms whose acceptance the reveal includes
    case "reveal-sent": return { ...s, ask: termsAskedAgain(s) ? s.ask : null, reveal: { key: e.key, sending: true, refusals: s.reveal?.key === e.key ? s.reveal.refusals : 0 } }
    case "reveal-refused": return s.reveal?.key === e.key ? { ...s, reveal: { ...s.reveal, sending: false, refusals: s.reveal.refusals + 1 } } : s
    case "reveal-failed": return s.reveal?.key === e.key ? { ...s, reveal: { ...s.reveal, sending: false } } : s
    case "reveal-retried": return s.reveal ? { ...s, reveal: { ...s.reveal, refusals: 0 } } : s
    case "cancel-started": return start(s, "cancel")
    case "cancel-answered": return end(s, "cancel", {})
    case "cancel-failed": return end(s, "cancel", { note: e.note })
    case "reorder-started": return start(s, "reorder")
    case "reorder-failed": return end(s, "reorder", { note: e.note })
    case "price-changed": return end(s, "reorder", { price: e.price })
    case "continue-started": return start(s, "continue")
    case "continue-failed": return end(s, "continue", { note: e.note })
    case "retry-started": return start(s, "retry")
    case "retry-ended": return end(s, "retry", { note: e.note })
    case "code-checked": return { ...s, codeKept: true, codeCheckAt: null }
    case "code-check-due": return { ...s, codeCheckAt: e.at }
    case "terms-asked": return { ...s, busy: null, ask: askFor(e.label, e.terms, e.community, e.changed) }
    // agreeing to changed terms times the stall from then
    case "terms-agreed": return s.ask ? { ...s, ask: { ...s.ask, agreed: e.agreed, changed: false }, since: termsAskedAgain(s) && s.since ? { ...s.since, at: e.now } : s.since } : s
    case "terms-accepted": return s.ask ? { ...s, ask: { ...s.ask, accepted: e.accepted, changed: false }, since: termsAskedAgain(s) && s.since ? { ...s.since, at: e.now } : s.since } : s
    case "hold-started": return { ...s, busy: null, note: null, hold: { until: Math.max(e.until, s.hold?.until ?? 0), lead: e.lead } }
    case "hold-ended": return { ...s, hold: null }
  }
}

const RETRY_CODE_NOTES: Record<CodeRefusal, [string, string]> = {
  code_used: ["Your code was used for another name", ""],
  code_invalid: ["This code is not valid", "The service no longer accepts it."],
  code_expired: ["This code has expired", "An expired code cannot register a name."],
}

// The service's refusal of a retry for the order's code, with the error to keep when no later retry gets past it.
export function retryRefusal(error: string): { note: Note; kept: CodeRefusal } | null {
  if (!Object.hasOwn(RETRY_CODE_NOTES, error)) return null
  const known = error as keyof typeof RETRY_CODE_NOTES
  const [title, text] = RETRY_CODE_NOTES[known]
  return { note: { tone: "warn", icon: "key", title, text }, kept: known }
}

// A refusal this browser kept shows with the failed page itself, so a reload never offers Try again first.
function keptRefusal(s: OrderState): OrderState {
  const kept = s.record?.codeRefusal
  const refusal = kept ? retryRefusal(kept) : null
  return refusal?.kept && !s.codeRefused && s.busy === null && screenOf(s) === "failed" ? { ...s, note: refusal.note, codeRefused: true } : s
}

export function reduce(state: OrderState, event: OrderEvent): OrderState {
  const next = apply(state, event)
  if (next === state || screenOf(next) === screenOf(state)) return keptRefusal(next)
  return keptRefusal({ ...next, busy: null, note: null, codeRefused: false, codeKept: false, codeCheckAt: null, hold: next.hold && { ...next.hold, lead: NO_LEAD } })
}

// The code is said to be kept only once the service says so; a browser that restored the order has not got its code.
export function failedLead({ invoice, codeRefused, codeKept, record }: OrderState): string {
  return invoice ? "Your payment is kept." : codeRefused ? "" : record?.prepaidCode && codeKept ? "Your code is kept." : ""
}

const FAILED_TITLES: Record<FailReason, string> = {
  registryRefused: "The name could not be registered",
  signatureRefused: "The name could not be registered",
  monthEnded: "The name was not registered within a month",
  unread: "The order was not opened for 3 days",
}

export const failedAlert = ({ view }: Pick<OrderState, "view">) => view!.phase.type === "failed" ? FAILED_TITLES[view!.phase.reason] : FAILED_TITLES.registryRefused

export type SupportCase = "signatureRefused" | "monthEnded" | "unread"
const SUPPORT_CASES: FailReason[] = ["signatureRefused", "monthEnded", "unread"]

export const supportCase = ({ view }: Pick<OrderState, "view">): SupportCase | null =>
  view?.phase.type === "failed" && SUPPORT_CASES.includes(view.phase.reason) ? view.phase.reason as SupportCase : null

export const retryDue =(s: OrderState) => s.view !== null && lapsedOf(s.view) && s.record !== null && s.busy === null && s.hold === null

export const unpaidOrClosed = (view: RegistrationView) => view.phase.type === "unpaid" || view.phase.type === "closed"

export const coinOf = (invoice: InvoiceView): Coin | null => invoice.cryptoCurrency === "card" ? null : invoice.cryptoCurrency ?? null

export const TICKER: Record<Coin, string> = { btc: "BTC", ln: "BTC", xmr: "XMR" }

const INVOICE_HEAD = 8
const INVOICE_TAIL = 6

const wholeAddress = (address: string) => address
const headAndTail = (invoice: string) => `${invoice.slice(0, INVOICE_HEAD)}…${invoice.slice(-INVOICE_TAIL)}`

const DESTINATIONS: Record<Coin, { label: string; shown: (destination: string) => string }> = {
  btc: { label: `${methodName("btc")} address`, shown: wholeAddress },
  ln: { label: "Lightning invoice", shown: headAndTail },
  xmr: { label: `${methodName("xmr")} address`, shown: wholeAddress },
}

export const destinationOf = (coin: Coin, address: string): { label: string; shown: string } =>
  ({ label: DESTINATIONS[coin].label, shown: DESTINATIONS[coin].shown(address) })

const PAYABLE_AFTER_CLOSE: Record<Coin, boolean> = { btc: false, ln: true, xmr: false }

export function lightningPayableUntil(invoice: InvoiceView, now: number): number | null {
  const coin = coinOf(invoice)
  const until = Date.parse(invoice.expiresAt)
  return coin !== null && PAYABLE_AFTER_CLOSE[coin] && until > now ? until : null
}

// the count stays with its word on one line; a payment taken on first sight waits for no confirmation at all
const confirmations = (n: number) => (n === 1 ? "Waiting for 1\u00a0confirmation" : n > 1 ? `Waiting for ${n}\u00a0confirmations` : "Waiting for the payment to settle")

type SeenWords = { title: string; alert: string; text: string }

const onChainSeen = (invoice: InvoiceView): SeenWords =>
  ({ title: "Confirming your payment", alert: confirmations(invoice.requiredConfirmations ?? 1), text: "Payment received. Waiting for network confirmations." })

const SEEN: Record<Coin, (invoice: InvoiceView) => SeenWords> = {
  btc: onChainSeen,
  ln: () => ({ title: "Payment received", alert: "Starting registration", text: "Payment received by Lightning. Registration starts in a moment." }),
  xmr: onChainSeen,
}

export const seenWords = (invoice: InvoiceView, coin: Coin): SeenWords => SEEN[coin](invoice)

// What the order's name costs; null for a code, which costs nothing.
export const costOf = (view: RegistrationView, invoice: InvoiceView | null): number | null => invoice ? view.price : null

export function screenOf(s: OrderState): OrderKind {
  if (s.gone) return "status:unknown-link"
  if (s.price !== null) return "status:price-changed"
  const { invoice, view, record } = s
  if (!view) return "status:unreadable"
  if (closedCase(s)) return "status:closed"
  if (invoice && unpaidOrClosed(view)) return paymentKind(s, invoice)
  if (unpaidOrClosed(view)) return "status:paid-by-invoice"
  if (view.phase.type === "registered") return "registered"
  if (view.phase.type === "ended") return "ended"
  if (view.phase.type === "taken") return "taken"
  if (view.phase.type === "failed") return "failed"
  if (view.phase.type !== "registering" && view.label === null && !record) return "not-on-device"
  return "registering"
}

// Money that reached a closed invoice, once credited to its order's balance, is offered for a refund. An invoice another
// replaced still leads there.
export function closedBalance(s: OrderState): "offer" | "replaced" | null {
  const closed = closedCase(s)
  if ((closed !== "paid-late" && closed !== "received") || !s.record || !s.view?.balance?.amount) return null
  return s.record.replacedBy ? "replaced" : "offer"
}

// An expired invoice is still followed: a payment can arrive after it closed, and then nothing must be ordered again.
// A taken or failed order is followed too, since another tab or browser can select a name for it or retry it. Money paid after the close
// is followed until it is all in the order's balance, or until the service says only support can credit it.
export function finished(invoice: InvoiceView | null, view: RegistrationView): boolean {
  if (view.phase.type === "registered" || view.phase.type === "ended" || reversedOrder(view)) return true
  if (!unpaidOrClosed(view) || !invoice || invoice.status === "open") return false
  if (view.latePayment) return view.latePayment === "support"
  return paidLate(invoice) && view.balance !== null
}

// An unpaid order's invoice that takes no more payment.
export function closedCase({ invoice, view, record }: OrderState): ClosedCase | null {
  if (!invoice || !view || !unpaidOrClosed(view)) return null
  if (reversedOrder(view)) return "reversed"
  if (invoice.status === "open") return null
  if (paidLate(invoice)) return "paid-late"
  if (record?.cancelled && !holdsPayment(invoice)) return "cancelled"
  return holdsPayment(invoice) ? "received" : "expired"
}

function paymentKind(s: OrderState, invoice: InvoiceView): OrderKind {
  if (coinOf(invoice)) return invoice.paidInFull ? "confirming" : "pay-crypto"
  if (!s.cardSubmittedAt && !invoice.amountPaid) return s.cardFailed ? "status:card-unconfirmed" : "pay-card"
  const slow = s.record !== null && s.cardSubmittedAt !== null && s.now >= Date.parse(s.cardSubmittedAt) + CARD_SLOW_MS
  return slow ? "status:card-unconfirmed" : "confirming"
}

export const readToSign = (view: RegistrationView) => {
  const toSign = toSignOf(view)
  return toSign?.type === "read" ? toSign : null
}

export const revealKey = (view: RegistrationView) => {
  const read = readToSign(view)
  return `${view.id} ${view.commitment} ${read?.intentNonce ?? null} ${committedOf(view)?.revealBefore ?? null}${read ? ` ${read.acceptance.policy} ${read.acceptance.termsHash} ${read.acceptance.nonce}` : ""}`
}

// The terms of the name's kind on chain are not the ones the order signed, so the buyer agrees to them again before the reveal.
const termsChanged = ({ view }: OrderState) => {
  const read = view && readToSign(view)
  return !!read && read.acceptance.termsHash !== view.terms.termsHash
}

// The buyer is asked for the changed terms, ticked or not.
export const termsAskedAgain = (s: OrderState) => termsChanged(s) && s.ask?.terms.hash === readToSign(s.view!)!.acceptance.termsHash

// The reveal waits until the buyer ticks the changed terms.
export const termsToAgree = (s: OrderState) => termsChanged(s) && !(termsAskedAgain(s) && ticked(s.ask!))

// The changed terms are asked for once the order is committed and they are not asked for yet.
export const askAgainDue = (s: OrderState) => !!s.record && termsChanged(s) && !termsAskedAgain(s)

export function refusalsOf({ view, reveal }: OrderState): number {
  return view?.phase.type === "committed" && reveal?.key === revealKey(view) ? reveal.refusals : 0
}

export function revealDue(s: OrderState): boolean {
  const { view, record, reveal } = s
  if (view?.phase.type !== "committed" || view.label !== null || !readToSign(view) || !record) return false
  if (termsToAgree(s)) return false
  if (view.phase.revealAfter * 1000 > s.now) return false
  return !(reveal?.key === revealKey(view) && reveal.sending) && refusalsOf(s) < REVEAL_ATTEMPTS
}

export function stalledAt(s: OrderState): number | null {
  const { view, since } = s
  if (!view || !since || screenOf(s) !== "registering" || refusalsOf(s) >= REVEAL_ATTEMPTS || (termsAskedAgain(s) && !ticked(s.ask!))) return null
  if (view.phase.type !== "committed" || view.label !== null) return since.at + TX_STALL_MS
  return Math.max(since.at, view.phase.revealAfter * 1000) + REVEAL_ATTEMPTS * RETRY_MS + STALL_MARGIN_MS
}

// A moment counts as reached at its own millisecond, so a tick landing on it changes the page.
export function wakeAt(s: OrderState): number | null {
  const { invoice, view, record, cardSubmittedAt, now } = s
  const moments = [
    invoice?.status === "open" && !coinOf(invoice) && record && cardSubmittedAt ? Date.parse(cardSubmittedAt) + CARD_SLOW_MS : null,
    view?.phase.type === "committed" ? view.phase.revealAfter * 1000 : null,
  ].filter((at): at is number => at !== null && at > now)
  return moments.length ? Math.min(...moments) : null
}
