import { isAxiosError } from 'axios'
import { onScopeDispose, ref } from 'vue'
import { deleteCurrentMember, getCurrentMember, updateCurrentMember } from '@/api/memberApi'
import { useAuthStore } from '@/stores/authStore'
import type { ErrorResponse } from '@/types/api'
import type { MemberResponse } from '@/types/member'

export function useMemberProfile() {
  const auth = useAuthStore()
  const member = ref<MemberResponse | null>(null)
  const loading = ref(true)
  const loadError = ref('')
  const nickname = ref('')
  const nicknameError = ref('')
  const nicknameStatus = ref('')
  const nicknameFailure = ref('')
  const savingNickname = ref(false)
  const withdrawalPassword = ref('')
  const withdrawalError = ref('')
  const withdrawalFailure = ref('')
  const withdrawing = ref(false)

  const controller = new AbortController()
  let loadRequest: Promise<void> | undefined

  function load() {
    if (loadRequest) return loadRequest
    loading.value = true
    loadError.value = ''
    loadRequest = getCurrentMember(controller.signal)
      .then((profile) => {
        if (controller.signal.aborted) return
        member.value = profile
        nickname.value = profile.nickname
        if (auth.member?.memberId === profile.memberId) auth.updateNickname(profile.nickname)
      })
      .catch(() => {
        if (controller.signal.aborted) return
        loadError.value = '회원정보를 불러오지 못했습니다.'
      })
      .finally(() => {
        loadRequest = undefined
        loading.value = false
      })
    return loadRequest
  }

  function clearNicknameFeedback() {
    nicknameError.value = ''
    nicknameStatus.value = ''
    nicknameFailure.value = ''
  }

  async function saveNickname() {
    if (!member.value || savingNickname.value) return false
    clearNicknameFeedback()
    const trimmed = nickname.value.trim()
    if (!trimmed) {
      nicknameError.value = '닉네임을 입력해 주세요.'
    } else if (trimmed.length < 2 || trimmed.length > 20) {
      nicknameError.value = '닉네임은 2~20자여야 합니다.'
    }
    if (nicknameError.value) return false

    savingNickname.value = true
    try {
      // Not aborted on leave: a saved nickname still has to reach the rest of the app.
      const updated = await updateCurrentMember({ nickname: trimmed })
      if (auth.member?.memberId === updated.memberId) auth.updateNickname(updated.nickname)
      member.value = updated
      nickname.value = updated.nickname
      nicknameStatus.value = '닉네임을 변경했습니다.'
      return true
    } catch (error) {
      if (isAxiosError<ErrorResponse>(error) && error.response?.status === 400) {
        const data = error.response.data
        nicknameError.value = data?.errors?.nickname || data?.message || '닉네임을 확인해 주세요.'
      } else {
        nicknameFailure.value = '닉네임을 저장하지 못했습니다. 다시 시도해 주세요.'
      }
      return false
    } finally {
      savingNickname.value = false
    }
  }

  function clearWithdrawalFeedback() {
    withdrawalError.value = ''
    withdrawalFailure.value = ''
  }

  function resetWithdrawal() {
    withdrawalPassword.value = ''
    clearWithdrawalFeedback()
  }

  async function withdraw() {
    const current = member.value
    if (!current || withdrawing.value) return false
    clearWithdrawalFeedback()
    const password = withdrawalPassword.value
    if (!password.trim()) {
      withdrawalError.value = '비밀번호를 입력해 주세요.'
      return false
    }

    withdrawing.value = true
    try {
      await deleteCurrentMember({ password })
    } catch (error) {
      if (
        isAxiosError<ErrorResponse>(error) &&
        error.response?.status === 400 &&
        error.response.data?.errorCode === 'PASSWORD_MISMATCH'
      ) {
        withdrawalError.value = error.response.data.message || '비밀번호가 일치하지 않습니다.'
      } else if (isAxiosError(error) && !error.response) {
        // Without a response the server may already have deleted the account.
        withdrawalFailure.value = '탈퇴 결과를 확인하지 못했습니다. 다시 로그인해 확인해 주세요.'
      } else {
        withdrawalFailure.value = '회원 탈퇴를 완료하지 못했습니다. 다시 시도해 주세요.'
      }
      withdrawalPassword.value = ''
      withdrawing.value = false
      return false
    }

    // The pending flag stays set until the page leaves, so the request cannot be repeated.
    withdrawalPassword.value = ''
    if (auth.member?.memberId === current.memberId) auth.endSession()
    return true
  }

  onScopeDispose(() => {
    controller.abort()
    resetWithdrawal()
  })

  return {
    member,
    loading,
    loadError,
    load,
    nickname,
    nicknameError,
    nicknameStatus,
    nicknameFailure,
    savingNickname,
    saveNickname,
    clearNicknameFeedback,
    withdrawalPassword,
    withdrawalError,
    withdrawalFailure,
    withdrawing,
    withdraw,
    clearWithdrawalFeedback,
    resetWithdrawal,
  }
}
