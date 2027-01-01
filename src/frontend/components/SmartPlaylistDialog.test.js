import { flushPromises } from "@vue/test-utils"
import { describe, expect, it } from "vitest"
import SmartPlaylistDialog from "./SmartPlaylistDialog.vue"
import { chooseOption, mountWithPlugins } from "../test-helpers.js"

const mount = (initial) => mountWithPlugins(SmartPlaylistDialog, { props: { open: true, initial } })

describe("SmartPlaylistDialog", () => {
  it("saves a new playlist only once the name and value are filled", async () => {
    const wrapper = mount({})
    await wrapper.get("form").trigger("submit")
    expect(wrapper.emitted("save")).toBeUndefined()

    await wrapper.get('input[name="name"]').setValue("Jazz")
    await wrapper.get('input[name="value"]').setValue(" Jazz ")
    await wrapper.get("form").trigger("submit")
    expect(wrapper.emitted("save")[0][0]).toEqual({
      id: undefined,
      name: "Jazz",
      rules: { match: "all", sort: "title", limit: 0, rules: [{ field: "genre", op: "is", value: "Jazz" }] },
    })
  })

  it("offers the library's genres in a dropdown", async () => {
    window.api.getGenres.mockResolvedValueOnce(["Blues", "Jazz"])
    const wrapper = mount({})
    await flushPromises()
    await wrapper.get('input[name="name"]').setValue("Blue")
    await chooseOption(wrapper.get('[data-value="genre"]'), "Blues")
    await wrapper.get("form").trigger("submit")
    expect(wrapper.emitted("save")[0][0].rules.rules).toEqual([{ field: "genre", op: "is", value: "Blues" }])
  })

  it("edits an existing one without losing its spec", async () => {
    const rules = { match: "any", sort: "plays", limit: 25, rules: [{ field: "plays", op: "gte", value: "3" }] }
    const wrapper = mount({ id: 4, name: "Often", rules })
    await wrapper.get("form").trigger("submit")
    expect(wrapper.emitted("save")[0][0]).toEqual({ id: 4, name: "Often", rules })
  })
})
