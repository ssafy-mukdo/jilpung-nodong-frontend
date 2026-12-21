<script setup lang="ts">
import BrandSignature from '@/components/common/BrandSignature.vue'
import { RouterLink } from 'vue-router'
</script>
<template>
  <main class="home">
    <BrandSignature heading />
    <RouterLink class="signup" to="/signup">회원가입</RouterLink>
  </main>
</template>
<style scoped lang="scss">
.home {
  min-height: 100dvh;
  display: grid;
  align-content: center;
  gap: var(--space-8);
  place-items: center;
  background: var(--brand-navy);
}
.signup {
  display: grid;
  place-items: center;
  min-height: var(--control-height);
  width: min(240px, 90%);
  background: var(--brand-mint);
  color: var(--text-primary);
  font-weight: 700;
  text-decoration: none;
  border-radius: var(--radius-control);
  transition: background-color var(--motion-fast) var(--motion-ease);
  &:hover {
    background: var(--selected);
  }
  &:focus-visible {
    outline-color: var(--on-brand);
  }
}
</style>
