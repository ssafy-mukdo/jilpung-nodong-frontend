import { isAxiosError } from 'axios'
import { onScopeDispose, reactive, ref } from 'vue'
import { createMember } from '@/api/memberApi'
import type { ErrorResponse } from '@/types/api'
import type { CreateMemberRequest } from '@/types/member'

type SignupForm = CreateMemberRequest & { confirmation: string }
type SignupField = keyof SignupForm
type SignupErrors = Partial<Record<SignupField, string>>

const requestFields = ['email', 'nickname', 'password'] as const
const formFields = [...requestFields, 'confirmation'] as const
const emailPattern = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)*$/
const utf8Encoder = new TextEncoder()

function validate({ email, nickname, password, confirmation }: SignupForm): SignupErrors {
  const errors: SignupErrors = {}

  if (!email) {
    errors.email = '이메일을 입력해 주세요.'
  } else if (email.length > 254) {
    errors.email = '이메일은 254자 이하여야 합니다.'
  } else if (!emailPattern.test(email)) {
    errors.email = '이메일 형식이 올바르지 않습니다.'
  }

  if (!nickname) {
    errors.nickname = '닉네임을 입력해 주세요.'
  } else if (nickname.length < 2 || nickname.length > 20) {
    errors.nickname = '닉네임은 2~20자여야 합니다.'
  }

  if (!password.trim()) {
    errors.password = '비밀번호를 입력해 주세요.'
  } else if (password.length < 8 || password.length > 72) {
    errors.password = '비밀번호는 8~72자여야 합니다.'
  } else if (utf8Encoder.encode(password).length > 72) {
    errors.password = '비밀번호는 UTF-8 기준 72바이트 이하여야 합니다.'
  }

  if (!confirmation) {
    errors.confirmation = '비밀번호를 다시 입력해 주세요.'
  } else if (confirmation !== password) {
    errors.confirmation = '비밀번호가 일치하지 않습니다.'
  }

  return errors
}

export function useSignup() {
  const form = reactive<SignupForm>({ email: '', nickname: '', password: '', confirmation: '' })
  const errors = reactive<SignupErrors>({})
  const pending = ref(false)
  const formError = ref('')
  const controller = new AbortController()
  onScopeDispose(() => controller.abort(), true)

  function clearError(field: SignupField) {
    delete errors[field]
    if (field === 'password' && form.confirmation) delete errors.confirmation
    formError.value = ''
  }

  function handleRequestError(error: unknown) {
    if (isAxiosError<ErrorResponse>(error)) {
      const response = error.response

      if (!response) {
        formError.value = '서버에 연결할 수 없습니다. 연결 상태를 확인한 후 다시 시도해 주세요.'
        return
      }

      if (response.status === 409 && response.data?.errorCode === 'EMAIL_DUPLICATED') {
        errors.email = '이미 가입된 이메일입니다.'
        return
      }

      if (response.status === 400) {
        for (const field of requestFields) {
          const message = response.data?.errors?.[field]
          if (typeof message === 'string' && message.trim()) {
            errors[field] = message
          }
        }

        if (!Object.keys(errors).length) {
          formError.value = response.data?.message || '입력값을 확인해 주세요.'
        }
        return
      }
    }

    formError.value = '회원가입을 완료하지 못했습니다. 잠시 후 다시 시도해 주세요.'
  }

  async function submit(): Promise<boolean> {
    if (pending.value || controller.signal.aborted) return false

    formError.value = ''
    for (const field of formFields) {
      delete errors[field]
    }

    const request: CreateMemberRequest = {
      email: form.email.trim(),
      nickname: form.nickname.trim(),
      password: form.password,
    }
    Object.assign(errors, validate({ ...request, confirmation: form.confirmation }))
    if (Object.keys(errors).length) return false

    pending.value = true
    try {
      await createMember(request, controller.signal)
      return !controller.signal.aborted
    } catch (error) {
      if (!controller.signal.aborted) handleRequestError(error)
      return false
    } finally {
      pending.value = false
    }
  }

  return { form, errors, pending, submit, formError, clearError }
}
