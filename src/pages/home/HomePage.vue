<script setup lang="ts">
import { Wind } from '@lucide/vue'
</script>

<template>
  <main class="home">
    <Wind :size="82" :stroke-width="2.1" aria-hidden="true" />
    <h1>질풍노도</h1>
    <p>AI 노동상담</p>
  </main>
</template>

<style scoped lang="scss">
.home {
  min-height: 100dvh;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 16px;
  color: #9adbd3;
  background: var(--brand-navy);
  h1 {
    margin: 0;
    color: #f8fcff;
    font-size: 3.5rem;
    font-weight: 900;
    letter-spacing: -0.04em;
    line-height: 1.35;
  }
  p {
    margin: 0;
    color: #d1e4f5;
    font-size: 1.3125rem;
  }
}
</style>
