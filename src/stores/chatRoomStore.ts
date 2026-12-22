import { CanceledError, isAxiosError, isCancel } from 'axios'
import { defineStore } from 'pinia'
import { onScopeDispose, ref, watch } from 'vue'
import * as chatRoomApi from '@/api/chatRoomApi'
import type { ErrorResponse } from '@/types/api'
import type { ChatRoom } from '@/types/chatRoom'
import { useAuthStore } from './authStore'
import { clearDrafts } from './chatDrafts'

const pageSize = 20
const listFailure = '채팅방 목록을 불러오지 못했습니다. 다시 시도해 주세요.'
const titleAttempts = 4
const titleInterval = 1500

function timestampKey(value: string) {
  // Instant responses are UTC and may carry more precision than JavaScript Date.
  return value.replace(
    /(?:\.(\d+))?Z$/,
    (_, fraction: string | undefined) => `.${(fraction ?? '').padEnd(9, '0')}Z`,
  )
}

function mergeRooms(current: ChatRoom[], incoming: ChatRoom[]) {
  const rooms = new Map(current.map((room) => [room.roomId, room]))
  for (const room of incoming) rooms.set(room.roomId, room)
  return [...rooms.values()].sort(
    (a, b) =>
      timestampKey(b.updatedAt).localeCompare(timestampKey(a.updatedAt)) || b.roomId - a.roomId,
  )
}

function isUnavailableRoom(error: unknown) {
  if (!isAxiosError<ErrorResponse>(error)) return false
  const status = error.response?.status
  const code = error.response?.data?.errorCode
  return (
    (status === 403 && code === 'CHAT_ROOM_FORBIDDEN') ||
    (status === 404 && code === 'CHAT_ROOM_NOT_FOUND')
  )
}

async function inSession<T>(signal: AbortSignal, request: () => Promise<T>): Promise<T> {
  try {
    signal.throwIfAborted()
    const result = await request()
    signal.throwIfAborted()
    return result
  } catch (error) {
    signal.throwIfAborted()
    throw error
  }
}

function wait(delayMs: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    const abort = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort)
      resolve()
    }, delayMs)
    signal.addEventListener('abort', abort, { once: true })
  })
}

export const useChatRoomStore = defineStore('chatRoom', () => {
  const auth = useAuthStore()
  const rooms = ref<ChatRoom[]>([])
  const roomDetails = ref<Partial<Record<number, ChatRoom>>>({})
  const hasLoadedRooms = ref(false)
  const isLoadingRooms = ref(false)
  const isLoadingMore = ref(false)
  const hasMore = ref(false)
  const listError = ref<string | null>(null)
  const isCreatingRoom = ref(false)
  const pendingRoomIds = ref(new Set<number>())

  let session = new AbortController()
  let nextPage = 0
  let roomListVersion = 0
  let loadedListVersion = 0
  let listRequest: Promise<void> | undefined
  let failedAppend = false
  let createRequest: Promise<ChatRoom> | undefined
  const roomVersions = new Map<number, number>()
  const detailRequests = new Map<number, Promise<ChatRoom>>()

  function abortSession() {
    session.abort(new CanceledError('인증 세션이 변경되었습니다.'))
  }

  watch(
    () => auth.member,
    () => {
      abortSession()
      // Cleared here, not by a screen: a session can also end while no chat screen is mounted.
      clearDrafts()
      session = new AbortController()
      rooms.value = []
      roomDetails.value = {}
      hasLoadedRooms.value = false
      isLoadingRooms.value = false
      isLoadingMore.value = false
      hasMore.value = false
      listError.value = null
      isCreatingRoom.value = false
      pendingRoomIds.value.clear()
      nextPage = 0
      roomListVersion = 0
      loadedListVersion = 0
      listRequest = undefined
      failedAppend = false
      createRequest = undefined
      roomVersions.clear()
      detailRequests.clear()
    },
    { flush: 'sync' },
  )
  onScopeDispose(abortSession)

  function requireSession() {
    if (!auth.member) throw new CanceledError('인증 세션이 없습니다.')
    return session.signal
  }

  async function fetchPages(append: boolean, signal: AbortSignal) {
    // Room changes can shift offsets. Refresh the visible pages before asking
    // for more, and discard pages fetched across a change.
    let version: number
    do {
      version = roomListVersion
      const target = append ? nextPage : 0
      const canAppend = append && loadedListVersion === version
      let page = canAppend ? nextPage : 0
      let content = canAppend ? [...rooms.value] : []
      while (true) {
        const result = await inSession(signal, () =>
          chatRoomApi.listChatRooms(page, pageSize, signal),
        )
        signal.throwIfAborted()
        if (version !== roomListVersion) break
        content = content.concat(result.content)
        page = result.page + 1
        if (page > target || page >= result.totalPages) {
          rooms.value = mergeRooms([], content)
          nextPage = page
          hasMore.value = page < result.totalPages
          loadedListVersion = version
          hasLoadedRooms.value = true
          return
        }
      }
    } while (version !== roomListVersion)
  }

  async function loadList(append: boolean): Promise<void> {
    if (!auth.member) return
    if (listRequest) return listRequest
    if (append && !hasMore.value) return
    const signal = requireSession()
    isLoadingMore.value = append
    isLoadingRooms.value = !append
    listError.value = null
    listRequest = fetchPages(append, signal)
      .catch((error: unknown) => {
        if (signal.aborted || isCancel(error)) return
        failedAppend = append
        listError.value = listFailure
      })
      .finally(() => {
        if (signal.aborted) return
        listRequest = undefined
        isLoadingMore.value = false
        isLoadingRooms.value = false
      })
    return listRequest
  }

  function loadRooms() {
    return loadList(false)
  }

  function loadMore() {
    return loadList(true)
  }

  // Without a next page an append does nothing, so refresh the first page instead.
  function retryList() {
    return loadList(failedAppend && hasMore.value)
  }

  async function getRoom(roomId: number): Promise<ChatRoom> {
    const signal = requireSession()
    const existing = detailRequests.get(roomId)
    if (existing) return existing
    const version = roomVersions.get(roomId)
    const pending = inSession(signal, () => chatRoomApi.getChatRoom(roomId, signal))
      .then((room) => {
        signal.throwIfAborted()
        if (version !== roomVersions.get(roomId)) {
          const updated = roomDetails.value[roomId]
          if (updated) return updated
          throw new CanceledError('채팅방 정보가 변경되었습니다.')
        }
        roomDetails.value[roomId] = room
        return room
      })
      .catch((error: unknown) => {
        if (!signal.aborted && version === roomVersions.get(roomId) && isUnavailableRoom(error)) {
          removeRoom(roomId)
        }
        throw error
      })
      .finally(() => {
        if (!signal.aborted) detailRequests.delete(roomId)
      })
    detailRequests.set(roomId, pending)
    return pending
  }

  // Only the title changes, so the list order and page offsets stay valid.
  function applyTitle(roomId: number) {
    const title = roomDetails.value[roomId]?.title
    if (title === undefined) return
    rooms.value = rooms.value.map((room) => (room.roomId === roomId ? { ...room, title } : room))
  }

  // The server titles a room from its first question in the background, possibly
  // after the answer has finished, and keeps the default title if that fails.
  async function refreshRoomTitle(roomId: number, previousTitle: string): Promise<void> {
    if (!auth.member) return
    const signal = session.signal
    const version = roomVersions.get(roomId)
    try {
      for (let attempt = 1; attempt <= titleAttempts; attempt += 1) {
        if (attempt > 1) await wait(titleInterval, signal)
        // A rename or deletion made while waiting wins over the generated title.
        if (version !== roomVersions.get(roomId)) return
        const room = await getRoom(roomId)
        if (room.title === previousTitle) continue
        applyTitle(roomId)
        // A list request already in flight can still bring the previous title back.
        await listRequest
        if (!signal.aborted) applyTitle(roomId)
        return
      }
    } catch {
      // The generated title is optional: keep the current one without an error.
    }
  }

  function invalidateOffsets(roomId: number) {
    roomListVersion += 1
    roomVersions.set(roomId, roomListVersion)
  }

  function saveRoom(room: ChatRoom) {
    invalidateOffsets(room.roomId)
    roomDetails.value[room.roomId] = room
    rooms.value = mergeRooms(rooms.value, [room])
    return room
  }

  function removeRoom(roomId: number) {
    invalidateOffsets(roomId)
    delete roomDetails.value[roomId]
    rooms.value = rooms.value.filter((room) => room.roomId !== roomId)
  }

  async function createRoom(): Promise<ChatRoom> {
    const signal = requireSession()
    if (createRequest) return createRequest
    isCreatingRoom.value = true
    createRequest = inSession(signal, () => chatRoomApi.createChatRoom(signal))
      .then((room) => {
        signal.throwIfAborted()
        return saveRoom(room)
      })
      .finally(() => {
        if (signal.aborted) return
        createRequest = undefined
        isCreatingRoom.value = false
      })
    return createRequest
  }

  async function editRoom<T>(roomId: number, operation: (signal: AbortSignal) => Promise<T>) {
    const signal = requireSession()
    if (pendingRoomIds.value.has(roomId)) throw new CanceledError('채팅방을 변경하는 중입니다.')
    pendingRoomIds.value.add(roomId)
    try {
      return await operation(signal)
    } catch (error) {
      if (!signal.aborted && isUnavailableRoom(error)) removeRoom(roomId)
      throw error
    } finally {
      if (!signal.aborted) pendingRoomIds.value.delete(roomId)
    }
  }

  async function renameRoom(roomId: number, title: string): Promise<ChatRoom> {
    return editRoom(roomId, async (signal) => {
      const updated = await inSession(signal, () =>
        chatRoomApi.updateChatRoom(roomId, { title: title.trim() }, signal),
      )
      signal.throwIfAborted()
      return saveRoom(updated)
    })
  }

  async function deleteRoom(roomId: number): Promise<void> {
    return editRoom(roomId, async (signal) => {
      await inSession(signal, () => chatRoomApi.deleteChatRoom(roomId, signal))
      signal.throwIfAborted()
      removeRoom(roomId)
    })
  }

  return {
    rooms,
    roomDetails,
    hasLoadedRooms,
    isLoadingRooms,
    isLoadingMore,
    hasMore,
    listError,
    isCreatingRoom,
    pendingRoomIds,
    loadRooms,
    loadMore,
    retryList,
    getRoom,
    refreshRoomTitle,
    createRoom,
    renameRoom,
    deleteRoom,
  }
})
