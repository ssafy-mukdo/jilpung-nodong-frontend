<script setup lang="ts">
import { Wind } from '@lucide/vue'
defineProps<{ compact?: boolean; heading?: boolean }>()
</script>
<template>
  <div class="signature" :class="{ 'signature--compact': compact }">
    <Wind aria-hidden="true" :stroke-width="2.1" />
    <component :is="heading ? 'h1' : 'span'" class="name">질풍노도</component>
    <small v-if="!compact">AI 노동상담</small>
  </div>
</template>
<style scoped lang="scss">
.signature {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-4);
  font-weight: 900;
  font-size: 3.5rem;
  line-height: 1.35;
  color: var(--on-brand);
  letter-spacing: -0.04em;
  .name {
    font: inherit;
    margin: 0;
  }
  svg {
    color: var(--brand-mint);
    width: 82px;
    height: 82px;
  }
  small {
    font-size: var(--type-title);
    color: var(--on-brand-muted);
    font-weight: 500;
    letter-spacing: -0.015em;
  }
  &--compact {
    flex-direction: row;
    gap: 10px;
    font-size: 1.5rem;
    color: var(--brand-navy);
    svg {
      width: 33px;
      height: 33px;
      color: var(--selected-text);
    }
  }
}
</style>
