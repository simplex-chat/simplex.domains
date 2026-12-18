import { describe, expect, it } from "vitest"
import { appOrderOf, appSigner, revealFor, yearsOf } from "../src/app-order.ts"
import { APP_ORDER_URL, appCodeUrl } from "../src/screens/routes.ts"
import { base64url } from "../src/crypto/code.ts"
import { YEAR_S } from "../src/crypto/registration.ts"

const hex = (byte: string) => `0x${byte.repeat(32)}`
const reveal = (label: string) => ({
  label, signature: `0x${"ab".repeat(65)}`, secret: hex("01"), records: { contact: "https://smp.example/a#x", channel: null },
  nonce: 3, deadline: 1900000000, acceptance: { termsHash: hex("02"), nonce: 1, signature: `0x${"cd".repeat(65)}` },
})
const key = new Uint8Array(32).fill(7)
const link = (patch: Record<string, unknown> = {}) => ({
  order: { labelHash: hex("03"), length: 8, duration: 2 * YEAR_S + 86400, commitment: hex("04"), sealed: "c2VhbGVk", terms: { communityName: false, termsHash: hex("02") } },
  price: 10000, card: reveal("card"), crypto: reveal("crypto"), requestKey: base64url(key), binding: "YmluZGluZw==",
  ...patch,
})
const fragment = (app: string, body: unknown) => new URLSearchParams({ app, order: base64url(new TextEncoder().encode(JSON.stringify(body))) })

describe("appOrderOf", () => {
  it("reads the app's order, its reveals and its bound request key", () => {
    const o = appOrderOf(fragment("true", link()))!
    expect(o.price).toBe(10000)
    expect(o.order.labelHash).toBe(hex("03"))
    expect(o.requestKey).toEqual(key)
    expect(o.binding).toBe("YmluZGluZw==")
    expect(o.linkReturns).toBe(true)
    expect(appSigner(o)()).toEqual({ privateKey: key, binding: "YmluZGluZw==" })
    expect(revealFor(o, "card").label).toBe("card")
    expect(revealFor(o, "btc").label).toBe("crypto")
    expect(revealFor(o, "xmr").label).toBe("crypto")
    expect(yearsOf(o)).toBe(2)
  })

  it("reads reveals that leave out the link they have none of, as the app's core sends them, as that link's null", () => {
    const { channel: _, ...contactOnly } = reveal("card").records
    const o = appOrderOf(fragment("true", link({ card: { ...reveal("card"), records: contactOnly }, crypto: { ...reveal("crypto"), records: contactOnly } })))!
    expect(revealFor(o, "card").records).toEqual({ contact: "https://smp.example/a#x", channel: null })
    expect(revealFor(o, "btc").records).toEqual({ contact: "https://smp.example/a#x", channel: null })
  })

  it("marks a desktop app's link, which opens no app", () => {
    expect(appOrderOf(fragment("desktop", link()))!.linkReturns).toBe(false)
  })

  it("refuses a link it can't pay", () => {
    expect(appOrderOf(fragment("other", link()))).toBeNull()
    expect(appOrderOf(new URLSearchParams({ app: "true" }))).toBeNull()
    expect(appOrderOf(new URLSearchParams({ app: "true", order: "not json" }))).toBeNull()
    expect(appOrderOf(fragment("true", link({ price: 0 })))).toBeNull()
    expect(appOrderOf(fragment("true", link({ requestKey: base64url(new Uint8Array(31)) })))).toBeNull()
    expect(appOrderOf(fragment("true", link({ binding: "" })))).toBeNull()
    expect(appOrderOf(fragment("true", link({ card: { ...reveal("card"), secret: "0x01" } })))).toBeNull()
    expect(appOrderOf(fragment("true", link({ order: { ...link().order, terms: { communityName: false } } })))).toBeNull()
  })

  it("opens the app's order, and a name key, with the app's links", () => {
    expect(APP_ORDER_URL).toBe("simplexchat:/name/order")
    expect(appCodeUrl("SN-DWPHS-AAAAA-F5GM5")).toBe("simplexchat:/name/code/SN-DWPHS-AAAAA-F5GM5")
  })
})
