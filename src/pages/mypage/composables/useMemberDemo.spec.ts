import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { demoPassword, useMemberDemo } from './useMemberDemo'

describe('useMemberDemo', () => {
  const scopes: ReturnType<typeof effectScope>[] = []

  function createDemo(failFirstLoad = false) {
    const scope = effectScope()
    scopes.push(scope)
    const demo = scope.run(() => useMemberDemo(failFirstLoad))!
    demo.load()
    return demo
  }

  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    for (const scope of scopes.splice(0)) scope.stop()
    vi.useRealTimers()
  })

  it('loads an isolated example profile after a one-time failure and retry', () => {
    const demo = createDemo(true)
    expect(demo.loading.value).toBe(true)
    expect(demo.member.value).toBeNull()
    vi.runAllTimers()
    expect(demo.loading.value).toBe(false)
    expect(demo.loadError.value).toContain('불러오지 못했습니다')

    demo.load()
    expect(demo.loadError.value).toBe('')
    vi.runAllTimers()
    expect(demo.member.value).toMatchObject({
      email: 'member@example.test',
      nickname: '하늘바람',
    })
  })

  it('validates and trims nickname edits without changing subsequent visits', () => {
    const demo = createDemo()
    vi.runAllTimers()
    demo.nickname.value = ' 나 '
    expect(demo.saveNickname()).toBe(false)
    expect(demo.nicknameError.value).toContain('2~20자')
    expect(demo.member.value?.nickname).toBe('하늘바람')

    demo.nickname.value = '  새바람  '
    expect(demo.saveNickname()).toBe(true)
    expect(demo.nickname.value).toBe('새바람')
    expect(demo.member.value?.nickname).toBe('새바람')

    const nextVisit = createDemo()
    vi.runAllTimers()
    expect(nextVisit.nickname.value).toBe('하늘바람')
  })

  it('validates the demo credential, byte limit, and confirmation and clears password inputs on success', () => {
    const demo = createDemo()
    demo.password.current = 'incorrect'
    demo.password.next = '가'.repeat(25)
    demo.password.confirmation = 'SomethingElse'
    expect(demo.changePassword()).toBe('current')
    expect(demo.passwordErrors.current).toContain('일치하지 않습니다')
    expect(demo.passwordErrors.next).toContain('72바이트')
    expect(demo.passwordErrors.confirmation).toContain('일치하지 않습니다')

    Object.assign(demo.password, {
      current: demoPassword,
      next: 'Changed1234!',
      confirmation: 'Changed1234!',
    })
    expect(demo.changePassword()).toBeUndefined()
    expect(demo.passwordStatus.value).toContain('변경을 완료했습니다')
    expect(demo.password).toEqual({ current: '', next: '', confirmation: '' })
  })

  it('clears withdrawal credentials and completes the simulation only after confirmation', () => {
    const demo = createDemo()
    vi.runAllTimers()
    demo.withdrawalPassword.value = 'incorrect'
    expect(demo.confirmWithdrawal()).toBe(false)
    expect(demo.withdrawalPassword.value).toBe('')
    expect(demo.withdrawn.value).toBe(false)

    demo.withdrawalPassword.value = demoPassword
    expect(demo.confirmWithdrawal()).toBe(true)
    expect(demo.withdrawalPassword.value).toBe('')
    expect(demo.member.value).toBeNull()
    expect(demo.withdrawn.value).toBe(true)
  })
})
