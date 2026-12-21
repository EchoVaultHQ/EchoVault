<template>
  <div class="skeletons" :class="`is-${kind}`" aria-hidden="true">
    <template v-if="kind === 'shelf'">
      <div v-for="s in count" :key="s" class="shelf-sk" :style="{ '--i': s - 1 }">
        <Skeleton width="160px" height="1.1em" />
        <div class="row">
          <div v-for="n in 7" :key="n" class="card">
            <Skeleton height="auto" radius="var(--radius-md)" class="art" />
            <Skeleton width="72%" height="0.9em" />
            <Skeleton width="48%" height="0.75em" />
          </div>
        </div>
      </div>
    </template>

    <template v-else-if="kind === 'tracks'">
      <div v-for="n in count" :key="n" class="track" :style="{ '--i': n - 1 }">
        <Skeleton width="16px" height="0.8em" class="idx" />
        <Skeleton width="44px" height="44px" radius="var(--radius-sm)" />
        <div class="lines">
          <Skeleton :width="`${48 + ((n * 17) % 30)}%`" height="0.9em" />
          <Skeleton :width="`${26 + ((n * 11) % 20)}%`" height="0.7em" />
        </div>
        <Skeleton width="36px" height="0.8em" class="dur" />
      </div>
    </template>

    <div v-else class="grid">
      <div v-for="n in count" :key="n" class="card" :style="{ '--i': n - 1 }">
        <Skeleton height="auto" radius="var(--radius-md)" class="art" />
        <Skeleton width="70%" height="0.9em" />
        <Skeleton width="45%" height="0.75em" />
      </div>
    </div>
  </div>
</template>

<script setup>
import Skeleton from "./ui/Skeleton.vue"

defineProps({
  kind: { type: String, default: "grid" }, // shelf | tracks | grid
  count: { type: Number, default: 8 },
})
</script>

<style scoped>
.skeletons {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
}

.shelf-sk {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  animation: rise-in var(--dur-slow) var(--ease-out) backwards;
  animation-delay: calc(var(--i, 0) * 70ms);
}

.row {
  display: flex;
  gap: var(--space-4);
  overflow: hidden;
}

.card {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  flex: none;
  width: 170px;
  animation: rise-in var(--dur-slow) var(--ease-out) backwards;
  animation-delay: calc(var(--i, 0) * 45ms);
}

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
  gap: var(--space-4);
}

.grid .card {
  width: auto;
}

.art {
  aspect-ratio: 1;
}

.is-tracks {
  gap: 0;
}

.track {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  min-height: 60px;
  padding: 0 var(--space-4);
  animation: rise-in var(--dur-slow) var(--ease-out) backwards;
  animation-delay: calc(var(--i, 0) * 40ms);
}

.idx {
  margin-right: var(--space-2);
}

.lines {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 6px;
}

.dur {
  margin-left: auto;
}
</style>
