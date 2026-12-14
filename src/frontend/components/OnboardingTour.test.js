import { describe, it, expect, beforeEach, afterEach } from "vitest"
import { setActivePinia, createPinia } from "pinia"
import { mount, flushPromises } from "@vue/test-utils"
import { createTestRouter, createTestI18n } from "../test-helpers.js"
import OnboardingTour from "./OnboardingTour.vue"
import { useTourStore, TOUR_STORAGE_KEY, TOUR_STEPS } from "../store/tour.js"

const body = () => document.body

async function setup() {
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = createTestRouter([
    { path: "/", component: { template: "<div/>" } },
    { path: "/media", component: { template: "<div/>" } },
  ])
  router.push("/")
  await router.isReady()
  const wrapper = mount(OnboardingTour, { global: { plugins: [router, pinia, createTestI18n()] } })
  return { wrapper, router, tour: useTourStore() }
}

const click = async (label) => {
  const btn = [...body().querySelectorAll(".tour button")].find((b) => b.textContent.trim() === label)
  if (!btn) throw new Error(`no "${label}" button`)
  btn.click()
  await flushPromises()
  await new Promise((r) => setTimeout(r, 0))
}

describe("OnboardingTour", () => {
  let wrapper
  beforeEach(() => {
    localStorage.clear()
    window.api.platform = "linux"
  })
  afterEach(() => {
    wrapper?.unmount()
    document.body.innerHTML = ""
  })

  it("renders nothing until started", async () => {
    ;({ wrapper } = await setup())
    expect(body().querySelector(".tour")).toBeNull()
  })

  it("opens on the welcome step as a labelled dialog", async () => {
    let tour
    ;({ wrapper, tour } = await setup())
    tour.start()
    await flushPromises()
    const dialog = body().querySelector('[role="dialog"]')
    expect(dialog).not.toBeNull()
    expect(dialog.textContent).toContain("Welcome to EchoVault")
    expect(dialog.getAttribute("aria-labelledby")).toBeTruthy()
  })

  it("steps through every stop and shows the progress", async () => {
    let tour
    ;({ wrapper, tour } = await setup())
    tour.start()
    await flushPromises()
    await click("Show me around")
    expect(tour.index).toBe(1)
    expect(body().querySelector(".tour-count").textContent).toContain(`2 / ${TOUR_STEPS.length}`)
    await click("Back")
    expect(tour.index).toBe(0)
  })

  it("falls back to a centred card when a target is not on screen", async () => {
    let tour
    ;({ wrapper, tour } = await setup())
    tour.start()
    tour.next() // targets [data-tour=folders], which does not exist in this test
    await flushPromises()
    expect(body().querySelector(".tour-spot")).toBeNull()
    expect(body().querySelector(".tour-card.centered")).not.toBeNull()
  })

  it("skip closes the tour and remembers it", async () => {
    let tour
    ;({ wrapper, tour } = await setup())
    tour.start()
    await flushPromises()
    await click("Skip tour")
    expect(tour.active).toBe(false)
    expect(localStorage.getItem(TOUR_STORAGE_KEY)).toBe("1")
  })

  it("Escape ends the tour", async () => {
    let tour
    ;({ wrapper, tour } = await setup())
    tour.start()
    await flushPromises()
    body().querySelector(".tour").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    await flushPromises()
    expect(tour.active).toBe(false)
  })

  it("the last step hands off to the library folders", async () => {
    let tour, router
    ;({ wrapper, tour, router } = await setup())
    tour.start()
    for (let i = 0; i < TOUR_STEPS.length - 1; i++) tour.next()
    await flushPromises()
    await new Promise((r) => setTimeout(r, 0))
    await click("Add my music")
    expect(tour.active).toBe(false)
    expect(router.currentRoute.value.path).toBe("/media")
  })

  it("spotlights a target that is on screen", async () => {
    const el = document.createElement("div")
    el.setAttribute("data-tour", "folders")
    el.getBoundingClientRect = () => ({ left: 10, top: 100, width: 40, height: 80, right: 50, bottom: 180 })
    document.body.appendChild(el)
    let tour
    ;({ wrapper, tour } = await setup())
    tour.start()
    tour.next()
    await flushPromises()
    await new Promise((r) => setTimeout(r, 0))
    const spot = body().querySelector(".tour-spot")
    expect(spot).not.toBeNull()
    expect(spot.style.width).toBe("52px") // target plus 6px padding each side
  })
})
