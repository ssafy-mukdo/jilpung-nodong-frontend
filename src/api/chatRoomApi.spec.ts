import type { AxiosAdapter } from 'axios'
import { afterEach, expect, it, vi } from 'vitest'
import {
  createChatRoom,
  deleteChatRoom,
  getChatRoom,
  listChatRooms,
  updateChatRoom,
} from './chatRoomApi'
import { apiClient } from './client'

const originalAdapter = apiClient.defaults.adapter
const room = {
  roomId: 42,
  title: '새 상담',
  createdAt: '2026-03-01T00:00:00Z',
  updatedAt: '2026-03-01T00:00:00Z',
}
const page = { content: [room], page: 1, size: 20, totalElements: 21, totalPages: 2 }

afterEach(() => {
  apiClient.defaults.adapter = originalAdapter
})

it('공통 클라이언트에서 채팅방 조회, 생성, 이름 변경, 삭제 계약을 사용한다', async () => {
  const adapter = vi.fn<AxiosAdapter>(async (config) => {
    const status = config.method === 'post' ? 201 : config.method === 'delete' ? 204 : 200
    const payload = config.params ? page : room
    return {
      config,
      status,
      statusText: '',
      headers: {},
      data: status === 204 ? undefined : { success: true, data: payload },
    }
  })
  apiClient.defaults.adapter = adapter
  const { signal } = new AbortController()

  await expect(listChatRooms(1, 20, signal)).resolves.toEqual(page)
  await expect(getChatRoom(room.roomId, signal)).resolves.toEqual(room)
  await expect(createChatRoom(signal)).resolves.toEqual(room)
  await expect(updateChatRoom(room.roomId, { title: '상담 내역' }, signal)).resolves.toEqual(room)
  await expect(deleteChatRoom(room.roomId, signal)).resolves.toBeUndefined()

  expect(adapter.mock.calls.map(([config]) => [config.method, apiClient.getUri(config)])).toEqual([
    ['get', '/api/v1/chat-rooms?page=1&size=20'],
    ['get', '/api/v1/chat-rooms/42'],
    ['post', '/api/v1/chat-rooms'],
    ['patch', '/api/v1/chat-rooms/42'],
    ['delete', '/api/v1/chat-rooms/42'],
  ])
  expect(adapter.mock.calls[2]?.[0].data).toBeUndefined()
  expect(adapter.mock.calls[3]?.[0].data).toBe(JSON.stringify({ title: '상담 내역' }))
  expect(
    adapter.mock.calls.every(([config]) => config.signal === signal && config.timeout === 15000),
  ).toBe(true)
})
