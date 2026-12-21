<script setup lang="ts">
import { RouterLink } from 'vue-router'
import AuthLayout from '@/layouts/AuthLayout.vue'

// T05 로그인 구현 전까지 회원가입 완료 여부만 전달한다.
const signupComplete = globalThis.history.state?.signupComplete === true
</script>

<template>
  <AuthLayout>
    <h1>{{ signupComplete ? '회원가입이 완료됐어요' : '로그인' }}</h1>
    <p>로그인 기능은 준비 중입니다.</p>
    <RouterLink :to="signupComplete ? '/' : '/signup'">
      {{ signupComplete ? '처음으로' : '회원가입' }}
    </RouterLink>
  </AuthLayout>
</template>
<style scoped lang="scss">
h1 {
  font-size: var(--type-heading);
  line-height: 1.4;
  margin: 0;
}
p {
  color: var(--text-secondary);
  margin: var(--space-4) 0 var(--space-8);
}
a {
  color: var(--brand-blue);
  font-weight: 700;
  text-underline-offset: 0.2em;
}
</style>
