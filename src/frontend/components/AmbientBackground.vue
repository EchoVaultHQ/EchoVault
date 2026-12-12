<template>
  <div class="ambient" :class="{ on }" aria-hidden="true">
    <ShaderBackground v-if="on" variant="clouds" color-var="--album-accent" :intensity="0.22" :fade="false" />
  </div>
</template>

<script setup>
import ShaderBackground from "./ui/ShaderBackground.vue"
import { computed } from "vue"
import { useDynamicColorStore } from "../store/dynamicColor.js"

const store = useDynamicColorStore()
const on = computed(() => store.ambientEnabled && !!store.palette)
</script>

<style scoped>
.ambient {
  position: absolute;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  opacity: 0;
  transition: opacity var(--dur-hero) var(--ease-out);
  background:
    radial-gradient(
      70% 55% at 78% -5%,
      color-mix(in srgb, var(--album-accent) 26%, transparent),
      transparent 70%
    ),
    radial-gradient(
      55% 45% at -5% 105%,
      color-mix(in srgb, var(--album-accent) 12%, transparent),
      transparent 70%
    );
}

.ambient.on {
  opacity: 1;
}
</style>
