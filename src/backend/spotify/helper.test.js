import { EventEmitter } from "node:events"
import { PassThrough } from "node:stream"
import { describe, expect, it, vi } from "vitest"
import { createHelper } from "./helper.js"

function fakeChild() {
  return Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    kill: vi.fn(),
  })
}
const setup = () => {
  const child = fakeChild()
  const onEvent = vi.fn()
  const helper = createHelper({ command: () => "x", args: () => [], onEvent, spawn: () => child })
  return { child, onEvent, helper }
}

describe("spotify helper", () => {
  it("matches replies to requests and passes events on", async () => {
    const { child, onEvent, helper } = setup()
    const reply = helper.call("search", "a")
    child.stdout.write('noise\n{"event":"ended","uri":"u"}\n{"id":1,"ok":true,"data":[1]}\n')
    expect(await reply).toEqual({ ok: true, data: [1] })
    expect(onEvent).toHaveBeenCalledWith({ event: "ended", uri: "u" })
  })

  it("says Premium is needed when librespot quits over a free account", async () => {
    const { child, helper } = setup()
    const reply = helper.call("signIn")
    child.stderr.write('ERROR librespot does not support "free" accounts.\n')
    await new Promise((r) => setImmediate(r))
    child.emit("close")
    expect(await reply).toEqual({ ok: false, error: "premium" })
  })

  it("is unavailable without the binary", async () => {
    const helper = createHelper({ command: () => undefined, args: () => [], onEvent: () => {} })
    expect(await helper.call("status")).toEqual({ ok: false, error: "unavailable" })
  })
})
