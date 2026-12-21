import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, expect, it, vi } from 'vitest'
import { createMemoryHistory } from 'vue-router'
import * as authApi from '@/api/authApi'
import * as memberApi from '@/api/memberApi'
import App from '@/App.vue'
import { createAppRouter } from '@/router'
import { useAuthStore } from '@/stores/authStore'
import type { TokenResponse } from '@/types/auth'

async function mountLogin() {
  vi.spyOn(authApi, 'refresh').mockRejectedValue(new Error('세션 없음'))
  const pinia = createPinia()
  const router = createAppRouter(pinia, createMemoryHistory())
  await router.push('/')
  await router.push('/login')
  const wrapper = mount(App, { global: { plugins: [pinia, router] } })
  await wrapper.get('input[name="email"]').setValue('sample@example.com')
  return { wrapper, router, auth: useAuthStore(pinia) }
}

afterEach(() => vi.restoreAllMocks())

it.each([
  ['회원가입 링크', 'signup'],
  ['브라우저 뒤로가기', 'home'],
])('%s로 이탈하면 늦은 로그인 성공 후에도 현재 화면을 유지한다', async (_, destination) => {
  let respond!: (tokens: TokenResponse) => void
  const response = new Promise<TokenResponse>((resolve) => {
    respond = resolve
  })
  const login = vi.spyOn(authApi, 'login').mockReturnValue(response)
  vi.spyOn(memberApi, 'getCurrentMember').mockResolvedValue({
    memberId: 1,
    email: 'sample@example.com',
    nickname: '민서',
    memberRole: 'USER',
  })
  const { wrapper, router, auth } = await mountLogin()
  await wrapper.get('input[name="password"]').setValue('sample password')
  await wrapper.get('form').trigger('submit')
  expect(login).toHaveBeenCalledTimes(1)

  const navigation = new Promise<void>((resolve) => {
    const removeHook = router.afterEach(() => {
      removeHook()
      resolve()
    })
  })
  if (destination === 'signup') await wrapper.get('a[href="/signup"]').trigger('click')
  else router.back()
  await navigation
  expect(router.currentRoute.value.name).toBe(destination)

  const replace = vi.spyOn(router, 'replace')
  respond({ accessToken: 'access-token', tokenType: 'Bearer', expiresIn: 3600 })
  await flushPromises()

  expect(auth.isAuthenticated).toBe(true)
  expect(replace).not.toHaveBeenCalled()
  expect(router.currentRoute.value.name).toBe(destination)
  wrapper.unmount()
})

it('UTF-8 기준 72바이트를 초과하면 로그인 요청을 보내지 않는다', async () => {
  const login = vi.spyOn(authApi, 'login')
  const { wrapper } = await mountLogin()
  const password = wrapper.get('input[name="password"]')
  await password.setValue('한'.repeat(25))
  await wrapper.get('form').trigger('submit')

  expect(login).not.toHaveBeenCalled()
  expect(password.attributes('aria-invalid')).toBe('true')
  expect(wrapper.get('[role="alert"]').text()).toContain('72바이트')
  wrapper.unmount()
})
