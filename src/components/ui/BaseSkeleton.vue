<script setup lang="ts">
withDefaults(
  defineProps<{
    width?: string
    height?: string
    radius?: string
  }>(),
  {
    width: '100%',
    height: '1rem',
    radius: 'var(--radius-control)',
  },
)
</script>

<template>
  <div class="base-skeleton" aria-hidden="true" :style="{ width, height, borderRadius: radius }" />
</template>

<style scoped lang="scss">
.base-skeleton {
  background-color: var(--skeleton);
  animation: skeleton-pulse calc(var(--motion-normal) * 4) var(--motion-ease) infinite alternate;
}

@keyframes skeleton-pulse {
  to {
    opacity: 0.65;
  }
}

@media (prefers-reduced-motion: reduce) {
  .base-skeleton {
    animation: none;
  }
}
</style>
