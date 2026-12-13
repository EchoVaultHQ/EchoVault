import { createRouter, createWebHashHistory } from "vue-router"
import { createI18n } from "vue-i18n"
import { mount, shallowMount } from "@vue/test-utils"
import en from "../locales/en.json"

export function createTestRouter(routes = [{ path: "/:pathMatch(.*)*", component: { template: "<div/>" } }]) {
  return createRouter({ history: createWebHashHistory(), routes })
}

export function createTestI18n() {
  return createI18n({ legacy: false, locale: "en", fallbackLocale: "en", messages: { en } })
}

export function mountWithPlugins(Component, { router, shallow = false, ...options } = {}) {
  const fn = shallow ? shallowMount : mount
  return fn(Component, {
    ...options,
    global: {
      plugins: [router ?? createTestRouter(), createTestI18n()],
      ...options.global,
    },
  })
}

/**
 * Pick an option in a ui/Select by its visible label. The menu is teleported to
 * <body>, and earlier tests may leave their own menus behind, so use the last one.
 */
export async function chooseOption(trigger, label) {
  await trigger.trigger("click")
  const options = [...document.body.querySelectorAll('[role="option"]')]
  const hit = options.reverse().find((o) => o.textContent.trim() === label)
  if (!hit) throw new Error(`no option "${label}" in the open select`)
  hit.click()
  await new Promise((r) => setTimeout(r, 0))
}
