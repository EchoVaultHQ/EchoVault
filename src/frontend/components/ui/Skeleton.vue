<template>
  <span class="skeleton" aria-hidden="true" :style="{ width, height, borderRadius: radius }"></span>
</template>

<script setup>
defineProps({
  width: { type: String, default: "100%" },
  height: { type: String, default: "1em" },
  radius: { type: String, default: "var(--radius-sm)" },
})
</script>

<style scoped>
.skeleton {
  position: relative;
  display: block;
  overflow: hidden;
  background: var(--surface-2);
}

.skeleton::after {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--text-primary) 8%, transparent), transparent);
  animation: shimmer 1.4s var(--ease-in-out) infinite;
}

:root[data-motion="reduced"] .skeleton::after {
  animation: none;
}

@media (prefers-reduced-motion: reduce) {
  .skeleton::after {
    animation: none;
  }
}
</style>
