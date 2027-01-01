import "../store/player.audio-mocks.js"
import { flushPromises } from "@vue/test-utils"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { createPinia, setActivePinia } from "pinia"
import TagEditor from "./TagEditor.vue"
import { useTagEditorStore } from "../store/tagEditor.js"
import { mountWithPlugins } from "../test-helpers.js"

const song = (id, extra) => ({ id, file_path: `/m/${id}.flac`, title: `T${id}`, artist: "A", album: "X", year: 0, ...extra })

async function open(tracks) {
  window.api.editTags = vi.fn().mockResolvedValue({ updated: tracks, failed: [] })
  const wrapper = mountWithPlugins(TagEditor)
  useTagEditorStore().show(tracks)
  await flushPromises()
  return wrapper
}

describe("TagEditor", () => {
  beforeEach(() => setActivePinia(createPinia()))

  it("sends only the fields that were changed", async () => {
    const wrapper = await open([song(1)])
    await wrapper.get('input[name="genre"]').setValue("Jazz")
    await wrapper.get("form").trigger("submit")
    await flushPromises()
    expect(window.api.editTags).toHaveBeenCalledWith([1], { genre: "Jazz" })
    expect(wrapper.find("form").exists()).toBe(false)
  })

  it("updates the edited song in place", async () => {
    const shown = song(1)
    const wrapper = await open([shown])
    window.api.editTags.mockResolvedValue({ updated: [{ ...shown, genre: "Jazz" }], failed: [] })
    await wrapper.get('input[name="genre"]').setValue("Jazz")
    await wrapper.get("form").trigger("submit")
    await flushPromises()
    expect(shown.genre).toBe("Jazz")
  })

  it("offers shared fields only for several songs, and skips ones it cannot edit", async () => {
    const wrapper = await open([song(1), song(2, { artist: "B" }), song(3, { server_id: 1 })])
    expect(wrapper.find('input[name="title"]').exists()).toBe(false)
    await wrapper.get('input[name="year"]').setValue("1999")
    await wrapper.get("form").trigger("submit")
    expect(window.api.editTags).toHaveBeenCalledWith([1, 2], { year: "1999" })
  })
})
