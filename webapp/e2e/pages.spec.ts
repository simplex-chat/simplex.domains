import { expect, type Request } from "@playwright/test"
import { fromBase64url } from "../src/crypto/code.ts"
import { commandIn, onStep, startOrder, test, uniqueLabel } from "./helpers.ts"

const FRAMER = "http://127.0.0.2:5998"
const API_ORIGIN = process.env.API_ORIGIN
const SKEW_MS = 20 * 60_000
const BINDING_S = 3600
// a binding with an empty scope: the owner, the key, the scope's count, then its expiry
const EXPIRY_AT = 20 + 1 + 44 + 1

const expiryOf = (r: Request) => {
  const bytes = fromBase64url((JSON.parse(r.postData()!) as { binding: string }).binding)
  return Number(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getBigInt64(EXPIRY_AT))
}

test("the page in another page's frame draws one line, with a link that opens it in its own tab", async ({ page, baseURL, browserName }) => {
  if (browserName === "chromium") await page.context().grantPermissions(["local-network-access"])
  const url = new URL("/#/names", baseURL).href
  await page.route(`${FRAMER}/**`, (route) => route.fulfill({ contentType: "text/html", body: `<!doctype html><iframe src="${url}" width="600" height="400"></iframe>` }))
  await page.goto(`${FRAMER}/`)
  const inOtherPage = page.frameLocator("iframe")
  await expect(inOtherPage.locator("p.own-tab")).toHaveText("This page can be used only in its own tab. Please open it in a new tab.")
  await expect(inOtherPage.getByRole("link", { name: "open it in a new tab" })).toHaveAttribute("href", url)
  await expect(inOtherPage.locator("main, header, input")).toHaveCount(0)
})

test("a build for an API on its own origin orders a name across origins, and reads the service's clock from its Date", async ({ page }) => {
  test.skip(!API_ORIGIN, "needs a build for the dev chain with VITE_API_ORIGIN, served at BASE_URL")
  const asked = new Set<string>()
  page.on("request", (r) => { if (new URL(r.url()).pathname.startsWith("/api/")) asked.add(new URL(r.url()).origin) })
  const { invoiceId } = await startOrder(page, uniqueLabel("cors"), { method: "btc" })
  await expect(onStep(page).getByRole("heading", { name: "Pay with Bitcoin" })).toBeVisible()
  expect([...asked], "every API request to the API's origin").toEqual([API_ORIGIN])
  await page.addInitScript((skew) => {
    const now = Date.now
    Date.now = () => now() + skew
  }, SKEW_MS)
  const expiries: number[] = []
  page.on("request", (r) => { const c = commandIn(r); if (c?.type === "readInvoice" && c.invoiceId === invoiceId) expiries.push(expiryOf(r)) })
  await page.reload()
  await expect(onStep(page).getByRole("heading", { name: "Pay with Bitcoin" })).toBeVisible()
  expect(Math.abs(expiries[0] - (Date.now() / 1000 + BINDING_S)), "bound for an hour by the clock the session's Date gave, not the device's").toBeLessThan(SKEW_MS / 2000)
})
