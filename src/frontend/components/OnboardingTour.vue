<template>
  <Teleport to="body">
    <div v-if="tour.active" class="tour" @keydown="onKey">
      <!-- The dim layer doubles as the spotlight: its shadow covers everything but the target. -->
      <Transition name="tour-fade" mode="out-in" appear>
        <span
          v-if="spot"
          :key="`spot-${tour.index}`"
          class="tour-spot"
          :style="{ left: spot.x + 'px', top: spot.y + 'px', width: spot.w + 'px', height: spot.h + 'px' }"
          aria-hidden="true"
        ></span>
        <span v-else :key="`dim-${tour.index}`" class="tour-dim" aria-hidden="true"></span>
      </Transition>

      <Transition name="tour-card" mode="out-in" appear @after-enter="focusPrimary">
        <div
          :key="tour.index"
          ref="cardEl"
          class="tour-card"
          :class="{ centered: !spot, welcome: !spot }"
          :style="cardStyle"
          role="dialog"
          aria-modal="true"
          :aria-labelledby="titleId"
          :aria-describedby="bodyId"
        >
          <h2 :id="titleId" class="tour-title" :class="spot ? 't-title' : 't-display-lg'">
            {{ t(`tour.${tour.step.id}.title`) }}
          </h2>
          <p :id="bodyId" class="tour-body">{{ body }}</p>

          <footer class="tour-foot">
            <span class="tour-count t-mono" :aria-label="t('tour.progress', { n: tour.index + 1, total: tour.steps.length })">
              {{ tour.index + 1 }} / {{ tour.steps.length }}
            </span>
            <div class="tour-actions">
              <BaseButton v-if="!tour.isLast" variant="ghost" size="sm" @click="tour.finish()">
                {{ t("tour.skip") }}
              </BaseButton>
              <BaseButton v-else variant="ghost" size="sm" @click="tour.finish()">
                {{ t("tour.done") }}
              </BaseButton>
              <BaseButton v-if="!tour.isFirst" size="sm" @click="tour.prev()">{{ t("common.back") }}</BaseButton>
              <BaseButton ref="primaryEl" variant="primary" size="sm" @click="onPrimary">
                {{ primaryLabel }}
              </BaseButton>
            </div>
          </footer>
        </div>
      </Transition>
    </div>
  </Teleport>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from "vue"
import { useI18n } from "vue-i18n"
import { useRouter } from "vue-router"
import BaseButton from "./ui/BaseButton.vue"
import { useTourStore } from "../store/tour.js"
import { useShortcutsStore } from "../store/shortcuts.js"
import { formatCombo } from "../utils/keyCombo.js"

const { t } = useI18n()
const router = useRouter()
const tour = useTourStore()
const shortcuts = useShortcutsStore()

const uid = useId()
const titleId = `tour-title-${uid}`
const bodyId = `tour-body-${uid}`

const cardEl = ref(null)
const primaryEl = ref(null)
const spot = ref(null) // { x, y, w, h } in viewport px, or null when the step has no usable target
const cardPos = ref(null) // { left, top }
let returnTo = null

const PAD = 6 // breathing room around the target
const GAP = 14 // space between target and card
const EDGE = 12 // minimum distance from the window edge
const CARD_W = 344

const body = computed(() =>
  t(`tour.${tour.step.id}.body`, { search: formatCombo(shortcuts.keymap.focusSearch) || "/" }),
)
const primaryLabel = computed(() => {
  if (tour.isFirst) return t("tour.start")
  if (tour.isLast) return t("tour.addMusic")
  return t("tour.next")
})

const cardStyle = computed(() => (cardPos.value && spot.value ? { left: cardPos.value.left + "px", top: cardPos.value.top + "px" } : {}))

function findTarget(name) {
  if (!name) return null
  const el = document.querySelector(`[data-tour="${name}"]`)
  if (!el) return null
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0 ? r : null
}

function place() {
  const r = findTarget(tour.step.target)
  if (!r) {
    spot.value = null
    cardPos.value = null
    return
  }
  const s = { x: r.left - PAD, y: r.top - PAD, w: r.width + PAD * 2, h: r.height + PAD * 2 }
  spot.value = s

  const vw = window.innerWidth
  const vh = window.innerHeight
  const h = cardEl.value?.offsetHeight || 200
  let left
  let top
  switch (tour.step.placement) {
    case "top":
      left = s.x + s.w / 2 - CARD_W / 2
      top = s.y - h - GAP
      break
    case "bottom":
      left = s.x + s.w / 2 - CARD_W / 2
      top = s.y + s.h + GAP
      break
    default: // right
      left = s.x + s.w + GAP
      top = s.y + s.h / 2 - h / 2
  }
  cardPos.value = {
    left: Math.min(Math.max(EDGE, left), Math.max(EDGE, vw - CARD_W - EDGE)),
    top: Math.min(Math.max(EDGE, top), Math.max(EDGE, vh - h - EDGE)),
  }
}

async function refresh() {
  await nextTick()
  place()
  // The card is measured after it renders, so settle once more with its real height.
  await nextTick()
  place()
}

function focusPrimary() {
  primaryEl.value?.$el?.focus?.()
}

watch(
  () => [tour.active, tour.index],
  ([active]) => {
    if (active) {
      if (!returnTo) returnTo = document.activeElement
      window.addEventListener("resize", place)
      refresh()
    } else {
      window.removeEventListener("resize", place)
      spot.value = null
      returnTo?.focus?.()
      returnTo = null
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => window.removeEventListener("resize", place))

function onPrimary() {
  if (tour.isLast) {
    tour.finish()
    router.push("/media")
  } else {
    tour.next()
  }
}

// Escape ends the tour, arrows step through it, and Tab stays on the card.
function onKey(e) {
  if (e.key === "Escape") {
    e.preventDefault()
    e.stopPropagation()
    tour.finish()
  } else if (e.key === "ArrowRight") {
    e.preventDefault()
    if (!tour.isLast) tour.next()
  } else if (e.key === "ArrowLeft") {
    e.preventDefault()
    tour.prev()
  } else if (e.key === "Tab" && cardEl.value) {
    const focusable = [...cardEl.value.querySelectorAll("button:not(:disabled)")]
    if (!focusable.length) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }
}
</script>

<style scoped>
.tour {
  position: fixed;
  inset: 0;
  z-index: 1200;
}

/* Full-window dim for steps with nothing to point at. */
.tour-dim {
  position: absolute;
  inset: 0;
  background: color-mix(in srgb, var(--surface-0) 78%, transparent);
}

/* The hole: transparent itself, dimming everything around it. */
.tour-spot {
  position: absolute;
  border-radius: var(--radius-lg);
  box-shadow:
    0 0 0 1px var(--border-strong),
    0 0 0 100vmax color-mix(in srgb, var(--surface-0) 78%, transparent);
  pointer-events: none;
}

.tour-card {
  position: absolute;
  width: min(344px, calc(100vw - 24px));
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-4) var(--space-4) var(--space-3);
  border-radius: var(--radius-lg);
  background: var(--surface-2);
  box-shadow: var(--shadow-float), inset 0 0 0 1px var(--border-strong);
  color: var(--text-primary);
}

.tour-card.centered {
  inset: 0;
  margin: auto;
  height: fit-content;
  width: min(440px, calc(100vw - 32px));
  padding: var(--space-6) var(--space-6) var(--space-4);
  gap: var(--space-3);
}

.tour-title {
  margin: 0;
  color: var(--text-primary);
  text-wrap: balance;
}

.tour-body {
  margin: 0;
  max-width: 62ch;
  font-size: var(--font-size-sm);
  line-height: 1.55;
  color: var(--text-secondary);
  text-wrap: pretty;
}

.tour-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  margin-top: var(--space-3);
}

.tour-count {
  color: var(--text-tertiary);
  font-variant-numeric: tabular-nums;
}

.tour-actions {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

/* One authored moment: the spotlight and card cross-fade between stops. */
.tour-fade-enter-active,
.tour-fade-leave-active {
  transition: opacity var(--dur-fast) var(--ease-out);
}
.tour-fade-enter-from,
.tour-fade-leave-to {
  opacity: 0;
}

.tour-card-enter-active {
  transition: opacity var(--dur-base) var(--ease-out), transform var(--dur-base) var(--ease-out);
}
.tour-card-leave-active {
  transition: opacity var(--dur-instant) var(--ease-out);
}
.tour-card-enter-from {
  opacity: 0;
  transform: translateY(6px);
}
.tour-card-leave-to {
  opacity: 0;
}
</style>
