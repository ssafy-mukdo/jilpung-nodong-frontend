import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory } from 'vue-router'
import * as authApi from '@/api/authApi'
import * as chatRoomApi from '@/api/chatRoomApi'
import * as chatMessageApi from '@/api/chatMessageApi'
import * as memberApi from '@/api/memberApi'
import { useAuthStore } from '@/stores/authStore'
import { useChatRoomStore } from '@/stores/chatRoomStore'
import type { ChatRoom } from '@/types/chatRoom'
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
  it.each(['/chat', '/chat/42'])('세션이 없으면 %s 진입을 로그인으로 이동시킨다', async (path) => {
    const refresh = vi.spyOn(authApi, 'refresh').mockRejectedValue(new Error('세션 없음'))
    const { router } = createAppTestRouter()
    await router.push(path)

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
    vi.spyOn(chatRoomApi, 'listChatRooms').mockResolvedValue({
      content: [],
      page: 0,
      size: 20,
      totalElements: 0,
      totalPages: 0,
    })
    const { pinia, router } = createAppTestRouter()
    await router.push('/chat')

    expect(router.currentRoute.value.name).toBe('chat')
    const wrapper = mount(App, { global: { plugins: [pinia, router] } })
    expect(wrapper.get('aside[aria-label="내 상담"] footer').text()).toContain('민서')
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

  it('없는 경로는 세션을 확인하지 않고 404 화면으로 보낸다', async () => {
    const refresh = vi.spyOn(authApi, 'refresh')
    const { router } = createAppTestRouter()
    await router.push('/nothing/here')

    expect(router.currentRoute.value.name).toBe('not-found')
    expect(refresh).not.toHaveBeenCalled()
  })
})

describe('상담방 작업과 경로 변경', () => {
  const rooms: ChatRoom[] = [1, 2].map((roomId) => ({
    roomId,
    title: `상담 ${roomId}`,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  }))

  async function mountChat() {
    const { pinia, router } = createAppTestRouter()
    const auth = useAuthStore(pinia)
    auth.initialized = true
    auth.member = {
      memberId: 1,
      email: 'sample@example.com',
      nickname: '민서',
      memberRole: 'USER',
    }
    const chat = useChatRoomStore(pinia)
    chat.rooms = [...rooms]
    chat.roomDetails = Object.fromEntries(rooms.map((room) => [room.roomId, room]))
    vi.spyOn(chat, 'loadRooms').mockResolvedValue()
    vi.spyOn(chat, 'getRoom').mockImplementation(async (id) =>
      rooms.find((room) => room.roomId === id)!,
    )
    vi.spyOn(chatMessageApi, 'listChatMessages').mockResolvedValue({
      content: [],
      hasNext: false,
      nextCursor: null,
    })
    await router.push('/chat/2')
    await router.push('/chat/1')
    const wrapper = mount(App, {
      attachTo: document.body,
      global: {
        plugins: [pinia, router],
        stubs: {
          BaseDialog: {
            props: ['modelValue'],
            template: '<div v-if="modelValue" role="dialog"><slot /></div>',
          },
        },
      },
    })
    await flushPromises()
    return { wrapper, chat, router }
  }

  it.each(['rename', 'delete'] as const)(
    '%s 실패 후 브라우저 기록으로 이동한 상담에 이전 재시도를 적용하지 않는다',
    async (kind) => {
      const { wrapper, chat, router } = await mountChat()
      let reject!: (error: Error) => void
      const pending = new Promise<never>((_, rejectPromise) => {
        reject = rejectPromise
      })
      const mutation =
        kind === 'rename'
          ? vi.spyOn(chat, 'renameRoom').mockReturnValueOnce(pending)
          : vi.spyOn(chat, 'deleteRoom').mockReturnValueOnce(pending)
      await wrapper
        .get(`[aria-label="${kind === 'rename' ? '제목 변경' : '상담 삭제'}"]`)
        .trigger('click')
      if (kind === 'rename') await wrapper.get('input').setValue('이전 방 새 제목')
      await wrapper.get('form').trigger('submit')
      router.back()
      await flushPromises()
      expect(router.currentRoute.value.path).toBe('/chat/2')
      expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
      reject(new Error('실패'))
      await flushPromises()
      expect(wrapper.text()).not.toContain('다시 시도해 주세요.')
      expect(wrapper.get('main h1').text()).toBe('상담 2')
      expect(mutation).toHaveBeenCalledTimes(1)
      expect(mutation.mock.calls[0]?.[0]).toBe(1)
      expect(wrapper.find('form').exists()).toBe(false)
      wrapper.unmount()
    },
  )

  it.each(['rename', 'delete'] as const)(
    '%s 이전 성공 응답은 현재 상담 URL과 제목을 바꾸지 않는다',
    async (kind) => {
      const { wrapper, chat, router } = await mountChat()
      let resolve!: () => void
      const pending = new Promise<void>((resolvePromise) => {
        resolve = resolvePromise
      })
      if (kind === 'rename') {
        vi.spyOn(chat, 'renameRoom').mockImplementationOnce(async () => {
          await pending
          return rooms[0]!
        })
      } else vi.spyOn(chat, 'deleteRoom').mockReturnValueOnce(pending)
      await wrapper
        .get(`[aria-label="${kind === 'rename' ? '제목 변경' : '상담 삭제'}"]`)
        .trigger('click')
      await wrapper.get('form').trigger('submit')
      router.back()
      await flushPromises()
      resolve()
      await flushPromises()
      expect(router.currentRoute.value.path).toBe('/chat/2')
      expect(wrapper.get('main h1').text()).toBe('상담 2')
      wrapper.unmount()
    },
  )

  it.each([
    ['rename', 403],
    ['rename', 404],
    ['delete', 403],
    ['delete', 404],
  ] as const)('%s %s 오류 후 재시도를 막고 새 경로에서 도구를 복구한다', async (kind, status) => {
    const { wrapper, chat, router } = await mountChat()
    const error = { isAxiosError: true, response: { status } }
    if (kind === 'rename') vi.spyOn(chat, 'renameRoom').mockRejectedValueOnce(error)
    else vi.spyOn(chat, 'deleteRoom').mockRejectedValueOnce(error)
    await wrapper
      .get(`[aria-label="${kind === 'rename' ? '제목 변경' : '상담 삭제'}"]`)
      .trigger('click')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeDefined()
    expect(wrapper.find('[aria-label="제목 변경"]').exists()).toBe(false)
    await router.push('/chat/2')
    await flushPromises()
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    expect(wrapper.get('[aria-label="제목 변경"]').attributes('disabled')).toBeUndefined()
    expect(wrapper.get('[aria-label="상담 삭제"]').attributes('disabled')).toBeUndefined()
    wrapper.unmount()
  })

  it('모바일에서 삭제 후 내 상담 제목에 초점을 복원한다', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const { wrapper, chat, router } = await mountChat()
    vi.spyOn(chat, 'deleteRoom').mockResolvedValue()
    await wrapper.get('[aria-label="상담 삭제"]').trigger('click')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/chat')
    expect(document.activeElement).toBe(wrapper.get('aside h2').element)
    wrapper.unmount()
    vi.unstubAllGlobals()
  })
})
