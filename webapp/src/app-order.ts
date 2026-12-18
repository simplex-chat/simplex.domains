import type { AgreedTerms, OrderFields, RevealBody, Signer } from "./api.ts"
import { fromBase64url } from "./crypto/code.ts"
import { YEAR_S } from "./crypto/registration.ts"

export interface AppOrder {
  order: OrderFields
  price: number
  card: RevealBody
  crypto: RevealBody
  requestKey: Uint8Array
  binding: string
  linkReturns: boolean
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)
const isText = (v: unknown): v is string => typeof v === "string" && v !== ""
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0
const isHex = (v: unknown, bytes: number): v is string => typeof v === "string" && new RegExp(`^0x[0-9a-fA-F]{${bytes * 2}}$`).test(v)
const nullableText = (v: unknown) => v === undefined || v === null || typeof v === "string"

const isTerms = (v: unknown): v is AgreedTerms => isObject(v) && typeof v.communityName === "boolean" && isHex(v.termsHash, 32)

const isOrder = (v: unknown): v is OrderFields =>
  isObject(v) && isHex(v.labelHash, 32) && isCount(v.length) && v.length > 0 && isCount(v.duration) && isHex(v.commitment, 32) && isText(v.sealed) && isTerms(v.terms)

const isReveal = (v: unknown): v is RevealBody =>
  isObject(v) && isText(v.label) && isHex(v.secret, 32) && isText(v.signature) && isCount(v.nonce) && isCount(v.deadline)
  && isObject(v.records) && nullableText(v.records.contact) && nullableText(v.records.channel)
  && isObject(v.acceptance) && isHex(v.acceptance.termsHash, 32) && isCount(v.acceptance.nonce) && isText(v.acceptance.signature)

function decoded(text: string): unknown {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(fromBase64url(text)))
  } catch {
    return null
  }
}

function keyOf(text: unknown): Uint8Array | null {
  if (!isText(text)) return null
  try {
    const key = fromBase64url(text)
    return key.length === 32 ? key : null
  } catch {
    return null
  }
}

const withRecords = (r: RevealBody): RevealBody => ({ ...r, records: { contact: r.records.contact ?? null, channel: r.records.channel ?? null } })

export function appOrderOf(hashQuery: URLSearchParams): AppOrder | null {
  const app = hashQuery.get("app")
  const text = hashQuery.get("order")
  if ((app !== "true" && app !== "desktop") || !text) return null
  const link = decoded(text)
  if (!isObject(link) || !isOrder(link.order) || !isCount(link.price) || link.price === 0 || !isReveal(link.card) || !isReveal(link.crypto) || !isText(link.binding)) return null
  const requestKey = keyOf(link.requestKey)
  if (!requestKey) return null
  return { order: link.order, price: link.price, card: withRecords(link.card), crypto: withRecords(link.crypto), requestKey, binding: link.binding, linkReturns: app === "true" }
}

export const appSigner = (o: AppOrder): Signer => () => ({ privateKey: o.requestKey, binding: o.binding })

export const yearsOf = (o: AppOrder) => Math.floor(o.order.duration / YEAR_S)

export const revealFor = (o: AppOrder, method: "card" | "btc" | "xmr") => method === "card" ? o.card : o.crypto
