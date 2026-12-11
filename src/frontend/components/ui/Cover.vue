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
import { thumbUrl } from "../../utils/thumbUrl.js"
import fallback from "../../assets/images/default-cover.svg"

const props = defineProps({
  src: { type: String, default: "" },
  alt: { type: String, default: "" },
  size: { type: [Number, String], default: null },
  radius: { type: String, default: "md" }, // sm | md | lg | full
  sharedName: { type: String, default: "" },
  thumbWidth: { type: Number, default: 0 }, // > 0: request a cached thumbnail of this width
})

// Failure ladder: 0 = thumbnail (if requested), 1 = full image, 2 = default cover
const stage = ref(0)
const loading = ref(!!props.src)

watch(
  () => props.src,
  (s) => {
    stage.value = 0
    loading.value = !!s
  }
)

const displaySrc = computed(() => {
  if (!props.src) return fallback
  const first = props.thumbWidth > 0 ? 0 : 1
  const stg = Math.max(stage.value, first)
  if (stg === 0) return thumbUrl(props.src, props.thumbWidth)
  if (stg === 1) return props.src
  return fallback
})

function onError() {
  const first = props.thumbWidth > 0 ? 0 : 1
  stage.value = Math.min(2, Math.max(stage.value, first) + 1)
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
