import type { AxiosAdapter } from 'axios'
import { afterEach, expect, it, vi } from 'vitest'
import { apiClient } from './client'
import { listChatMessages } from './chatMessageApi'

const originalAdapter = apiClient.defaults.adapter
const message = {
  messageId: 1,
  roomId: 42,
  replyToMessageId: null,
  messageRole: 'ASSISTANT',
  content: '답변',
  sources: [{ type: 'LAW', id: 2, title: '출처', docNo: null, answeredAt: null }],
  createdAt: '2026-01-01T00:00:00.000000001Z',
}
afterEach(() => {
  apiClient.defaults.adapter = originalAdapter
})

it('공통 인증 클라이언트로 opaque 커서와 취소 신호를 전달하고 sources를 보존한다', async () => {
  const page = { content: [message], hasNext: true, nextCursor: 'next' }
  const adapter = vi.fn<AxiosAdapter>(async (config) => ({
    config,
    status: 200,
    statusText: '',
    headers: {},
    data: { success: true, data: page },
  }))
  apiClient.defaults.adapter = adapter
  const { signal } = new AbortController()
  await expect(listChatMessages(42, 'opaque+/', 20, signal)).resolves.toEqual(page)
  const config = adapter.mock.calls[0]?.[0]
  expect(config?.url).toBe('/chat-rooms/42/messages')
  expect(config?.params).toEqual({ cursor: 'opaque+/', size: 20 })
  expect(config?.signal).toBe(signal)
  expect(config?.timeout).toBe(15000)
})

it.each([
  { content: [{ ...message, roomId: 9 }], hasNext: false, nextCursor: null },
  { content: [message], hasNext: true, nextCursor: null },
  { content: [{ ...message, sources: {} }], hasNext: false, nextCursor: null },
])('다른 방과 잘못된 페이지 계약을 거부한다', async (page) => {
  apiClient.defaults.adapter = async (config) => ({
    config,
    status: 200,
    statusText: '',
    headers: {},
    data: { success: true, data: page },
  })
  await expect(listChatMessages(42)).rejects.toThrow('메시지 목록')
})

it.each([null, undefined])('USER의 null/누락 출처를 빈 배열로 정규화한다 (%s)', async (sources) => {
  const user = { ...message, messageRole: 'USER', sources }
  apiClient.defaults.adapter = async (config) => ({
    config,
    status: 200,
    statusText: '',
    headers: {},
    data: { success: true, data: { content: [user], hasNext: false, nextCursor: null } },
  })
  const result = await listChatMessages(42)
  expect(result.content[0]?.sources).toEqual([])
  expect(result.content[0]?.replyToMessageId).toBeNull()
})
