import { expect, type Page } from "@playwright/test"
import { base64url } from "../src/crypto/code.ts"
import { YEAR_S } from "../src/crypto/registration.ts"
import { CHAIN, commandOf, NAMES, test } from "./helpers.ts"

const SITE = { ...CHAIN, codesOnly: false, termStart: 0 }

const hex = (byte: string) => `0x${byte.repeat(32)}`
const reveal = (label: string) => ({
  label, signature: `0x${"ab".repeat(65)}`, secret: hex("01"), records: { contact: "https://smp.example/a#x", channel: null },
  nonce: 3, deadline: 1900000000, acceptance: { termsHash: hex("02"), nonce: 1, signature: `0x${"cd".repeat(65)}` },
})
const ORDER = { labelHash: hex("03"), length: 8, duration: 2 * YEAR_S, commitment: hex("04"), sealed: "c2VhbGVk", terms: { communityName: false, termsHash: hex("02") } }
const LINK = { order: ORDER, price: 10000, card: reveal("card"), crypto: reveal("crypto"), requestKey: base64url(new Uint8Array(32).fill(7)), binding: "YmluZGluZw==" }
const appLink = (app: string) => `/#/pay?app=${app}&order=${base64url(new TextEncoder().encode(JSON.stringify(LINK)))}`

const registration = {
  id: "reg-app", version: 1, phase: { type: "unpaid" }, labelHash: ORDER.labelHash, label: null, owner: "0x0000000000000000000000000000000000000001", commitment: ORDER.commitment, sealed: ORDER.sealed,
  years: 2, duration: ORDER.duration, price: 10000, payment: { type: "invoice", method: "btc", invoiceId: "inv-app" }, balance: null, commitTx: null, registerTx: null, latePayment: null,
  community: null, terms: ORDER.terms,
}
const invoice = (status: string, change: Record<string, unknown> = {}) => ({
  invoiceId: "inv-app", status, amount: 10000, currency: "USD", expiresAt: new Date(Date.now() + 3600_000).toISOString(), kind: "name", registration,
  address: "bc1qappordertestaddress0000000000000000", cryptoAmount: "0.00100000", cryptoCurrency: "btc", ...change,
})

async function service(page: Page, paid: { now: boolean }) {
  const sent: Record<string, unknown>[] = []
  await page.route("**/api/config", (route) => route.fulfill({ json: { stripePublishableKey: null, names: SITE } }))
  await page.route("**/api/session", (route) => route.fulfill({ json: { session: base64url(new Uint8Array(32).fill(9)) } }))
  await page.route(NAMES, (route) => {
    const command = commandOf(route)
    sent.push(command)
    if (command.type === "order") return route.fulfill({ json: invoice("open") })
    if (command.type === "readInvoice") return route.fulfill({ json: paid.now ? invoice("paid", { paidInFull: true, cryptoAmountPaid: "0.00100000" }) : invoice("open") })
    return route.fulfill({ status: 400, json: { error: "bad_request" } })
  })
  return sent
}

test("pays the app's own order: the link leaves the address, the order is sent signed as the app made it, and Open in SimpleX returns to the app", async ({ page }) => {
  const paid = { now: false }
  const sent = await service(page, paid)
  await page.goto(appLink("true"))
  await expect(page.getByRole("heading", { name: "Pay for your SimpleX name" })).toBeVisible()
  expect(new URL(page.url()).hash).toBe("#/pay")
  await expect(page.getByText("One SimpleX name, for 2 years.")).toBeVisible()
  await page.getByRole("radio", { name: "Bitcoin" }).click()
  await page.getByRole("button", { name: "Pay $100 with Bitcoin" }).click()
  await expect(page.getByRole("heading", { name: "Pay with Bitcoin" })).toBeVisible()
  const ordered = sent.find((c) => c.type === "order")!
  expect(ordered).toMatchObject({ order: ORDER, method: "btc", price: 10000, reveal: LINK.crypto })
  paid.now = true
  await expect(page.getByRole("heading", { name: "Payment received" })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole("link", { name: "Open in SimpleX" })).toHaveAttribute("href", "simplexchat:/name/order")
})

test("a desktop app's link ends with the words to go back, and a reloaded page has no order", async ({ page }) => {
  await service(page, { now: true })
  await page.goto(appLink("desktop"))
  await page.getByRole("radio", { name: "Bitcoin" }).click()
  await page.getByRole("button", { name: "Pay $100 with Bitcoin" }).click()
  await expect(page.getByRole("heading", { name: "Payment received" })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText("Go back to SimpleX on your computer: it registers your name.")).toBeVisible()
  await expect(page.getByRole("link", { name: "Open in SimpleX" })).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole("heading", { name: "No order to pay" })).toBeVisible()
})
