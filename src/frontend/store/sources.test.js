import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { useSourcesStore } from "./sources.js"

const info = { id: 1, type: "navidrome", name: "Navidrome", status: "ok", songCount: 3 }

beforeEach(() => {
  setActivePinia(createPinia())
  window.api.servers = { list: vi.fn(async () => [info]), onStatus: vi.fn(), connect: vi.fn(), disconnect: vi.fn(), sync: vi.fn() }
})

describe("useSourcesStore", () => {
  it("has only local files until something is connected", () => {
    expect(useSourcesStore().sources.map((s) => s.id)).toEqual(["local", "youtube"])
    expect(useSourcesStore().sources[1]).toMatchObject({ type: "youtube", view: "/youtube", status: "ok" })
  })

  it("describes each server, with string ids, and follows status events", async () => {
    const store = useSourcesStore()
    await store.load()
    await store.load()
    expect(window.api.servers.onStatus).toHaveBeenCalledTimes(1)
    expect(store.sources[1]).toMatchObject({ id: "1", type: "navidrome", name: "Navidrome", status: "ok", capabilities: ["sync"] })
    window.api.servers.onStatus.mock.calls[0][0]({ ...info, status: "offline" })
    expect(store.sources[1].status).toBe("offline")
  })
})
