import { type APIRequestContext, expect, type Page } from "@playwright/test"
import { control, MOCK, onStep, payButton, search, shot, test, toReview, uniqueLabel } from "./helpers.ts"

const TOKEN = "presale-tester-token-0123456789"
const HOUR = 3600
const QUEUE_HEADING = "Your order is in the queue"
const CODES_ONLY_LINE = "Names can be registered only with a code right now."
const INVOICE_MS = 30_000

async function mockNow(request: APIRequestContext): Promise<number> {
  const res = await request.get(`${MOCK}/api/config`)
  return Math.floor(Date.parse(res.headers()["date"]) / 1000)
}

const setSale = async (request: APIRequestContext, opensIn: number) =>
  control(request, "sale", { start: await mockNow(request) + opensIn, presaleHours: 24, saleOn: true, token: TOKEN })

const isoSeconds = (seconds: number) => new Date(seconds * 1000).toISOString().replace(/\.\d{3}Z$/, "Z")

test.afterEach(async ({ request }) => {
  await control(request, "waiting-closed", { closedBy: "cancelled" })
  await control(request, "sale", { sale: null })
})

async function payIntoQueue(page: Page): Promise<void> {
  await toReview(page)
  await page.getByRole("radio", { name: "Bitcoin" }).click()
  await payButton(page).click()
  await page.waitForURL(/\?registration=/)
  await expect(onStep(page).getByRole("heading", { name: QUEUE_HEADING })).toBeVisible()
  await expect(onStep(page).getByText(/^Your order: \d+ of \d+$/)).toBeVisible()
}

test("a waiting order is paid another way in its place in the queue", async ({ page, request }) => {
  await setSale(request, HOUR)
  await search(page, uniqueLabel("pm"))
  await payIntoQueue(page)
  const queuePage = page.url()
  await expect(onStep(page).getByRole("radio", { name: "Bitcoin" })).toBeChecked()
  await onStep(page).getByRole("radio", { name: "Card" }).click()
  await expect(onStep(page).getByRole("radio", { name: "Card" })).toBeChecked()
  await expect(onStep(page).getByRole("radio", { name: "Card" })).toBeFocused()
  expect(page.url()).toBe(queuePage)
  await expect(onStep(page).getByText(/^Your order: 1 of \d+$/)).toBeVisible()
  await setSale(request, -1)
  await page.waitForURL(/\?order=/, { timeout: INVOICE_MS })
  await page.goBack()
  await expect(page).not.toHaveURL(/\?(registration|order)=/)
})

test("a presale order waits in the queue with its place, and its payment opens on its page when the sale opens", async ({ page, request }) => {
  await setSale(request, HOUR)
  await search(page, uniqueLabel("pq"))
  await payIntoQueue(page)
  await expect(page.locator(".sale-line")).toHaveText(/^Registration opens in \d\d:\d\d:\d\d/)
  await shot(page, "presale-queue")
  await setSale(request, -1)
  await page.waitForURL(/\?order=/, { timeout: INVOICE_MS })
  await expect(onStep(page).getByRole("heading", { name: QUEUE_HEADING })).toHaveCount(0)
})

test("the home's count of waiting orders follows an order into the queue and out of it, without a reload", async ({ page, request }) => {
  await setSale(request, HOUR)
  await search(page, uniqueLabel("wc"))
  await payIntoQueue(page)
  await page.locator("body > header a.brand").click()
  await expect(page.locator(".home .cd-waiting")).toHaveText("1 order waiting")
  await expect(page.locator(".home .cd-waiting")).toBeVisible()
  await page.goBack()
  await onStep(page).getByRole("button", { name: "Cancel this order" }).click()
  await onStep(page).getByRole("button", { name: "Search a name" }).click()
  await expect(page.locator(".home .cd-clock")).toBeVisible()
  await expect(page.locator(".home .cd-waiting")).toBeHidden()
})

test("in the presale the window holds the home down to its invest note, with the countdown on one line in a short window", async ({ page, request }) => {
  await setSale(request, HOUR)
  for (const { width, height, full } of [{ width: 1280, height: 900, full: true }, { width: 1280, height: 740, full: false }, { width: 390, height: 844, full: true }, { width: 390, height: 700, full: false }]) {
    await page.setViewportSize({ width, height })
    await page.goto("/")
    await page.evaluate(() => document.fonts.ready)
    await expect.poll(() => page.evaluate(() => Math.round(document.querySelector("body > .invest")!.getBoundingClientRect().bottom)), `${width}x${height}: the invest note's foot`).toBe(height)
    await expect(page.locator(".home .cd-count"), `${width}x${height}: the full countdown`).toBeVisible({ visible: full })
    await expect(page.locator(".home .cd-line"), `${width}x${height}: the countdown on one line`).toBeVisible({ visible: !full })
  }
})

test("when the sale opens, the countdown leaves the home, and the headline and the search stay in place", async ({ page, request }) => {
  await setSale(request, HOUR)
  const opens = await mockNow(request) + 5
  await page.goto(`/#token=${TOKEN}&opens=${isoSeconds(opens)}`)
  await expect(page.locator(".home .cd-clock")).toBeVisible()
  const boxes = () => Promise.all([".home h1", ".search-field"].map((s) => page.locator(s).boundingBox()))
  const before = await boxes()
  await expect(page.locator(".home .cd-clock")).toBeHidden({ timeout: 15_000 })
  expect(await boxes()).toEqual(before)
})

test("before the presale a search is by code only, and a testing link opens the sale for its tester at its time", async ({ page, request }) => {
  await setSale(request, 48 * HOUR)
  await page.goto("/register")
  await expect(page.getByText(CODES_ONLY_LINE)).toBeVisible()
  await expect(page.getByLabel("Name", { exact: true })).toBeDisabled()
  const opens = await mockNow(request) + 45
  await page.goto(`/#token=${TOKEN}&opens=${isoSeconds(opens)}`)
  await expect(page).toHaveURL(/\/$/)
  await expect(page.locator(".home .cd-big")).toHaveText(["0", "00", "00", /^[0-4]\d$/])
  await page.getByLabel("Name", { exact: true }).fill(uniqueLabel("tq"))
  await page.getByLabel("Name", { exact: true }).press("Enter")
  await payIntoQueue(page)
  await expect(onStep(page).getByText(/^Registration opens in \d\d:\d\d:\d\d\.$/)).toBeVisible()
  await page.waitForURL(/\?order=/, { timeout: 45_000 + INVOICE_MS })
})

test("the home is the countdown before the presale, and the search from it", async ({ page, request }) => {
  await setSale(request, 48 * HOUR)
  await page.goto("/")
  await expect(page.locator(".launch")).toBeVisible()
  await setSale(request, HOUR)
  await page.goto("/")
  await expect(page.getByLabel("Name", { exact: true })).toBeVisible()
  await expect(page.locator(".launch")).toHaveCount(0)
  await shot(page, "presale-home")
})
