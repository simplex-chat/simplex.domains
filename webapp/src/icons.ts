// The page's icons: line icons on a 24-unit grid, the app's chat pictures, and the payment method marks from the badges webapp's icons.ts.
import type { ChatKind } from "./api.ts"

const SVG_NS = "http://www.w3.org/2000/svg"

const LINE_ICONS = {
  link: "M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71 M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71",
  check: "M20 6 9 17l-5-5",
  // the landing popup's close cross (simplex.domains index.html:350)
  close: "M2 2 22 22 M22 2 2 22",
  key: "M15.5 7.5a4.5 4.5 0 1 1-3.9 6.7L4 21.8 2.2 20l1.8-1.8L2.2 16.4 4 14.6l1.8 1.8 4.4-4.4a4.5 4.5 0 0 1 5.3-4.5Z",
  alert: "M12 9v4 M12 17h.01 M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z",
  clock: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z M12 6v6l4 2",
  info: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z M12 16v-4 M12 8h.01",
  offline: "M12 20h.01 M8.5 16.43a5 5 0 0 1 7 0 M5 12.86a10 10 0 0 1 5.17-2.69 M19 12.86a10 10 0 0 0-2-1.52 M2 8.82a15 15 0 0 1 4.18-2.64 M22 8.82a15 15 0 0 0-11.29-3.76 M2 2l20 20",
  wallet: "M20 12V8H6a2 2 0 0 1 0-4h12v4 M4 6v12a2 2 0 0 0 2 2h14v-4 M18 12a2 2 0 0 0 0 4h4v-4h-4Z",
  search: "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13Z M15.5 15.5l5 5",
  chevron: "M15 18l-6-6 6-6",
  // a viewfinder's corners over a line, the app's scan button
  scan: "M4 8V5a1 1 0 0 1 1-1h3 M16 4h3a1 1 0 0 1 1 1v3 M20 16v3a1 1 0 0 1-1 1h-3 M8 20H5a1 1 0 0 1-1-1v-3 M7 12h10",
} as const

export type IconName = keyof typeof LINE_ICONS
export type Method = "card" | "btc" | "xmr"

function svgNode(tag: string, attrs: Record<string, string>, ...kids: SVGElement[]): SVGElement {
  const node = document.createElementNS(SVG_NS, tag)
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v)
  node.append(...kids)
  return node as SVGElement
}

// SVG must be created with createElementNS: createElement("svg") in an HTML document draws nothing
export function icon(name: IconName): SVGElement {
  return svgNode("svg", { viewBox: "0 0 24 24", class: "i", "aria-hidden": "true" }, svgNode("path", { d: LINE_ICONS[name] }))
}

// The app's own default chat pictures (simplex-chat moko-resources/images), filled in the colour around them.
const CHAT_ICONS: Record<ChatKind, { viewBox: string; d: string; evenodd?: true }> = {
  // ic_account_circle_filled
  contact: { viewBox: "0 96 960 960", d: "M224.89 800.5Q288 761 348.25 741T480 721q71.5 0 132 20t124.5 59.5Q781 746 799.25 691.351q18.25-54.648 18.25-115.25 0-144.101-96.75-240.851T480 238.5q-144 0-240.75 96.75T142.5 576.101q0 60.602 18.75 115.25Q180 746 224.89 800.5ZM479.869 605q-57.369 0-96.619-39.381-39.25-39.38-39.25-96.75 0-57.369 39.381-96.619 39.38-39.25 96.75-39.25 57.369 0 96.619 39.381 39.25 39.38 39.25 96.75 0 57.369-39.381 96.619-39.38 39.25-96.75 39.25Zm-.274 366q-81.553 0-154.09-31.263-72.538-31.263-125.772-85Q146.5 801 115.75 729.136 85 657.272 85 575.564q0-81.789 31.263-153.789 31.263-71.999 85-125.387Q255 243 326.864 212q71.864-31 153.572-31 81.789 0 153.795 31.132 72.005 31.131 125.387 84.5Q813 350 844 422.023q31 72.023 31 153.647 0 81.705-31.013 153.629-31.013 71.925-84.5 125.563Q706 908.5 633.827 939.75 561.655 971 479.595 971Z" },
  // ic_bigtop_updates_circle_filled
  channel: { viewBox: "0 -960 960 960", evenodd: true, d: "M480-85A395 395 0 1 0 479.99-85Z M234.3-480q0 44.1 15.05 84.88T293.1-321.1q5.25 5.6 5.77 13.12T294.15-295.2q-5.6 5.6-12.25 4.2t-11.9-7q-33.6-37.45-51.45-84.52T200.7-480q0-50.4 17.85-97.47T270-662.35q5.25-5.25 11.9-6.3t12.07 4.38q5.42 5.42 4.9 12.6T293.1-639.25q-28.7 33.6-43.75 74.38T234.3-480Zm100.62 50.22q8.22 24.32 24.32 44.62 4.55 5.6 4.9 12.6t-5.07 12.42q-5.42 5.42-12.25 5.07T335.45-361q-20.3-25.2-31.32-55.82T293.1-480q0-32.55 11.02-63.17T335.45-599q4.55-5.6 11.38-6.3t12.25 4.72q5.42 5.42 5.07 12.42t-4.9 12.25q-16.1 20.3-24.32 45.15T326.7-480q0 25.9 8.22 50.22ZM460.05-193v-227.5q-19.6-5.95-31.15-22.57T417.35-480q0-26.25 18.2-44.62T480-543q26.25 0 44.62 18.38T543-480q0 20.3-11.72 36.92T500.3-420.5v227.5q0 8.75-5.77 14.35t-14.52 5.6q-8.75 0-14.35-5.6t-5.6-14.35Zm165.02-337.22Q616.85-554.55 601.1-575.2q-4.9-5.25-5.25-12.25t5.07-12.42q5.42-5.42 12.25-5.07t11.38 5.95q20.3 25.2 31.32 55.82T666.9-480q0 32.55-11.02 63.17T624.55-361q-4.55 5.6-11.02 5.95t-11.9-5.07Q596.2-365.55 596.2-372.55t4.9-12.6q15.75-20.3 23.97-44.62T633.3-480q0-25.9-8.22-50.22ZM725.7-480q0-44.1-15.05-84.88T666.9-639.25q-5.25-5.25-5.77-12.77t4.9-12.95Q671.45-670.4 678.1-669t12.25 6.65q33.25 37.8 51.1 84.88T759.3-480q0 50.4-17.85 97.47T690.35-298q-5.6 5.6-12.25 6.65t-12.07-4.38q-5.42-5.42-4.9-12.6T666.9-321.1q28.7-33.25 43.75-74.02T725.7-480Z" },
  // ic_work_filled_padded, whose file names no viewBox but its 1240 px size
  business: { viewBox: "0 0 1240 1240", d: "m282.5,995q-22.97,0 -40.23,-17.27q-17.27,-17.26 -17.27,-40.23l0,-480q0,-22.97 17.27,-40.23q17.26,-17.27 40.23,-17.27l180.5,0l0,-97.52q0,-22.98 17.27,-40.23q17.26,-17.25 40.23,-17.25l199,0q22.97,0 40.23,17.27q17.27,17.26 17.27,40.23l0,97.5l180.5,0q22.97,0 40.23,17.27q17.27,17.26 17.27,40.23l0,480q0,22.97 -17.27,40.23q-17.26,17.27 -40.23,17.27l-675,0zm238,-595l199,0l0,-97.5l-199,0l0,97.5z" },
  // ic_cube
  bot: { viewBox: "0 -960 960 960", d: "m451.5-89.5-298-172q-14.25-8.43-21.62-21.46-7.38-13.04-7.38-28.54V-649q0-15 7.38-28.29 7.37-13.28 21.62-21.71l298-171.5q13.83-8 28.66-8 14.84 0 28.84 8L807-699q13.75 8.43 21.13 21.71Q835.5-664 835.5-649v337.5q0 15.5-7.37 28.79-7.38 13.28-21.13 21.21l-298 172q-14.33 8-29.16 8-14.84 0-28.34-8Zm0-374V-156l28.5 16.5 29-16.5v-307.66L778-620v-28.5L745.5-667 480-512 214-667l-32 18.16V-619l269.5 155.5Z" },
}

export function chatIcon(kind: ChatKind): SVGElement {
  const { viewBox, d, evenodd } = CHAT_ICONS[kind]
  return svgNode("svg", { viewBox, class: "chat-icon", "aria-hidden": "true" }, svgNode("path", { d, ...(evenodd ? { "fill-rule": "evenodd" } : {}) }))
}

const BITCOIN = "M23.638 14.904c-1.602 6.43-8.113 10.34-14.542 8.736C2.67 22.05-1.244 15.525.362 9.105 1.962 2.67 8.475-1.243 14.9.358c6.43 1.605 10.342 8.115 8.738 14.548v-.002zm-6.35-4.613c.24-1.59-.974-2.45-2.64-3.03l.54-2.153-1.315-.33-.525 2.107c-.345-.087-.705-.167-1.064-.25l.526-2.127-1.32-.33-.54 2.165c-.285-.067-.565-.132-.84-.2l-1.815-.45-.35 1.407s.975.225.955.236c.535.136.63.486.615.766l-1.477 5.92c-.075.166-.24.406-.614.314.015.02-.96-.24-.96-.24l-.66 1.51 1.71.426.93.242-.54 2.19 1.32.327.54-2.17c.36.1.705.19 1.05.273l-.51 2.154 1.32.33.545-2.19c2.24.427 3.93.257 4.64-1.774.57-1.637-.03-2.58-1.217-3.196.854-.193 1.5-.76 1.68-1.93h.01zm-3.01 4.22c-.404 1.64-3.157.75-4.05.53l.72-2.9c.896.23 3.757.67 3.33 2.37zm.41-4.24c-.37 1.49-2.662.735-3.405.55l.654-2.64c.744.18 3.137.524 2.75 2.084v.006z"
const MONERO_TOP = "M127.998 0C57.318 0 0 57.317 0 127.999c0 14.127 2.29 27.716 6.518 40.43H44.8V60.733l83.2 83.2 83.198-83.2v107.695h38.282c4.231-12.714 6.521-26.303 6.521-40.43C256 57.314 198.681 0 127.998 0"
const MONERO_BASE = "M108.867 163.062l-36.31-36.311v67.765H18.623c22.47 36.863 63.051 61.48 109.373 61.48s86.907-24.617 109.374-61.48h-53.933V126.75l-36.31 36.31-19.13 19.129-19.128-19.128h-.002z"
const MONERO_SCALE = "scale(0.09375)"

export function methodMark(method: Method): SVGElement {
  const box = { class: "mark", viewBox: "0 0 24 24", "aria-hidden": "true", focusable: "false" }
  switch (method) {
    case "btc":
      return svgNode("svg", box, svgNode("path", { fill: "#F7931A", d: BITCOIN }))
    case "xmr":
      return svgNode("svg", box, svgNode("g", { transform: MONERO_SCALE },
        svgNode("path", { fill: "#F60", d: MONERO_TOP }), svgNode("path", { class: "monero-base", d: MONERO_BASE })))
    case "card":
      return svgNode("svg", box,
        svgNode("rect", { x: "2", y: "5", width: "20", height: "14", rx: "2", fill: "none", stroke: "currentColor", "stroke-width": "2" }),
        svgNode("line", { x1: "2", y1: "10", x2: "22", y2: "10", stroke: "currentColor", "stroke-width": "2" }))
  }
}

const SYMBOL_BACK = "M3.02972 8.59396L8.62219 14.186L14.3703 8.43848L17.1668 11.2346L11.4182 16.982L17.0112 22.5742L14.1371 25.448L8.5441 19.8557L2.79651 25.6035L0 22.8074L5.74813 17.0597L0.155656 11.4678L3.02972 8.59396Z"
const SYMBOL_FRONT = "M14.0922 25.5L16.9434 22.6486L16.9423 22.6478L22.6464 16.9456L17.0112 11.3519L17.0518 11.3514L14.2542 8.55418L8.65961 2.95973L11.5114 0.108337L17.106 5.70288L22.8095 0L25.607 2.79722L19.903 8.5L25.4981 14.0943L31.2022 8.39169L33.9997 11.1889L28.2957 16.8914L33.8914 22.4861L31.0396 25.3375L25.4439 19.7428L19.7404 25.4454L25.3361 31.0403L22.4843 33.8917L16.8887 28.2968L11.1862 34L8.38867 31.2028L14.0922 25.5Z"
const SYMBOL_GRADIENT = "mark-symbol-gradient"

export function simplexMark(): SVGElement {
  return svgNode("svg", { class: "mark sym", viewBox: "0 0 34 34", "aria-hidden": "true", focusable: "false" },
    svgNode("path", { class: "sym-back", "fill-rule": "evenodd", "clip-rule": "evenodd", d: SYMBOL_BACK }),
    svgNode("path", { fill: `url(#${SYMBOL_GRADIENT})`, "fill-rule": "evenodd", "clip-rule": "evenodd", d: SYMBOL_FRONT }),
    svgNode("defs", {}, svgNode("linearGradient", { id: SYMBOL_GRADIENT, x1: "12.8379", y1: "-0.693875", x2: "9.54344", y2: "31.4337", gradientUnits: "userSpaceOnUse" },
      svgNode("stop", { "stop-color": "#01F1FF" }), svgNode("stop", { offset: "1", "stop-color": "#0197FF" }))))
}

export function externalMark(): SVGElement {
  return svgNode("svg", { class: "ext", viewBox: "0 0 100 100", "aria-hidden": "true", focusable: "false" },
    svgNode("path", { d: "M18.8,85.1h56l0,0c2.2,0,4-1.8,4-4v-32h-8v28h-48v-48h28v-8h-32l0,0c-2.2,0-4,1.8-4,4v56C14.8,83.3,16.6,85.1,18.8,85.1z" }),
    svgNode("polygon", { points: "45.7,48.7 51.3,54.3 77.2,28.5 77.2,37.2 85.2,37.2 85.2,14.9 62.8,14.9 62.8,22.9 71.5,22.9" }))
}
