import { expect } from "@playwright/test"
import { test } from "./helpers.ts"

test("the retired panels' addresses open the search, with no popup", async ({ page }) => {
  for (const panel of ["invest", "trademarks", "updates", "testing"]) {
    await page.goto(`/#${panel}`)
    await expect(page.getByLabel("Name", { exact: true }), panel).toBeVisible()
    await expect(page.getByRole("dialog"), panel).toHaveCount(0)
  }
})

test("a source in the address goes on to the Wefunder links", async ({ page }) => {
  const invest = page.locator("body > .invest").getByRole("link", { name: "Learn more on Wefunder" })
  await page.goto("/?utm_source=app_ios")
  await expect(page.getByLabel("Name", { exact: true })).toBeVisible()
  await expect(invest).toHaveAttribute("href", "https://wefunder.com/simplex.chat?utm_source=app_ios")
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
