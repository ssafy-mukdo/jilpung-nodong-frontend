<script setup lang="ts">
import { nextTick, useTemplateRef } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseInput from '@/components/ui/BaseInput.vue'
import AuthLayout from '@/layouts/AuthLayout.vue'
import { useSignup } from './composables/useSignup'

const router = useRouter()
const signupForm = useTemplateRef<globalThis.HTMLFormElement>('signupForm')
const { form, errors, pending, submit, formError, clearError } = useSignup()

async function handleSubmit() {
  if (pending.value) return

  if (await submit()) {
    await router.replace({ name: 'login', state: { signupComplete: true } })
    return
  }

  await nextTick()
  signupForm.value
    ?.querySelector<globalThis.HTMLInputElement>('input[aria-invalid="true"]')
    ?.focus()
}
</script>

<template>
  <AuthLayout>
    <h1 class="signup-title">회원가입</h1>

    <form ref="signupForm" class="signup-form" novalidate @submit.prevent="handleSubmit">
      <div class="signup-fields">
        <BaseInput
          v-model="form.email"
          label="이메일"
          name="email"
          type="email"
          autocomplete="email"
          placeholder="name@example.com"
          required
          :readonly="pending"
          :error="errors.email"
          @input="clearError('email')"
        />
        <BaseInput
          v-model="form.nickname"
          label="닉네임"
          name="nickname"
          type="text"
          autocomplete="nickname"
          placeholder="2~20자"
          required
          :readonly="pending"
          :error="errors.nickname"
          @input="clearError('nickname')"
        />
        <BaseInput
          v-model="form.password"
          label="비밀번호"
          name="password"
          type="password"
          autocomplete="new-password"
          placeholder="8~72자"
          required
          :readonly="pending"
          :error="errors.password"
          @input="clearError('password')"
        />
        <BaseInput
          v-model="form.confirmation"
          label="비밀번호 확인"
          name="confirmation"
          type="password"
          autocomplete="new-password"
          placeholder="비밀번호를 다시 입력하세요"
          required
          :readonly="pending"
          :error="errors.confirmation"
          @input="clearError('confirmation')"
        />
      </div>

      <p v-if="formError" class="signup-error" role="alert">{{ formError }}</p>
      <BaseButton type="submit" :loading="pending">가입하기</BaseButton>
    </form>

    <p class="signup-login">
      이미 계정이 있으신가요?
      <RouterLink to="/login">로그인</RouterLink>
    </p>
  </AuthLayout>
</template>

<style scoped lang="scss">
.signup-title {
  margin: 0 0 var(--space-8);
  font-size: var(--type-heading);
  font-weight: 700;
  line-height: 3rem;
}

.signup-form,
.signup-fields {
  display: grid;
  min-inline-size: 0;
}

.signup-form {
  gap: var(--space-8);
}

.signup-fields {
  gap: var(--space-5);
}

.signup-error {
  margin: 0;
  color: var(--danger);
  font-size: var(--type-label);
  line-height: 1.5;
}

.signup-login {
  margin: var(--space-4) 0 0;
  color: var(--text-secondary);
  font-size: var(--type-label);
  text-align: center;

  a {
    color: var(--brand-blue);
    font-weight: 700;
    text-underline-offset: 0.2em;
  }
}
</style>
