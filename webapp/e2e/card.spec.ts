import { expect, type Locator, type Page } from "@playwright/test"
import { LOCAL } from "../src/site.ts"
import { cardFrame, cardFrameOf, INTENT_READ, onStep, payButton, startOrder, test, uniqueLabel, withStripeKey } from "./helpers.ts"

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
  await page.evaluate((card) => document.querySelector("iframe")!.contentWindow!.postMessage({ type: "mount", clientSecret: "pi_x_secret_y", dark: false }, card), LOCAL.cardOrigin)
}

test("the card page draws nothing for a mount from another origin than the names page's", async ({ page, browserName }) => {
  await framedElsewhere(page, browserName)
  await page.waitForTimeout(SETTLE_MS)
  expect(await page.frameLocator("iframe").locator("#form > *").count()).toBe(0)
})

test("a PaymentIntent that the card page's key cannot read, as another account's, is not mounted, and the card payment is not confirmed", async ({ page }) => {
  await startOrder(page, uniqueLabel("intent"), { method: "card" })
  await withStripeKey(page)
  const mounts: number[] = []
  await page.exposeFunction("cardMounted", () => mounts.push(1))
  await page.route("https://js.stripe.com/**", (route) => route.fulfill({ contentType: "text/javascript", body: `window.Stripe = () => ({
    retrievePaymentIntent: async () => ({ error: { type: "invalid_request_error" } }),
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

const CONFIRM_WAITS = `window.Stripe = () => ({
  ${INTENT_READ}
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
})`

const FRAME = "body > main .stripe > iframe"
const rootOverflow = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).overflow)

async function confirming(page: Page, prefix: string): Promise<{ sized: Box }> {
  await startOrder(page, uniqueLabel(prefix), { method: "card" })
  await withStripeKey(page)
  await page.route("https://js.stripe.com/**", (route) => route.fulfill({ contentType: "text/javascript", body: CONFIRM_WAITS }))
  await page.reload()
  await expect(cardFrame(page).locator(".stub-form")).toBeVisible()
  const sized = await rounded(page.locator(FRAME).boundingBox())
  await payButton(page).click()
  const { width, height } = page.viewportSize()!
  await expect.poll(() => rounded(page.locator(FRAME).boundingBox()), "the frame covers the window").toEqual({ x: 0, y: 0, width, height })
  return { sized }
}

test("while a card payment is confirmed the frame covers the window with the form over its box, the page does not scroll, and at the outcome the frame is the form's size again", async ({ page }) => {
  const { sized } = await confirming(page, "cover")
  const box = await rounded(page.locator("body > main .stripe").boundingBox())
  const form = await rounded(cardFrame(page).locator(".stub-form").boundingBox())
  expect([form?.x, form?.y, form?.width], "the form over its box").toEqual([box?.x, box?.y, box?.width])
  expect(await rootOverflow(page)).toBe("hidden")
  await (await cardFrameOf(page)).evaluate(() => (window as unknown as { settleConfirm: () => void }).settleConfirm())
  await expect(page.getByText("Your card was declined.").first()).toBeVisible()
  await expect.poll(() => rounded(page.locator(FRAME).boundingBox()), "the frame is the form's size in its place").toEqual(sized)
  expect(await rootOverflow(page)).not.toBe("hidden")
})

test("a load of the card frame while a payment is confirmed, as a redirect away, leads to Card payment not confirmed with no cover left", async ({ page }) => {
  await confirming(page, "frameload")
  await (await cardFrameOf(page)).evaluate(() => { setTimeout(() => location.reload(), 0) })
  await expect(page.getByRole("heading", { name: "Card payment not confirmed" })).toBeVisible()
  await expect(page.getByText("The card form did not load, so your card was not charged. Please reload the page.")).toBeVisible()
  await expect(page.locator("iframe.covering")).toHaveCount(0)
  expect(await rootOverflow(page)).not.toBe("hidden")
})

test("the card box holds room for Stripe's form by its own width at the mount, 261 px up to 598 px and 172 px from 599 px, in a page 17 px narrower than its window, as with a classic scrollbar, and none for the dev stand-in", async ({ page }) => {
  await page.addInitScript(() => {
    if (window !== window.top) return
    const padded = new CSSStyleSheet()
    padded.replaceSync("html { padding-right: 17px }")
    document.adoptedStyleSheets = [padded]
  })
  const box = page.locator("body > main .stripe")
  const room = () => box.evaluate((b) => parseFloat(getComputedStyle(b).minHeight) || 0)
  await startOrder(page, uniqueLabel("room"), { method: "card" })
  await expect(cardFrame(page).locator(".stand-in")).toBeVisible()
  await page.setViewportSize({ width: 500, height: 844 })
  const gutter = 500 - await box.evaluate((b) => b.clientWidth)
  expect(gutter, "the page's 17 px padding and the step's 32 px").toBe(49)
  const mountedIn = async (width: number, form: Locator) => {
    await page.setViewportSize({ width: width + gutter, height: 844 })
    await page.reload()
    await expect(form).toBeVisible()
    expect(await box.evaluate((b) => b.clientWidth), "the box's width").toBe(width)
  }
  for (const width of [598, 599]) {
    await mountedIn(width, cardFrame(page).locator(".stand-in"))
    await expect.poll(room, `the stand-in's box of ${width} px`).toBe(0)
  }
  await withStripeKey(page)
  await page.route("https://js.stripe.com/**", (route) => route.fulfill({ contentType: "text/javascript", body: CONFIRM_WAITS }))
  for (const [width, px] of [[598, 261], [599, 172]]) {
    await mountedIn(width, cardFrame(page).locator(".stub-form"))
    await expect.poll(room, `Stripe's form's box of ${width} px`).toBe(px)
  }
})

test("the built names page frames the card page's origin alone, and admits no Stripe host", async ({ page }) => {
  test.skip(!process.env.BASE_URL, "the policy is the built page's")
  await page.goto("/")
  const policy = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content")
  expect(policy).toContain(`frame-src ${LOCAL.cardOrigin};`)
  expect(policy).not.toContain("stripe")
})
