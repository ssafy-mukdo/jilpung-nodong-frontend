import { createPinia, setActivePinia } from 'pinia'
import { effectScope, nextTick, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useAuthStore } from '@/stores/authStore'
import type { ChatMessage, ChatMessageCursorPage } from '@/types/chatMessage'
import { listChatMessages } from '@/api/chatMessageApi'
import { useChatMessages } from './useChatMessages'

vi.mock('@/api/chatMessageApi', () => ({ listChatMessages: vi.fn() }))
const list = vi.mocked(listChatMessages)
const scopes: ReturnType<typeof effectScope>[] = []
const message = (id: number, roomId = 1, createdAt = '2026-01-01T00:00:00Z'): ChatMessage => ({
  messageId: id,
  roomId,
  createdAt,
  replyToMessageId: null,
  messageRole: 'USER',
  content: '질문',
  sources: [],
})
const page = (content: ChatMessage[], nextCursor: string | null = null): ChatMessageCursorPage => ({
  content,
  hasNext: nextCursor !== null,
  nextCursor,
})
function setup() {
  const scope = effectScope()
  scopes.push(scope)
  const room = ref<number | undefined>(1)
  const state = scope.run(() => useChatMessages(room))!
  return { room, state }
}
async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0))
  await nextTick()
}
beforeEach(() => {
  setActivePinia(createPinia())
  useAuthStore().$patch({ member: { memberId: 1 } as never })
  list.mockReset()
})
afterEach(() => scopes.splice(0).forEach((scope) => scope.stop()))

it('과거 내역을 나노초와 ID 순으로 합치고 중복을 제거한다', async () => {
  list.mockResolvedValueOnce(
    page(
      [
        message(3, 1, '2026-01-01T00:00:00.000000002Z'),
        message(2, 1, '2026-01-01T00:00:00.000000001Z'),
      ],
      'older',
    ),
  )
  const { state } = setup()
  await settle()
  list.mockResolvedValueOnce(page([message(2, 1, '2026-01-01T00:00:00.000000001Z'), message(1)]))
  await state.loadMore()
  expect(state.messages.value.map((item) => item.messageId)).toEqual([1, 2, 3])
  expect(list.mock.calls[1]?.slice(0, 3)).toEqual([1, 'older', 20])
  expect(state.hasMore.value).toBe(false)
})

it('추가 조회 실패는 기존 내역과 커서를 보존하고 같은 커서로 재시도한다', async () => {
  list.mockResolvedValueOnce(page([message(3)], 'older'))
  const { state } = setup()
  await settle()
  list.mockRejectedValueOnce(new Error('offline'))
  await state.loadMore()
  expect(state.error.value).toBeTruthy()
  expect(state.messages.value).toHaveLength(1)
  list.mockResolvedValueOnce(page([message(1)]))
  await state.retry()
  expect(list.mock.calls[2]?.[1]).toBe('older')
  expect(state.error.value).toBeNull()
})

it('방 전환과 세션 변경은 이전 응답을 취소하고 늦은 결과를 무시한다', async () => {
  let complete!: (value: ChatMessageCursorPage) => void
  list.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        complete = resolve
      }),
  )
  const { state, room } = setup()
  const firstSignal = list.mock.calls[0]?.[3]
  list.mockResolvedValueOnce(page([message(7, 2)]))
  room.value = 2
  await settle()
  complete(page([message(1)]))
  await settle()
  expect(firstSignal?.aborted).toBe(true)
  expect(state.messages.value.map((item) => item.messageId)).toEqual([7])
  useAuthStore().$patch({ member: null })
  expect(state.messages.value).toEqual([])
  expect(state.hasLoaded.value).toBe(false)
})

it('중복 조회는 하나로 합치고 scope 종료시 요청을 취소한다', async () => {
  list.mockImplementation(() => new Promise(() => {}))
  const { state } = setup()
  void state.loadMessages()
  expect(list).toHaveBeenCalledTimes(1)
  scopes[0]?.stop()
  expect(list.mock.calls[0]?.[3]?.aborted).toBe(true)
})
