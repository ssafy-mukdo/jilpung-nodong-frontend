<script setup lang="ts">
import { isAxiosError } from 'axios'
import { nextTick, onScopeDispose, reactive, ref, useTemplateRef } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseInput from '@/components/ui/BaseInput.vue'
import AuthLayout from '@/layouts/AuthLayout.vue'
import { useAuthStore } from '@/stores/authStore'
import type { ErrorResponse } from '@/types/api'

const router = useRouter()
const auth = useAuthStore()
const { signupComplete, sessionExpired, logoutFailed, withdrawn } = router.options.history.state
const loginForm = useTemplateRef<globalThis.HTMLFormElement>('loginForm')
const form = reactive({ email: '', password: '' })
const errors = reactive({ email: '', password: '' })
const pending = ref(false)
const formError = ref('')
const emailPattern = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)*$/
const utf8Encoder = new globalThis.TextEncoder()
let active = true
onScopeDispose(() => {
  active = false
})

function clearError(field: keyof typeof form) {
  errors[field] = ''
  formError.value = ''
}

async function focusInvalidField() {
  await nextTick()
  loginForm.value?.querySelector<globalThis.HTMLInputElement>('input[aria-invalid="true"]')?.focus()
}

function showRequestError(error: unknown) {
  if (isAxiosError<ErrorResponse>(error)) {
    const response = error.response

    if (!response) {
      formError.value = '서버에 연결할 수 없습니다. 연결 상태를 확인한 후 다시 시도해 주세요.'
      return
    }

    if (response.data?.errorCode === 'INVALID_CREDENTIALS') {
      formError.value = '이메일 또는 비밀번호를 확인해 주세요.'
      return
    }

    if (response.status === 400 && response.data?.errors) {
      errors.email = response.data.errors.email ?? ''
      errors.password = response.data.errors.password ?? ''
      if (errors.email || errors.password) return
    }
  }

  formError.value = '로그인하지 못했습니다. 잠시 후 다시 시도해 주세요.'
}

async function handleSubmit() {
  if (pending.value) return

  clearError('email')
  clearError('password')
  const email = form.email.trim()
  const password = form.password

  if (!email) errors.email = '이메일을 입력해 주세요.'
  else if (email.length > 254) errors.email = '이메일은 254자 이하여야 합니다.'
  else if (!emailPattern.test(email)) errors.email = '이메일 형식이 올바르지 않습니다.'

  if (!password.trim()) errors.password = '비밀번호를 입력해 주세요.'
  else if (password.length > 72) errors.password = '비밀번호는 72자 이하여야 합니다.'
  else if (utf8Encoder.encode(password).length > 72) {
    errors.password = '비밀번호는 UTF-8 기준 72바이트 이하여야 합니다.'
  }

  if (errors.email || errors.password) {
    await focusInvalidField()
    return
  }

  pending.value = true
  try {
    await auth.login({ email, password })
    if (!active || router.currentRoute.value.name !== 'login') return

    await router.replace({
      name: 'chat',
      state: {
        signupComplete: false,
        sessionExpired: false,
        logoutFailed: false,
        withdrawn: false,
      },
    })
  } catch (error) {
    if (!active || router.currentRoute.value.name !== 'login') return

    showRequestError(error)
    await focusInvalidField()
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <AuthLayout>
    <h1 class="login-title">로그인</h1>

    <p v-if="sessionExpired" class="login-notice" role="status">
      세션이 만료되었습니다. 다시 로그인해 주세요.
    </p>
    <p v-else-if="logoutFailed" class="login-notice" role="alert">
      서버에서 로그아웃을 완료하지 못했습니다. 이 화면에서는 로그아웃되었습니다.
    </p>
    <p v-else-if="withdrawn" class="login-notice" role="status">회원 탈퇴가 완료되었습니다.</p>
    <p v-else-if="signupComplete" class="login-notice" role="status">
      회원가입이 완료됐어요. 로그인해 주세요.
    </p>

    <form ref="loginForm" class="login-form" novalidate @submit.prevent="handleSubmit">
      <BaseInput
        v-model="form.email"
        label="이메일"
        name="email"
        type="email"
        autocomplete="username"
        placeholder="name@example.com"
        required
        :readonly="pending"
        :error="errors.email"
        @input="clearError('email')"
      />
      <BaseInput
        v-model="form.password"
        label="비밀번호"
        name="password"
        type="password"
        autocomplete="current-password"
        placeholder="비밀번호를 입력하세요"
        required
        :readonly="pending"
        :error="errors.password"
        @input="clearError('password')"
      />

      <p v-if="formError" class="login-error" role="alert">{{ formError }}</p>
      <BaseButton type="submit" :loading="pending">로그인</BaseButton>
    </form>

    <p class="login-signup">
      질풍노동이 처음이신가요?
      <RouterLink :to="{ name: 'signup' }">회원가입</RouterLink>
    </p>
  </AuthLayout>
</template>

<style scoped lang="scss">
.login-title {
  margin: 0 0 var(--space-8);
  font-size: var(--type-heading);
  font-weight: 700;
  line-height: 3rem;
}

.login-notice {
  margin: 0 0 var(--space-5);
  color: var(--text-primary);
  font-size: var(--type-label);
}

.login-form {
  display: grid;
  gap: var(--space-5);
}

.login-error {
  margin: 0;
  color: var(--danger);
  font-size: var(--type-label);
}

.login-signup {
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
