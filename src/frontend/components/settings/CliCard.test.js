import "../../store/player.audio-mocks.js"
import { describe, it, expect, beforeEach, vi } from "vitest"
import { flushPromises } from "@vue/test-utils"
import { mountWithPlugins } from "../../test-helpers.js"
import CliCard from "./CliCard.vue"

const status = (over = {}) => ({ installer: "pipx", installed: false, version: null, manual: "pip install EchoVault-CLI", ...over })

async function mountWith(s, install) {
  window.api.cli.status.mockResolvedValue(status(s))
  if (install) window.api.cli.install.mockImplementation(install)
  const wrapper = mountWithPlugins(CliCard)
  await flushPromises()
  return wrapper
}
const btn = (w, label) => w.findAll("button").find((b) => b.text().includes(label))

describe("CliCard.vue", () => {
  beforeEach(() => vi.clearAllMocks())

  it("always says Python 3 is required", async () => {
    for (const s of [{}, { installed: true, version: "1.0.0" }, { installer: null }]) {
      const w = await mountWith(s)
      expect(w.text()).toContain("Requires Python 3")
    }
  })

  it("offers the install and says which installer it will use", async () => {
    const w = await mountWith()
    expect(btn(w, "Install command line")).toBeTruthy()
    expect(w.text()).toContain("Installs with pipx")
  })

  it("shows the installed version and an Update action", async () => {
    const w = await mountWith({ installed: true, version: "1.4.0" })
    expect(w.text()).toContain("Installed, version 1.4.0")
    expect(btn(w, "Update")).toBeTruthy()
  })

  it("with no Python, shows the manual command instead of an install button", async () => {
    const w = await mountWith({ installer: null })
    expect(btn(w, "Install command line")).toBeUndefined()
    expect(w.text()).toContain("pip install EchoVault-CLI")
  })

  it("installs once, then re-reads the status", async () => {
    const w = await mountWith({}, () => Promise.resolve({ ok: true }))
    await btn(w, "Install command line").trigger("click")
    await flushPromises()
    expect(window.api.cli.install).toHaveBeenCalledTimes(1)
    expect(window.api.cli.status).toHaveBeenCalledTimes(2)
    expect(w.text()).toContain("Open a new terminal")
  })

  it("reports a failed install", async () => {
    const w = await mountWith({}, () => Promise.resolve({ ok: false, code: "failed", message: "boom" }))
    await btn(w, "Install command line").trigger("click")
    await flushPromises()
    expect(w.find('[role="alert"]').text()).toContain("boom")
  })
})
