// The code field of Check your code, judged as it is typed: a prepaid code that registers a free name, or a name code that owns one.
import * as api from "../api.ts"
import { codeProgress, mayBeOwnerCode, parseNameCode } from "../crypto/code.ts"
import { el, icon, liveRegion, NO_AUTOFILL, refill, waitOut } from "../dom.ts"
import * as flow from "../flow.ts"
import * as session from "../session.ts"
import * as store from "../store.ts"
import { holdFrom } from "./hold.ts"
import { scanButton, scanQr } from "./scan.ts"
import { kept, whenDropped } from "./shell.ts"

export type CodeVerdict =
  | { kind: "prepaid"; code: session.AppliedCode; line: string }
  | { kind: "owner"; found: flow.CodeOrder; line: string }
  | { kind: "held"; line: string; link: string }
  | { kind: "refused"; title: string; line: string; link?: string; checkAgainIn?: number }

export const STATE_LINES: Record<Exclude<api.CodeState, "unused">, [string, string]> = {
  reserved: ["This code is in use by an unfinished order", ""],
  used: ["This code was already used for a name", ""],
  revoked: ["This code was withdrawn", "Please contact support."],
  expired: ["This code has expired", "Please contact support."],
  unpaid: ["This code is not paid for yet", "It can be used once its payment is confirmed."],
}

// what codes-only mode says, until the full launch opens payments
export const CODES_ONLY_TITLE = "Registration is by code only for now"
export const CODES_ONLY_LINE = "Names can be registered only with a code right now."

const NOT_COVERING = "This code does not cover this name"

// the service's refusals of a code an order carried
export const CODE_ERRORS: Record<string, string> = {
  code_invalid: "This code is not valid.",
  code_used: "This code was already used.",
  code_reserved: "This code is being used for a name now.",
  code_expired: "This code has expired.",
  payment_pending: "This code is not paid for yet.",
  code_not_covering: `${NOT_COVERING}.`,
}

export const useCodeFor = (minLength: number | null) => `Please use this code to register a free name with ${minLength} or more letters`
const coversLine = (code: session.AppliedCode) => `Use this code to register a free name with ${code.minLength} or more letters, for ${code.years} years.`
const unused = (code: session.AppliedCode): CodeVerdict => ({ kind: "prepaid", code, line: coversLine(code) })
const notCovering = (code: session.AppliedCode): CodeVerdict => ({ kind: "refused", title: useCodeFor(code.minLength), line: "" })
// a name code where a prepaid code pays for one name
const NAME_CODE: CodeVerdict = { kind: "refused", title: "This is a name key, not a code for a free name", line: "" }

const MISTYPED: CodeVerdict = { kind: "refused", title: "This code is not valid", line: "Please check it for a typo." }
const NO_CAMERA: CodeVerdict = { kind: "refused", title: "The camera could not be used", line: "Please allow it, or paste the code." }
const SCAN_HINT = "Point the camera at the QR code."

const ownerLine = (name: string) => `Name key of ${name}.simplex.`

// A refusal that asking again can change: a rate limit, after whose wait the code is checked again, or a service that did not answer.
function notChecked(e: unknown, what: string): CodeVerdict {
  if (e instanceof api.ApiError && e.code === "rate_limited") {
    return { kind: "refused", title: "Too many attempts", line: "", checkAgainIn: e.retryAfter ?? api.LIMITED_WAIT_S }
  }
  return { kind: "refused", title: `The ${what} could not be checked now`, line: "Please try again in a moment." }
}

// A name code is named by the order it restores, which only the code opens; a rate limit holds the tab's lookups too.
async function judgeNameCode(text: string): Promise<CodeVerdict> {
  try {
    const found = await flow.codeOrderOf(text)
    if (found === "none") return { kind: "refused", title: "No order was found for this name key", line: "" }
    if (found === "other") return { kind: "refused", title: "This order could not be opened with this name key", line: "Please contact support." }
    return { kind: "owner", found, line: ownerLine(found.name) }
  } catch (e) {
    holdFrom(e)
    return notChecked(e, "name key")
  }
}

// A typo is answered on the page; a prepaid code asks the service, which spends nothing, and a name code finds its orders.
// A field for one name's order takes only a prepaid code that covers that name.
async function judgeCode(text: string, signal: AbortSignal, forName?: string): Promise<CodeVerdict> {
  const parsed = parseNameCode(text)
  if (parsed === null) return MISTYPED
  if (parsed.kind === "owner") return forName === undefined ? judgeNameCode(text) : NAME_CODE
  try {
    const answer = await api.checkCode(parsed.display, signal)
    if (answer.state === "unused") {
      const code = { display: parsed.display, minLength: answer.minLength, years: answer.years }
      return forName !== undefined && forName.length < code.minLength ? notCovering(code) : unused(code)
    }
    const [title, line] = STATE_LINES[answer.state]
    session.dropActiveCode(parsed.display)
    // the service names no order for a code in use; this browser's own order that holds it is linked
    const holder = answer.state === "reserved" ? store.orders().find((o) => o.prepaidCode === parsed.display) : undefined
    if (holder && forName === undefined) return { kind: "held", line: `This code is held by your order for ${holder.label}.${holder.tld}.`, link: store.orderUrl(holder) }
    return { kind: "refused", title, line, link: holder && store.orderUrl(holder) }
  } catch (e) {
    // well formed but unknown to the service: not a typo, which the check digit would have caught
    if (e instanceof api.ApiError && e.code === "code_invalid") {
      session.dropActiveCode(parsed.display)
      return { kind: "refused", title: "This code was not issued by SimpleX", line: "" }
    }
    return notChecked(e, "code")
  }
}

// The pause after the last key before a code typed in full is judged; one pasted whole is judged at once.
const JUDGE_PAUSE_MS = 400

// Each edit says nothing until its own verdict; a character no code has is refused at once, and a code long enough is
// judged once typing pauses, and again once a wait the service asked for is over. One too short is refused once the
// reader is done: on Enter, or as focus leaves the field for the page, not for another window. Nothing is judged once the
// signal ends. The returned check judges the code at once.
function watchCode(input: HTMLInputElement, show: (v: CodeVerdict | null) => void, signal: AbortSignal, forName?: string): () => void {
  let seq = 0
  let pause: ReturnType<typeof setTimeout> | undefined
  const forget = () => {
    seq += 1
    clearTimeout(pause)
  }
  signal.addEventListener("abort", forget, { once: true })
  const judge = async (mine: number) => {
    const v = await judgeCode(input.value.trim(), signal, forName)
    if (mine !== seq || signal.aborted) return
    show(v)
    if (v.kind === "refused" && v.checkAgainIn) pause = setTimeout(() => void judge(mine), v.checkAgainIn * 1000)
  }
  input.addEventListener("input", (e) => {
    forget()
    const mine = seq
    const progress = codeProgress(input.value)
    if (progress === "impossible") return show(MISTYPED)
    show(null)
    if (progress === "empty" || progress === "partial") return
    if ((e as InputEvent).inputType === "insertFromPaste") void judge(mine)
    else pause = setTimeout(() => void judge(mine), JUDGE_PAUSE_MS)
  })
  const done = () => {
    if (signal.aborted || codeProgress(input.value) !== "partial") return
    forget()
    show(MISTYPED)
  }
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") done() })
  // Chromium blurs the field as a redraw moves it, and the redraw gives focus back before the check
  input.addEventListener("blur", () => queueMicrotask(() => { if (document.activeElement !== input && document.hasFocus()) done() }))
  return () => {
    if (signal.aborted || codeProgress(input.value) !== "complete") return done()
    forget()
    void judge(seq)
  }
}

const said = (v: CodeVerdict) => v.kind !== "refused" ? v.line : v.line ? `${v.title}. ${v.line}` : `${v.title}.`
// what was typed in a field, by its key, shown and judged again when its page is opened again
const typed = new Map<string, string>()

// `heard` hears each verdict, and nothing while the code is being typed. A field for an order takes only a prepaid code
// that covers its name, and starts with the order's code, if any, when nothing was typed there.
export function codeField(key: string, label: string, heard: (v: CodeVerdict | null) => void, order?: { name: string; code?: string }): HTMLElement {
  return kept(key, () => {
    const verdictId = `${key}-verdict`
    const input = el("input", { type: "text", "aria-label": label, "aria-describedby": verdictId, placeholder: "SN…", ...NO_AUTOFILL,
      value: typed.get(key) ?? order?.code })
    const check = el("button", { class: "btn lens", type: "button", "aria-label": "Check" }, icon("key"))
    // a phone with a camera reads the code from its QR code, as another device shows it
    const scan = scanButton(() => void scanned())
    const box = el("label", { class: "field code-input" }, input, scan, check)
    const line = liveRegion("verdict")
    line.id = verdictId
    const life = new AbortController()
    whenDropped(() => life.abort())
    // the count of the verdict shown, which the next one ends
    let counting = new AbortController()
    life.signal.addEventListener("abort", () => counting.abort(), { once: true })
    const show = (v: CodeVerdict | null) => {
      const tone = v === null ? "" : v.kind === "refused" ? " bad" : v.kind === "held" ? " info" : " ok"
      box.className = `field code-input${tone}`
      line.className = `verdict${tone}`
      counting.abort()
      counting = new AbortController()
      if (v?.kind === "refused" && v.checkAgainIn) {
        const count = el("span", {})
        refill(line, count)
        waitOut(count, v.checkAgainIn, (left) => `${said(v)} Checking again in ${left}.`, () => undefined, counting.signal)
      } else refill(line, v && said(v), v?.kind === "held" ? [" ", el("a", { href: v.link }, "Open your order")]
        : v?.kind === "refused" && v.link ? [" ", el("a", { href: v.link }, "Open that order")] : null)
      heard(v)
    }
    check.addEventListener("click", watchCode(input, show, life.signal, order?.name))
    // one scan at a time, ended with the field's page; a code read is judged at once, as a pasted one is
    async function scanned(): Promise<void> {
      scan.disabled = true
      try {
        const text = await scanQr(life.signal, SCAN_HINT)
        if (text !== null) {
          input.value = text.trim()
          input.dispatchEvent(new InputEvent("input", { inputType: "insertFromPaste" }))
        }
      } catch {
        if (!life.signal.aborted) show(NO_CAMERA)
      } finally {
        scan.disabled = false
      }
      if (!life.signal.aborted) input.focus()
    }
    // a name code is never kept to show again, nor most of one mistyped or cut short, as anyone who sees it can take the name
    input.addEventListener("input", () => {
      if (mayBeOwnerCode(input.value)) typed.delete(key)
      else typed.set(key, input.value)
    })
    // judged once the page that asked for the field is drawn, as a verdict may change the page
    if (input.value) queueMicrotask(() => input.dispatchEvent(new Event("input")))
    return el("div", { class: "code-entry" }, box, line)
  })
}
