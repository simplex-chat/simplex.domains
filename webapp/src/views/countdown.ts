const WEFUNDER = "https://wefunder.com/simplex.chat"
const DEFAULT_SOURCE = "domains"
const SOURCE = /^[\w.-]{1,40}$/

function sourceOf(query: URLSearchParams, hashQuery: URLSearchParams): string {
  const source = hashQuery.get("utm_source") ?? query.get("utm_source")
  return source && SOURCE.test(source) ? source : DEFAULT_SOURCE
}

const wefunder = (source: string) => `${WEFUNDER}?utm_source=${source}`

export function wefunderLinks(query: URLSearchParams, hashQuery: URLSearchParams): void {
  const source = sourceOf(query, hashQuery)
  for (const link of document.querySelectorAll<HTMLAnchorElement>(`a[href^="${WEFUNDER}"]`)) link.href = wefunder(source)
}
