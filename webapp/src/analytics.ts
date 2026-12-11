import { init, type PlausibleRequestPayload } from "@plausible-analytics/tracker"

const SITE = "simplex.domains"

export function pageEvent(event: PlausibleRequestPayload): PlausibleRequestPayload | null {
  if (window !== window.top || location.hostname !== SITE) return null
  const { origin, pathname } = new URL(event.u)
  return { ...event, u: `${origin}${pathname}`, r: event.r && new URL(event.r).origin }
}

export const startAnalytics = () => init({ domain: SITE, endpoint: "https://api.simplex.chat/api/event", logging: false, transformRequest: pageEvent })
