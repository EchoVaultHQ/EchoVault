<!-- The team section of the product page (docs/). Rebuild with `npm run team:build`. -->
<script setup>
import { onBeforeUnmount, onMounted, ref } from "vue"

defineProps({ members: { type: Array, required: true } })

const root = ref(null)
const shown = ref(!("IntersectionObserver" in window))
let observer
onMounted(() => {
  if (shown.value) return
  observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return
    shown.value = true
    observer.disconnect()
  })
  observer.observe(root.value)
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <ul ref="root" class="team-grid" :class="{ shown }">
    <li v-for="(member, i) in members" :key="member.url" :style="{ '--i': i }">
      <img :src="member.image" alt="" width="192" height="192" loading="lazy" />
      <strong>{{ member.name }}</strong>
      <a :href="member.url" target="_blank" rel="noopener" :aria-label="`${member.name}, website (opens in a new tab)`">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10" /><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" /><path d="M2 12h20" />
        </svg>
      </a>
    </li>
  </ul>
</template>

<style>
.team-grid { list-style: none; display: flex; flex-wrap: wrap; justify-content: center; gap: 2.5rem 1.5rem; }
.team-grid li { width: 192px; display: flex; flex-direction: column; align-items: center; gap: .75rem; text-align: center;
  opacity: 0; transform: translateY(40px);
  transition: opacity .8s cubic-bezier(.21, .47, .32, .98), transform .8s cubic-bezier(.21, .47, .32, .98);
  transition-delay: calc(var(--i) * 100ms); }
.team-grid.shown li { opacity: 1; transform: none; }
.team-grid img { width: 100%; height: auto; border-radius: var(--radius-lg); transition: filter .3s; }
.team-grid li:hover img { filter: grayscale(1); }
.team-grid strong { font-size: var(--fs-title); font-weight: 600; overflow-wrap: anywhere; }
.team-grid a { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 50%; color: var(--text-primary); }
.team-grid a:hover { background: var(--surface-3); }
@media (prefers-reduced-motion: reduce) { .team-grid li { opacity: 1; transform: none; transition: none; } }
</style>
