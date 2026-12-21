import { AxiosError } from 'axios'
import { createPinia, disposePinia } from 'pinia'
import type { Pinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as chatRoomApi from '@/api/chatRoomApi'
import type { ChatRoom, ChatRoomPage } from '@/types/chatRoom'
import { useAuthStore } from './authStore'
import { useChatRoomStore } from './chatRoomStore'

vi.mock('@/api/chatRoomApi')

function room(roomId: number, updatedAt = '2026-03-01T00:00:00.000001Z'): ChatRoom {
  return { roomId, title: '새 상담', createdAt: '2026-03-01T00:00:00Z', updatedAt }
}

function page(pageNumber: number, content: ChatRoom[], totalElements: number): ChatRoomPage {
  return {
    content,
    page: pageNumber,
    size: 20,
    totalElements,
    totalPages: Math.ceil(totalElements / 20),
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((settle, fail) => {
    resolve = settle
    reject = fail
  })
  return { promise, resolve, reject }
}

function roomError(status: number, errorCode: string) {
  return Object.assign(new AxiosError(), {
    response: { status, data: { success: false, errorCode } },
  })
}

describe('채팅방 스토어', () => {
  let pinia: Pinia
  let auth: ReturnType<typeof useAuthStore>
  let store: ReturnType<typeof useChatRoomStore>
  const list = vi.mocked(chatRoomApi.listChatRooms)
  const create = vi.mocked(chatRoomApi.createChatRoom)
  const get = vi.mocked(chatRoomApi.getChatRoom)
  const update = vi.mocked(chatRoomApi.updateChatRoom)
  const remove = vi.mocked(chatRoomApi.deleteChatRoom)

  beforeEach(() => {
    vi.resetAllMocks()
    pinia = createPinia()
    auth = useAuthStore(pinia)
    auth.member = { memberId: 1, email: 'one@example.com', nickname: '회원', memberRole: 'USER' }
    store = useChatRoomStore(pinia)
  })

  afterEach(() => disposePinia(pinia))

  it('페이지 요청을 공유하고 실패한 다음 페이지를 재시도한다', async () => {
    const first = deferred<ChatRoomPage>()
    list.mockReturnValueOnce(first.promise)
    const initial = [store.loadRooms(), store.loadRooms()]
    expect(list).toHaveBeenCalledTimes(1)
    expect(store.isLoadingRooms).toBe(true)
    first.resolve(page(0, [room(3), room(2)], 21))
    await Promise.all(initial)

    list.mockRejectedValueOnce(new Error('offline'))
    await store.loadMore()
    expect(store.listError).toBeTruthy()
    expect(store.rooms.map(({ roomId }) => roomId)).toEqual([3, 2])
    expect(store.isLoadingMore).toBe(false)
    expect(store.hasMore).toBe(true)

    list.mockResolvedValueOnce(page(1, [room(2), room(1)], 21))
    await store.loadMore()
    expect(list.mock.calls.map(([pageNumber, size]) => [pageNumber, size])).toEqual([
      [0, 20],
      [1, 20],
      [1, 20],
    ])
    expect(store.rooms.map(({ roomId }) => roomId)).toEqual([3, 2, 1])
    expect(store.listError).toBeNull()
    expect(store.hasMore).toBe(false)
  })

  it('삭제가 진행 중인 페이지의 오프셋을 바꾸면 목록을 처음부터 다시 읽는다', async () => {
    const rows = Array.from({ length: 22 }, (_, index) => room(22 - index))
    list.mockResolvedValueOnce(page(0, rows.slice(0, 20), rows.length))
    await store.loadRooms()
    const oldNext = deferred<ChatRoomPage>()
    list.mockReturnValueOnce(oldNext.promise)
    const pending = store.loadMore()
    remove.mockResolvedValueOnce(undefined)
    await store.deleteRoom(22)
    const remaining = rows.slice(1)
    list.mockResolvedValueOnce(page(0, remaining.slice(0, 20), remaining.length))
    list.mockResolvedValueOnce(page(1, remaining.slice(20), remaining.length))
    oldNext.resolve(page(1, rows.slice(20), rows.length))
    await pending

    expect(store.rooms).toEqual(remaining)
    expect(store.hasMore).toBe(false)
    expect(list.mock.calls.map(([pageNumber]) => pageNumber)).toEqual([0, 1, 0, 1])
  })

  it('실패한 생성 요청의 잠금을 해제하고 재시도 중 중복 생성은 방지한다', async () => {
    create.mockRejectedValueOnce(new Error('failed'))
    await expect(store.createRoom()).rejects.toThrow('failed')
    expect(store.isCreatingRoom).toBe(false)
    expect(store.rooms).toEqual([])

    const pending = deferred<ChatRoom>()
    create.mockReturnValueOnce(pending.promise)
    const requests = [store.createRoom(), store.createRoom()]
    expect(store.isCreatingRoom).toBe(true)
    pending.resolve(room(42))
    await expect(Promise.all(requests)).resolves.toEqual([room(42), room(42)])
    expect(create).toHaveBeenCalledTimes(2)
    expect(store.rooms).toEqual([room(42)])
    expect(store.roomDetails[42]).toEqual(room(42))
  })

  it('늦은 상세 응답으로 변경된 이름이나 정렬이 돌아가지 않게 한다', async () => {
    list.mockResolvedValueOnce(page(0, [room(2), room(1)], 2))
    await store.loadRooms()
    const oldDetail = deferred<ChatRoom>()
    get.mockReturnValueOnce(oldDetail.promise)
    const detail = store.getRoom(1)
    const updated = { ...room(1, '2026-03-01T00:00:00.000002Z'), title: '제목 변경' }
    update.mockResolvedValueOnce(updated)
    await store.renameRoom(1, ' 제목 변경 ')
    oldDetail.resolve(room(1))
    await expect(detail).resolves.toEqual(updated)
    expect(update).toHaveBeenCalledWith(1, { title: '제목 변경' }, expect.any(AbortSignal))
    expect(store.rooms).toEqual([updated, room(2)])
    expect(store.roomDetails[1]).toEqual(updated)
  })

  it.each([
    ['상세 조회', 'get', 403, 'CHAT_ROOM_FORBIDDEN'],
    ['상세 조회', 'get', 404, 'CHAT_ROOM_NOT_FOUND'],
    ['이름 변경', 'update', 403, 'CHAT_ROOM_FORBIDDEN'],
    ['이름 변경', 'update', 404, 'CHAT_ROOM_NOT_FOUND'],
    ['삭제 재시도', 'remove', 403, 'CHAT_ROOM_FORBIDDEN'],
    ['삭제 재시도', 'remove', 404, 'CHAT_ROOM_NOT_FOUND'],
  ] as const)(
    '%s 중 방에 접근할 수 없으면 기존 오류를 전달하고 캐시와 목록을 갱신한다',
    async (_, operation, status, code) => {
      const rows = Array.from({ length: 22 }, (_, index) => room(22 - index))
      list.mockResolvedValueOnce(page(0, rows.slice(0, 20), rows.length))
      get.mockResolvedValueOnce(room(22))
      await store.loadRooms()
      await store.getRoom(22)
      const error = roomError(status, code)

      const requests = {
        get: () => store.getRoom(22),
        update: () => store.renameRoom(22, '새 제목'),
        remove: () => store.deleteRoom(22),
      }
      const mocks = { get, update, remove }
      mocks[operation].mockRejectedValueOnce(error)
      await expect(requests[operation]()).rejects.toBe(error)
      expect(store.rooms.map(({ roomId }) => roomId)).not.toContain(22)
      expect(store.roomDetails[22]).toBeUndefined()
      expect(store.pendingRoomIds.size).toBe(0)

      const remaining = rows.slice(1)
      list.mockResolvedValueOnce(page(0, remaining.slice(0, 20), remaining.length))
      list.mockResolvedValueOnce(page(1, remaining.slice(20), remaining.length))
      await store.loadMore()
      expect(list.mock.calls.map(([pageNumber]) => pageNumber)).toEqual([0, 0, 1])
      expect(store.rooms).toEqual(remaining)
    },
  )

  it('방 자체의 접근 오류와 무관한 요청 실패는 상세 캐시와 목록을 보존한다', async () => {
    list.mockResolvedValueOnce(page(0, [room(1)], 1))
    get.mockResolvedValueOnce(room(1))
    await store.loadRooms()
    await store.getRoom(1)
    const forbidden = roomError(403, 'ACCESS_DENIED')
    const unavailable = roomError(500, 'INTERNAL_ERROR')
    get.mockRejectedValueOnce(forbidden)
    update.mockRejectedValueOnce(unavailable)
    remove.mockRejectedValueOnce(unavailable)

    await expect(store.getRoom(1)).rejects.toBe(forbidden)
    await expect(store.renameRoom(1, '새 제목')).rejects.toBe(unavailable)
    await expect(store.deleteRoom(1)).rejects.toBe(unavailable)
    expect(store.rooms).toEqual([room(1)])
    expect(store.roomDetails[1]).toEqual(room(1))
    expect(store.pendingRoomIds.size).toBe(0)
  })

  it('늦은 상세 접근 오류가 이후 수정된 방을 제거하지 않는다', async () => {
    const oldDetail = deferred<ChatRoom>()
    get.mockReturnValueOnce(oldDetail.promise)
    const error = roomError(403, 'CHAT_ROOM_FORBIDDEN')
    const detail = expect(store.getRoom(1)).rejects.toBe(error)
    const updated = { ...room(1), title: '수정된 제목' }
    update.mockResolvedValueOnce(updated)
    await store.renameRoom(1, updated.title)

    oldDetail.reject(error)
    await detail
    expect(store.rooms).toEqual([updated])
    expect(store.roomDetails[1]).toEqual(updated)
  })

  it('접근 오류로 제거한 방을 늦은 상세 응답이 복구하지 않는다', async () => {
    const oldDetail = deferred<ChatRoom>()
    get.mockReturnValueOnce(oldDetail.promise)
    const detail = expect(store.getRoom(1)).rejects.toMatchObject({ code: 'ERR_CANCELED' })
    const error = roomError(404, 'CHAT_ROOM_NOT_FOUND')
    update.mockRejectedValueOnce(error)
    await expect(store.renameRoom(1, '새 제목')).rejects.toBe(error)

    oldDetail.resolve(room(1))
    await detail
    expect(store.rooms).toEqual([])
    expect(store.roomDetails[1]).toBeUndefined()
  })

  it.each(['get', 'update', 'remove'] as const)(
    '이전 세션의 %s 접근 오류가 새 세션의 같은 방을 제거하지 않는다',
    async (operation) => {
      const pending = deferred<ChatRoom>()
      const requests = {
        get: () => store.getRoom(1),
        update: () => store.renameRoom(1, '새 제목'),
        remove: () => store.deleteRoom(1),
      }
      if (operation === 'remove')
        remove.mockImplementationOnce(() => pending.promise.then(() => {}))
      else ({ get, update })[operation].mockReturnValueOnce(pending.promise)
      const request = expect(requests[operation]()).rejects.toMatchObject({ code: 'ERR_CANCELED' })
      auth.member = { memberId: 2, email: 'two@example.com', nickname: '회원2', memberRole: 'USER' }
      list.mockResolvedValueOnce(page(0, [room(1)], 1))
      get.mockResolvedValueOnce(room(1))
      await store.loadRooms()
      await store.getRoom(1)

      pending.reject(roomError(403, 'CHAT_ROOM_FORBIDDEN'))
      await request
      expect(store.rooms).toEqual([room(1)])
      expect(store.roomDetails[1]).toEqual(room(1))
      expect(store.pendingRoomIds.size).toBe(0)
    },
  )

  it('계정이 바뀌면 이전 계정 캐시와 진행 중인 요청을 초기화한다', async () => {
    list.mockResolvedValueOnce(page(0, [room(1)], 1))
    get.mockResolvedValueOnce(room(1))
    await store.loadRooms()
    await store.getRoom(1)
    const oldCreate = deferred<ChatRoom>()
    create.mockReturnValueOnce(oldCreate.promise)
    const oldRequest = expect(store.createRoom()).rejects.toMatchObject({ code: 'ERR_CANCELED' })

    auth.member = null
    auth.member = { memberId: 2, email: 'two@example.com', nickname: '회원2', memberRole: 'USER' }
    expect(store.isCreatingRoom).toBe(false)
    expect(store.hasLoadedRooms).toBe(false)
    expect(store.roomDetails).toEqual({})
    expect(store.rooms).toEqual([])
    expect(create.mock.calls[0]?.[0]?.aborted).toBe(true)

    list.mockResolvedValueOnce(page(0, [room(2)], 1))
    await store.loadRooms()
    oldCreate.resolve(room(100))
    await oldRequest
    expect(store.rooms).toEqual([room(2)])
  })
})
