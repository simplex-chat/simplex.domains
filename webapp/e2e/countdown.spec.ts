import { expect } from "@playwright/test"
import { test } from "./helpers.ts"

const PANELS = [
  ["invest", "Invest to claim your name before launch"],
  ["trademarks", "Own a trademark?"],
  ["updates", "Get launch updates"],
] as const

test("the home's addresses open its panels over the search, which close back to the home", async ({ page }) => {
  for (const [panel, title] of PANELS) {
    await page.goto(`/#${panel}`)
    const dialog = page.getByRole("dialog", { name: title })
    await expect(dialog).toBeVisible()
    await dialog.getByRole("button", { name: "Close" }).click()
    await expect(dialog).toHaveCount(0)
    await expect.poll(() => new URL(page.url()).hash, { message: panel }).toBe("")
    await expect(page.getByLabel("Name", { exact: true })).toBeVisible()
  }
  await page.goto("/#testing")
  await expect(page.getByLabel("Name", { exact: true })).toBeVisible()
  await expect(page.getByRole("dialog")).toHaveCount(0)
})

test("a source in the address goes on to the Wefunder links and the updates form, past a panel's opening", async ({ page }) => {
  const invest = page.locator("body > .invest").getByRole("link", { name: "Learn more on Wefunder" })
  await page.goto("/?utm_source=app_ios#invest")
  await expect(page.getByRole("dialog").getByRole("link", { name: "Learn more on Wefunder" })).toHaveAttribute("href", "https://wefunder.com/simplex.chat?utm_source=app_ios")
  await expect(invest).toHaveAttribute("href", "https://wefunder.com/simplex.chat?utm_source=app_ios")
  await page.goto("/?utm_source=app_android#updates")
  await expect(page.getByRole("dialog").locator('input[name="SOURCE"]')).toHaveValue("app_android")
  await page.goto("/?utm_source=bad%20source")
  await expect(page.getByLabel("Name", { exact: true })).toBeVisible()
  await expect(invest).toHaveAttribute("href", "https://wefunder.com/simplex.chat?utm_source=domains")
})

test("the logo leads home, to the search", async ({ page }) => {
  await page.goto("/code")
  await page.locator("body > header a.brand").click()
  await expect(page.getByLabel("Name", { exact: true })).toBeVisible()
  await expect.poll(() => [new URL(page.url()).pathname, new URL(page.url()).hash]).toEqual(["/", ""])
})
