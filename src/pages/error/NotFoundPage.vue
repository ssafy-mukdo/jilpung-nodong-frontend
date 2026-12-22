<script setup lang="ts">
import { RouterLink } from 'vue-router'
import BrandSignature from '@/components/common/BrandSignature.vue'
</script>

<template>
  <main class="not-found-page">
    <BrandSignature compact />
    <h1>페이지를 찾을 수 없습니다</h1>
    <p>404 오류입니다. 주소를 다시 확인해 주세요.</p>
    <RouterLink :to="{ name: 'home' }">홈으로 돌아가기</RouterLink>
  </main>
</template>

<style scoped lang="scss">
.not-found-page {
  max-inline-size: 640px;
  margin: 12vh auto;
  padding: var(--space-8);

  h1 {
    margin-block: 64px var(--space-4);
    font-size: var(--type-heading);
  }

  p {
    color: var(--text-secondary);
  }

  a {
    display: inline-flex;
    align-items: center;
    min-block-size: 44px;
    color: var(--brand-blue);
    text-underline-offset: 4px;
  }
}
</style>
