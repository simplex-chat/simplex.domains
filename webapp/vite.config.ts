/// <reference types="vitest/config" />
import { createHash } from "node:crypto"
import { defineConfig, loadEnv, type Plugin } from "vite"
import { PATH_PAGES } from "./src/screens/routes.ts"
import { serviceWorker } from "./sw/plugin.ts"

const MOCK = process.env.MOCK_URL ?? "http://127.0.0.1:8099"
const SIGNUP_ORIGIN = "https://chat.us2.list-manage.com"
const ANALYTICS_ORIGIN = "https://api.simplex.chat"

const INLINE_SCRIPT = /<script>([\s\S]*?)<\/script>/g
const hashOf = (script: string) => `'sha256-${createHash("sha256").update(script).digest("base64")}'`

const policyOf = (html: string, apiOrigin: string) => [
  "default-src 'self'",
  `script-src 'self' ${[...html.matchAll(INLINE_SCRIPT)].map((m) => hashOf(m[1])).join(" ")} https://js.stripe.com https://*.js.stripe.com`,
  "frame-src https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com",
  `connect-src 'self'${apiOrigin ? ` ${apiOrigin}` : ""} https://api.stripe.com ${ANALYTICS_ORIGIN}`,
  "img-src 'self' data: https://*.stripe.com",
  "style-src 'self'",
  "base-uri 'none'",
  `form-action ${SIGNUP_ORIGIN}`,
].join("; ")

function sitePage(apiOrigin: string): Plugin {
  return {
    name: "site-page",
    transformIndexHtml: {
      order: "post",
      handler(html, ctx) {
        const page = html.replace('href="/api/config"', `href="${apiOrigin}/api/config"`)
        if (!ctx.bundle) return page
        return page.replace("<head>", `<head>\n<meta http-equiv="Content-Security-Policy" content="${policyOf(page, apiOrigin)}">`)
      },
    },
  }
}

function pathPages(): Plugin {
  return {
    name: "path-pages",
    apply: "build",
    enforce: "post",
    generateBundle(_, bundle) {
      const shell = bundle["index.html"]
      if (shell?.type !== "asset") return this.error("the build has no index.html")
      for (const page of [...PATH_PAGES, "404"]) this.emitFile({ type: "asset", fileName: `${page}.html`, source: shell.source })
    },
  }
}

export default defineConfig(({ mode }) => {
  const apiOrigin = loadEnv(mode, process.cwd(), "VITE_").VITE_API_ORIGIN ?? ""
  if (apiOrigin && new URL(apiOrigin).origin !== apiOrigin) throw new Error(`VITE_API_ORIGIN must be an origin, as https://api.simplex.domains: ${apiOrigin}`)
  return {
    server: { port: 5173, strictPort: true, proxy: { "/api": MOCK, "/control": MOCK } },
    preview: { port: 4173, strictPort: true, proxy: { "/api": MOCK, "/control": MOCK } },
    build: { target: "es2022" },
    plugins: [sitePage(apiOrigin), serviceWorker(apiOrigin), pathPages()],
    // e2e/ holds Playwright's tests, which need the browser and the dev backend
    test: { include: ["test/**/*.test.ts"] },
  }
})
