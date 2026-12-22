<script setup lang="ts">
import { RouterLink } from 'vue-router'
import BrandSignature from '@/components/common/BrandSignature.vue'
</script>
<template>
  <main class="forbidden-page">
    <BrandSignature compact />
    <h1>접근 권한이 없습니다</h1>
    <p>403 · 관리자만 확인할 수 있는 화면입니다.</p>
    <RouterLink :to="{ name: 'chat' }">상담으로 돌아가기</RouterLink>
  </main>
</template>
<style scoped lang="scss">
.forbidden-page {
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
