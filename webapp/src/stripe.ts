// Stripe's Payment Element for card orders, as the badges webapp mounts it (apps/simplex-badge-service/web/src/stripe.ts),
// in the card page (card/), and the messages between that page and the names page.

// Stripe.js must load from js.stripe.com and may not be bundled or self-hosted, so this is a script tag.
const STRIPE_JS_URL = "https://js.stripe.com/dahlia/stripe.js"
export const CONFIRM_FAILED = "The card was not accepted. Check the details and try again."
// a form that neither loads nor fails, as on a stalled network, has failed once this long has gone by
export const CARD_FORM_TIMEOUT_MS = 20_000

interface PaymentElement {
  mount(target: HTMLElement): void
  on(event: "ready" | "loaderror", handler: () => void): void
  destroy(): void
}
interface StripeElements {
  create(kind: "payment", options: { layout: "tabs"; wallets: Record<"applePay" | "googlePay" | "link", "never"> }): PaymentElement
  update(options: { appearance: Appearance }): void
}
interface StripeInstance {
  retrievePaymentIntent(clientSecret: string): Promise<{ paymentIntent?: object }>
  elements(options: { clientSecret: string; appearance: Appearance; fonts: FontSource[] }): StripeElements
  confirmPayment(options: { elements: StripeElements; confirmParams: { return_url: string }; redirect: "if_required" }): Promise<{ paymentIntent?: { status?: string }; error?: { type?: string; message?: string } }>
}
type StripeGlobal = (publishableKey: string) => StripeInstance
interface Appearance {
  theme: "flat"
  variables: Record<string, string>
  rules: Record<string, Record<string, string>>
}
interface FontSource {
  family: string
  src: string
  weight: string
  unicodeRange: string
}

declare global {
  interface Window {
    Stripe?: StripeGlobal
  }
}

let loading: Promise<StripeGlobal> | null = null

// Firefox holds a page's load event for a script added before it, so a Stripe that never answers would keep the page loading
const pageLoaded = () => document.readyState === "complete" ? Promise.resolve() : new Promise<void>((done) => addEventListener("load", () => done(), { once: true }))

function loadStripeJs(): Promise<StripeGlobal> {
  if (loading) return loading
  loading = pageLoaded().then(() => new Promise<StripeGlobal>((resolve, reject) => {
    const tag = document.createElement("script")
    tag.setAttribute("src", STRIPE_JS_URL)
    tag.setAttribute("async", "")
    tag.addEventListener("load", () => {
      if (window.Stripe) return resolve(window.Stripe)
      loading = null
      reject(new Error("stripe: no global"))
    })
    tag.addEventListener("error", () => {
      loading = null
      // a failed script tag never loads again, so a retry needs a new one
      tag.remove()
      reject(new Error("stripe: the script did not load"))
    })
    document.head.append(tag)
  }))
  return loading
}

// Stripe's iframe cannot read the page's CSS variables; these copy styles.css's --primary, --primary-ink, --ink, --page-color, --surface, --surface-line, --ink-soft and --danger-fg.
const LIGHT = { accent: "#0053D0", onAccent: "#ffffff", ink: "#0D1B3A", bg: "#F3FAFF", surface: "#ffffff", line: "rgba(0, 83, 208, .14)", muted: "rgba(13, 27, 58, .651)", danger: "#b3261e" }
const DARK = { accent: "#70F0F9", onAccent: "#041038", ink: "#EAF2FF", bg: "#000832", surface: "#0A1C44", line: "rgba(112, 240, 249, .18)", muted: "rgba(234, 242, 255, .735)", danger: "#FF9F98" }

const STRIPE_FONTS = "Manrope, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
const LATIN = "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2197, U+2212, U+2215, U+2261, U+2713, U+2715, U+FEFF, U+FFFD"
const LATIN_EXT = "U+0100-0130, U+0132-0151, U+0154-02BA, U+02BD-02C5, U+02C7-02D9, U+02DB, U+02DD-0303, U+0305-0307, U+0309-0328, U+032A-1FFF, U+2070-20AB, U+20AD-2121, U+2123-2190, U+2192, U+2194-2196, U+2198-2211, U+2213-2214, U+2216-2260, U+2262-2712, U+2714, U+2716-FEFE, U+FF00-FFFC, U+FFFE-10FFFF"
const MANROPE = [["Medium", "500"], ["SemiBold", "600"], ["Bold", "700"]] as const

const fontsOf = (origin: string): FontSource[] => MANROPE.flatMap(([face, weight]) => [
  { family: "Manrope", src: `url(${origin}/fonts/Manrope/Manrope-${face}-latin.woff2)`, weight, unicodeRange: LATIN },
  { family: "Manrope", src: `url(${origin}/fonts/Manrope/Manrope-${face}.woff2)`, weight, unicodeRange: LATIN_EXT },
])

function appearance(dark: boolean): Appearance {
  const p = dark ? DARK : LIGHT
  return {
    theme: "flat",
    variables: {
      colorPrimary: p.accent, colorBackground: p.surface, colorText: p.ink, colorTextSecondary: p.muted, colorTextPlaceholder: p.muted,
      colorDanger: p.danger, accessibleColorOnColorPrimary: p.onAccent, iconColor: p.ink, iconHoverColor: p.ink, iconCardCvcColor: p.muted,
      iconCardCvcErrorColor: p.danger, iconCardErrorColor: p.danger, iconChevronDownColor: p.muted, iconChevronDownHoverColor: p.ink,
      // Stripe's logo comes in two tones only
      iconLoadingIndicatorColor: p.accent, tabIconColor: p.muted, tabIconSelectedColor: p.accent, logoColor: dark ? "light" : "dark",
      fontFamily: STRIPE_FONTS, fontWeightNormal: "500", fontSizeBase: "16px", borderRadius: "12px", spacingUnit: "4px",
    },
    rules: {
      ".Input": { backgroundColor: p.bg, color: p.ink, border: `1px solid ${p.line}`, boxShadow: "none" },
      ".Input:focus": { border: `1px solid ${p.accent}`, boxShadow: `0 0 0 1px ${p.accent}` },
      ".Input--invalid": { border: `1px solid ${p.danger}`, boxShadow: "none" },
      ".Label": { color: p.ink },
      ".Tab": { backgroundColor: p.surface, color: p.ink, border: `1px solid ${p.line}`, boxShadow: "none" },
      ".Tab--selected": { color: p.ink, border: `1px solid ${p.line}`, boxShadow: "none" },
    },
  }
}

export type ConfirmOutcome = { kind: "submitted" } | { kind: "invalid" } | { kind: "error"; message: string } | { kind: "lost" }
export type MountedCard = { confirm: () => Promise<ConfirmOutcome>; destroy: () => void }
// the page's theme: whether it is dark, and its changes, heard until the returned stop is called
export interface Theme {
  dark(): boolean
  watch(follow: (dark: boolean) => void): () => void
}

export interface FormPlace { top: number; left: number; width: number }

export type ToCard =
  | { type: "mount"; clientSecret: string; dark: boolean }
  | { type: "theme"; dark: boolean }
  | { type: "confirm"; at: FormPlace }

export type FromCard =
  | { type: "mounted"; standIn?: true }
  | { type: "height"; px: number }
  | { type: "paid" }
  | { type: "invalid" }
  | { type: "declined"; message: string }
  | { type: "failed" }

async function readerOf(stripe: StripeGlobal, keys: string[], clientSecret: string, late: Promise<false>): Promise<StripeInstance | null> {
  for (const key of keys) {
    const sdk = stripe(key)
    const read = await Promise.race([sdk.retrievePaymentIntent(clientSecret), late])
    if (!read) return null
    if (read.paymentIntent) return sdk
  }
  return null
}

// The form once ready, or null when the script, the SDK or the form fails or is not ready within the bound, or when no
// key reads the PaymentIntent, as Stripe answers another account's. The keys are tried in order, and the form is mounted
// with the first that reads it. The form follows the page's theme in place, as mounting it again would lose what was typed.
export async function mountCard(keys: string[], clientSecret: string, target: HTMLElement, theme: Theme): Promise<MountedCard | null> {
  let stalled: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<false>((done) => { stalled = setTimeout(done, CARD_FORM_TIMEOUT_MS, false) })
  let unwatch: () => void = () => undefined
  try {
    const stripe = await Promise.race([loadStripeJs(), late])
    if (!stripe) return null
    const sdk = await readerOf(stripe, keys, clientSecret, late)
    if (!sdk) return null
    const elements = sdk.elements({ clientSecret, appearance: appearance(theme.dark()), fonts: fontsOf(location.origin) })
    unwatch = theme.watch((dark) => elements.update({ appearance: appearance(dark) }))
    const element = elements.create("payment", { layout: "tabs", wallets: { applePay: "never", googlePay: "never", link: "never" } })
    element.mount(target)
    const loaded = await Promise.race([new Promise<boolean>((done) => { element.on("ready", () => done(true)); element.on("loaderror", () => done(false)) }), late])
    if (!loaded) {
      unwatch()
      element.destroy()
      return null
    }
    return {
      confirm: async () => {
        try {
          // a card stays in the frame with redirect "if_required", so the return URL is never visited
          const r = await sdk.confirmPayment({ elements, confirmParams: { return_url: location.href }, redirect: "if_required" })
          // Stripe draws a mistake in a field beside the field
          if (r.error?.type === "validation_error") return { kind: "invalid" }
          if (r.error) return { kind: "error", message: r.error.message ?? CONFIRM_FAILED }
          const status = r.paymentIntent?.status
          return status === "succeeded" || status === "processing" ? { kind: "submitted" } : { kind: "error", message: CONFIRM_FAILED }
        } catch {
          return { kind: "error", message: CONFIRM_FAILED }
        }
      },
      destroy: () => {
        unwatch()
        try { element.destroy() } catch { /* already gone */ }
      },
    }
  } catch {
    unwatch()
    return null
  } finally {
    clearTimeout(stalled)
  }
}
