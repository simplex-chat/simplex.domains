export type View = "home" | "search" | "checkout" | "order" | "names" | "edit" | "trademarks" | "restrictions" | "code"
export type CheckoutStep = "links" | "code" | "community" | "review"
export type Panel = "invest" | "trademarks" | "updates"

export const EDIT_PATH = /^\/edit\/([\w-]+)$/
const CHECKOUT_PATH = /^\/checkout(?:\/(links|code|community))?$/
const PANELS: readonly string[] = ["invest", "trademarks", "updates"] satisfies Panel[]

export const HOME_URL = "/"
export const SEARCH_URL = "/register"
export const NAMES_URL = "/names"
export const PATH_PAGES = ["register", "code", "names"] as const
const PATH_PAGE = new RegExp(`^/(${PATH_PAGES.join("|")})$`)
export const IN_PAGE_LINK = new RegExp(`^/($|#|\\?|(${PATH_PAGES.join("|")})($|#))`)
export const routePath = (pathname: string, hashPath: string) => hashPath === "" ? PATH_PAGE.exec(pathname)?.[0] ?? "" : hashPath
export const searchUrl = (params: URLSearchParams) => `${SEARCH_URL}#?${params}`
export const panelOf = (path: string): Panel | null => PANELS.includes(path) ? path as Panel : null
export const panelUrl = (panel: Panel) => `#${panel}`

export function viewOf(query: URLSearchParams, path: string): View {
  if (query.get("order") || query.get("registration")) return "order"
  if (!path.startsWith("/")) return "home"
  if (CHECKOUT_PATH.test(path)) return "checkout"
  if (path === "/names") return "names"
  if (path === "/trademarks") return "trademarks"
  if (path === "/restrictions") return "restrictions"
  if (path === "/code") return "code"
  if (EDIT_PATH.test(path)) return "edit"
  return "search"
}

export const checkoutStepOf = (path: string): CheckoutStep => (CHECKOUT_PATH.exec(path)?.[1] as CheckoutStep | undefined) ?? "review"
export const checkoutUrl = (step: CheckoutStep) => step === "review" ? "/#/checkout" : `/#/checkout/${step}`
export const CODE_URL = "/code"
export const RESTRICTIONS_URL = "/#/restrictions"
export const editUrl = (registrationId: string) => `/#/edit/${registrationId}`
// Check your code opened from an order's page, which goes on to the order a name code finds rather than to Your names
export const CODE_FROM_ORDER_URL = `${CODE_URL}#?from=order`
export const codeFromOrderUrl = (reference: string) => `${CODE_FROM_ORDER_URL}&reference=${encodeURIComponent(reference)}`
export const fromOrder = (hashQuery: URLSearchParams) => hashQuery.get("from") === "order"
export const orderReference = (hashQuery: URLSearchParams) => hashQuery.get("reference")
