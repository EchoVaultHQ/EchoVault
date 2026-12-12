<template>
  <div class="setting-card">
    <div class="setting-label">
      <slot name="icon" />
      <div>
        <h3>{{ title }}</h3>
        <p v-if="description">{{ description }}</p>
      </div>
      <slot name="actions" />
    </div>
    <slot />
  </div>
</template>

<script setup>
defineProps({
  title: { type: String, required: true },
  description: { type: String, default: "" },
})
</script>

<style scoped>
.setting-card {
  background: var(--surface-1);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-raised);
  padding: var(--space-4) var(--space-5);
  margin-bottom: var(--space-3);
  transition: transform var(--dur-base) var(--ease-out), box-shadow var(--dur-base) var(--ease-out);
}

.setting-card:hover {
  transform: translateY(-2px);
  box-shadow: var(--shadow-float);
}

.setting-label {
  display: flex;
  align-items: flex-start;
  gap: var(--space-3);
  margin-bottom: var(--space-3);
}

/* icon becomes a tinted chip */
.setting-label :deep(svg) {
  box-sizing: content-box;
  padding: 8px;
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--accent) 14%, var(--surface-0));
  color: var(--accent);
  flex-shrink: 0;
}

.setting-label h3 {
  font-size: var(--font-size-base);
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: -0.01em;
  color: var(--text-primary);
  margin: 0 0 0.25rem 0;
}

.setting-label p {
  font-size: 0.8125rem;
  line-height: 1.5;
  color: var(--text-secondary);
  margin: 0;
}

.setting-label > :last-child:not(div) {
  margin-left: auto;
  align-self: center;
}
</style>
