import { describe, expect, it } from "vitest"
import type { Method } from "../src/api.ts"
import {
  awaitsCode, changeOf, codeEntry, type CheckoutEvent, type CheckoutKind, type CheckoutState, FALLBACK_METHOD, initialState, methodToPay, payingMethod, reduce, screenOf, stepFor, usableMethods,
} from "../src/screens/checkout.ts"
import { NO_LEAD } from "../src/screens/hold.ts"
import type { Checkout } from "../src/session.ts"

const NOW = Date.parse("2026-10-17T12:00:00Z")
const CHAIN = { resolver: "0x8A791620dd6260079BF849Dc5567aDC3F2FdC318", sponsor: "0x0B306BF915C4d645ff596e518fAf3F9669b97016", chainId: 31337, tld: "simplex" }
const CODE = { display: "SN6-AAAAA-BBBBB-CCCCC", minLength: 6, years: 3 }
const WAITING = { registrationId: "reg-0", invoiceId: "inv-0", ownerCode: "SN-AAAAA-BBBBB-CCCCC-DDDDD-EEEEE-FFFFF" }
const OPEN_ORDER = { invoiceId: "inv-9" }
const TERMS = { hash: `0x${"21".repeat(32)}`, link: `https://git.simplex.chat/simplex-chat/simplex-chat/raw/commit/${"83".repeat(20)}/docs/general-terms.md#sha256=${"02".repeat(32)}` }
const NEWER = { hash: `0x${"f6".repeat(32)}`, link: `https://git.simplex.chat/simplex-chat/simplex-chat/raw/commit/${"ff".repeat(20)}/docs/general-terms.md#sha256=${"ea".repeat(32)}` }
const BAKERS = { for: "bakers and pastry chefs", years: 2 }

function checkout(change: Partial<Checkout> = {}): Checkout {
  return {
    label: "alice1", price: 1500, years: 2, termStart: Date.UTC(2027, 0, 1) / 1000, chain: CHAIN, terms: TERMS, community: null, contact: "", channel: "", method: "btc", code: null, ownerCode: "SN-AAAAA-BBBBB-CCCCC-DDDDD-EEEEE-FFFFF",
    saved: true, agreed: false, searchAt: 0, step: "review", ...change,
  }
}

const opened = (s: CheckoutState, change: Partial<Extract<CheckoutEvent, { type: "opened" }>> = {}): CheckoutEvent =>
  ({ type: "opened", step: s.step, checkout: s.checkout, sending: false, waiting: null, hold: null, ...change })
const open = (change: Partial<CheckoutState> = {}): CheckoutState => ({ ...initialState(checkout(), "review", false), ...change })
const CONTACT = "https://smp8.simplex.im/a#x"
const CHANNEL = "https://smp9.simplex.im/c#y"

const STATES: Record<CheckoutKind, CheckoutState> = {
  links: open({ step: "links", checkout: checkout({ saved: false }) }),
  code: open({ step: "code", checkout: checkout({ saved: false }) }),
  community: open({ step: "community", checkout: checkout({ community: BAKERS }) }),
  review: open(),
  "status:price-changed": open({ checkout: checkout({ price: 2500 }), refusal: "price-changed" }),
  "status:too-many": open({ hold: { until: NOW + 30_000, lead: NO_LEAD }, refusal: "too-many" }),
  "status:failed": open({ refusal: "failed" }),
  "status:taken": open({ refusal: "taken" }),
  "status:unavailable": open({ refusal: "unavailable" }),
  "status:codes-only": open({ refusal: "codes-only" }),
  "status:address-refused": open({ refusal: "address-refused" }),
  "status:link-contact": open({ refusal: "link-contact" }),
  "status:link-channel": open({ refusal: "link-channel" }),
}

describe("screenOf", () => {
  const cases: [string, CheckoutState, CheckoutKind][] = [
    ["the links step", STATES.links, "links"],
    ["the name code step", STATES.code, "code"],
    ["a community name's terms step", STATES.community, "community"],
    ["the review", open(), "review"],
    ["the review with its order on its way", open({ sending: true, busy: true }), "review"],
    ["the review with a code that pays", open({ checkout: checkout({ code: CODE }) }), "review"],
    ["the review during a wait", open({ hold: { until: NOW + 5000, lead: NO_LEAD } }), "review"],
    ["an order refused for a changed price", STATES["status:price-changed"], "status:price-changed"],
    ["an order that met a rate limit", STATES["status:too-many"], "status:too-many"],
    ["an order that did not go through", STATES["status:failed"], "status:failed"],
    ["an order for a name registered meanwhile", STATES["status:taken"], "status:taken"],
    ["an order refused while its terms can't be read", STATES["status:unavailable"], "status:unavailable"],
    ["an order the service takes only with a code for now", STATES["status:codes-only"], "status:codes-only"],
    ["an order whose owner address the service refused", STATES["status:address-refused"], "status:address-refused"],
    ["an order whose contact link the service refused", STATES["status:link-contact"], "status:link-contact"],
    ["an order whose channel link the service refused", STATES["status:link-channel"], "status:link-channel"],
  ]
  it.each(cases)("%s", (_, state, kind) => {
    expect(screenOf(state)).toBe(kind)
  })
  it("is the step opened until the service refuses the order", () => {
    expect(screenOf(initialState(checkout(), "review", false))).toBe("review")
    expect(screenOf(reduce(initialState(checkout(), "review", false), { type: "order-refused", reason: "failed" }))).toBe("status:failed")
    expect(screenOf(reduce(initialState(checkout(), "review", false), { type: "hold-started", until: 5 }))).toBe("status:too-many")
  })
  it("a step opened anew ends the refusal the review showed", () => {
    const refused = reduce(open(), { type: "order-refused", reason: "failed" })
    expect(screenOf(reduce(refused, opened(refused, { step: "links" })))).toBe("links")
  })
  it("a code refused by the service stays on the review, which then pays another way", () => {
    const refused = reduce(initialState(checkout({ code: CODE }), "review", false), { type: "order-refused", reason: "code", error: "This code was already used." })
    expect(refused.checkout).toMatchObject({ code: null, codeError: "This code was already used." })
    expect(screenOf(refused)).toBe("review")
  })
})

describe("changeOf", () => {
  const s = STATES.review
  it("gives each change of the stored checkout", () => {
    expect(changeOf(s, { type: "link-set", kind: "contact", link: CONTACT })).toEqual({ contact: CONTACT })
    expect(changeOf(s, { type: "link-set", kind: "channel", link: CHANNEL })).toEqual({ channel: CHANNEL })
    expect(changeOf(s, { type: "saved", saved: false })).toEqual({ saved: false })
    expect(changeOf(s, { type: "agreed", agreed: true })).toEqual({ agreed: true })
    expect(changeOf(s, { type: "declared", declared: true })).toEqual({ declared: true })
    expect(changeOf(s, { type: "method-chosen", method: "xmr" })).toEqual({ method: "xmr" })
    expect(changeOf(s, { type: "order-refused", reason: "code", error: "This code was already used." })).toEqual({ code: null, codeError: "This code was already used." })
    expect(changeOf(s, { type: "price-changed", price: 2500 })).toEqual({ price: 2500 })
  })
  it("a method refused marks it unavailable, and the order pays with the next one", () => {
    for (const method of ["card", "btc", "xmr"] as const) {
      const s = open({ checkout: checkout({ method }) })
      expect(changeOf(s, { type: "order-refused", reason: "method" })).toEqual({ unavailable: method })
      expect(payingMethod(reduce(s, { type: "order-refused", reason: "method" }))).toBe(FALLBACK_METHOD[method])
    }
    expect(FALLBACK_METHOD).toEqual({ card: "btc", btc: "xmr", xmr: "btc" })
  })
  it("a link is written even when the state has it, as a field saves it again before the page takes the first save", () => {
    expect(changeOf(open({ checkout: checkout({ contact: CONTACT }) }), { type: "link-set", kind: "contact", link: CONTACT })).toEqual({ contact: CONTACT })
  })
  it("the method already chosen, or one unavailable, changes nothing", () => {
    expect(changeOf(s, { type: "method-chosen", method: "btc" })).toBeNull()
    expect(changeOf(open({ checkout: checkout({ unavailable: "card" }) }), { type: "method-chosen", method: "card" })).toBeNull()
    expect(changeOf(open({ open: ["btc", "xmr"] }), { type: "method-chosen", method: "card" })).toBeNull()
  })
  it("a method refused while the service lists others unavailable leaves the order paying with one it lists", () => {
    const refused = (listed: Method[]) => payingMethod(reduce(open({ open: listed }), { type: "order-refused", reason: "method" }))
    expect(refused(["card", "btc"])).toBe("card")
    expect(refused(["btc"])).toBe("btc")
  })
  it("methods read keep the buyer's method, and clear a method refused at Pay once they list it again", () => {
    expect(changeOf(s, { type: "methods-read", open: ["card", "xmr"] })).toBeNull()
    expect(changeOf(s, { type: "methods-read", open: [] })).toBeNull()
    expect(changeOf(open({ checkout: checkout({ unavailable: "card" }) }), { type: "methods-read", open: ["btc"] })).toBeNull()
    expect(changeOf(open({ checkout: checkout({ unavailable: "card" }) }), { type: "methods-read", open: ["card", "btc"] })).toEqual({ unavailable: undefined })
  })
  it("events that are not the stored checkout's change nothing in it", () => {
    const others: CheckoutEvent[] = [opened(s), { type: "waiting-settled" }, { type: "open-order-seen", order: OPEN_ORDER },
      { type: "send-started" }, { type: "order-refused", reason: "failed" }, { type: "order-refused", reason: "taken" }, { type: "hold-started", until: NOW }, { type: "hold-ended" }]
    for (const e of others) expect(changeOf(s, e), e.type).toBeNull()
  })
})

describe("reduce", () => {
  const s = STATES.review

  it("opened takes the checkout as stored and what the tab knew, ending a refusal and the page's own send", () => {
    const stored = checkout({ method: "card" })
    const refused = { ...s, refusal: "too-many" as const, busy: true, sending: true, openOrder: OPEN_ORDER }
    expect(reduce(refused, opened(s, { checkout: stored, sending: true, waiting: WAITING, hold: { until: NOW + 1000, lead: NO_LEAD } }))).toEqual({
      ...refused, checkout: stored, sending: true, busy: false, waiting: WAITING, hold: { until: NOW + 1000, lead: NO_LEAD }, refusal: null,
    })
  })
  it("opened takes the step the page is on", () => {
    expect(reduce(s, opened(s, { step: "code" })).step).toBe("code")
  })
  it("link-set keeps the link typed, an emptied field too", () => {
    const links = STATES.links
    const set = reduce(links, { type: "link-set", kind: "contact", link: CONTACT })
    expect(set).toEqual({ ...links, checkout: { ...links.checkout, contact: CONTACT } })
    expect(reduce(set, { type: "link-set", kind: "contact", link: "" })).toEqual(links)
  })
  it("saved ticks and unticks the box that lets the buyer go on to the review", () => {
    const code = STATES.code
    const ticked = reduce(code, { type: "saved", saved: true })
    expect(ticked).toEqual({ ...code, checkout: { ...code.checkout, saved: true } })
    expect(reduce(ticked, { type: "saved", saved: false })).toEqual(code)
  })
  it("agreed ticks and unticks the terms box that lets the buyer send the order", () => {
    const review = STATES.review
    const ticked = reduce(review, { type: "agreed", agreed: true })
    expect(ticked).toEqual({ ...review, checkout: { ...review.checkout, agreed: true } })
    expect(reduce(ticked, { type: "agreed", agreed: false })).toEqual(review)
  })
  it("declared ticks and unticks the box of the sanctions restrictions, which lets the buyer send the order", () => {
    const review = STATES.review
    const ticked = reduce(review, { type: "declared", declared: true })
    expect(ticked).toEqual({ ...review, checkout: { ...review.checkout, declared: true } })
    expect(reduce(ticked, { type: "declared", declared: false }).checkout.declared).toBe(false)
  })
  it("accepted ticks and unticks a community name's own box, which lets the buyer go on to the review", () => {
    const community = STATES.community
    const ticked = reduce(community, { type: "accepted", accepted: true })
    expect(ticked).toEqual({ ...community, checkout: { ...community.checkout, accepted: true } })
    expect(reduce(ticked, { type: "accepted", accepted: false }).checkout.accepted).toBe(false)
  })
  it("community-read keeps the community terms' text read for their hash, or that it cannot be shown", () => {
    const { hash } = NEWER
    expect(reduce(STATES.community, { type: "community-read", hash, text: "the terms" }).communityText).toEqual({ hash, text: "the terms" })
    expect(reduce(STATES.community, { type: "community-read", hash, text: null }).communityText).toEqual({ hash, text: null })
  })
  it("terms-changed drops the terms ticked of either kind, as the service answers it only for other terms", () => {
    const accepted = open({ checkout: checkout({ community: BAKERS, agreed: true, accepted: true }) })
    expect(reduce(accepted, { type: "terms-changed", terms: NEWER, community: BAKERS }).checkout).toMatchObject({ agreed: false, accepted: false })
    expect(reduce(accepted, { type: "terms-changed", terms: TERMS, community: null }).checkout).toMatchObject({ agreed: false, accepted: false })
  })
  it("terms-changed takes the terms and community entry the service gave, unticks the box and says the terms changed, ending the send", () => {
    const sending = reduce({ ...s, checkout: { ...s.checkout, agreed: true } }, { type: "send-started" })
    const changed = reduce(sending, { type: "terms-changed", terms: NEWER, community: BAKERS })
    expect(changed).toEqual({ ...s, checkout: { ...s.checkout, terms: NEWER, community: BAKERS, agreed: false, accepted: false, termsChanged: true } })
    expect(screenOf(changed)).toBe("review")
  })
  it("agreed after the terms changed ends the notice, which stays off if the box is unticked again", () => {
    const changed = reduce(s, { type: "terms-changed", terms: NEWER, community: null })
    const ticked = reduce(changed, { type: "agreed", agreed: true })
    expect(ticked.checkout).toMatchObject({ terms: NEWER, agreed: true, termsChanged: undefined })
    expect(reduce(ticked, { type: "agreed", agreed: false }).checkout).toMatchObject({ agreed: false, termsChanged: undefined })
  })
  it("opened keeps the code the tab's checkout carries, as Back and Register for the same name give it", () => {
    expect(reduce(s, opened(s, { checkout: checkout({ code: CODE }) }))).toEqual({ ...s, checkout: checkout({ code: CODE }) })
  })
  it("method-chosen chooses the method", () => {
    expect(reduce(s, { type: "method-chosen", method: "card" }).checkout).toEqual(checkout({ method: "card" }))
  })
  it("method-chosen for the method chosen, or one unavailable, keeps the state", () => {
    expect(reduce(s, { type: "method-chosen", method: "btc" })).toBe(s)
    const off = open({ checkout: checkout({ unavailable: "card" }) })
    expect(reduce(off, { type: "method-chosen", method: "card" })).toBe(off)
    const unlisted = open({ open: ["btc"] })
    expect(reduce(unlisted, { type: "method-chosen", method: "card" })).toBe(unlisted)
  })
  it("methods-read keeps the methods the service lists, the order paying with one of them while the buyer's method is not, and the buyer's again once it is", () => {
    const unlisted = reduce(s, { type: "methods-read", open: ["card", "xmr"] })
    expect(unlisted).toEqual({ ...s, open: ["card", "xmr"] })
    expect(payingMethod(unlisted)).toBe("xmr")
    expect(payingMethod(reduce(unlisted, { type: "methods-read", open: ["card", "btc", "xmr"] }))).toBe("btc")
    expect(reduce(s, { type: "methods-read", open: [] })).toEqual({ ...s, open: [] })
  })
  it("waiting-settled lets the card order that blocked a second one go", () => {
    expect(reduce({ ...s, waiting: WAITING }, { type: "waiting-settled" })).toEqual(s)
  })
  it("open-order-seen points at an unpaid invoice", () => {
    expect(reduce(s, { type: "open-order-seen", order: OPEN_ORDER })).toEqual({ ...s, openOrder: OPEN_ORDER })
  })
  it("open-order-seen follows that invoice until it is paid or closed, when nothing is pointed at", () => {
    const pointed = reduce(s, { type: "open-order-seen", order: OPEN_ORDER })
    expect(reduce(pointed, { type: "open-order-seen", order: null })).toEqual(s)
  })
  it("send-started marks the order on its way from this page", () => {
    expect(reduce(s, { type: "send-started" })).toEqual({ ...s, sending: true, busy: true })
  })
  it("order-refused for the code takes it off and says why, on the page it was sent from", () => {
    const sent = { ...s, sending: true, busy: true, checkout: checkout({ code: CODE }) }
    expect(reduce(sent, { type: "order-refused", reason: "code", error: "This code was already used." }))
      .toEqual({ ...s, checkout: checkout({ code: null, codeError: "This code was already used." }) })
  })
  it("order-refused for the method marks it unavailable, and the order pays with another", () => {
    const sent = { ...s, sending: true, busy: true, checkout: checkout({ method: "card" }) }
    const refused = reduce(sent, { type: "order-refused", reason: "method" })
    expect(refused).toEqual({ ...s, checkout: checkout({ method: "card", unavailable: "card" }) })
    expect(payingMethod(refused)).toBe("btc")
  })
  it("order-refused with no reason the checkout answers says it did not go through", () => {
    expect(reduce({ ...s, sending: true, busy: true }, { type: "order-refused", reason: "failed" })).toEqual({ ...s, refusal: "failed" })
  })
  it("order-refused for a name registered meanwhile says so, with the checkout as it was", () => {
    expect(reduce({ ...s, sending: true, busy: true }, { type: "order-refused", reason: "taken" })).toEqual({ ...s, refusal: "taken" })
  })
  it("order-refused while the terms can't be read says names can't be ordered now, with the checkout as it was", () => {
    expect(reduce({ ...s, sending: true, busy: true }, { type: "order-refused", reason: "unavailable" })).toEqual({ ...s, refusal: "unavailable" })
  })
  it("price-changed keeps the new price and says so", () => {
    expect(reduce({ ...s, sending: true, busy: true }, { type: "price-changed", price: 2500 })).toEqual({ ...s, checkout: checkout({ price: 2500 }), refusal: "price-changed" })
  })
  it("hold-started holds the tab and says the order met a rate limit", () => {
    expect(reduce({ ...s, sending: true, busy: true }, { type: "hold-started", until: NOW + 30_000 })).toEqual({ ...s, hold: { until: NOW + 30_000, lead: NO_LEAD }, refusal: "too-many" })
  })
  it("hold-started with a shorter wait than the one running keeps the longer one", () => {
    expect(reduce({ ...s, hold: { until: NOW + 60_000, lead: NO_LEAD } }, { type: "hold-started", until: NOW + 30_000 }).hold).toEqual({ until: NOW + 60_000, lead: NO_LEAD })
  })
  it("hold-ended ends the wait, on the page that met it too", () => {
    expect(reduce(STATES["status:too-many"], { type: "hold-ended" })).toEqual({ ...STATES["status:too-many"], hold: null })
  })
  it("an invoice pointed at while the order is on its way stays pointed at once the order is refused", () => {
    const sent = reduce(s, { type: "send-started" })
    const failed = reduce(reduce(sent, { type: "open-order-seen", order: OPEN_ORDER }), { type: "order-refused", reason: "failed" })
    expect(failed).toEqual({ ...s, openOrder: OPEN_ORDER, refusal: "failed" })
  })
})

describe("a code on the review outside codes-only mode", () => {
  const OTHER = { display: "SN6-DDDDD-EEEEE-FFFFF", minLength: 6, years: 5 }

  it("has no field: the order is paid, or free with the tab's code", () => {
    expect(codeEntry(checkout(), false)).toBeNull()
    expect(codeEntry(checkout({ codeError: "This code was already used." }), false), "after the service refused a code").toBeNull()
    expect(codeEntry(checkout({ code: CODE }), false)).toBeNull()
    expect(codeEntry(checkout({ codeHere: true }), false), "a field an earlier page opened").toBeNull()
    expect(awaitsCode(checkout(), false)).toBe(false)
  })
  it("is never offered for a name selected for a taken order, which its own payment or code registers, in either mode", () => {
    for (const method of ["btc", "code"] as const) {
      const selecting = checkout({ order: { registrationId: "reg-1", method, paid: method === "code" ? 0 : 1500 } })
      expect([codeEntry(selecting, false), codeEntry(selecting, true), awaitsCode(selecting, true)], method).toEqual([null, null, false])
    }
  })
  it("takes no code heard, so the tab's code stays", () => {
    const tabs = open({ checkout: checkout({ code: CODE }) })
    expect(changeOf(tabs, { type: "code-heard", code: null })).toBeNull()
    expect(changeOf(tabs, { type: "code-heard", code: OTHER })).toBeNull()
    expect(changeOf(open(), { type: "code-heard", code: OTHER })).toBeNull()
  })
})

describe("stepFor", () => {
  it("opens each step asked for once the name code is saved", () => {
    for (const step of ["links", "code", "review"] as const) expect(stepFor(checkout(), step)).toBe(step)
  })
  it("sends a review asked for before the code is saved, or made, to the name code step", () => {
    expect(stepFor(checkout({ saved: false }), "review")).toBe("code")
    expect(stepFor(checkout({ ownerCode: null, saved: false }), "review")).toBe("code")
    expect(stepFor(checkout({ ownerCode: null, saved: true }), "review")).toBe("code")
  })
  it("sends a community name's review to its terms step until they are accepted, which only a community name has", () => {
    expect(stepFor(checkout({ community: BAKERS }), "review")).toBe("community")
    expect(stepFor(checkout({ community: BAKERS, accepted: true }), "review")).toBe("review")
    expect(stepFor(checkout({ community: BAKERS }), "community")).toBe("community")
    expect(stepFor(checkout({ community: BAKERS, saved: false }), "community"), "before the code is saved").toBe("code")
    expect(stepFor(checkout(), "community"), "a plain name").toBe("review")
  })
  it("leaves the links and the code step open before the code is saved", () => {
    expect(stepFor(checkout({ saved: false }), "links")).toBe("links")
    expect(stepFor(checkout({ ownerCode: null, saved: false }), "code")).toBe("code")
  })
})

describe("initialState", () => {
  it("starts on its step with the checkout as stored and nothing else known", () => {
    expect(initialState(checkout(), "links", false)).toEqual({
      step: "links", checkout: checkout(), codesOnly: false, sending: false, busy: false, waiting: null, openOrder: null, hold: null, refusal: null, communityText: null,
      open: ["card", "btc", "xmr"],
    })
    expect(initialState(checkout(), "review", false, ["card"]).open).toEqual(["card"])
  })
})

describe("methodToPay", () => {
  it("is the buyer's method while it can be paid with, else the next of its fallback and the page's order, else the buyer's", () => {
    expect(methodToPay(checkout({ method: "btc" }), ["card", "btc"])).toBe("btc")
    for (const method of ["card", "btc", "xmr"] as const) expect(methodToPay(checkout({ method }), ["card", "btc", "xmr"].filter((m) => m !== method) as Method[])).toBe(FALLBACK_METHOD[method])
    expect(methodToPay(checkout({ method: "btc" }), ["card"])).toBe("card")
    expect(methodToPay(checkout({ method: "btc" }), [])).toBe("btc")
  })
  it("leaves out a method refused at Pay", () => {
    expect(usableMethods(["card", "btc", "xmr"], checkout({ unavailable: "card" }))).toEqual(["btc", "xmr"])
  })
})

describe("codes-only mode", () => {
  const OTHER = { display: "SN6-DDDDD-EEEEE-FFFFF", minLength: 6, years: 5 }
  const codes = (change: Partial<Checkout> = {}) => initialState(checkout(change), "review", true)

  it("keeps the mode it opened in", () => {
    expect(codes().codesOnly).toBe(true)
    expect(initialState(checkout(), "review", false).codesOnly).toBe(false)
  })
  it("pays with the tab's code alone, with no field or link for another", () => {
    expect(codeEntry(checkout({ code: CODE }), true)).toBeNull()
    expect(awaitsCode(checkout({ code: CODE }), true)).toBe(false)
  })
  it("without a code, shows the code field in place of the payment choices and waits for a code there", () => {
    expect(codeEntry(checkout(), true)).toBe("field")
    expect(awaitsCode(checkout(), true)).toBe(true)
    expect(codeEntry(checkout({ codeError: "This code was already used." }), true), "after the service refused a code").toBe("field")
  })
  it("takes a covering code heard in that field, which keeps the field open", () => {
    const coded = reduce(codes(), { type: "code-heard", code: OTHER })
    expect(coded.checkout).toMatchObject({ code: OTHER, codeHere: true })
    expect(codeEntry(coded.checkout, true)).toBe("field")
    expect(awaitsCode(coded.checkout, true)).toBe(false)
    const unheard = reduce(coded, { type: "code-heard", code: null })
    expect(unheard.checkout.code).toBeNull()
    expect(awaitsCode(unheard.checkout, true)).toBe(true)
  })
  it("ends the service's refusal of the last code once another is heard", () => {
    const refused = reduce(codes({ code: CODE }), { type: "order-refused", reason: "code", error: "This code was already used." })
    expect(codeEntry(refused.checkout, true)).toBe("field")
    expect(reduce(refused, { type: "code-heard", code: OTHER }).checkout).toMatchObject({ code: OTHER, codeError: undefined })
  })
  it("leaves the tab's code alone when nothing was typed", () => {
    expect(changeOf(codes({ code: CODE }), { type: "code-heard", code: null })).toBeNull()
  })
  it("says an order refused for codes only on a screen of its own, changing nothing in the checkout", () => {
    const sent = reduce(open(), { type: "send-started" })
    const refused = reduce(sent, { type: "order-refused", reason: "codes-only" })
    expect(screenOf(refused)).toBe("status:codes-only")
    expect(refused).toMatchObject({ sending: false, busy: false, checkout: sent.checkout })
    expect(screenOf(reduce(refused, opened(refused))), "the review opened again").toBe("review")
  })
})
