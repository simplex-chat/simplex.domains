import { expect } from "@playwright/test"
import { onStep, startOrder, test, uniqueLabel } from "./helpers.ts"

const FRAMER = "http://127.0.0.2:5998"
const API_ORIGIN = process.env.API_ORIGIN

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

test("a build for an API on its own origin orders a name across origins, with nothing refused by the page's policy", async ({ page }) => {
  test.skip(!API_ORIGIN, "needs a build with VITE_API_ORIGIN, served at BASE_URL")
  const asked = new Set<string>()
  const refused: string[] = []
  page.on("request", (r) => { if (new URL(r.url()).pathname.startsWith("/api/")) asked.add(new URL(r.url()).origin) })
  page.on("console", (m) => { if (m.type() === "error" && /Content.Security.Policy|CORS|Cross-Origin/i.test(m.text())) refused.push(m.text()) })
  await page.goto("/")
  await expect(page.getByLabel("Name", { exact: true })).toBeVisible()
  await startOrder(page, uniqueLabel("cors"), { method: "btc" })
  await expect(onStep(page).getByRole("heading", { name: "Pay with Bitcoin" })).toBeVisible()
  expect([...asked], "every API request to the API's origin").toEqual([API_ORIGIN])
  expect(refused).toEqual([])
  const exposed = await page.evaluate(async (api) => (await fetch(`${api}/api/config`)).headers.get("date"), API_ORIGIN!)
  expect(exposed, "the service's clock, which the page reads from Date").not.toBeNull()
})
