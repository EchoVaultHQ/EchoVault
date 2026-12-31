import { describe, it, expect } from "vitest"
import fs from "fs"
import path from "path"

// Google answers 429 to many cover requests that name localhost as the referrer.
describe("index.html", () => {
  it("sends no referrer with cover requests", () => {
    const html = fs.readFileSync(path.resolve(process.cwd(), "index.html"), "utf8")
    expect(html).toContain('<meta name="referrer" content="no-referrer" />')
  })
})
