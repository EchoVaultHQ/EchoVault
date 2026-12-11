<template>
  <div class="cover" :style="rootStyle">
    <Skeleton v-if="loading" class="cover-skeleton" height="100%" radius="0" />
    <img
      :src="displaySrc"
      :alt="alt"
      decoding="async"
      loading="lazy"
      draggable="false"
      @load="loading = false"
      @error="onError"
    />
  </div>
</template>

<script setup>
import { computed, ref, watch } from "vue"
import Skeleton from "./Skeleton.vue"
import fallback from "../../assets/images/default-cover.svg"

const props = defineProps({
  src: { type: String, default: "" },
  alt: { type: String, default: "" },
  size: { type: [Number, String], default: null },
  radius: { type: String, default: "md" }, // sm | md | lg | full
  sharedName: { type: String, default: "" },
})

const failed = ref(false)
const loading = ref(!!props.src)

watch(
  () => props.src,
  (s) => {
    failed.value = false
    loading.value = !!s
  }
)

const displaySrc = computed(() => (props.src && !failed.value ? props.src : fallback))

function onError() {
  failed.value = true
  loading.value = false
}

const rootStyle = computed(() => {
  const style = { borderRadius: `var(--radius-${props.radius})` }
  if (props.size != null) {
    const px = typeof props.size === "number" ? `${props.size}px` : props.size
    style.width = px
    style.height = px
  }
  if (props.sharedName) style.viewTransitionName = props.sharedName
  return style
})
</script>

<style scoped>
.cover {
  position: relative;
  aspect-ratio: 1;
  overflow: hidden;
  background: var(--surface-2);
  flex-shrink: 0;
}

.cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.cover-skeleton {
  position: absolute;
  inset: 0;
}
</style>
