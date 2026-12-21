import { AxiosError, AxiosHeaders } from 'axios'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { createMember } from '@/api/memberApi'
import type { ErrorResponse } from '@/types/api'
import type { MemberResponse } from '@/types/member'
import { useSignup } from './useSignup'

vi.mock('@/api/memberApi')

const mockCreateMember = vi.mocked(createMember)
const member: MemberResponse = {
  memberId: 1,
  email: 'member@example.com',
  nickname: '새 회원',
  memberRole: 'USER',
}

function fillValidForm(signup = useSignup()) {
  Object.assign(signup.form, {
    email: member.email,
    nickname: member.nickname,
    password: ' password123 ',
    confirmation: ' password123 ',
  })
  return signup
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

describe('useSignup', () => {
  beforeEach(() => {
    mockCreateMember.mockReset().mockResolvedValue(member)
  })

  it('단일 호스트 이름을 가진 이메일도 서버에 전달한다', async () => {
    const signup = fillValidForm()
    signup.form.email = 'member@localhost'
    expect(await signup.submit()).toBe(true)
    expect(mockCreateMember.mock.lastCall?.[0].email).toBe('member@localhost')
  })

  it('비밀번호를 확인값에 맞게 수정하면 이전 불일치 오류를 지운다', async () => {
    const signup = fillValidForm()
    signup.form.confirmation = 'corrected'
    expect(await signup.submit()).toBe(false)
    expect(signup.errors.confirmation).toBeDefined()
    signup.form.password = signup.form.confirmation
    signup.clearError('password')
    expect(signup.errors.confirmation).toBeUndefined()
  })

  it('필수 입력값을 표시하고 요청을 보내지 않는다', async () => {
    const signup = useSignup()

    expect(await signup.submit()).toBe(false)
    expect(signup.errors).toEqual({
      email: '이메일을 입력해 주세요.',
      nickname: '닉네임을 입력해 주세요.',
      password: '비밀번호를 입력해 주세요.',
      confirmation: '비밀번호를 다시 입력해 주세요.',
    })
    expect(mockCreateMember).not.toHaveBeenCalled()
  })

  it('이메일 형식과 닉네임, 비밀번호 길이 및 비밀번호 일치 여부를 검증한다', async () => {
    const signup = fillValidForm()
    Object.assign(signup.form, {
      email: 'invalid-email',
      nickname: ' 가 ',
      password: 'short',
      confirmation: 'different',
    })

    expect(await signup.submit()).toBe(false)
    expect(signup.errors).toEqual({
      email: '이메일 형식이 올바르지 않습니다.',
      nickname: '닉네임은 2~20자여야 합니다.',
      password: '비밀번호는 8~72자여야 합니다.',
      confirmation: '비밀번호가 일치하지 않습니다.',
    })
    expect(mockCreateMember).not.toHaveBeenCalled()
  })

  it('이메일, 닉네임, 비밀번호의 최대 길이를 초과한 요청을 막는다', async () => {
    const signup = fillValidForm()
    Object.assign(signup.form, {
      email: `${'a'.repeat(243)}@example.com`,
      nickname: '가'.repeat(21),
      password: 'a'.repeat(73),
      confirmation: 'a'.repeat(73),
    })

    expect(await signup.submit()).toBe(false)
    expect(signup.errors).toEqual({
      email: '이메일은 254자 이하여야 합니다.',
      nickname: '닉네임은 2~20자여야 합니다.',
      password: '비밀번호는 8~72자여야 합니다.',
    })
    expect(mockCreateMember).not.toHaveBeenCalled()
  })

  it.each([
    { characters: 24, valid: true },
    { characters: 25, valid: false },
  ])(
    '비밀번호가 한글 $characters 글자이면 UTF-8 바이트 길이를 검증한다',
    async ({ characters, valid }) => {
      const signup = fillValidForm()
      signup.form.password = '가'.repeat(characters)
      signup.form.confirmation = signup.form.password

      expect(await signup.submit()).toBe(valid)
      expect(mockCreateMember).toHaveBeenCalledTimes(valid ? 1 : 0)
      expect(signup.errors.password).toBe(
        valid ? undefined : '비밀번호는 UTF-8 기준 72바이트 이하여야 합니다.',
      )
    },
  )

  it('이메일과 닉네임의 공백을 제거하고 비밀번호 원문을 전송한다', async () => {
    const signup = fillValidForm()
    signup.form.email = `  ${member.email}  `
    signup.form.nickname = `  ${member.nickname}  `

    expect(await signup.submit()).toBe(true)
    expect(mockCreateMember).toHaveBeenCalledExactlyOnceWith(
      { email: member.email, nickname: member.nickname, password: ' password123 ' },
      expect.any(AbortSignal),
    )
  })

  it('응답을 기다리는 동안 추가 요청을 막는다', async () => {
    const signup = fillValidForm()
    const firstSubmission = signup.submit()

    expect(signup.pending.value).toBe(true)
    expect(await signup.submit()).toBe(false)
    expect(await firstSubmission).toBe(true)
    expect(mockCreateMember).toHaveBeenCalledOnce()
    expect(signup.pending.value).toBe(false)
  })

  it('이메일 중복 오류를 표시하고 수정 후 다시 제출할 수 있다', async () => {
    mockCreateMember.mockRejectedValueOnce(requestError(409, { errorCode: 'EMAIL_DUPLICATED' }))
    const signup = fillValidForm()

    expect(await signup.submit()).toBe(false)
    expect(signup.errors.email).toBe('이미 가입된 이메일입니다.')
    expect(signup.formError.value).toBe('')
    expect(signup.pending.value).toBe(false)

    signup.form.email = 'other@example.com'
    signup.clearError('email')

    expect(signup.errors.email).toBeUndefined()
    expect(await signup.submit()).toBe(true)
  })

  it('400 응답의 가입 요청 필드에 서버 오류를 표시한다', async () => {
    mockCreateMember.mockRejectedValueOnce(
      requestError(400, {
        errors: {
          nickname: '다른 닉네임을 입력해 주세요.',
          password: '다른 비밀번호를 입력해 주세요.',
          confirmation: '가입 요청에 없는 항목입니다.',
        },
      }),
    )
    const signup = fillValidForm()

    expect(await signup.submit()).toBe(false)
    expect(signup.errors).toEqual({
      nickname: '다른 닉네임을 입력해 주세요.',
      password: '다른 비밀번호를 입력해 주세요.',
    })
    expect(signup.formError.value).toBe('')

    signup.clearError('nickname')

    expect(signup.errors).toEqual({ password: '다른 비밀번호를 입력해 주세요.' })
  })

  it('필드 오류 없는 400 응답은 폼에 표시하고 입력 수정 시 없앤다', async () => {
    mockCreateMember.mockRejectedValueOnce(requestError(400, {}))
    const signup = fillValidForm()

    expect(await signup.submit()).toBe(false)
    expect(signup.errors).toEqual({})
    expect(signup.formError.value).toBe('입력값이 올바르지 않습니다')

    signup.clearError('password')

    expect(signup.formError.value).toBe('')
  })

  it('네트워크 오류와 서버 오류에 다른 폼 오류를 표시한다', async () => {
    mockCreateMember
      .mockRejectedValueOnce(new AxiosError('Network Error', 'ERR_NETWORK'))
      .mockRejectedValueOnce(requestError(500, { errorCode: 'INTERNAL_ERROR' }))
    const signup = fillValidForm()

    expect(await signup.submit()).toBe(false)
    expect(signup.formError.value).toContain('서버에 연결할 수 없습니다')
    expect(await signup.submit()).toBe(false)
    expect(signup.formError.value).toContain('회원가입을 완료하지 못했습니다')
  })

  it('사용 범위가 끝나면 진행 중인 요청을 취소하고 결과를 무시한다', async () => {
    const scope = effectScope()
    const signup = scope.run(() => fillValidForm())!
    const submission = signup.submit()
    const signal = mockCreateMember.mock.lastCall?.[1]

    scope.stop()

    expect(signal?.aborted).toBe(true)
    expect(await submission).toBe(false)
    expect(signup.formError.value).toBe('')
    expect(signup.pending.value).toBe(false)
  })
})
