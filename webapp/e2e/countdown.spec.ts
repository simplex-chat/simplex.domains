import { expect } from "@playwright/test"
import { onStep, test } from "./helpers.ts"

const TWO_DAYS_BEFORE = Date.UTC(2026, 11, 10, 17, 59, 58)
const LAUNCH = "body > main > .launch"
const PANELS = [
  ["invest", "Invest to claim your name before the sale"],
  ["trademarks", "Own a trademark?"],
  ["updates", "Get launch updates"],
] as const

test("the home counts down to the sale, with the store's header and its own links in place of the invest note and the footer", async ({ page }) => {
  await page.clock.install({ time: TWO_DAYS_BEFORE })
  await page.goto("/")
  const home = page.locator(LAUNCH)
  await expect(home.getByRole("heading", { name: "Your SimpleX domain" })).toBeVisible()
  await expect(home.locator(".cd-big")).toHaveText(["2", "00", "00", "02"])
  await page.clock.runFor(3000)
  await expect(home.locator(".cd-big")).toHaveText(["1", "23", "59", "59"])
  await expect(home.locator(".cd-lbl").first()).toHaveText("day")
  await expect(home.getByRole("link", { name: "Register with code" })).toHaveAttribute("href", "/#/code")
  for (const name of ["Monero", "Bitcoin", "In-app"]) await expect(home.getByRole("button", { name })).toBeDisabled()
  await expect(page.locator("body > .invest")).toBeHidden()
  await expect(page.locator("body > .footer")).toBeHidden()
  await expect(page.locator("body > header").getByRole("link", { name: "Check your code" })).toBeVisible()
})

test("the home's addresses open its panels, which close back to the home", async ({ page }) => {
  for (const [panel, title] of PANELS) {
    await page.goto(`/#${panel}`)
    const dialog = page.getByRole("dialog", { name: title })
    await expect(dialog).toBeVisible()
    await dialog.getByRole("button", { name: "Close" }).click()
    await expect(dialog).toHaveCount(0)
    expect(new URL(page.url()).hash, panel).toBe("")
    await expect(page.locator(LAUNCH)).toBeVisible()
  }
  await onStep(page).getByRole("link", { name: "Invest to claim your name" }).click()
  await expect(page.getByRole("dialog", { name: PANELS[0][1] })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  expect(new URL(page.url()).hash).toBe("")
  await page.goto("/#testing")
  await expect(page.locator(LAUNCH)).toBeVisible()
  await expect(page.getByRole("dialog")).toHaveCount(0)
})

test("a source in the address goes on to the Wefunder links and the updates form, past a panel's opening", async ({ page }) => {
  await page.goto("/?utm_source=app_ios")
  await expect(onStep(page).getByRole("link", { name: "Invest on Wefunder" })).toHaveAttribute("href", "https://wefunder.com/simplex.chat?utm_source=app_ios")
  await onStep(page).getByRole("link", { name: "Invest to claim your name" }).click()
  await expect(page.getByRole("dialog").getByRole("link", { name: "Learn more on Wefunder" })).toHaveAttribute("href", "https://wefunder.com/simplex.chat?utm_source=app_ios")
  await page.goto("/?utm_source=app_android#updates")
  await expect(page.getByRole("dialog").locator('input[name="SOURCE"]')).toHaveValue("app_android")
  await page.goto("/?utm_source=bad%20source")
  await expect(onStep(page).getByRole("link", { name: "Invest on Wefunder" })).toHaveAttribute("href", "https://wefunder.com/simplex.chat?utm_source=domains")
})

test("Register with code opens Check your code, the store's search is at #/register, and the logo leads home", async ({ page }) => {
  await page.goto("/")
  await onStep(page).getByRole("link", { name: "Register with code" }).click()
  await expect(onStep(page).getByRole("heading", { name: "Check your code" })).toBeVisible()
  await page.goto("/#/register")
  await expect(page.getByLabel("Name", { exact: true })).toBeVisible()
  await page.locator("body > header a.brand").click()
  await expect(page.locator(LAUNCH)).toBeVisible()
  expect(new URL(page.url()).hash).toBe("")
})
