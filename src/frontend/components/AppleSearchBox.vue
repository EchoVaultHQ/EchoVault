<template>
  <form class="apple-search" role="search" @submit.prevent="submit(query)">
    <div class="box" :class="{ open: showList }">
      <Search class="icon" :size="16" aria-hidden="true" />
      <input
        ref="inputEl"
        v-model="query"
        type="search"
        class="input"
        role="combobox"
        :aria-label="t('apple.searchButton')"
        :aria-expanded="showList ? 'true' : 'false'"
        aria-controls="apple-suggestions"
        aria-autocomplete="list"
        :aria-activedescendant="active >= 0 ? `apple-sug-${active}` : undefined"
        :placeholder="t('apple.searchPlaceholder')"
        autocomplete="off"
        @input="onInput"
        @focus="focused = true"
        @blur="onBlur"
        @keydown="onKeydown"
      />
      <button v-if="query" type="button" class="clear" :aria-label="t('search.clear')" @click="clear">
        <X :size="14" />
      </button>
    </div>

    <ul v-if="showList" id="apple-suggestions" class="list" role="listbox" :aria-label="t('apple.suggestions')">
      <li
        v-for="(s, i) in suggestions"
        :id="`apple-sug-${i}`"
        :key="s"
        class="option"
        :class="{ active: i === active }"
        role="option"
        :aria-selected="i === active ? 'true' : 'false'"
        @mousedown.prevent="submit(s)"
        @mousemove="active = i"
      >
        <Search :size="14" aria-hidden="true" />
        <span>{{ s }}</span>
      </li>
    </ul>
  </form>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref } from "vue"
import { useI18n } from "vue-i18n"
import { Search, X } from "@lucide/vue"

const emit = defineEmits(["submit", "clear"])
const { t } = useI18n()

const query = ref("")
const suggestions = ref([])
const active = ref(-1)
const focused = ref(false)
const inputEl = ref(null)
let timer = null
let seq = 0

const showList = computed(() => focused.value && suggestions.value.length > 0)

function onInput() {
  clearTimeout(timer)
  active.value = -1
  const q = query.value.trim()
  if (q.length < 2) {
    suggestions.value = []
    return
  }
  timer = setTimeout(async () => {
    const mine = ++seq
    try {
      const list = await window.api.apple.getSuggestions(q)
      if (mine === seq) suggestions.value = (list || []).slice(0, 7)
    } catch {
      if (mine === seq) suggestions.value = []
    }
  }, 180)
}

function submit(value) {
  const q = String(value || "").trim()
  if (!q) return
  query.value = q
  clearTimeout(timer)
  seq++
  suggestions.value = []
  active.value = -1
  emit("submit", q)
}

function clear() {
  query.value = ""
  suggestions.value = []
  active.value = -1
  emit("clear")
  nextTick(() => inputEl.value?.focus())
}

function onKeydown(e) {
  if (e.key === "ArrowDown" && suggestions.value.length) {
    e.preventDefault()
    active.value = (active.value + 1) % suggestions.value.length
  } else if (e.key === "ArrowUp" && suggestions.value.length) {
    e.preventDefault()
    active.value = (active.value - 1 + suggestions.value.length) % suggestions.value.length
  } else if (e.key === "Enter" && active.value >= 0) {
    e.preventDefault()
    submit(suggestions.value[active.value])
  } else if (e.key === "Escape") {
    if (suggestions.value.length) suggestions.value = []
    else clear()
  }
}

function onBlur() {
  focused.value = false
}

function focus() {
  inputEl.value?.focus()
}

onBeforeUnmount(() => clearTimeout(timer))
defineExpose({ focus })
</script>

<style scoped>
.apple-search {
  position: relative;
  max-width: 560px;
  width: 100%;
}

.box {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: 0.5rem 1rem;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-full);
  background: var(--surface-2);
  color: var(--text-primary);
  box-shadow: var(--shadow-raised);
  transition: border-color var(--dur-fast) var(--ease-out);
}

.box:focus-within {
  border-color: var(--border-strong);
}

.icon {
  flex: none;
  color: var(--text-tertiary);
}

.input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  color: var(--text-primary);
  font-size: 0.9rem;
}

.input::-webkit-search-cancel-button {
  display: none;
}

.clear {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  color: var(--text-secondary);
  cursor: pointer;
}

.clear:hover {
  background: var(--surface-3);
  color: var(--text-primary);
}

.list {
  position: absolute;
  z-index: 20;
  top: calc(100% + var(--space-2));
  left: 0;
  right: 0;
  margin: 0;
  padding: var(--space-1);
  list-style: none;
  border-radius: var(--radius-lg);
  background: var(--surface-2);
  box-shadow: var(--shadow-float);
  backdrop-filter: var(--glass-blur);
  animation: rise-in var(--dur-base) var(--ease-out) backwards;
}

.option {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-md);
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  cursor: pointer;
}

.option.active {
  background: var(--surface-3);
  color: var(--text-primary);
}
</style>
