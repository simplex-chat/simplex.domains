import { expect, type Page } from "@playwright/test"
import { LOCAL } from "../src/site.ts"
import { cardFrame, cardFrameOf, CHARGE_ASKED, onStep, payButton, startOrder, test, uniqueLabel, withStripeKey } from "./helpers.ts"

const OTHER_ORIGIN = "http://127.0.0.2:5997"
const SETTLE_MS = 2000

type Box = { x: number; y: number; width: number; height: number } | null
const rounded = async (box: Promise<Box>) => {
  const b = await box
  return b && { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) }
}

async function framedElsewhere(page: Page, browserName: string): Promise<void> {
  if (browserName === "chromium") await page.context().grantPermissions(["local-network-access"])
  await page.route(`${OTHER_ORIGIN}/**`, (route) => route.fulfill({ contentType: "text/html", body: `<!doctype html><iframe src="${LOCAL.cardOrigin}/"></iframe>` }))
  await page.goto(`${OTHER_ORIGIN}/`)
  await expect.poll(() => page.frames().some((f) => f.url().startsWith(LOCAL.cardOrigin))).toBe(true)
  await page.frames().find((f) => f.url().startsWith(LOCAL.cardOrigin))!.waitForLoadState()
  await page.evaluate((card) => document.querySelector("iframe")!.contentWindow!.postMessage({ type: "mount", clientSecret: "pi_x_secret_y", amount: 10000, currency: "usd", dark: false }, card), LOCAL.cardOrigin)
}

test("the card page draws nothing for a mount from another origin than the names page's", async ({ page, browserName }) => {
  await framedElsewhere(page, browserName)
  await page.waitForTimeout(SETTLE_MS)
  expect(await page.frameLocator("iframe").locator("#form > *").count()).toBe(0)
})

test("a PaymentIntent of another amount than the invoice's is not mounted, and the card payment is not confirmed", async ({ page }) => {
  await startOrder(page, uniqueLabel("intent"), { method: "card" })
  await withStripeKey(page)
  const mounts: number[] = []
  await page.exposeFunction("cardMounted", () => mounts.push(1))
  await page.route("https://js.stripe.com/**", (route) => route.fulfill({ contentType: "text/javascript", body: `window.Stripe = () => ({
    retrievePaymentIntent: async () => ({ paymentIntent: { ...window.__charge, amount: window.__charge.amount + 100 } }),
    elements: () => ({ update: () => undefined, create: () => ({ on: () => undefined, destroy: () => undefined, mount: () => window.cardMounted() }) }),
  })` }))
  await page.reload()
  await expect(page.getByRole("heading", { name: "Card payment not confirmed" })).toBeVisible()
  await expect(page.getByText("The card form did not load, so your card was not charged. Please reload the page.")).toBeVisible()
  expect(mounts).toEqual([])
})

test("messages from another origin, or from the names page itself, are ignored, and the card page's paid moves the order on only after Pay", async ({ page, browserName }) => {
  test.skip(!!process.env.BASE_URL, "frames another origin, which the built page's policy refuses")
  if (browserName === "chromium") await page.context().grantPermissions(["local-network-access"])
  await startOrder(page, uniqueLabel("paidmsg"), { method: "card" })
  await expect(cardFrame(page).locator(".stand-in")).toBeVisible()
  const forged = "parent.postMessage({ type: \"paid\" }, \"*\"); parent.postMessage({ type: \"height\", px: 4321 }, \"*\")"
  await page.route(`${OTHER_ORIGIN}/**`, (route) => route.fulfill({ contentType: "text/html", body: `<!doctype html><script>${forged}</script>` }))
  await page.evaluate((other) => {
    document.body.append(Object.assign(document.createElement("iframe"), { src: `${other}/` }))
    postMessage({ type: "paid" }, "*")
    postMessage({ type: "height", px: 4321 }, "*")
  }, OTHER_ORIGIN)
  await page.waitForTimeout(SETTLE_MS)
  await expect(onStep(page).getByRole("heading", { name: "Pay by card" })).toBeVisible()
  expect(await page.locator("body > main .stripe > iframe").evaluate((f) => (f as HTMLElement).style.height), "the frame's height from the card page alone").not.toBe("4321px")
  await (await cardFrameOf(page)).evaluate(() => parent.postMessage({ type: "paid" }, "*"))
  await page.waitForTimeout(SETTLE_MS)
  await expect(onStep(page).getByRole("heading", { name: "Pay by card" }), "a paid the page did not ask for").toBeVisible()
  await payButton(page).click()
  await expect(page.getByText("Waiting for Stripe to confirm")).toBeVisible()
})

test("while a card payment is confirmed the frame covers the window with the form in its place, and at the outcome it is the form's size again", async ({ page }) => {
  await startOrder(page, uniqueLabel("cover"), { method: "card" })
  await withStripeKey(page)
  await page.route("https://js.stripe.com/**", (route) => route.fulfill({ contentType: "text/javascript", body: `window.Stripe = () => ({
    ${CHARGE_ASKED}
    confirmPayment: () => new Promise((settle) => { window.settleConfirm = () => settle({ error: { type: "card_error", message: "Your card was declined." } }) }),
    elements: () => ({ update: () => undefined, create: () => {
      const handlers = {}
      return { on: (event, handler) => { handlers[event] = handler }, destroy: () => undefined, mount: (target) => {
        const form = document.createElement("div")
        form.className = "stub-form"
        form.style.height = "221px"
        target.append(form)
        setTimeout(() => handlers.ready?.(), 0)
      } }
    } }),
  })` }))
  await page.reload()
  const frame = page.locator("body > main .stripe > iframe")
  const form = cardFrame(page).locator(".stub-form")
  await expect(form).toBeVisible()
  const placed = await rounded(form.boundingBox())
  const sized = await rounded(frame.boundingBox())
  await payButton(page).click()
  const { width, height } = page.viewportSize()!
  await expect.poll(() => rounded(frame.boundingBox()), "the frame covers the window").toEqual({ x: 0, y: 0, width, height })
  await expect.poll(() => rounded(form.boundingBox()), "the form stays in its place").toEqual(placed)
  await (await cardFrameOf(page)).evaluate(() => (window as unknown as { settleConfirm: () => void }).settleConfirm())
  await expect(page.getByText("Your card was declined.").first()).toBeVisible()
  await expect.poll(() => rounded(frame.boundingBox()), "the frame is the form's size in its place").toEqual(sized)
})

test("the built names page frames the card page's origin alone, and admits no Stripe host", async ({ page }) => {
  test.skip(!process.env.BASE_URL, "the policy is the built page's")
  await page.goto("/")
  const policy = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content")
  expect(policy).toContain(`frame-src ${LOCAL.cardOrigin};`)
  expect(policy).not.toContain("stripe")
})
