import { describe, it, expect } from "vitest"
import { mount, flushPromises } from "@vue/test-utils"
import ShaderBackground from "./ShaderBackground.vue"
import { FRAGMENTS, VARIANTS, VERTEX } from "../../utils/shaders.js"

describe("ShaderBackground", () => {
  it("renders nothing when WebGL is unavailable (jsdom) instead of throwing", async () => {
    const w = mount(ShaderBackground, { props: { variant: "clouds" } })
    await flushPromises()
    expect(w.find("canvas").exists()).toBe(false)
  })
})

describe("shader sources", () => {
  it("ships clouds, rings and aurora, each with main() and the shared uniforms", () => {
    expect(VARIANTS.sort()).toEqual(["aurora", "clouds", "rings"])
    for (const v of VARIANTS) {
      expect(FRAGMENTS[v]).toContain("void main()")
      for (const u of ["u_res", "u_time", "u_color", "u_intensity"]) expect(FRAGMENTS[v]).toContain(u)
    }
    expect(VERTEX).toContain("a_pos")
  })
})

describe("shaderEngine", () => {
  it("reports unsupported without WebGL and never throws", async () => {
    const { engineSupported, renderTo, warmUp, _reset } = await import("../../utils/shaderEngine.js")
    _reset()
    expect(engineSupported()).toBe(false)
    expect(() => warmUp()).not.toThrow()
    expect(renderTo({}, "clouds", 64, 64, 0, [1, 1, 1], 0.5)).toBe(false)
  })
})
