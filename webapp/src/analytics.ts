import { init, type PlausibleRequestPayload, track } from "@plausible-analytics/tracker"
import { HOME_URL, SEARCH_URL, type View } from "./screens/routes.ts"

const SITE = "simplex.domains"
const ENDPOINT = "https://api.simplex.chat/api/event"

let counted: string | null = null

function pagePath(view: View, path: string): string {
  switch (view) {
    case "home": return HOME_URL
    case "search": return SEARCH_URL
    case "order": return "/order"
    case "edit": return "/edit"
    case "checkout":
    case "names":
    case "trademarks":
    case "code":
    case "cancel": return path
  }
}

const originAndPath = (url: string) => {
  const { origin, pathname } = new URL(url)
  return `${origin}${pathname}`
}

function sentEvent(event: PlausibleRequestPayload): PlausibleRequestPayload | null {
  if (window !== window.top || location.hostname !== SITE || counted === null) return null
  return { ...event, u: `${location.origin}${counted}`, r: event.r && new URL(event.r).origin, p: event.p?.url ? { url: originAndPath(event.p.url) } : undefined }
}

export const startAnalytics = () =>
  init({ domain: SITE, endpoint: ENDPOINT, autoCapturePageviews: false, outboundLinks: true, logging: false, transformRequest: sentEvent })

export function countPage(view: View, path: string): void {
  const page = pagePath(view, path)
  if (page === counted) return
  counted = page
  track("pageview", {})
}
