import { expect } from "@playwright/test"
import { onStep, test } from "./helpers.ts"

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

test("/register, /code and /names open their screens from a cold load, and a search at /register keeps its name in the address", async ({ page }) => {
  await page.goto("/code")
  await expect(onStep(page).getByRole("heading", { name: "Check your code" })).toBeVisible()
  await page.goto("/names")
  await expect(onStep(page).getByRole("heading", { name: "Your names" })).toBeVisible()
  await page.goto("/register")
  await page.getByLabel("Name", { exact: true }).fill("coldload")
  await page.getByLabel("Name", { exact: true }).press("Enter")
  await expect(page.locator(".answer .row")).toBeVisible()
  await page.reload()
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("coldload")
  expect([new URL(page.url()).pathname, new URL(page.url()).hash]).toEqual(["/register", "#?name=coldload"])
})

const CANCEL_FORM = [
  "To: SimpleX Chat Ltd, 20-22 Wenlock Road, London N1 7GU, United Kingdom, chat@simplex.chat",
  "I want to cancel the name resolution service for: ________.simplex",
  "Ordered on: ________",
  "Your name: ________",
  "Your address: ________",
  "Date: ________",
]

test("/cancel opens the cancellation form, which Send by email puts in an email to SimpleX, and no page links to it", async ({ page }) => {
  for (const path of ["/", "/register"]) {
    await page.goto(path)
    await expect(onStep(page)).toBeVisible()
    await expect(page.locator('a[href*="cancel"]'), path).toHaveCount(0)
  }
  await page.goto("/cancel")
  await expect(onStep(page).getByRole("heading", { name: "Cancel name resolution" })).toBeVisible()
  await expect(onStep(page).locator(".screen-head .lead")).toHaveText("Fill in the form and send it by email.")
  await expect(onStep(page).locator(".screen-body p")).toHaveText(CANCEL_FORM)
  const mail = new URL((await onStep(page).getByRole("link", { name: "Send by email" }).getAttribute("href"))!)
  expect([mail.protocol, mail.pathname, mail.searchParams.get("subject"), mail.searchParams.get("body")]).toEqual(["mailto:", "chat@simplex.chat", "Cancellation", CANCEL_FORM.join("\r\n")])
})
