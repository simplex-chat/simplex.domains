import { expect, type Page, type Route } from "@playwright/test"
import { mkdirSync, readFileSync } from "node:fs"
import {
  channelLink, checkoutOwnerCode, codeField, contactLink, contractsOwnerPrices, control, FLAT_BACKGROUND, fixedState, fontsLoaded, LINKS_HEADING, linksToReview, okPreview, onStep, oraclePrices,
  payButton, previewsShown, REGISTRATION_MS, SCREENSHOTS, search, seedPageRandom, test, waitRegistered,
} from "./helpers.ts"

const NOW = Date.UTC(2026, 11, 14, 10) / 1000
const IPHONE_PAGE = { width: 402, height: 812 }
const GUIDE_SCREENS = `${SCREENSHOTS}/guide`
const STORE = "mystore"
const CHANNEL = "mychannel"
const STORE_LINK = contactLink("MyStore")
const CHANNEL_LINK = channelLink("MyChannel")
const PREVIEWS = { contact: okPreview("contact", "My Store"), channel: okPreview("channel", "My Channel", { publicMemberCount: 1204 }) }
const PRODUCTION_PRICES = { base: 5000n, exceptions: [] }
const CODE_VERDICT = "Use this code to register a free name with 8 or more letters, for 2 years."
const FLAT_STYLE = readFileSync(FLAT_BACKGROUND, "utf8")

const kindOf = (link: string) => link.includes("/c#") ? "channel" : "contact"

async function namedChats(route: Route): Promise<void> {
  const res = await route.fetch()
  const json = await res.json()
  const entities = json.found?.entities?.map((e: { preview: { kind: "contact" | "channel" } }) => ({ ...e, preview: PREVIEWS[e.preview.kind] }))
  await route.fulfill({ response: res, json: entities ? { ...json, found: { ...json.found, entities } } : json })
}

async function capture(page: Page, name: string): Promise<void> {
  await fontsLoaded(page)
  await page.mouse.move(0, 0)
  await page.screenshot({ path: `${GUIDE_SCREENS}/${name}.png`, animations: "disabled", style: FLAT_STYLE })
}

async function press(page: Page, name: string): Promise<void> {
  const button = onStep(page).getByRole("button", { name, exact: true })
  await expect(button).toBeVisible()
  await button.click()
}

async function menuLink(page: Page, name: string): Promise<void> {
  const menu = page.getByRole("button", { name: "Menu" })
  await expect(menu).toBeVisible()
  await menu.click()
  const link = page.locator("#menu").getByRole("link", { name })
  await expect(link).toBeVisible()
  await link.click()
  await expect(onStep(page).getByRole("heading", { name })).toBeVisible()
}

test("the user guide's screens, with the guide's buttons, at the size of an iPhone 17 Pro's page", async ({ page, request, browser }) => {
  test.setTimeout(600_000)
  mkdirSync(GUIDE_SCREENS, { recursive: true })
  const prices = await oraclePrices()
  await page.setViewportSize(IPHONE_PAGE)
  await fixedState(page, request, "guide", NOW)
  await contractsOwnerPrices(PRODUCTION_PRICES)
  await page.route("**/api/link/preview", (route) => route.fulfill({ json: PREVIEWS[kindOf(route.request().postDataJSON().link)] }))
  await page.route((url) => /^\/api\/name\/0x[0-9a-f]{64}$/.test(url.pathname), namedChats)
  try {
    await search(page, STORE)
    await expect(onStep(page).locator(".answer .row .name")).toHaveText(`${STORE}.simplex`)
    await expect(onStep(page).locator(".answer .row")).toContainText("$100")
    await capture(page, "search")

    await press(page, "Register")
    await expect(onStep(page).getByRole("heading", { name: LINKS_HEADING })).toBeVisible()
    await expect(onStep(page).getByRole("button", { name: "Skip for now" })).toBeVisible()
    await onStep(page).getByRole("textbox", { name: "Link", exact: true }).fill(STORE_LINK)
    await previewsShown(page)
    await expect(onStep(page).getByRole("button", { name: "Add a channel link" })).toBeVisible()
    await capture(page, "links")

    await press(page, "Continue")
    await linksToReview(page)
    for (const method of ["Card", "Bitcoin", "Monero"]) await expect(page.getByRole("radio", { name: method })).toBeVisible()
    await page.getByRole("radio", { name: "Bitcoin" }).click()
    await expect(onStep(page).getByRole("link", { name: "Pay with ETH" })).toBeVisible()
    await expect(payButton(page)).toBeEnabled()
    const storeKey = await checkoutOwnerCode(page)
    await capture(page, "check-order")

    await payButton(page).click()
    await page.waitForURL(/\?order=/)
    const invoiceId = new URL(page.url()).searchParams.get("order")!
    await expect(onStep(page).getByRole("button", { name: /^Copy / }).first()).toBeVisible()
    await expect(onStep(page).getByRole("link", { name: "Open in wallet" }).first()).toBeVisible()
    await expect(onStep(page).getByRole("button", { name: "Cancel this invoice" })).toBeVisible()
    await control(request, `confirming/${invoiceId}`)
    await expect(onStep(page).getByRole("heading", { name: "Confirming your payment" })).toBeVisible({ timeout: REGISTRATION_MS })
    await press(page, "Show name key")
    await expect(page.getByTestId("owner-code")).toBeVisible()
    await capture(page, "name-key")

    await menuLink(page, "Your names")
    const open = page.locator(".list-row", { hasText: `${STORE}.simplex` }).first().getByRole("button", { name: "Open", exact: true })
    await expect(open).toBeVisible()
    await open.click()
    await expect(onStep(page).getByRole("heading", { name: "Confirming your payment" })).toBeVisible()
    await control(request, `settle/${invoiceId}`)
    await expect(onStep(page).getByRole("heading", { name: `Registering ${STORE}.simplex` })).toBeVisible({ timeout: REGISTRATION_MS })
    await waitRegistered(page, STORE)
    await expect(onStep(page).getByRole("button", { name: "Edit links" })).toBeVisible()
    await capture(page, "registered")

    const { code } = await control(request, "code", { minLength: 8, years: 2 }) as { code: string }
    await menuLink(page, "Check your code")
    await codeField(page).fill(code)
    await expect(onStep(page).locator(".verdict.ok")).toContainText(CODE_VERDICT)
    await capture(page, "code")

    await press(page, "Find a name")
    await page.getByLabel("Name", { exact: true }).fill(CHANNEL)
    await page.getByLabel("Name", { exact: true }).press("Enter")
    await expect(onStep(page).locator(".answer .row .name")).toHaveText(`${CHANNEL}.simplex`)
    await expect(onStep(page).locator(".answer .row")).toContainText("Free")
    await capture(page, "code-free")

    await press(page, "Register")
    await onStep(page).getByRole("textbox", { name: "Link", exact: true }).fill(CHANNEL_LINK)
    await previewsShown(page)
    await expect(onStep(page).getByRole("button", { name: "Add a contact address" })).toBeVisible()
    await press(page, "Continue")
    await linksToReview(page)
    await press(page, "Register with your code")
    await waitRegistered(page, CHANNEL)
    await press(page, "Edit links")
    await expect(onStep(page).getByRole("heading", { name: "Edit links" })).toBeVisible()
    await previewsShown(page)
    await expect(onStep(page).getByRole("button", { name: "Save links" })).toBeVisible()
    await capture(page, "edit-links")

    await menuLink(page, "Your names")
    for (const label of [STORE, CHANNEL]) {
      const row = page.locator(".list-row", { hasText: `${label}.simplex` }).first()
      await expect(row.getByRole("button", { name: "Name key" })).toBeVisible()
      await expect(row.getByRole("button", { name: "Edit links" })).toBeVisible()
      await expect(row.locator(".chat").first()).toBeVisible()
    }
    await capture(page, "your-names")

    const other = await browser.newContext({ viewport: IPHONE_PAGE })
    await other.clock.install({ time: NOW * 1000 })
    await other.addInitScript(seedPageRandom, "guide elsewhere")
    const elsewhere = await other.newPage()
    await elsewhere.goto("/")
    await menuLink(elsewhere, "Check your code")
    await codeField(elsewhere).fill(storeKey)
    await expect(onStep(elsewhere).getByRole("button", { name: "Add to Your names" })).toBeEnabled()
    await capture(elsewhere, "add-name-key")
    await other.close()
  } finally {
    await contractsOwnerPrices(prices)
    await control(request, "seed", { seed: null })
  }
})
