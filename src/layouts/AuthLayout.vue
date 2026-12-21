<script setup lang="ts">
import { Wind } from '@lucide/vue'
import BrandSignature from '@/components/common/BrandSignature.vue'
</script>
<template>
  <main class="auth">
    <div class="identity">
      <BrandSignature />
      <Wind class="breeze" aria-hidden="true" :stroke-width="0.68" />
    </div>
    <div class="content">
      <div class="panel"><slot /></div>
    </div>
  </main>
</template>
<style scoped lang="scss">
.auth {
  display: grid;
  grid-template-columns: minmax(320px, 41.18%) minmax(0, 1fr);
  min-height: 100dvh;
}
.identity {
  position: relative;
  isolation: isolate;
  display: grid;
  place-items: center;
  overflow: hidden;
  background: var(--brand-navy);
}
.breeze {
  position: absolute;
  z-index: -1;
  left: -37.5%;
  top: calc(50% + 6px);
  width: min(150%, 100vh);
  height: auto;
  color: var(--brand-teal);
  opacity: 0.52;
}
.content {
  padding: 48px var(--space-6);
  display: grid;
  place-items: center;
}
.panel {
  width: min(100%, 404px);
  min-width: 0;
}
@media (max-width: 767px) {
  .auth {
    display: flex;
    flex-direction: column;
  }
  .identity {
    padding: var(--space-6);
    min-height: 144px;
  }
  .identity :deep(.signature) {
    font-size: 1.75rem;
    gap: var(--space-1);
  }
  .identity :deep(.signature svg) {
    width: 40px;
    height: 40px;
  }
  .identity :deep(small) {
    font-size: var(--type-label);
  }
  .breeze {
    width: 260px;
    left: -156px;
    top: 8px;
  }
  .content {
    padding: var(--space-8) var(--space-5);
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
