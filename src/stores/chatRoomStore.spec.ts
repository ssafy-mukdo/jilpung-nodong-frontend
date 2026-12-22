import { AxiosError } from 'axios'
import { createPinia, disposePinia } from 'pinia'
import type { Pinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as chatRoomApi from '@/api/chatRoomApi'
import { clearDrafts, readDraft, readSubmission, writeDraft, writeSubmission } from './chatDrafts'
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

  describe('세션 경계와 상담 초안', () => {
    beforeEach(() => {
      clearDrafts()
      writeDraft(0, '새 상담 초안')
      writeDraft(1, '1번 방 초안')
      writeSubmission(1, '확인 중인 질문')
    })

    it.each([
      ['세션 종료', () => auth.endSession()],
      [
        '다른 회원 객체로 교체',
        () => {
          auth.member = {
            memberId: 2,
            email: 'two@example.com',
            nickname: '둘',
            memberRole: 'USER',
          }
        },
      ],
    ])('%s되면 상담 초안과 확인 중인 질문을 비운다', (_, changeSession) => {
      changeSession()

      expect([readDraft(0), readDraft(1), readSubmission(1)]).toEqual(['', '', ''])
    })

    it('닉네임만 바뀌면 상담 초안과 확인 중인 질문을 유지한다', () => {
      auth.updateNickname('새 닉네임')

      expect([readDraft(0), readDraft(1), readSubmission(1)]).toEqual([
        '새 상담 초안',
        '1번 방 초안',
        '확인 중인 질문',
      ])
    })
  })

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

  it('불러온 목록의 갱신이 실패하면 다음 페이지가 없어도 재시도로 다시 읽는다', async () => {
    list.mockResolvedValueOnce(page(0, [room(1)], 1))
    await store.loadRooms()
    list.mockRejectedValueOnce(new Error('offline'))
    await store.loadRooms()
    expect(store.listError).toBeTruthy()

    list.mockResolvedValueOnce(page(0, [room(2), room(1)], 2))
    await store.retryList()
    expect(list).toHaveBeenCalledTimes(3)
    expect(store.listError).toBeNull()
    expect(store.rooms.map(({ roomId }) => roomId)).toEqual([2, 1])
  })

  it('더 보기가 실패하면 재시도로 같은 페이지를 요청하고, 다음 페이지가 없으면 첫 페이지를 읽는다', async () => {
    list.mockResolvedValueOnce(page(0, [room(3), room(2)], 21))
    await store.loadRooms()
    list.mockRejectedValueOnce(new Error('offline'))
    await store.loadMore()

    list.mockResolvedValueOnce(page(1, [room(1)], 21))
    await store.retryList()
    expect(list.mock.calls.map(([pageNumber]) => pageNumber)).toEqual([0, 1, 1])
    expect(store.rooms.map(({ roomId }) => roomId)).toEqual([3, 2, 1])
    expect(store.listError).toBeNull()
    expect(store.hasMore).toBe(false)

    list.mockResolvedValueOnce(page(0, [room(3)], 1))
    await store.retryList()
    expect(list.mock.calls.map(([pageNumber]) => pageNumber)).toEqual([0, 1, 1, 0])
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

  describe('자동 생성 제목', () => {
    const titled = { ...room(1), title: '퇴직금 지급 문의' }

    beforeEach(async () => {
      vi.useFakeTimers()
      list.mockResolvedValueOnce(page(0, [room(1)], 1))
      await store.loadRooms()
    })

    afterEach(() => vi.useRealTimers())

    it('제목이 그대로면 다시 조회하고 바뀐 제목을 상세와 목록에 반영한 뒤 멈춘다', async () => {
      get.mockResolvedValueOnce(room(1)).mockResolvedValue(titled)
      const refreshing = store.refreshRoomTitle(1, '새 상담')
      await vi.advanceTimersByTimeAsync(1500)
      await refreshing
      expect(store.roomDetails[1]).toEqual(titled)
      expect(store.rooms).toEqual([titled])

      await vi.advanceTimersByTimeAsync(10_000)
      expect(get).toHaveBeenCalledTimes(2)
      expect(list).toHaveBeenCalledTimes(1)
    })

    it('정해진 횟수까지 제목이 그대로면 오류 표시 없이 멈춘다', async () => {
      get.mockResolvedValue(room(1))
      const refreshing = store.refreshRoomTitle(1, '새 상담')
      await vi.advanceTimersByTimeAsync(10_000)
      await refreshing
      expect(get).toHaveBeenCalledTimes(4)
      expect(store.listError).toBeNull()
    })

    it('조회가 실패하면 예외를 전달하지 않고 멈춘다', async () => {
      get.mockRejectedValue(new Error('offline'))
      await expect(store.refreshRoomTitle(1, '새 상담')).resolves.toBeUndefined()
      await vi.advanceTimersByTimeAsync(10_000)
      expect(get).toHaveBeenCalledTimes(1)
      expect(store.rooms).toEqual([room(1)])
    })

    it.each(['계정 변경', 'store 정리'])('대기 중 %s 시 더 조회하지 않는다', async (kind) => {
      get.mockResolvedValue(room(1))
      const refreshing = store.refreshRoomTitle(1, '새 상담')
      await vi.advanceTimersByTimeAsync(0)
      if (kind === '계정 변경')
        auth.member = {
          memberId: 2,
          email: 'two@example.com',
          nickname: '회원2',
          memberRole: 'USER',
        }
      else disposePinia(pinia)
      await refreshing
      expect(vi.getTimerCount()).toBe(0)
      expect(get).toHaveBeenCalledTimes(1)
    })

    it('대기 중 사용자가 제목을 직접 바꾸면 덮어쓰지 않는다', async () => {
      get.mockResolvedValueOnce(room(1)).mockResolvedValue(titled)
      const refreshing = store.refreshRoomTitle(1, '새 상담')
      await vi.advanceTimersByTimeAsync(0)
      const renamed = { ...room(1), title: '직접 정한 제목' }
      update.mockResolvedValueOnce(renamed)
      await store.renameRoom(1, renamed.title)

      await vi.advanceTimersByTimeAsync(10_000)
      await refreshing
      expect(get).toHaveBeenCalledTimes(1)
      expect(store.roomDetails[1]).toEqual(renamed)
      expect(store.rooms).toEqual([renamed])
    })

    it('대기 중 삭제한 방을 다시 조회하거나 되살리지 않는다', async () => {
      get.mockResolvedValueOnce(room(1)).mockResolvedValue(titled)
      const refreshing = store.refreshRoomTitle(1, '새 상담')
      await vi.advanceTimersByTimeAsync(0)
      remove.mockResolvedValueOnce(undefined)
      await store.deleteRoom(1)

      await vi.advanceTimersByTimeAsync(10_000)
      await refreshing
      expect(get).toHaveBeenCalledTimes(1)
      expect(store.roomDetails[1]).toBeUndefined()
      expect(store.rooms).toEqual([])
    })

    it('제목 생성 전에 보낸 목록 응답이 늦게 와도 새 제목을 되돌리지 않는다', async () => {
      const stale = deferred<ChatRoomPage>()
      list.mockReturnValueOnce(stale.promise)
      const listing = store.loadRooms()
      get.mockResolvedValue(titled)
      const refreshing = store.refreshRoomTitle(1, '새 상담')
      await vi.advanceTimersByTimeAsync(0)
      expect(store.rooms).toEqual([titled])

      stale.resolve(page(0, [room(1)], 1))
      await Promise.all([listing, refreshing])
      expect(store.rooms).toEqual([titled])
      expect(list).toHaveBeenCalledTimes(2)
    })
  })
})
