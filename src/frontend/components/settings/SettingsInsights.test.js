import { flushPromises, mount } from "@vue/test-utils"
import { describe, expect, it } from "vitest"
import { createI18n } from "vue-i18n"
import en from "../../../locales/en.json"
import SettingsInsights from "./SettingsInsights.vue"

const i18n = createI18n({ legacy: false, locale: "en", messages: { en } })

describe("SettingsInsights", () => {
  it("switches the country lookup on", async () => {
    const wrapper = mount(SettingsInsights, { global: { plugins: [i18n] } })
    await flushPromises()
    await wrapper.get("[role=switch]").trigger("click")
    expect(window.api.analytics.setLookup).toHaveBeenCalledWith(true)
  })
})
