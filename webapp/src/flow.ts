// The order flows, between the views and the crypto: build an order, reveal it, select a name for it, restore, edit links.
import * as api from "./api.ts"
import { heldPrice, SITE } from "./config.ts"
import { base64urlPadded, formatOwnerCode, parseNameCode } from "./crypto/code.ts"
import {
  acceptTermsDigest, CHANNEL_KEY, CONTACT_KEY, commitmentSecret, durationFor, labelHash, makeCommitment, namehash, registerIntentDigest, setTextDigest,
  type Registration,
} from "./crypto/registration.ts"
import { seal, unseal } from "./crypto/seal.ts"
import { bindingFields, bindingMessage, checksumAddress, fromHex, hex, newRequestKey, personalDigestOf, requestPublicKey, signDigest, walletFromEntropy, type Wallet } from "./crypto/wallet.ts"
import * as store from "./store.ts"

const EDIT_DEADLINE_SECONDS = 3600
const REVEAL_DEADLINE_SECONDS = 7 * 86400
const DISPUTE_DAYS: Record<store.OrderRecord["method"], number> = { card: 120, btc: 14, xmr: 14, code: 14 }

// signed timestamps and deadlines are judged by the service's clock
const now = api.serviceSeconds

export const newOwnerCode = () => formatOwnerCode(crypto.getRandomValues(new Uint8Array(16)))

const wallets = new Map<string, Wallet | null>()

export function walletOf(code: string): Wallet | null {
  if (!wallets.has(code)) {
    const parsed = parseNameCode(code)
    wallets.set(code, parsed?.kind === "owner" ? walletFromEntropy(parsed.entropy) : null)
  }
  return wallets.get(code)!
}

const BINDING_SECONDS = 3600
const REBIND_SECONDS = 300
const MAX_BINDING_SECONDS = 86400
const requestKeys = new Map<string, api.RequestKey & { expires: number }>()

export const forgetWallets = () => {
  wallets.clear()
  requestKeys.clear()
}

export const signerOf = (ownerCode: string): api.Signer => () => {
  const held = requestKeys.get(ownerCode)
  const left = held ? held.expires - now() : 0
  if (held && left > REBIND_SECONDS && left <= MAX_BINDING_SECONDS) return held
  const wallet = walletOf(ownerCode)!
  const privateKey = newRequestKey()
  const expires = now() + BINDING_SECONDS
  const fields = bindingFields(wallet.address, requestPublicKey(privateKey), [], expires)
  const signature = signDigest(wallet.privateKey, personalDigestOf(bindingMessage(fields)))
  const key = { privateKey, binding: base64urlPadded(new Uint8Array([...fields, ...signature])), expires }
  requestKeys.set(ownerCode, key)
  return key
}

function registrationOf(label: string, owner: Uint8Array, secret: Uint8Array, links: api.Links, duration: bigint): Registration {
  return {
    label, tld: SITE.tld, owner, duration, secret, resolver: fromHex(SITE.resolver),
    contactLink: links.contact || null, channelLink: links.channel || null,
  }
}

export interface Draft {
  label: string
  links: api.Links
  years: number
  ownerCode: string
  terms: string
  method: store.OrderRecord["method"]
}

export type Available = Extract<api.Found, { type: "available" }> & { community: api.Community | null }
export type Quote = Available & { terms: api.Terms }
export const orderable = (a: Available): a is Quote => a.terms !== null && a.years === SITE.paidYears && (a.community === null || a.community.years === SITE.communityYears)
export const availableOf = ({ found, community }: api.SearchAnswer): Available | null => found.type === "available" ? { ...found, community } : null

// The name's search answer as an order needs it, or null when it can no longer be ordered.
export async function quoteOf(label: string): Promise<Quote | null> {
  const available = availableOf(await api.searchName(hex(labelHash(label)), label.length))
  if (available === null) return null
  if (!orderable(available) || available.price !== heldPrice(label.length)) throw new api.ApiError("terms_unavailable", 503, null, {})
  return available
}

// An order of a record's name and links again, as a new order of its code: a new commitment for the term from now.
export const draftAgain = (record: store.OrderRecord, quote: Quote, terms: string, method: api.Method): Draft =>
  ({ label: record.label, links: { contact: record.contact, channel: record.channel }, years: api.termYears(quote.community, quote.years), ownerCode: record.ownerCode, terms, method })

export type BuiltOrder = { request: api.SentOrder; owner: string }

export class Unsignable extends Error {}

const heldAcceptance = (a: api.Acceptance) => a.policy.toLowerCase() === SITE.namePolicy.toLowerCase() && api.heldTerms(a.termsHash, a.community) !== undefined
const agreedTo = (a: api.Acceptance, agreed: string | undefined) => a.termsHash === api.signedHash(agreed) && a.community === api.communityAgreed(agreed)

// The order, with the signed registration and terms acceptance the service registers with after payment.
export async function orderRequest(draft: Draft): Promise<BuiltOrder> {
  const wallet = walletOf(draft.ownerCode)!
  const timestamp = now()
  const duration = durationFor(draft.years, SITE.termStart, timestamp)
  const r = registrationOf(draft.label, wallet.address, commitmentSecret(wallet.seed, draft.label), draft.links, duration)
  const commitment = makeCommitment(r)
  const sealed = await seal(wallet.seed, { label: draft.label, ...draft.links, method: draft.method, terms: draft.terms })
  const owner = checksumAddress(wallet.address)
  const order = { labelHash: hex(labelHash(draft.label)), length: draft.label.length, duration: Number(duration), owner, commitment: hex(commitment), sealed, terms: draft.terms }
  const toSign = await api.signFor(order.labelHash, owner)
  const acceptance = { ...toSign.acceptance, community: api.communityAgreed(draft.terms), termsHash: api.signedHash(draft.terms) ?? "" }
  if (!heldAcceptance(toSign.acceptance) || !heldAcceptance(acceptance)) throw new Unsignable()
  const reveal = signedReveal(wallet, r, commitment, { ...toSign, acceptance }, draft.method)
  return { request: { ...order, reveal }, owner }
}

function signedReveal(wallet: Wallet, r: Registration, commitment: Uint8Array, toSign: api.ToSignRead, method: store.OrderRecord["method"]): api.RevealBody {
  const deadline = now() + REVEAL_DEADLINE_SECONDS
  const digest = registerIntentDigest(BigInt(SITE.chainId), fromHex(SITE.sponsor), r, BigInt(DISPUTE_DAYS[method]), BigInt(toSign.intentNonce), BigInt(deadline))
  const a = toSign.acceptance
  const acceptance = {
    termsHash: a.termsHash, nonce: a.nonce,
    signature: hex(signDigest(wallet.privateKey, acceptTermsDigest(a.community, BigInt(SITE.chainId), fromHex(SITE.namePolicy), commitment, fromHex(a.termsHash), BigInt(a.nonce), BigInt(deadline)))),
  }
  return {
    label: r.label, secret: hex(r.secret), records: { contact: r.contactLink, channel: r.channelLink },
    nonce: toSign.intentNonce, deadline, signature: hex(signDigest(wallet.privateKey, digest)), acceptance,
  }
}

export const payeeOf = ({ address, addressProof }: api.InvoiceView): Pick<store.OrderRecord, "payee"> => ({ payee: address === undefined ? undefined : { address, addressProof } })

export function recordFor(draft: Draft, built: BuiltOrder, method: store.OrderRecord["method"], paid: number, ids: { registrationId: string; invoiceId: string | null }): store.OrderRecord {
  return {
    ...ids, label: draft.label, ownerCode: draft.ownerCode, owner: built.owner, ...draft.links, method, paid, years: draft.years,
    request: built.request, terms: draft.terms, tld: SITE.tld, createdAt: new Date(api.serviceNow()).toISOString(),
  }
}

export function revealFor(record: Pick<store.OrderRecord, "label" | "contact" | "channel" | "ownerCode" | "method" | "request">, view: api.RegistrationView, toSign: api.ToSignRead, agreed: string | undefined): api.RevealBody {
  if (view.duration !== record.request.duration || !heldAcceptance(toSign.acceptance) || !agreedTo(toSign.acceptance, agreed)) throw new Unsignable()
  const wallet = walletOf(record.ownerCode)!
  const r = registrationOf(record.label, wallet.address, commitmentSecret(wallet.seed, record.label), record, BigInt(record.request.duration))
  return signedReveal(wallet, r, makeCommitment(r), toSign, record.method)
}

export async function revealOrder(view: api.RegistrationView, record: store.OrderRecord, agreed: string | undefined): Promise<void> {
  const toSign = api.toSignOf(view)
  if (toSign?.type !== "read") throw new Error("the order's view has nothing read to sign")
  await api.reveal(signerOf(record.ownerCode), view.id, revealFor(record, view, toSign, agreed))
}

// A name selected for an order whose name was taken first, built on the same wallet so the same code owns it.
export async function selectName(record: store.OrderRecord, draft: Draft, built: BuiltOrder): Promise<api.RegistrationView> {
  const { label, links, terms } = draft
  const { labelHash: lh, length, duration, commitment, sealed, reveal } = built.request
  const view = await api.selectName(signerOf(record.ownerCode), record.registrationId, { labelHash: lh, length, duration, commitment, sealed, terms, reveal })
  store.saveOrder({ ...record, label, ...links, paid: view.price, request: built.request, terms })
  return view
}

type RestoreResult = { record: store.OrderRecord; view: api.RegistrationView }

// The order's name and links, and the payment and terms it agreed to once those are sealed too, unsealed with the code, after
// checking that they rebuild the order's commitment; an order sealed before its terms were takes the view's.
async function openOrder(wallet: Wallet, view: api.RegistrationView): Promise<Pick<store.OrderRecord, "label" | "contact" | "channel" | "request" | "terms"> & Partial<Pick<store.OrderRecord, "method">>> {
  const opened = await unseal(wallet.seed, view.sealed)
  if (!opened) throw new Error("the code does not open this order")
  const r = registrationOf(opened.label, wallet.address, commitmentSecret(wallet.seed, opened.label), opened, BigInt(view.duration))
  if (hex(makeCommitment(r)) !== view.commitment) throw new Error("the order's commitment does not match the code")
  const request = { labelHash: hex(labelHash(opened.label)), length: opened.label.length, duration: view.duration, owner: checksumAddress(wallet.address), commitment: view.commitment, sealed: view.sealed }
  return { label: opened.label, contact: opened.contact, channel: opened.channel, request, terms: opened.terms ?? api.signedTermsOf(view.terms), ...opened.method ? { method: opened.method } : {} }
}

// A name selected for the order elsewhere (another browser, or a selection whose answer was lost) is read back from the
// service.
export async function syncRecord(record: store.OrderRecord, view: api.RegistrationView): Promise<store.OrderRecord | null> {
  if (view.commitment === record.request.commitment) return record
  try {
    const synced = { ...record, ...await openOrder(walletOf(record.ownerCode)!, view), paid: view.price }
    store.saveOrder(synced)
    return synced
  } catch {
    return null
  }
}

type Found = api.FoundOrder

// The code's orders, newest first.
const findOrders = async (code: string): Promise<Found[]> => (await api.findRegistrations(signerOf(code))).registrations

export interface CodeOrder { code: string; name: string; order: Found; orders: Found[] }

// The order a name code restores, as chooseOrder picks it among the orders find lists whose sealed name opens with the
// code and hashes to the order's label hash, with its name; "none" when find lists no order, "other" when it lists only
// orders of another code.
export async function codeOrderOf(text: string): Promise<CodeOrder | "none" | "other"> {
  const parsed = parseNameCode(text)
  if (parsed?.kind !== "owner") throw new Error("not an owner code")
  const wallet = walletFromEntropy(parsed.entropy)
  const listed = await findOrders(formatOwnerCode(parsed.entropy))
  if (listed.length === 0) return "none"
  const opened = await Promise.all(listed.map(async (found) => ({ found, sealed: await unseal(wallet.seed, found.sealed) })))
  const open = opened.filter(({ found, sealed }) => sealed !== null && hex(labelHash(sealed.label)) === found.labelHash)
  if (open.length === 0) return "other"
  const orders = open.map(({ found }) => found)
  const order = chooseOrder(orders)
  return { code: formatOwnerCode(parsed.entropy), name: open.find(({ found }) => found === order)!.sealed!.label, order, orders }
}

export async function addOrder({ code, order, orders }: CodeOrder, reference: string | null = null): Promise<store.OrderRecord> {
  const wallet = walletOf(code)!
  const records = new Map([[order, (await reopen(wallet, code, order)).record]])
  for (const found of orders.filter((o) => o !== order)) {
    const reopened = await reopen(wallet, code, found).catch(() => null)
    if (reopened) records.set(found, reopened.record)
  }
  const held = orders.filter((found) => records.has(found))
  held.forEach((found, i) => {
    const record = records.get(found)!
    if (i > 0 && record.invoiceId && !record.replacedBy && (found.phase === "unpaid" || found.phase === "closed")) {
      store.updateOrder(record.registrationId, { replacedBy: store.orderUrl(held[i - 1]) })
    }
  })
  const added = [...records.values()].find((r) => reference !== null && (r.invoiceId === reference || r.registrationId === reference)) ?? records.get(order)!
  return store.orderByRegistration(added.registrationId) ?? added
}

// one paid into a registration is the order; otherwise the newest
const chooseOrder = (found: Found[]) => found.find((r) => r.phase !== "unpaid" && r.phase !== "closed") ?? found[0]

// The owner code alone finds its orders and reopens the newest, checking that the code really owns it; null when find
// lists no order.
export async function restore(text: string): Promise<RestoreResult | null> {
  const parsed = parseNameCode(text)
  if (parsed?.kind !== "owner") throw new Error("not an owner code")
  const code = formatOwnerCode(parsed.entropy)
  const wallet = walletFromEntropy(parsed.entropy)
  const found = await findOrders(code)
  return found.length === 0 ? null : reopen(wallet, code, chooseOrder(found))
}

// The order of this code for a name that a new order met, which find lists: one on its way, else the newest unpaid one.
export async function ownOrderFor(ownerCode: string, nameHash: string): Promise<store.OrderRecord | null> {
  const wallet = walletOf(ownerCode)!
  const found = (await findOrders(ownerCode)).filter((r) => r.labelHash === nameHash)
  const chosen = found.find((r) => !["unpaid", "closed", "ended", "taken"].includes(r.phase)) ?? found.find((r) => r.phase === "unpaid")
  return chosen ? (await reopen(wallet, ownerCode, chosen)).record : null
}

// orders this tab found nothing newer for; find has its own rate limit, so each is asked once
const nothingNewer = new Set<string>()

// An order this browser holds may have a newer invoice that another browser made; the code finds it, and the old
// record then leads there. Null when there is none; a failure to ask throws, so the caller can ask again.
export async function newerOrder(record: store.OrderRecord): Promise<store.OrderRecord | null> {
  const wallet = walletOf(record.ownerCode)
  if (!wallet || nothingNewer.has(record.registrationId)) return null
  const none = () => {
    nothingNewer.add(record.registrationId)
    return null
  }
  const found = await findOrders(record.ownerCode)
  // Orders listed before this one are newer; one the service has forgotten is not listed, so then only orders made after
  // it count, by the service's clock. Never the one this record replaced, which would lead straight back here.
  const at = found.findIndex((r) => r.registrationId === record.registrationId)
  const self = store.orderUrl(record)
  const newer = (at >= 0 ? found.slice(0, at) : found.filter((r) => Date.parse(r.createdAt) > Date.parse(record.createdAt)))
    .filter((r) => store.orderByRegistration(r.registrationId)?.replacedBy !== self)
  if (newer.length === 0) return none()
  const { record: next } = await reopen(wallet, record.ownerCode, chooseOrder(newer))
  store.updateOrder(record.registrationId, { replacedBy: store.orderUrl(next) })
  return next
}

async function reopen(wallet: Wallet, code: string, chosen: Found): Promise<RestoreResult> {
  const owner = checksumAddress(wallet.address)
  const invoice = chosen.invoiceId ? await api.readInvoice(signerOf(code), chosen.invoiceId) : null
  const view = invoice?.registration ?? await api.readRegistration(signerOf(code), chosen.registrationId)
  const opened = await openOrder(wallet, view)
  // what only this browser knew about the order (a card in confirmation, a cancel, the prepaid code that paid) is kept
  const known = store.orderByRegistration(view.id)
  const payeeKnown = known !== undefined && invoice !== null && known.invoiceId === invoice.invoiceId && known.payee !== undefined
  const record: store.OrderRecord = {
    ...known, registrationId: view.id, invoiceId: chosen.invoiceId, ownerCode: code, owner, ...opened,
    method: known?.method ?? opened.method ?? (view.payment.type === "invoice" ? view.payment.method : view.payment.type), paid: view.price, years: view.years,
    tld: SITE.tld, createdAt: chosen.createdAt,
    ...known && known.request.commitment === view.commitment ? { terms: known.terms } : {},
    ...invoice && !payeeKnown ? payeeOf(invoice) : {},
  }
  store.saveOrder(record)
  return { record, view }
}

export const KEYS = { contact: CONTACT_KEY, channel: CHANNEL_KEY } as const

// One signed SetText per changed key, in one request the service relays as one transaction. The resolver takes an
// owner's intents only in nonce order, so the second is signed with the nonce the first spends.
export async function saveLinks(record: store.OrderRecord, nonce: number, changes: Partial<api.Links>): Promise<string | null> {
  const wallet = walletOf(record.ownerCode)!
  const node = namehash(SITE.tld, record.label)
  const deadline = now() + EDIT_DEADLINE_SECONDS
  const edits = api.LINK_KINDS.filter((kind) => changes[kind] !== undefined).map((kind, i) => {
    const value = changes[kind]!
    const digest = setTextDigest(BigInt(SITE.chainId), fromHex(SITE.resolver), node, KEYS[kind], value, BigInt(nonce + i), BigInt(deadline))
    return { key: kind, value, nonce: nonce + i, deadline, signature: hex(signDigest(wallet.privateKey, digest)) }
  })
  const { tx } = await api.editRecords({ labelHash: hex(labelHash(record.label)), edits })
  return tx
}

