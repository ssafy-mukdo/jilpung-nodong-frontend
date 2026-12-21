import { mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory } from 'vue-router'
import * as authApi from '@/api/authApi'
import * as memberApi from '@/api/memberApi'
import { createAppRouter } from './router'
import App from './App.vue'

function createAppTestRouter() {
  const pinia = createPinia()
  return { pinia, router: createAppRouter(pinia, createMemoryHistory()) }
}

afterEach(() => vi.restoreAllMocks())

it('기본 경로에서 질풍노도 화면과 로그인 링크를 표시한다', async () => {
  vi.spyOn(authApi, 'refresh').mockRejectedValue(new Error('세션 없음'))
  const { pinia, router } = createAppTestRouter()
  await router.push('/')

  const wrapper = mount(App, { global: { plugins: [pinia, router] } })
  expect(wrapper.get('main h1').text()).toBe('질풍노도')
  expect(wrapper.get('a[href="/login"]').text()).toBe('로그인')
  wrapper.unmount()
})

describe('인증 경로', () => {
  it('세션이 없는 사용자의 상담 진입을 로그인으로 이동시킨다', async () => {
    const refresh = vi.spyOn(authApi, 'refresh').mockRejectedValue(new Error('세션 없음'))
    const { router } = createAppTestRouter()
    await router.push('/chat')

    expect(refresh).toHaveBeenCalledTimes(1)
    expect(router.currentRoute.value.name).toBe('login')
  })

  it('상담에 직접 진입하면 세션과 회원 정보를 복구하고 방문 경로를 유지한다', async () => {
    const refresh = vi.spyOn(authApi, 'refresh').mockResolvedValue({
      accessToken: 'access-token',
      tokenType: 'Bearer',
      expiresIn: 3600,
    })
    vi.spyOn(memberApi, 'getCurrentMember').mockResolvedValue({
      memberId: 1,
      email: 'sample@example.com',
      nickname: '민서',
      memberRole: 'USER',
    })
    const { pinia, router } = createAppTestRouter()
    await router.push('/chat')

    expect(router.currentRoute.value.name).toBe('chat')
    const wrapper = mount(App, { global: { plugins: [pinia, router] } })
    expect(wrapper.get('header').text()).toContain('민서')
    wrapper.unmount()

    for (const visitorPath of ['/', '/login', '/signup']) {
      await router.push(visitorPath)
      expect(router.currentRoute.value.name).toBe('chat')
    }
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('토큰을 갱신한 뒤 회원 정보를 읽지 못하면 로그인으로 한 번만 이동한다', async () => {
    const refresh = vi.spyOn(authApi, 'refresh').mockResolvedValue({
      accessToken: 'access-token',
      tokenType: 'Bearer',
      expiresIn: 3600,
    })
    const getCurrentMember = vi
      .spyOn(memberApi, 'getCurrentMember')
      .mockRejectedValue(new Error('회원 조회 실패'))
    const { router } = createAppTestRouter()
    await router.push('/chat')

    expect(router.currentRoute.value.name).toBe('login')
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(getCurrentMember).toHaveBeenCalledTimes(1)
  })
})
