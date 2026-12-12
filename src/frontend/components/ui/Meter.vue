<template>
  <span class="meter" :class="{ paused: !active }" aria-hidden="true">
    <span
      v-for="n in bars"
      :key="n"
      class="bar"
      :style="{ animationDelay: `${(n * 137) % 400}ms`, animationDuration: `${620 + ((n * 83) % 340)}ms` }"
    ></span>
  </span>
</template>

<script setup>
defineProps({
  active: { type: Boolean, default: false },
  bars: { type: Number, default: 5 },
})
</script>

<style scoped>
.meter {
  display: inline-flex;
  align-items: flex-end;
  gap: 2px;
  height: 14px;
}

.bar {
  width: 3px;
  height: 100%;
  border-radius: 1px;
  background: linear-gradient(to top, var(--meter-low), var(--meter-mid) 70%, var(--meter-peak));
  transform-origin: bottom;
  animation: meter-bounce 800ms var(--ease-in-out) infinite;
}

.paused .bar {
  animation-play-state: paused;
  transform: scaleY(0.25);
}

:root[data-motion="reduced"] .bar {
  animation: none;
  transform: scaleY(0.6);
}

@media (prefers-reduced-motion: reduce) {
  .bar {
    animation: none;
    transform: scaleY(0.6);
  }
}
</style>
