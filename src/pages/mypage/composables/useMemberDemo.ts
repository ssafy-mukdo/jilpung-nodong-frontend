import { onScopeDispose, reactive, ref } from 'vue'
import type { MemberResponse } from '@/types/member'

const demoMember: MemberResponse = {
  memberId: 1,
  email: 'member@example.test',
  nickname: '하늘바람',
  memberRole: 'USER',
}
export const demoPassword = 'Demo1234!'

type PasswordField = 'current' | 'next' | 'confirmation'
const utf8Encoder = new TextEncoder()

function validateDemoPassword(value: string) {
  if (!value.trim()) return '데모 비밀번호를 입력해 주세요.'
  if (value !== demoPassword) return '데모 비밀번호가 일치하지 않습니다.'
  return ''
}

export function useMemberDemo(failFirstLoad: boolean) {
  const member = ref<MemberResponse | null>(null)
  const loading = ref(true)
  const loadError = ref('')
  const withdrawn = ref(false)
  const nickname = ref('')
  const nicknameError = ref('')
  const nicknameStatus = ref('')
  const password = reactive({ current: '', next: '', confirmation: '' })
  const passwordErrors = reactive<Partial<Record<PasswordField, string>>>({})
  const passwordStatus = ref('')
  const withdrawalPassword = ref('')
  const withdrawalError = ref('')

  let loadTimer: ReturnType<typeof setTimeout> | undefined
  let shouldFailLoad = failFirstLoad

  function load() {
    if (loadTimer !== undefined) return
    loading.value = true
    loadError.value = ''
    loadTimer = setTimeout(() => {
      loadTimer = undefined
      loading.value = false
      if (shouldFailLoad) {
        shouldFailLoad = false
        loadError.value = '예시 회원정보를 불러오지 못했습니다.'
        return
      }
      member.value = { ...demoMember }
      nickname.value = demoMember.nickname
    }, 350)
  }

  function clearNicknameFeedback() {
    nicknameError.value = ''
    nicknameStatus.value = ''
  }

  function saveNickname() {
    if (!member.value) return false
    clearNicknameFeedback()
    const trimmed = nickname.value.trim()
    if (!trimmed) {
      nicknameError.value = '닉네임을 입력해 주세요.'
    } else if (trimmed.length < 2 || trimmed.length > 20) {
      nicknameError.value = '닉네임은 2~20자여야 합니다.'
    }
    if (nicknameError.value) return false

    member.value.nickname = trimmed
    nickname.value = trimmed
    nicknameStatus.value = '데모 닉네임을 변경했습니다.'
    return true
  }

  function clearPasswordFeedback(field: PasswordField) {
    delete passwordErrors[field]
    if (field === 'next') delete passwordErrors.confirmation
    passwordStatus.value = ''
  }

  function clearPasswords() {
    password.current = ''
    password.next = ''
    password.confirmation = ''
  }

  function changePassword(): PasswordField | undefined {
    for (const field of ['current', 'next', 'confirmation'] as const) clearPasswordFeedback(field)

    const currentError = validateDemoPassword(password.current)
    if (currentError) passwordErrors.current = currentError

    if (!password.next.trim()) {
      passwordErrors.next = '새 비밀번호를 입력해 주세요.'
    } else if (password.next.length < 8 || utf8Encoder.encode(password.next).length > 72) {
      passwordErrors.next = '새 비밀번호는 8자 이상, UTF-8 기준 72바이트 이하여야 합니다.'
    } else if (password.next === demoPassword) {
      passwordErrors.next = '현재 데모 비밀번호와 다른 값을 입력해 주세요.'
    }

    if (!password.confirmation) {
      passwordErrors.confirmation = '새 비밀번호를 다시 입력해 주세요.'
    } else if (password.next !== password.confirmation) {
      passwordErrors.confirmation = '새 비밀번호가 일치하지 않습니다.'
    }

    const firstError = (['current', 'next', 'confirmation'] as const).find(
      (field) => passwordErrors[field],
    )
    if (firstError) return firstError

    clearPasswords()
    passwordStatus.value = '데모 비밀번호 변경을 완료했습니다.'
  }

  function resetWithdrawal() {
    withdrawalPassword.value = ''
    withdrawalError.value = ''
  }

  function confirmWithdrawal() {
    if (!member.value) return false
    withdrawalError.value = validateDemoPassword(withdrawalPassword.value)
    withdrawalPassword.value = ''
    if (withdrawalError.value) return false
    clearPasswords()
    member.value = null
    nickname.value = ''
    withdrawn.value = true
    return true
  }

  onScopeDispose(() => {
    clearTimeout(loadTimer)
    clearPasswords()
    resetWithdrawal()
  })

  return {
    member,
    loading,
    loadError,
    withdrawn,
    nickname,
    nicknameError,
    nicknameStatus,
    password,
    passwordErrors,
    passwordStatus,
    withdrawalPassword,
    withdrawalError,
    load,
    saveNickname,
    clearNicknameFeedback,
    changePassword,
    clearPasswordFeedback,
    confirmWithdrawal,
    resetWithdrawal,
  }
}
