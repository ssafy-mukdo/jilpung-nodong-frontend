import { AxiosError, AxiosHeaders } from 'axios'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { deleteCurrentMember, getCurrentMember, updateCurrentMember } from '@/api/memberApi'
import { useAuthStore } from '@/stores/authStore'
import type { ErrorResponse } from '@/types/api'
import type { MemberResponse } from '@/types/member'
import { useMemberProfile } from './useMemberProfile'

vi.mock('@/api/memberApi')

const mockGet = vi.mocked(getCurrentMember)
const mockUpdate = vi.mocked(updateCurrentMember)
const mockDelete = vi.mocked(deleteCurrentMember)
const member: MemberResponse = {
  memberId: 1,
  email: 'member@example.com',
  nickname: '회원',
  memberRole: 'USER',
}

function requestError(status: number, data: Partial<ErrorResponse>) {
  return new AxiosError<ErrorResponse>('요청 실패', undefined, undefined, undefined, {
    status,
    statusText: '',
    data: {
      success: false,
      errorCode: 'VALIDATION_ERROR',
      message: '입력값이 올바르지 않습니다',
      errors: null,
      ...data,
    },
    headers: {},
    config: { headers: new AxiosHeaders() },
  })
}

describe('useMemberProfile', () => {
  const scopes: ReturnType<typeof effectScope>[] = []
  let auth: ReturnType<typeof useAuthStore>

  function createProfile() {
    const scope = effectScope()
    scopes.push(scope)
    return { scope, profile: scope.run(() => useMemberProfile())! }
  }

  async function loadProfile() {
    const created = createProfile()
    await created.profile.load()
    return created
  }

  beforeEach(() => {
    setActivePinia(createPinia())
    auth = useAuthStore()
    auth.member = { ...member }
    mockGet.mockReset().mockResolvedValue({ ...member })
    mockUpdate
      .mockReset()
      .mockImplementation(async ({ nickname }) => ({ ...member, nickname: nickname }))
    mockDelete.mockReset().mockResolvedValue()
  })

  afterEach(() => {
    for (const scope of scopes.splice(0)) scope.stop()
  })

  it('조회에 실패하면 다시 시도해 회원정보를 열고 스토어 회원 객체를 유지한다', async () => {
    mockGet.mockRejectedValueOnce(requestError(500, { errorCode: 'INTERNAL_SERVER_ERROR' }))
    const sessionMember = auth.member
    const { profile } = createProfile()

    const first = profile.load()
    expect(profile.loading.value).toBe(true)
    await first
    expect(profile.loading.value).toBe(false)
    expect(profile.member.value).toBeNull()
    expect(profile.loadError.value).toBe('회원정보를 불러오지 못했습니다.')

    await profile.load()
    expect(profile.loadError.value).toBe('')
    expect(profile.member.value).toEqual(member)
    expect(profile.nickname.value).toBe(member.nickname)
    expect(auth.member).toBe(sessionMember)
  })

  it('닉네임의 앞뒤 공백을 제거해 저장하고 스토어 회원 객체의 닉네임만 바꾼다', async () => {
    const { profile } = await loadProfile()
    const sessionMember = auth.member
    profile.nickname.value = '  새바람  '

    const saving = profile.saveNickname()
    expect(profile.savingNickname.value).toBe(true)
    expect(await profile.saveNickname()).toBe(false)
    expect(await saving).toBe(true)

    expect(mockUpdate).toHaveBeenCalledExactlyOnceWith({ nickname: '새바람' })
    expect(profile.savingNickname.value).toBe(false)
    expect(profile.nickname.value).toBe('새바람')
    expect(profile.nicknameStatus.value).toBe('닉네임을 변경했습니다.')
    expect(auth.member).toBe(sessionMember)
    expect(auth.member?.nickname).toBe('새바람')
  })

  it.each([
    ['   ', '닉네임을 입력해 주세요.'],
    [' 나 ', '닉네임은 2~20자여야 합니다.'],
    ['가'.repeat(21), '닉네임은 2~20자여야 합니다.'],
  ])('닉네임이 "%s"이면 요청하지 않고 입력 오류를 표시한다', async (value, message) => {
    const { profile } = await loadProfile()
    profile.nickname.value = value

    expect(await profile.saveNickname()).toBe(false)
    expect(profile.nicknameError.value).toBe(message)
    expect(mockUpdate).not.toHaveBeenCalled()

    profile.clearNicknameFeedback()
    expect(profile.nicknameError.value).toBe('')
  })

  it.each([
    [{ errors: { nickname: '닉네임은 2~20자여야 합니다' } }, '닉네임은 2~20자여야 합니다'],
    [{}, '입력값이 올바르지 않습니다'],
  ])('닉네임 저장의 400 응답은 입력 오류로 표시한다 (%o)', async (data, message) => {
    mockUpdate.mockRejectedValueOnce(requestError(400, data))
    const { profile } = await loadProfile()
    profile.nickname.value = '새바람'

    expect(await profile.saveNickname()).toBe(false)
    expect(profile.nicknameError.value).toBe(message)
    expect(profile.nicknameFailure.value).toBe('')
    expect(auth.member?.nickname).toBe(member.nickname)
  })

  it('닉네임 저장의 다른 오류는 일반 안내로 표시하고 다시 저장할 수 있다', async () => {
    mockUpdate.mockRejectedValueOnce(requestError(404, { errorCode: 'MEMBER_NOT_FOUND' }))
    const { profile } = await loadProfile()
    profile.nickname.value = '새바람'

    expect(await profile.saveNickname()).toBe(false)
    expect(profile.nicknameError.value).toBe('')
    expect(profile.nicknameFailure.value).toBe('닉네임을 저장하지 못했습니다. 다시 시도해 주세요.')

    expect(await profile.saveNickname()).toBe(true)
    expect(profile.nicknameFailure.value).toBe('')
  })

  it('화면을 벗어난 뒤 저장이 끝나도 같은 회원의 닉네임에만 반영한다', async () => {
    const first = await loadProfile()
    first.profile.nickname.value = '새바람'
    const sameMember = first.profile.saveNickname()
    first.scope.stop()
    await sameMember
    expect(auth.member?.nickname).toBe('새바람')

    const second = await loadProfile()
    second.profile.nickname.value = '바다바람'
    const otherMember = second.profile.saveNickname()
    auth.member = { ...member, memberId: 2, nickname: '다른 회원' }
    await otherMember
    expect(auth.member?.nickname).toBe('다른 회원')
  })

  it('조회한 닉네임이 세션과 다르면 회원 객체를 유지한 채 닉네임만 맞춘다', async () => {
    mockGet.mockResolvedValueOnce({ ...member, nickname: '바뀐 이름' })
    const sessionMember = auth.member

    await loadProfile()

    expect(auth.member).toBe(sessionMember)
    expect(auth.member?.nickname).toBe('바뀐 이름')
  })

  it('조회한 회원이 세션 회원과 다르면 세션의 닉네임을 바꾸지 않는다', async () => {
    mockGet.mockResolvedValueOnce({ ...member, memberId: 2, nickname: '다른 회원' })

    await loadProfile()

    expect(auth.member?.nickname).toBe(member.nickname)
  })

  it('비밀번호를 확인해 탈퇴하면 세션을 비운다', async () => {
    const { profile } = await loadProfile()
    profile.withdrawalPassword.value = ' password123 '

    const withdrawal = profile.withdraw()
    expect(profile.withdrawing.value).toBe(true)
    expect(await profile.withdraw()).toBe(false)
    expect(await withdrawal).toBe(true)

    expect(mockDelete).toHaveBeenCalledExactlyOnceWith({ password: ' password123 ' })
    expect(profile.withdrawalPassword.value).toBe('')
    expect(auth.member).toBeNull()
    expect(auth.initialized).toBe(true)
    // The page is about to leave, so a second request stays blocked.
    expect(profile.withdrawing.value).toBe(true)
  })

  it('비밀번호를 입력하지 않으면 탈퇴를 요청하지 않는다', async () => {
    const { profile } = await loadProfile()
    profile.withdrawalPassword.value = '   '

    expect(await profile.withdraw()).toBe(false)
    expect(profile.withdrawalError.value).toBe('비밀번호를 입력해 주세요.')
    expect(mockDelete).not.toHaveBeenCalled()
  })

  it('비밀번호가 일치하지 않으면 입력 오류를 표시하고 세션을 유지한다', async () => {
    mockDelete.mockRejectedValueOnce(
      requestError(400, {
        errorCode: 'PASSWORD_MISMATCH',
        message: '비밀번호가 일치하지 않습니다',
      }),
    )
    const { profile } = await loadProfile()
    profile.withdrawalPassword.value = 'wrong-password'

    expect(await profile.withdraw()).toBe(false)
    expect(profile.withdrawalError.value).toBe('비밀번호가 일치하지 않습니다')
    expect(profile.withdrawalFailure.value).toBe('')
    expect(profile.withdrawalPassword.value).toBe('')
    expect(profile.withdrawing.value).toBe(false)
    expect(auth.member).toEqual(member)
  })

  it.each([
    ['네트워크 오류', AxiosError.ERR_NETWORK],
    ['시간 초과', AxiosError.ECONNABORTED],
  ])('탈퇴 응답을 받지 못하면(%s) 결과를 확인하지 못했다고 안내한다', async (_, code) => {
    mockDelete.mockRejectedValueOnce(new AxiosError('요청 실패', code))
    const { profile } = await loadProfile()
    profile.withdrawalPassword.value = 'password123'

    expect(await profile.withdraw()).toBe(false)
    expect(profile.withdrawalFailure.value).toBe(
      '탈퇴 결과를 확인하지 못했습니다. 다시 로그인해 확인해 주세요.',
    )
    expect(profile.withdrawalError.value).toBe('')
    expect(profile.withdrawalPassword.value).toBe('')
    expect(profile.withdrawing.value).toBe(false)
    expect(auth.member).toEqual(member)
  })

  it('탈퇴의 다른 오류는 일반 안내로 표시하고 창을 닫으면 초기화한다', async () => {
    mockDelete.mockRejectedValueOnce(requestError(500, { errorCode: 'INTERNAL_SERVER_ERROR' }))
    const { profile } = await loadProfile()
    profile.withdrawalPassword.value = 'password123'

    expect(await profile.withdraw()).toBe(false)
    expect(profile.withdrawalError.value).toBe('')
    expect(profile.withdrawalFailure.value).toBe(
      '회원 탈퇴를 완료하지 못했습니다. 다시 시도해 주세요.',
    )
    expect(auth.member).toEqual(member)

    profile.resetWithdrawal()
    expect(profile.withdrawalFailure.value).toBe('')
    expect(profile.withdrawalPassword.value).toBe('')
  })
})
