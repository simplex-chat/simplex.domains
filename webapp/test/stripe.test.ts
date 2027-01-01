import { readFileSync } from "node:fs"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { mountCard, type Theme } from "../src/stripe.ts"

// Stripe's logo tone in an appearance: light on the dark theme, dark on the light one; and its font
type Appearance = { variables: { logoColor: string; fontFamily: string; fontWeightNormal: string } }
type FontSource = { family: string; src: string; weight: string; unicodeRange: string }

// A Stripe.js whose form loads, or reports `loaderror`, once mounted, and whose keys read the PaymentIntent as `reads` says;
// it records each appearance the elements are given, the fonts, the key they are made with, and the form's options.
function fakeStripe(loads: boolean, reads: (key: string) => boolean = () => true) {
  const seen = { created: [] as Appearance[], updates: [] as Appearance[], fonts: [] as FontSource[][], keys: [] as string[], options: [] as unknown[], mounts: 0, destroyed: 0 }
  const element = {
    mount: () => { seen.mounts++ },
    on: (event: string, handler: () => void) => { if (event === (loads ? "ready" : "loaderror")) queueMicrotask(handler) },
    destroy: () => { seen.destroyed++ },
  }
  const Stripe = (key: string) => ({
    retrievePaymentIntent: async () => reads(key) ? { paymentIntent: {} } : { error: { type: "invalid_request_error" } },
    elements: ({ appearance, fonts }: { appearance: Appearance; fonts: FontSource[] }) => {
      seen.created.push(appearance)
      seen.fonts.push(fonts)
      seen.keys.push(key)
      return {
        create: (_kind: string, options: unknown) => {
          seen.options.push(options)
          return element
        },
        update: ({ appearance: next }: { appearance: Appearance }) => { seen.updates.push(next) },
      }
    },
    confirmPayment: async () => ({}),
  })
  return { Stripe, seen }
}

// The page's theme as the card form watches it: a test changes it with `set`.
function pageTheme(dark: boolean) {
  const followers = new Set<(dark: boolean) => void>()
  const theme: Theme = {
    dark: () => dark,
    watch: (follow) => {
      followers.add(follow)
      return () => { followers.delete(follow) }
    },
  }
  const set = (next: boolean) => {
    dark = next
    for (const follow of followers) follow(next)
  }
  return { theme, set, followers }
}

// Stripe.js comes from a script tag, which loads at once here
function stubScript(stripe: (key: string) => unknown): void {
  vi.stubGlobal("window", { Stripe: stripe })
  vi.stubGlobal("location", { origin: "https://pay.simplex.domains" })
  vi.stubGlobal("document", {
    readyState: "complete",
    createElement: () => {
      const loaded: (() => void)[] = []
      return { setAttribute: () => undefined, addEventListener: (event: string, handler: () => void) => { if (event === "load") loaded.push(handler) }, loaded }
    },
    head: { append: (tag: { loaded: (() => void)[] }) => queueMicrotask(() => tag.loaded.forEach((handler) => handler())) },
  })
}

const logos = (appearances: Appearance[]) => appearances.map((a) => a.variables.logoColor)
const MANROPE_FACE = /@font-face \{ font-family: "Manrope"; src: url\("([^"]+)"\) format\("woff2"\); font-weight: (\d+); font-display: swap; unicode-range: ([^;]+); \}/g
const facesOf = (file: string): FontSource[] => [...readFileSync(new URL(file, import.meta.url), "utf8").matchAll(MANROPE_FACE)]
  .map(([, src, weight, unicodeRange]) => ({ family: "Manrope", src, weight, unicodeRange }))
const bySrc = (fonts: FontSource[]) => [...fonts].sort((a, b) => a.src.localeCompare(b.src))
const TARGET = {} as HTMLElement
let stripe: ReturnType<typeof fakeStripe>

describe("the card form's theme", () => {
  beforeEach(() => {
    stripe = fakeStripe(true)
    // Stripe.js loads once per page, so the global the page keeps calls the fake of the test at hand
    stubScript((key) => stripe.Stripe(key))
  })
  afterEach(() => vi.unstubAllGlobals())

  it("is the page's theme as the form mounts, and follows each change of it in place, never mounting again", async () => {
    const page = pageTheme(true)
    const card = await mountCard(["pk_test"], "pi_secret", TARGET, page.theme)
    expect(card, "the form loaded").not.toBeNull()
    expect(logos(stripe.seen.created), "made in the dark theme").toEqual(["light"])
    page.set(false)
    page.set(true)
    expect(logos(stripe.seen.updates), "the light theme, then the dark one").toEqual(["dark", "light"])
    expect(stripe.seen.mounts, "mounted once").toBe(1)
    card!.destroy()
    expect(page.followers.size, "the theme no longer watched once the form is gone").toBe(0)
    page.set(false)
    expect(logos(stripe.seen.updates), "nothing updated after destroy").toEqual(["dark", "light"])
    expect(stripe.seen.destroyed).toBe(1)
  })

  it("stops watching the theme when the form fails to load", async () => {
    stripe = fakeStripe(false)
    const page = pageTheme(false)
    expect(await mountCard(["pk_test"], "pi_secret", TARGET, page.theme)).toBeNull()
    expect(page.followers.size, "nothing left watching the theme").toBe(0)
    page.set(true)
    expect(stripe.seen.updates).toEqual([])
  })

  it("is in the page's font, Manrope, of the faces styles.css declares, from the card page's own origin", async () => {
    await mountCard(["pk_test"], "pi_secret", TARGET, pageTheme(false).theme)
    const [{ variables }] = stripe.seen.created
    expect([variables.fontFamily.split(",")[0], variables.fontWeightNormal]).toEqual(["Manrope", "500"])
    const faces = facesOf("../src/styles.css")
    expect(faces).toHaveLength(6)
    expect(bySrc(stripe.seen.fonts[0])).toEqual(bySrc(faces.map((f) => ({ ...f, src: `url(https://pay.simplex.domains${f.src})` }))))
    expect(facesOf("../card/card.css"), "the stand-in's faces").toEqual(faces)
  })
})

describe("the card form's PaymentIntent", () => {
  beforeEach(() => stubScript((key) => stripe.Stripe(key)))
  afterEach(() => vi.unstubAllGlobals())

  it("of another account, which no held key can read, leaves the form unmounted", async () => {
    stripe = fakeStripe(true, () => false)
    expect(await mountCard(["pk_a", "pk_b"], "pi_secret", TARGET, pageTheme(false).theme)).toBeNull()
    expect([stripe.seen.created, stripe.seen.mounts]).toEqual([[], 0])
  })

  it("that the key reads mounts the form, in the tabs layout, which draws a card's fields at once, with no wallet", async () => {
    stripe = fakeStripe(true)
    expect(await mountCard(["pk_test"], "pi_secret", TARGET, pageTheme(false).theme)).not.toBeNull()
    expect(stripe.seen.mounts).toBe(1)
    expect(stripe.seen.options).toEqual([{ layout: "tabs", wallets: { applePay: "never", googlePay: "never", link: "never" } }])
  })

  it("that only the second key reads mounts the form with that key", async () => {
    stripe = fakeStripe(true, (key) => key === "pk_b")
    expect(await mountCard(["pk_a", "pk_b"], "pi_secret", TARGET, pageTheme(false).theme)).not.toBeNull()
    expect([stripe.seen.keys, stripe.seen.mounts]).toEqual([["pk_b"], 1])
  })
})
