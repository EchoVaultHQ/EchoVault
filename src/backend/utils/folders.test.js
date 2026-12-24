import { describe, it, expect } from "vitest"
import { rootFolders } from "./folders.js"

describe("rootFolders", () => {
  it("keeps the given order and tells siblings from children", () => {
    expect(rootFolders(["/m/b", "/m/a/x", "/m/a", "/m/a-b", "/m/a/x/y"])).toEqual(["/m/b", "/m/a", "/m/a-b"])
  })

  it("stays fast with a folder row for every subfolder", () => {
    const paths = ["/one", "/two"].flatMap((root) => Array.from({ length: 4000 }, (_, i) => `${root}/album-${i}`))
    const start = Date.now()
    expect(rootFolders([...paths, "/one", "/two"])).toEqual(["/one", "/two"])
    expect(Date.now() - start).toBeLessThan(500)
  })
})
