import { describe, expect, it } from "vitest"
import { isChristmas } from "../src/views/christmas.ts"

describe("the Christmas decoration", () => {
  it("shows until the end of 7 January 2027 by the visitor's clock, and not from 8 January", () => {
    expect(isChristmas(new Date(2026, 11, 17, 12))).toBe(true)
    expect(isChristmas(new Date(2027, 0, 7, 23, 59, 59, 999))).toBe(true)
    expect(isChristmas(new Date(2027, 0, 8))).toBe(false)
    expect(isChristmas(new Date(2027, 11, 25))).toBe(false)
  })
})
