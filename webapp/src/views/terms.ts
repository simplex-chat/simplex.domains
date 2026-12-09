import * as api from "../api.ts"
import { el, icon, line, nameText, nameTitle } from "../dom.ts"
import { blocksOf, spansOf } from "../markdown.ts"
import { POPUP_TITLE, showPopup } from "./shell.ts"

// The sanctions restrictions a buyer confirms do not apply, the one copy of their text; the version is sent with each order.
export const RESTRICTIONS = {
  version: 1,
  title: "Sanctions restrictions",
  intro: "You confirm that these restrictions do not apply to you by ticking the box when you buy or register a name.",
  lead: "SimpleX names cannot be bought or registered by:",
  restricted: [
    "anyone located in North Korea, Crimea (including Sevastopol), or the Donetsk or Luhansk regions of Ukraine;",
    "Russian and Belarusian nationals and residents, unless they are also Swiss, EEA or UK nationals or hold a Swiss, EEA or UK residence permit;",
    "anyone buying or registering a name for the government of Iran, Cuba, North Korea, Russia or Belarus, or for the Cuban Communist Party;",
    "Cuban government and Communist Party officials;",
    "anyone on a sanctions list, or buying or registering a name for someone who is.",
  ],
} as const
export const DECLARATION_VERSION = RESTRICTIONS.version
const RESTRICTIONS_KEY = "restrictions"

function showRestrictions(): void {
  showPopup(RESTRICTIONS_KEY, [
    el("h2", { id: POPUP_TITLE }, RESTRICTIONS.title),
    el("span", { class: "soft" }, `Version ${RESTRICTIONS.version}`),
    el("div", { class: "terms-text" }, el("p", {}, RESTRICTIONS.intro), el("p", {}, RESTRICTIONS.lead),
      el("ul", { class: "restricted" }, RESTRICTIONS.restricted.map((text) => el("li", {}, text)))),
  ], null)
}

export function declarationCheck(declared: boolean, disabled: boolean, declare: (declared: boolean) => void): HTMLLabelElement {
  const box = el("input", { type: "checkbox", checked: declared, disabled, "data-focus": "declared" })
  box.addEventListener("change", () => declare(box.checked))
  const restrictions = el("button", { class: "text-link", type: "button", "aria-haspopup": "dialog", "data-focus": RESTRICTIONS_KEY, onclick: showRestrictions }, "sanctions")
  return el("label", { class: "check terms" }, box, el("span", { class: "box" }), el("span", {}, "I confirm that ", restrictions, " don't apply to me."))
}

const TERMS_CHANGED = "The Names Conditions changed. Please accept them to continue."
const INFO_KEY = "community-info"
const TERMS_KEY = "community-terms"
export const CANT_SHOW = "The Names Conditions can't be shown now. Try again in a moment."
export const NO_ORDERS = "Names can't be ordered right now"

function showCommunity(label: string, tld: string, community: api.Community | null, key: string): void {
  showPopup(key, [
    el("h2", { id: POPUP_TITLE }, nameText(label, tld)),
    el("span", { class: "soft" }, "Community name"),
    el("p", {}, community?.for ? `This name is for ${community.for}. ` : "", "Its owner agrees to use it to benefit this community, not as the brand of one person or business."),
  ], null)
}

// the terms' own headings come under the page's heading, and a popup's
const HEADINGS = ["h3", "h4", "h5", "h6"] as const
const inline = (text: string) => spansOf(text).map((s) => s.strong ? el("strong", {}, s.text) : s.em ? el("em", {}, s.text) : s.text)

// The community terms' Markdown drawn as headings, paragraphs and lists, which scroll in their box.
export function termsText(text: string): HTMLDivElement {
  return el("div", { class: "terms-text", tabindex: "0" }, blocksOf(text).map((b) =>
    b.kind === "heading" ? el(HEADINGS[Math.min(b.level, HEADINGS.length) - 1], {}, inline(b.text))
    : b.kind === "paragraph" ? el("p", {}, inline(b.text))
    : el(b.ordered ? "ol" : "ul", {}, b.items.map((item) => el("li", {}, inline(item))))))
}

export function commitLink(terms: api.Terms, chainId: number): HTMLElement | null {
  const commit = api.termsLink(terms.link, chainId)?.commit
  return commit ? el("p", { class: "note center" }, el("a", { href: api.readerUrl(terms.link), target: "_blank", rel: "noopener" }, `View at commit ${commit.slice(0, 7)}`)) : null
}

// the community terms' text as the service fetches it by the chain's link
function showTerms(terms: api.Terms, chainId: number, key: string): void {
  const reading = el("p", { class: "note" }, "Loading the terms…")
  showPopup(key, [el("h2", { id: POPUP_TITLE }, "Community terms"), reading], null)
  api.termsText(terms, chainId).then((read) => reading.replaceWith(termsText(read), commitLink(terms, chainId) ?? ""), () => { reading.textContent = CANT_SHOW })
}

// `listed` marks a community name whose entry is not read yet, so the marker takes its place before the entry comes
export function rowName(label: string, tld: string, community: api.Community | null, key: string, listed = community !== null): HTMLDivElement {
  if (!listed) return nameTitle(label, "name", tld)
  const marker = el("button", { class: "cmark", type: "button", "aria-label": "Community name: about it", "aria-haspopup": "dialog", "data-focus": key,
    onclick: () => showCommunity(label, tld, community, key) }, "Community", icon("info"))
  return nameTitle(label, "name comm", tld, " ", marker)
}

export interface Agreement {
  terms: api.Terms
  community: api.Community | null
  agreed: boolean
  accepted?: boolean
  changed: boolean
  label: string
  tld: string
  chainId: number
  disabled: boolean
}

export function termsCheck(a: Agreement, agree: (agreed: boolean) => void): HTMLLabelElement {
  const box = el("input", { type: "checkbox", checked: a.agreed, disabled: a.disabled, "data-focus": "agreed" })
  box.addEventListener("change", () => agree(box.checked))
  const terms = el("a", { class: "nowrap", href: api.readerUrl(a.terms.link), target: "_blank", rel: "noopener" }, "SimpleX Names Conditions of Use")
  return el("label", { class: "check terms" }, box, el("span", { class: "box" }), el("span", {}, "I accept the ", terms, "."))
}

// A community name's own tick: its words open the community terms' text, unless their step shows it above them, and its ⓘ
// says what the name is for.
export function communityCheck(a: Agreement, accept: (accepted: boolean) => void, shown = false): HTMLLabelElement {
  const community = a.community!
  const box = el("input", { type: "checkbox", checked: a.accepted, disabled: a.disabled, "data-focus": "accepted" })
  box.addEventListener("change", () => accept(box.checked))
  const terms = shown ? "Names Conditions" : el("button", { class: "text-link", type: "button", "aria-haspopup": "dialog", "data-focus": TERMS_KEY,
    onclick: () => showTerms(a.terms, a.chainId, TERMS_KEY) }, "Names Conditions")
  return el("label", { class: "check terms" }, box, el("span", { class: "box" }), el("span", {}, "I accept the ", terms, " and will use this name to benefit its community.",
    el("button", { class: "cinfo", type: "button", "aria-label": "Which community this name is for", "aria-haspopup": "dialog", "data-focus": INFO_KEY,
      onclick: () => showCommunity(a.label, a.tld, community, INFO_KEY) }, icon("info"))))
}

// the general terms' box, or a community name's own tick in its place, as its community terms include the general terms
export function termsChecks(a: Agreement, agree: (agreed: boolean) => void, accept?: (accepted: boolean) => void): HTMLElement {
  return a.community && accept ? communityCheck(a, accept) : termsCheck(a, agree)
}

export function termsChangedLine(focus: string): HTMLElement {
  const notice = line("warn", "alert", TERMS_CHANGED)
  notice.tabIndex = -1
  notice.dataset.focus = focus
  return notice
}

export const termsBox = (a: Agreement, agree: (agreed: boolean) => void, focus: string, accept?: (accepted: boolean) => void) =>
  el("div", { class: "mid" }, a.changed ? termsChangedLine(focus) : null, termsChecks(a, agree, accept))
