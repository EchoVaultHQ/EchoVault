import { describe, it, expect } from "vitest"
import { parseTtml, parseTtmlTimeSec, decodeXmlEntities } from "./ttmlParser.js"

describe("parseTtmlTimeSec", () => {
  it("parses clock and metric formats", () => {
    expect(parseTtmlTimeSec("1:02.345")).toBeCloseTo(62.345, 3)
    expect(parseTtmlTimeSec("00:01:02.500")).toBeCloseTo(62.5, 3)
    expect(parseTtmlTimeSec("12.3s")).toBeCloseTo(12.3, 3)
    expect(parseTtmlTimeSec("100ms")).toBeCloseTo(0.1, 3)
    expect(parseTtmlTimeSec("1h2m3.5s")).toBeCloseTo(3723.5, 3)
    expect(parseTtmlTimeSec("1.5h")).toBeCloseTo(5400, 3)
    expect(parseTtmlTimeSec("bad")).toBeNull()
    expect(parseTtmlTimeSec("")).toBeNull()
  })
})

describe("decodeXmlEntities", () => {
  it("decodes named and numeric entities", () => {
    expect(decodeXmlEntities("Tom &amp; Jerry &#x27;99 &#33;")).toBe("Tom & Jerry '99 !")
  })
})

describe("parseTtml", () => {
  it("parses synced lines, fills missing end times, and preserves agent", () => {
    const ttml = `
      <tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata">
        <body>
          <div ttm:agent="v1">
            <!-- comment -->
            <p begin="00:01.000">Hello &amp; welcome</p>
            <p begin="00:04.500" end="00:07.000" ttm:agent="v2">Second line</p>
          </div>
        </body>
      </tt>`
    const parsed = parseTtml(ttml)
    expect(parsed.synchronized).toBe(true)
    expect(parsed.source).toBe("apple")
    expect(parsed.text).toBe("Hello & welcome\nSecond line")
    expect(parsed.timestamps).toHaveLength(2)
    expect(parsed.timestamps[0]).toMatchObject({
      startTime: 1,
      endTime: 4.5,
      text: "Hello & welcome",
      agent: "v1",
    })
    expect(parsed.timestamps[1]).toMatchObject({
      startTime: 4.5,
      endTime: 7,
      text: "Second line",
      agent: "v2",
    })
  })

  it("parses word-level spans and background vocals", () => {
    const ttml = `
      <tt xml:space="preserve">
        <body><div>
          <p begin="1.0s" end="3.0s"><span begin="1.0s" end="1.5s">Hello </span><span ttm:role="x-bg"><span begin="1.6s" end="2.2s">(oh)</span></span></p>
        </div></body>
      </tt>`
    const parsed = parseTtml(ttml)
    expect(parsed.timestamps[0].words).toEqual([
      { text: "Hello ", startTime: 1, endTime: 1.5, background: false },
      { text: "(oh)", startTime: 1.6, endTime: 2.2, background: true },
    ])
  })

  it("handles unsynced lyrics and empty input", () => {
    expect(parseTtml("")).toBeNull()
    expect(parseTtml("<tt><body></body></tt>")).toBeNull()
    const unsynced = parseTtml("<tt><body><div><p>Plain line</p></div></body></tt>")
    expect(unsynced.synchronized).toBe(false)
    expect(unsynced.timestamps).toBeNull()
    expect(unsynced.text).toBe("Plain line")
  })
})
