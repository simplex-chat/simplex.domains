import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { build, type Rollup } from "vite"
import { describe, expect, it } from "vitest"
import { MAINNET } from "../src/site.ts"

const ROOT = fileURLToPath(new URL("..", import.meta.url))
const CARD_CONFIG = fileURLToPath(new URL("../card/vite.config.ts", import.meta.url))
const API_ORIGIN = "https://api.simplex.domains"
const STAND_IN_LABEL = "Test card form: no Stripe key is set, so Pay simulates a payment."
const STRIPE_NOTE = "The card form is provided by Stripe. Your card will be charged only when you press Pay."
const BUILD_MS = 120_000

// the JavaScript a build of the names page, or of the card page, ships, in the mode given
async function shipped(mode: "development" | "production", configFile?: string): Promise<string> {
  const env = process.env.NODE_ENV
  // Vite takes NODE_ENV over the mode, and vitest's "test" would build development code
  process.env.NODE_ENV = mode
  try {
    const outputs = await build({ ...configFile ? { configFile } : { root: ROOT }, mode, logLevel: "silent", build: { write: false } }) as Rollup.RollupOutput | Rollup.RollupOutput[]
    return [outputs].flat().flatMap((o) => o.output).map((file) => file.type === "chunk" ? file.code : "").join("\n")
  } finally {
    process.env.NODE_ENV = env
  }
}

const BUILD_VARIABLES = ["VITE_API_ORIGIN", "VITE_MOVED_TO"] as const

async function builtFiles(variables: Partial<Record<typeof BUILD_VARIABLES[number], string>> = {}): Promise<Map<string, string>> {
  const env = process.env.NODE_ENV
  const before = BUILD_VARIABLES.map((name) => [name, process.env[name]] as const)
  process.env.NODE_ENV = "production"
  for (const name of BUILD_VARIABLES) {
    const value = variables[name]
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
  try {
    const outputs = await build({ root: ROOT, mode: "production", logLevel: "silent", build: { write: false } }) as Rollup.RollupOutput | Rollup.RollupOutput[]
    return new Map([outputs].flat().flatMap((o) => o.output).map((file) => [file.fileName, file.type === "asset" ? String(file.source) : file.code]))
  } finally {
    process.env.NODE_ENV = env
    for (const [name, value] of before) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
}

const pageOf = async (apiOrigin: string | null) => (await builtFiles(apiOrigin === null ? {} : { VITE_API_ORIGIN: apiOrigin })).get("index.html") ?? ""
const scriptsOf = (files: Map<string, string>) => [...files].filter(([name]) => name.endsWith(".js")).map(([, code]) => code).join("\n")

const inlineHashes = (html: string) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash("sha256").update(m[1]).digest("base64")}'`)
const policyIn = (html: string) => /<head>\s*<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(html)?.[1] ?? null

describe("the page's own policy", () => {
  it("is the first element of a production build's head, with the hashes of its inline scripts and the API's origin", async () => {
    const html = await pageOf(API_ORIGIN)
    const policy = policyIn(html)
    expect(policy, "a meta element first in the head").not.toBeNull()
    expect(policy).toContain(`connect-src 'self' ${API_ORIGIN} https://api.simplex.chat;`)
    const hashes = inlineHashes(html)
    expect(hashes.length, "the inline scripts").toBeGreaterThan(0)
    for (const hash of hashes) expect(policy).toContain(hash)
    expect(html).toContain(`<link rel="preload" href="${API_ORIGIN}/api/config"`)
  }, BUILD_MS)

  it("refuses an API origin that is not an origin, which would make every request's path wrong", async () => {
    await expect(builtFiles({ VITE_API_ORIGIN: `${API_ORIGIN}/` })).rejects.toThrow("VITE_API_ORIGIN must be an origin")
  }, BUILD_MS)

  it("asks the page's own origin in a build that names no API origin", async () => {
    const html = await pageOf(null)
    expect(policyIn(html)).toContain("connect-src 'self' https://api.simplex.chat;")
    expect(html).toContain('<link rel="preload" href="/api/config"')
  }, BUILD_MS)

  it("frames the card page's origin alone, and admits no Stripe host", async () => {
    const policy = policyIn(await pageOf(null))!
    expect(policy).toContain(`frame-src ${MAINNET.cardOrigin};`)
    expect(policy).not.toContain("stripe")
  }, BUILD_MS)

  it("is the shell of each page with a path of its own, and of a path GitHub Pages does not have, a copy of index.html", async () => {
    const outputs = await builtFiles()
    for (const page of ["register", "code", "names", "cancel", "404"]) expect(outputs.get(`${page}.html`), page).toBe(outputs.get("index.html"))
  }, BUILD_MS)

  it("names the page's new address for the moved line only in a build given VITE_MOVED_TO", async () => {
    const moved = "https://moved.example"
    expect(scriptsOf(await builtFiles({ VITE_MOVED_TO: moved }))).toContain(moved)
    expect(scriptsOf(await builtFiles())).not.toContain(moved)
  }, BUILD_MS)

  it("allows the inline scripts that the README's policy names", async () => {
    const hosting = readFileSync(new URL("../README.md", import.meta.url), "utf8").split("\n").find((l) => l.includes("'sha256-"))!
    expect(inlineHashes(await pageOf(null)).sort()).toEqual([...hosting.matchAll(/'sha256-[^']+'/g)].map((m) => m[0]).sort())
  }, BUILD_MS)
})

describe("the card form", () => {
  it("is the card page's, which loads Stripe.js with the held key; the names page frames it and never loads Stripe.js", async () => {
    const names = await shipped("production")
    expect(names, "the names page's card step").toContain(STRIPE_NOTE)
    expect(names).toContain(MAINNET.cardOrigin)
    expect(names).not.toContain("js.stripe.com")
    const card = await shipped("production", CARD_CONFIG)
    expect(card).toContain("https://js.stripe.com/")
    expect(MAINNET.stripeKeys).not.toHaveLength(0)
    for (const key of MAINNET.stripeKeys) expect(card).toContain(key)
  }, BUILD_MS)

  it("has a stand-in labelled as a test, and takes a test key, only in the card page's development build, which its dev server serves", async () => {
    expect(await shipped("development", CARD_CONFIG)).toContain(STAND_IN_LABEL)
    for (const config of [undefined, CARD_CONFIG]) {
      const code = await shipped("production", config)
      expect(code).not.toContain(STAND_IN_LABEL)
      expect(code).not.toContain("Pay simulates a payment")
      expect(code).not.toContain("stripeTestKey")
    }
  }, BUILD_MS)
})
