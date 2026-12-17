export interface Deployment {
  stripeKeys: string[]
  cardOrigin: string
  pageOrigins: string[]
}

export const MAINNET: Deployment = {
  stripeKeys: ["pk_live_51UE2YME3EyDDIBrH6nT6UkX9PsbcVVHBek9mELIxeEkNAmpr3fOQJz5zwyvaaFKMPJX1sXpEJ2RNOmosCP3hBo6h00xnY6JGIx"],
  cardOrigin: "https://pay.simplex.domains",
  pageOrigins: ["https://simplex.domains"],
}

export const LOCAL: Deployment = {
  stripeKeys: [],
  cardOrigin: "http://127.0.0.1:5180",
  pageOrigins: ["http://127.0.0.1", "http://localhost"],
}

declare const __MAINNET__: boolean

export const SITE: Deployment = typeof __MAINNET__ !== "undefined" && __MAINNET__ ? MAINNET : LOCAL
