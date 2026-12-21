<script setup lang="ts">
import BrandSignature from '@/components/common/BrandSignature.vue'
import { RouterLink } from 'vue-router'
</script>
<template>
  <main class="home">
    <BrandSignature heading />
    <nav class="home-actions" aria-label="계정">
      <RouterLink class="signup" to="/signup">회원가입</RouterLink>
      <RouterLink class="login" to="/login">로그인</RouterLink>
    </nav>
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
.home-actions {
  display: grid;
  gap: var(--space-3);
  width: min(240px, 90%);
}
.signup,
.login {
  display: grid;
  place-items: center;
  min-height: var(--control-height);
  font-weight: 700;
  text-decoration: none;
  border-radius: var(--radius-control);
  transition: background-color var(--motion-fast) var(--motion-ease);
  &:focus-visible {
    outline-color: var(--on-brand);
  }
}
.signup {
  background: var(--brand-mint);
  color: var(--text-primary);
  &:hover {
    background: var(--selected);
  }
}
.login {
  border: 1px solid var(--on-brand-muted);
  color: var(--on-brand);
  &:hover {
    background: var(--brand-blue);
  }
}
</style>
