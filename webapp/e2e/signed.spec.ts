import { expect } from "@playwright/test"
import { commandIn, control, MOCK, onStep, startOrder, test, uniqueLabel, waitRegistered } from "./helpers.ts"

const NO_CODE = "Please enter the name code you saved for this order."
const OLD_ORDER_ROUTE = /^\/api\/(invoice|name\/register|registration)(\/|$)/
const ORDER_READ = /^\/api\/(names$|invoice\/|registration\/)/

test("every request for an order is sent in the new form with its session and signature, polls, cancels and the reads to the name registered", async ({ page, request }) => {
  const old: string[] = []
  const signed: string[] = []
  page.on("request", (r) => {
    const path = new URL(r.url()).pathname
    if (OLD_ORDER_ROUTE.test(path)) old.push(`${r.method()} ${path}`)
    const command = commandIn(r)
    if (command && r.headers()["simplex-session"] && r.headers()["simplex-signature"]) signed.push(command.type)
  })
  const label = uniqueLabel("signed")
  const { invoiceId } = await startOrder(page, label, { method: "btc" })
  await control(request, `settle/${invoiceId}`)
  await waitRegistered(page, label)
  await startOrder(page, uniqueLabel("signedc"), { method: "btc" })
  await onStep(page).getByRole("button", { name: "Cancel this invoice" }).click()
  await expect(page.getByText("This invoice is closed. No payment was received.")).toBeVisible()
  expect(old, "no request on the old routes").toEqual([])
  expect(signed.filter((type) => type === "readInvoice").length, "the order's reads, signed").toBeGreaterThan(1)
  expect(signed, "the cancel, signed").toContain("cancel")
})

test("an order's link in a browser without its name code sends no request for the order and asks for the code", async ({ page, browser, request }) => {
  const { invoiceId } = await startOrder(page, uniqueLabel("nocode"), { method: "btc" })
  const elsewhere = await (await browser.newContext()).newPage()
  const asked: string[] = []
  elsewhere.on("request", (r) => { if (ORDER_READ.test(new URL(r.url()).pathname)) asked.push(r.url()) })
  await elsewhere.goto(`/?order=${invoiceId}`)
  await expect(onStep(elsewhere).getByText(NO_CODE)).toBeVisible()
  await expect(onStep(elsewhere).getByRole("button", { name: "Enter your name code" })).toBeVisible()
  expect(asked).toEqual([])
  expect((await (await request.get(`${MOCK}/control/invoice/${invoiceId}`)).json() as { status: string }).status).toBe("open")
})
