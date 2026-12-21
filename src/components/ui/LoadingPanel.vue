<script setup lang="ts">
import { ref, watch } from 'vue'
const props = withDefaults(defineProps<{ loading: boolean; label: string; delay?: number }>(), {
  delay: 180,
})
const showSkeleton = ref(false)
watch(
  () => props.loading,
  (pending, _, cleanup) => {
    showSkeleton.value = false
    if (!pending) return
    const timeout = globalThis.setTimeout(() => {
      showSkeleton.value = true
    }, props.delay)
    cleanup(() => globalThis.clearTimeout(timeout))
  },
  { immediate: true },
)
</script>
<template>
  <section :aria-label="label" :aria-busy="loading">
    <slot v-if="!loading" />
    <div v-else-if="showSkeleton" aria-hidden="true"><slot name="skeleton" /></div>
  </section>
</template>
