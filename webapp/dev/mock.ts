// The mock names service's HTTP server: the API under /api, and controls for tests under /control.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import { isIP } from "node:net"
import { takeCodeToken } from "./mock/limits.ts"
import type { Address } from "viem"
import {
  cancelInvoice, cancelWaiting, checkCode, checkNamesRequest, codeOrderAs, controlClock, controlCommunity, controlCommunityTerms, controlCredit, controlEdits, controlGeneralTerms, controlInvoice, controlLate, controlMode, controlRate, controlSale, controlRefund, controlRegistration, controlSearch, controlSeed, controlTake, controlUnregister, controlWaitingClosed, createInvoice, currentTerms, dump, editRecords, find, findAs, findLimited,
  HttpError, invoiceOrderAs, issueCode, modeNow, newSession, oneOrderAtATime, setCodeState, previewLink, readInvoice, readRegistration, registerWithCode, retry, reveal, search, selectName, selectNameAs, signFor, siteConfig,
} from "./mock/service.ts"

const PORT = Number(process.env.MOCK_PORT ?? "8099")
// all interfaces only where the network around is private, as compose's
const HOST = process.env.MOCK_HOST ?? "127.0.0.1"
const MAX_BODY = 16384
const KEEP_ALIVE_MS = 75_000

// a seenVersion that is not a whole number is no version, so the poll answers at once
const versionOf = (q: URLSearchParams) => /^\d+$/.test(q.get("seenVersion") ?? "") ? Number(q.get("seenVersion")) : null

// A client is the last address in X-Forwarded-For, as the service with trust_forwarded_for takes it, else the peer.
function clientOf(req: IncomingMessage): string {
  const forwarded = req.headers["x-forwarded-for"]?.toString().split(",").map((a) => a.trim()).at(-1)
  return forwarded && isIP(forwarded) ? forwarded : req.socket.remoteAddress ?? ""
}

function codeLimited(client: string): void {
  const wait = takeCodeToken(client)
  if (wait !== null) throw new HttpError(429, "rate_limited", {}, wait)
}

type Handler = (match: RegExpMatchArray, body: Record<string, unknown>, query: URLSearchParams) => Promise<unknown> | unknown
// a route's limit is taken once its method and path match, before its body is read
type Limit = (client: string) => void

const textOf = (v: unknown) => typeof v === "string" ? v : null
const countOf = (v: unknown) => Number.isInteger(v) ? v as number : null
const recordOf = (v: unknown) => typeof v === "object" && v !== null ? v as Record<string, unknown> : {}

type Command = (owner: Address, c: Record<string, unknown>) => Promise<unknown> | unknown
type Fields = (c: Record<string, unknown>) => boolean

const has = (...fields: string[]): Fields => (c) => fields.every((field) => c[field] !== undefined)
const INVOICE_STATUSES = ["open", "paid", "expired"]

const commands: Record<string, [Command, string, Fields, Limit?]> = {
  order: [(o, c) => oneOrderAtATime(() => invoiceOrderAs(o, c)), "order", has("order", "method", "price", "reveal", "declaration")],
  codeOrder: [(o, c) => oneOrderAtATime(() => codeOrderAs(o, c)), "codeOrder", has("order", "code", "reveal", "declaration"), codeLimited],
  find: [(o) => findAs(o), "find", has(), findLimited],
  readInvoice: [(o, c) => readInvoice(String(c.invoiceId), textOf(c.wait), countOf(c.seenVersion), textOf(c.seenPaid), c.seenFull === true, o), "read",
    (c) => has("invoiceId")(c) && (c.wait === undefined || INVOICE_STATUSES.includes(String(c.wait)))],
  readRegistration: [(o, c) => readRegistration(String(c.registrationId), countOf(c.seenVersion), o), "read", has("registrationId")],
  selectName: [(o, c) => oneOrderAtATime(() => selectNameAs(o, c)), "selectName", has("registrationId", "order", "reveal", "declaration")],
  reveal: [(o, c) => reveal(String(c.registrationId), recordOf(c.reveal), o), "reveal", has("registrationId", "reveal")],
  retry: [(o, c) => retry(String(c.registrationId), o), "retry", has("registrationId")],
  cancel: [(o, c) => cancelInvoice(String(c.invoiceId), o), "cancel", has("invoiceId")],
  cancelWaiting: [(o, c) => oneOrderAtATime(() => cancelWaiting(String(c.registrationId), o)), "cancel", has("registrationId")],
}

const headerOf = (req: IncomingMessage, name: string) => textOf(req.headers[name]) ?? undefined

async function namesRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const scopeOf = (command: Record<string, unknown>) => {
      const known = commands[String(command.type)]
      if (!known?.[2](command)) return null
      known[3]?.(clientOf(req))
      return known[1]
    }
    const { owner, command } = await checkNamesRequest(headerOf(req, "simplex-session"), headerOf(req, "simplex-signature"), () => readText(req), scopeOf)
    reply(res, 200, await commands[String(command.type)][0](owner, command))
  } catch (e) {
    if (e instanceof HttpError) return refused(res, e)
    console.error(e)
    reply(res, 500, { type: "internal" })
  }
}

const routes: [string, RegExp, Handler, Limit?][] = [
  ["POST", /^\/api\/session$/, () => newSession()],
  ["GET", /^\/api\/name\/([^/]+)$/, (m, _, q) => search(m[1], q.get("length"))],
  ["GET", /^\/api\/name\/([^/]+)\/sign$/, (m, _, q) => signFor(m[1], q.get("owner"))],
  ["POST", /^\/api\/link\/preview$/, (_, b) => previewLink(b)],
  ["GET", /^\/api\/terms\/([^/]+)$/, (m) => currentTerms(m[1])],
  ["POST", /^\/api\/code\/check$/, (_, b) => checkCode(b), codeLimited],
  ["POST", /^\/api\/invoice$/, (_, b) => oneOrderAtATime(() => createInvoice(b))],
  ["GET", /^\/api\/invoice\/([^/]+)$/, (m, _, q) => readInvoice(m[1], q.get("wait"), versionOf(q), q.get("seenPaid"), q.get("seenFull") === "1")],
  ["POST", /^\/api\/invoice\/([^/]+)\/cancel$/, (m) => cancelInvoice(m[1])],
  ["POST", /^\/api\/name\/register$/, (_, b) => oneOrderAtATime(() => registerWithCode(b)), codeLimited],
  ["POST", /^\/api\/name\/records$/, (_, b) => editRecords(b)],
  ["POST", /^\/api\/registration\/find$/, (_, b) => find(b), findLimited],
  ["GET", /^\/api\/registration\/([^/]+)$/, (m, _, q) => readRegistration(m[1], versionOf(q))],
  ["POST", /^\/api\/registration\/([^/]+)\/reveal$/, (m, b) => reveal(m[1], b)],
  ["POST", /^\/api\/registration\/([^/]+)\/name$/, (m, b) => oneOrderAtATime(() => selectName(m[1], b))],
  ["POST", /^\/api\/registration\/([^/]+)\/retry$/, (m) => retry(m[1])],
  ["POST", /^\/control\/(settle|partial|confirming|screening|expire|overdue)\/([^/]+)$/, (m, b) => controlInvoice(m[1], m[2], b)],
  ["POST", /^\/control\/(fail|stale|unread|lapse)\/([^/]+)$/, (m) => controlRegistration(m[1], m[2])],
  ["POST", /^\/control\/unregister\/([^/]+)$/, (m) => controlUnregister(m[1])],
  ["POST", /^\/control\/late\/([^/]+)$/, (m, b) => controlLate(m[1], b.waiting ?? null)],
  ["POST", /^\/control\/credit\/([^/]+)$/, (m, b) => controlCredit(m[1], b.cents)],
  ["POST", /^\/control\/take$/, (_, b) => controlTake(b.label)],
  ["POST", /^\/control\/refund\/([^/]+)$/, (m, b) => controlRefund(m[1], b.cents)],
  ["POST", /^\/control\/rate$/, (_, b) => controlRate(b)],
  ["POST", /^\/control\/search$/, (_, b) => controlSearch(b)],
  ["POST", /^\/control\/general-terms$/, (_, b) => controlGeneralTerms(b)],
  ["POST", /^\/control\/mode$/, (_, b) => controlMode(b)],
  ["POST", /^\/control\/sale$/, (_, b) => controlSale(b)],
  ["POST", /^\/control\/waiting-closed$/, (_, b) => controlWaitingClosed(b)],
  ["GET", /^\/control\/mode$/, () => modeNow()],
  ["GET", /^\/api\/config$/, () => siteConfig()],
  ["POST", /^\/control\/community$/, (_, b) => controlCommunity(b)],
  ["POST", /^\/control\/community-terms$/, (_, b) => controlCommunityTerms(b)],
  ["POST", /^\/control\/edits$/, (_, b) => controlEdits(b)],
  ["POST", /^\/control\/clock$/, (_, b) => controlClock(b)],
  ["POST", /^\/control\/seed$/, (_, b) => controlSeed(b)],
  ["POST", /^\/control\/code\/state$/, (_, b) => setCodeState(b.code, b.state)],
  ["POST", /^\/control\/code$/, (_, b) => ({ code: issueCode(Number(b.minLength), Number(b.years ?? 2), (b.state ?? "unused") as never) })],
  ["GET", /^\/control\/state$/, () => dump()],
]

async function readText(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY) throw new HttpError(400, "bad_request")
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString("utf8")
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const text = await readText(req)
  if (text.length === 0) return {}
  try {
    const body = JSON.parse(text)
    return typeof body === "object" && body !== null ? body : {}
  } catch {
    throw new HttpError(400, "bad_request")
  }
}

function reply(res: ServerResponse, status: number, body: unknown, retryAfter: number | null = null): void {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", date: new Date().toUTCString(), ...(retryAfter ? { "retry-after": String(retryAfter) } : {}) })
  res.end(JSON.stringify(body, (_, v) => (typeof v === "bigint" ? v.toString() : v)))
}

function refused(res: ServerResponse, e: HttpError): void {
  reply(res, e.status, { ...e.body, ...e.retryAfter ? { retryAfter: e.retryAfter } : {} }, e.retryAfter)
}

const CORS = { "access-control-expose-headers": "Date, Retry-After", vary: "Origin" }
const PREFLIGHT = { "access-control-allow-methods": "GET, POST", "access-control-allow-headers": "content-type, simplex-session, simplex-signature, x-forwarded-for", "access-control-max-age": "86400" }

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://mock")
  const origin = req.headers.origin
  if (origin && url.pathname.startsWith("/api/")) {
    res.setHeader("access-control-allow-origin", origin)
    if (req.method === "OPTIONS") return void res.writeHead(204, PREFLIGHT).end()
    for (const [name, value] of Object.entries(CORS)) res.setHeader(name, value)
  }
  if (req.method === "POST" && url.pathname === "/api/names") return namesRequest(req, res)
  const route = routes.find(([method, path]) => method === req.method && path.test(url.pathname))
  if (!route) return reply(res, 404, { type: "not_found" })
  try {
    route[3]?.(clientOf(req))
  } catch (e) {
    if (e instanceof HttpError) return refused(res, e)
    throw e
  }
  try {
    const body = req.method === "POST" ? await readBody(req) : {}
    reply(res, 200, await route[2](url.pathname.match(route[1])!, body, url.searchParams))
  } catch (e) {
    if (e instanceof HttpError) return refused(res, e)
    console.error(e)
    reply(res, 500, { type: "internal" })
  }
})

// Node closes an idle kept-alive socket after 5 s, which a client may reuse at that moment and see reset; clients close theirs first.
server.keepAliveTimeout = KEEP_ALIVE_MS
server.listen(PORT, HOST, () => {
  console.log(`mock names service on http://${HOST}:${PORT}`)
  const seeded = { unused: issueCode(6, 5, "unused"), used: issueCode(6, 2, "used"), longer: issueCode(8, 2, "unused") }
  console.log(`prepaid codes: ${JSON.stringify(seeded)}`)
})
