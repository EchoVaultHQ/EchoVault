import { describe, it, expect } from "vitest"
import { search } from "../../shared/textMatch.js"

const names = ["Beyoncé", "The Beatles", "Björk", "がっこう"]
const find = (q) => search(names, q, (n) => n)

describe("search", () => {
  it("ignores case and accents", () => {
    expect(find("beyonce")).toEqual(["Beyoncé"])
    expect(find("BJORK")).toEqual(["Björk"])
  })

  it("forgives one typo only when nothing matches exactly", () => {
    expect(find("beatels")).toEqual(["The Beatles"])
    expect(find("beyonse")).toEqual(["Beyoncé"])
    expect(find("xyzw")).toEqual([])
  })

  it("keeps kana voicing marks", () => {
    expect(find("か")).toEqual([])
    expect(find("が")).toEqual(["がっこう"])
  })
})
