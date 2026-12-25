<template>
  <img v-if="mark?.src" :src="mark.src" alt="" class="brand-mark" :class="{ off: !on }" :style="box" />
  <svg
    v-else-if="mark"
    viewBox="0 0 24 24"
    class="brand-mark path"
    :class="{ off: !on }"
    :style="[box, { '--brand': mark.color }]"
    aria-hidden="true"
  >
    <path :d="mark.path" />
  </svg>
  <Server v-else :size="size" aria-hidden="true" />
</template>

<script setup>
import { computed } from "vue"
import { Server } from "@lucide/vue"
import { BRAND_MARKS } from "../settings/brandMarks.js"

const props = defineProps({
  type: { type: String, required: true },
  size: { type: Number, default: 20 },
  on: { type: Boolean, default: true }, // false: grey, for a service not connected
})

const mark = computed(() => BRAND_MARKS[props.type])
const box = computed(() => ({ width: `${props.size}px`, height: `${props.size}px` }))
</script>

<style scoped>
.brand-mark {
  flex: none;
}

.path {
  fill: currentColor;
  color: var(--brand);
}

.path.off {
  color: var(--text-secondary);
}

img.off {
  filter: grayscale(1);
  opacity: 0.6;
}
</style>
