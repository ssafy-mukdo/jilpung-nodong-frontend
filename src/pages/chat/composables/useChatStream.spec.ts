import { createPinia, setActivePinia } from 'pinia'
import { effectScope, ref } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { streamChatMessage } from '@/api/chatStreamApi'
import { listChatMessages } from '@/api/chatMessageApi'
import { createChatRoom } from '@/api/chatRoomApi'
import { useAuthStore } from '@/stores/authStore'
import type { ChatMessageCursorPage } from '@/types/chatMessage'
import { clearDrafts, readSubmission } from '../drafts'
import { useChatStream } from './useChatStream'

vi.mock('@/api/chatStreamApi', () => ({ streamChatMessage: vi.fn() }))
vi.mock('@/api/chatMessageApi', () => ({ listChatMessages: vi.fn() }))
vi.mock('@/api/chatRoomApi', () => ({
  createChatRoom: vi.fn(),
  listChatRooms: vi.fn().mockResolvedValue({ content: [], page: 0, totalPages: 0 }),
}))
const scopes: ReturnType<typeof effectScope>[] = []
const done = {
  assistantMessageId: 12,
  responseType: 'LLM',
  sources: [{ type: 'LAW', id: 1, title: '근로기준법', docNo: null, answeredAt: null }],
}
const empty = { content: [], hasNext: false, nextCursor: null }
function deferredPage() {
  let resolve!: (page: ChatMessageCursorPage) => void
  const promise = new Promise<ChatMessageCursorPage>((complete) => {
    resolve = complete
  })
  return { promise, resolve }
}
function setup(id: number | undefined) {
  const room = ref(id)
  const created = vi.fn()
  const scope = effectScope()
  scopes.push(scope)
  const state = scope.run(() => useChatStream(room, created))!
  return { state, room, created, scope }
}
beforeEach(() => {
  vi.clearAllMocks()
  clearDrafts()
  setActivePinia(createPinia())
  useAuthStore().member = { memberId: 1 } as never
  vi.mocked(listChatMessages).mockReset().mockResolvedValue(empty)
})
afterEach(() => scopes.splice(0).forEach((scope) => scope.stop()))

it('메타·조각·완료를 연결하고 저장된 출처 및 질문 ID를 보존한다', async () => {
  const { state } = setup(1)
  vi.mocked(streamChatMessage).mockImplementation(async (_id, _content, options) => {
    options.onEvent({ type: 'meta', data: { requestId: 'a', roomId: 1, userMessageId: 11 } })
    options.onEvent({ type: 'delta', data: { text: '첫 ' } })
    options.onEvent({ type: 'delta', data: { text: '답변' } })
    expect(state.messages.value.at(-1)?.content).toBe('첫 답변')
    options.onEvent({ type: 'done', data: done })
    return done
  })
  expect(await state.submit('질문')).toBe(true)
  expect(state.history.messages.value.map((item) => item.messageId)).toEqual([11, 12])
  expect(state.history.messages.value[1]?.sources).toEqual(done.sources)
  expect(state.preservedQuestion.value).toBe('')
})

it('미접수 오류는 질문을 보존하고, 방은 첫 유효 전송에서 한 번만 만든다', async () => {
  const { state, created } = setup(undefined)
  vi.mocked(createChatRoom).mockResolvedValue({
    roomId: 5,
    title: '새 상담',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  })
  vi.mocked(streamChatMessage).mockRejectedValue({ accepted: false })
  expect(await state.submit('   ')).toBe(false)
  expect(await state.submit('x'.repeat(2001))).toBe(false)
  expect(createChatRoom).not.toHaveBeenCalled()
  expect(await state.submit('질문')).toBe(false)
  expect(await state.submit('질문')).toBe(false)
  expect(createChatRoom).toHaveBeenCalledTimes(1)
  expect(created).toHaveBeenCalledWith(5)
  expect(state.preservedQuestion.value).toBe('질문')
})

it('중복 전송을 차단하고 방 전환 후 지연 조각과 완료를 무시한다', async () => {
  const { state, room } = setup(1)
  let complete!: () => void
  vi.mocked(streamChatMessage).mockImplementation(
    (_id, _content, options) =>
      new Promise((resolve) => {
        complete = () => {
          options.onEvent({ type: 'delta', data: { text: '옛 방 답변' } })
          resolve(done)
        }
      }),
  )
  const pending = state.submit('질문')
  expect(await state.submit('질문')).toBe(false)
  const signal = vi.mocked(streamChatMessage).mock.calls[0]?.[2].signal
  room.value = 2
  expect(signal?.aborted).toBe(true)
  complete()
  await pending
  expect(state.messages.value).toEqual([])
  expect(streamChatMessage).toHaveBeenCalledTimes(1)
  expect(readSubmission(1)).toBe('질문')
  room.value = 1
  expect(state.needsRecovery.value).toBe(true)
  expect(state.preservedQuestion.value).toBe('질문')
})

it('부분 응답 오류와 EOF는 자동 재전송하지 않고 GET 실패 동안 재전송을 막는다', async () => {
  const { state } = setup(1)
  await state.history.loadMessages()
  vi.mocked(streamChatMessage).mockImplementation(async (_id, _content, options) => {
    options.onEvent({ type: 'meta', data: { requestId: 'a', roomId: 1, userMessageId: 11 } })
    options.onEvent({ type: 'delta', data: { text: '불완전 답변' } })
    throw new Error('EOF')
  })
  vi.mocked(listChatMessages).mockRejectedValueOnce(new Error('offline'))
  expect(await state.submit('질문')).toBe(true)
  expect(state.needsRecovery.value).toBe(true)
  expect(state.messages.value.at(-1)?.content).toBe('불완전 답변')
  expect(readSubmission(1)).toBe('질문')
  expect(await state.submit('질문')).toBe(false)
  expect(streamChatMessage).toHaveBeenCalledTimes(1)
  await state.recover()
  expect(state.needsRecovery.value).toBe(false)
  expect(state.messages.value).toEqual([])
  expect(state.preservedQuestion.value).toBe('질문')
  expect(readSubmission(1)).toBe('')
})

it.each([
  { page: '이전 페이지', cursor: 'older' },
  { page: '최신 페이지', cursor: undefined },
])('$page 조회 중 스트림이 끊기면 새 최신 내역 요청으로 복구한다', async ({ cursor }) => {
  const list = vi.mocked(listChatMessages)
  list.mockResolvedValueOnce({ content: [], hasNext: true, nextCursor: 'older' })
  const { state } = setup(1)
  await state.history.loadMessages()
  const inFlight = deferredPage()
  list.mockReturnValueOnce(inFlight.promise)
  const loading = cursor ? state.history.loadMore() : state.history.loadMessages()
  const previousSignal = list.mock.calls[1]?.[3]
  const latest = deferredPage()
  list.mockReturnValueOnce(latest.promise)
  vi.mocked(streamChatMessage).mockImplementation(async (_id, _content, options) => {
    options.onEvent({ type: 'meta', data: { requestId: 'a', roomId: 1, userMessageId: 11 } })
    throw new Error('EOF')
  })

  const sending = state.submit('질문')
  await vi.waitFor(() => expect(state.needsRecovery.value).toBe(true))
  expect(list.mock.calls.map((args) => args[1])).toEqual([undefined, cursor, undefined])
  expect(previousSignal?.aborted).toBe(true)
  inFlight.resolve(empty)
  await loading
  expect(state.needsRecovery.value).toBe(true)
  expect(state.messages.value.map((item) => item.messageId)).toEqual([11, -2])
  expect(readSubmission(1)).toBe('질문')

  latest.resolve({
    ...empty,
    content: [
      {
        messageId: 11,
        roomId: 1,
        messageRole: 'USER',
        content: '질문',
        sources: [],
        replyToMessageId: null,
        createdAt: '2026-12-21T00:00:00Z',
      },
    ],
  })
  expect(await sending).toBe(true)
  expect(state.messages.value.map((item) => item.messageId)).toEqual([11])
  expect(state.needsRecovery.value).toBe(false)
  expect(readSubmission(1)).toBe('')
})

it('복구 요청 중 방을 전환하면 이전 방의 응답을 무시하고 질문을 보존한다', async () => {
  const list = vi.mocked(listChatMessages)
  const { state, room } = setup(1)
  await state.history.loadMessages()
  const latest = deferredPage()
  list.mockReturnValueOnce(latest.promise)
  vi.mocked(streamChatMessage).mockRejectedValueOnce(new Error('EOF'))

  const sending = state.submit('질문')
  await vi.waitFor(() => expect(list).toHaveBeenCalledTimes(2))
  const recoverySignal = list.mock.calls[1]?.[3]
  room.value = 2
  await state.history.loadMessages()
  expect(recoverySignal?.aborted).toBe(true)
  latest.resolve(empty)
  expect(await sending).toBe(false)
  expect(state.needsRecovery.value).toBe(false)
  expect(state.messages.value).toEqual([])
  expect(readSubmission(1)).toBe('질문')
})

it.each(['session', 'unmount'])('%s은 진행 중 요청을 취소한다', async (kind) => {
  const { state, scope } = setup(1)
  vi.mocked(streamChatMessage).mockImplementation(() => new Promise(() => {}))
  void state.submit('질문')
  const signal = vi.mocked(streamChatMessage).mock.calls[0]?.[2].signal
  if (kind === 'session') useAuthStore().member = { memberId: 2 } as never
  else scope.stop()
  expect(signal?.aborted).toBe(true)
})
