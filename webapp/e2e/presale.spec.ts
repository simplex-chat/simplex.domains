import { type APIRequestContext, expect, type Page } from "@playwright/test"
import { control, MOCK, onStep, payButton, search, shot, test, toReview, uniqueLabel } from "./helpers.ts"

const HOUR = 3600
const QUEUE_HEADING = "Your order is in the queue"
const INVOICE_MS = 30_000

async function mockNow(request: APIRequestContext): Promise<number> {
  const res = await request.get(`${MOCK}/api/config`)
  return Math.floor(Date.parse(res.headers()["date"]) / 1000)
}

const setSale = async (request: APIRequestContext, opensIn: number) =>
  control(request, "sale", { start: await mockNow(request) + opensIn, presaleHours: 24, saleOn: true, token: null })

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
}

test("a waiting order is paid another way on its page", async ({ page, request }) => {
  await setSale(request, HOUR)
  await search(page, uniqueLabel("pm"))
  await payIntoQueue(page)
  const queuePage = page.url()
  await expect(onStep(page).getByRole("radio", { name: "Bitcoin" })).toBeChecked()
  await onStep(page).getByRole("radio", { name: "Card" }).click()
  await expect(onStep(page).getByRole("radio", { name: "Card" })).toBeChecked()
  await expect(onStep(page).getByRole("radio", { name: "Card" })).toBeFocused()
  expect(page.url()).toBe(queuePage)
  await setSale(request, -1)
  await page.waitForURL(/\?order=/, { timeout: INVOICE_MS })
  await page.goBack()
  await expect(page).not.toHaveURL(/\?(registration|order)=/)
})

test("a presale order waits in the queue, and its payment opens on its page when the sale opens", async ({ page, request }) => {
  await setSale(request, HOUR)
  await search(page, uniqueLabel("pq"))
  await payIntoQueue(page)
  await shot(page, "presale-queue")
  await setSale(request, -1)
  await page.waitForURL(/\?order=/, { timeout: INVOICE_MS })
  await expect(onStep(page).getByRole("heading", { name: QUEUE_HEADING })).toHaveCount(0)
})

test("the page shows neither the count of waiting orders nor an order's place in the queue", async ({ page, request }) => {
  await setSale(request, HOUR)
  await search(page, uniqueLabel("wc"))
  await payIntoQueue(page)
  await page.reload()
  await expect(onStep(page).getByRole("heading", { name: QUEUE_HEADING })).toBeVisible()
  await expect(onStep(page).getByText(/^Your order: /)).toHaveCount(0)
  await page.locator("body > header a.brand").click()
  await expect(page.getByLabel("Name", { exact: true })).toBeVisible()
  await expect(page.locator(".home")).not.toContainText("waiting")
})
