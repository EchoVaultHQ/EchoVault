import { describe, it, expect, beforeEach, vi } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { useTourStore, TOUR_STORAGE_KEY, TOUR_STEPS } from "./tour.js"

describe("useTourStore", () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    window.api.getFolders = vi.fn().mockResolvedValue([])
  })

  it("steps forward and back within bounds", () => {
    const tour = useTourStore()
    tour.start()
    tour.prev()
    expect(tour.index).toBe(0)
    for (let i = 0; i < TOUR_STEPS.length + 3; i++) tour.next()
    expect(tour.isLast).toBe(true)
    tour.prev()
    expect(tour.index).toBe(TOUR_STEPS.length - 2)
  })

  it("remembers that it was finished", () => {
    const tour = useTourStore()
    tour.start()
    tour.finish()
    expect(tour.active).toBe(false)
    expect(localStorage.getItem(TOUR_STORAGE_KEY)).toBe("1")
  })

  it("auto-starts on a first launch with an empty library", async () => {
    const tour = useTourStore()
    expect(await tour.maybeAutoStart()).toBe(true)
    expect(tour.active).toBe(true)
  })

  it("does not auto-start once seen", async () => {
    localStorage.setItem(TOUR_STORAGE_KEY, "1")
    const tour = useTourStore()
    expect(await tour.maybeAutoStart()).toBe(false)
    expect(tour.active).toBe(false)
  })

  it("treats an existing library as an existing user and stays quiet", async () => {
    window.api.getFolders = vi.fn().mockResolvedValue([{ path: "/music" }])
    const tour = useTourStore()
    expect(await tour.maybeAutoStart()).toBe(false)
    expect(localStorage.getItem(TOUR_STORAGE_KEY)).toBe("1")
  })

  it("can be replayed after it was seen", () => {
    localStorage.setItem(TOUR_STORAGE_KEY, "1")
    const tour = useTourStore()
    tour.start()
    expect(tour.active).toBe(true)
    expect(tour.index).toBe(0)
  })
})
