import type { ApiResponse } from '@/types/api'
import type { ChatRoom, ChatRoomPage, UpdateChatRoomRequest } from '@/types/chatRoom'
import { apiClient, API_REQUEST_TIMEOUT_MS } from './client'

const path = '/chat-rooms'

function unwrapRoom(data: ApiResponse<ChatRoom>, roomId?: number): ChatRoom {
  if (
    !data?.success ||
    !data.data?.roomId ||
    (roomId !== undefined && data.data.roomId !== roomId)
  ) {
    throw new Error('채팅방 정보를 확인할 수 없습니다.')
  }
  return data.data
}

export async function listChatRooms(
  page: number,
  size: number,
  signal?: AbortSignal,
): Promise<ChatRoomPage> {
  const { data } = await apiClient.get<ApiResponse<ChatRoomPage>>(path, {
    params: { page, size },
    signal,
    timeout: API_REQUEST_TIMEOUT_MS,
  })
  if (
    !data?.success ||
    !Array.isArray(data.data?.content) ||
    data.data.page !== page ||
    data.data.size !== size ||
    !Number.isSafeInteger(data.data.totalPages)
  ) {
    throw new Error('채팅방 목록을 확인할 수 없습니다.')
  }
  return data.data
}

export async function getChatRoom(roomId: number, signal?: AbortSignal): Promise<ChatRoom> {
  const { data } = await apiClient.get<ApiResponse<ChatRoom>>(`${path}/${roomId}`, {
    signal,
    timeout: API_REQUEST_TIMEOUT_MS,
  })
  return unwrapRoom(data, roomId)
}

export async function createChatRoom(signal?: AbortSignal): Promise<ChatRoom> {
  const { data, status } = await apiClient.post<ApiResponse<ChatRoom>>(path, undefined, {
    signal,
    timeout: API_REQUEST_TIMEOUT_MS,
  })
  if (status !== 201) throw new Error('채팅방 생성 결과를 확인할 수 없습니다.')
  return unwrapRoom(data)
}

export async function updateChatRoom(
  roomId: number,
  request: UpdateChatRoomRequest,
  signal?: AbortSignal,
): Promise<ChatRoom> {
  const { data } = await apiClient.patch<ApiResponse<ChatRoom>>(`${path}/${roomId}`, request, {
    signal,
    timeout: API_REQUEST_TIMEOUT_MS,
  })
  return unwrapRoom(data, roomId)
}

export async function deleteChatRoom(roomId: number, signal?: AbortSignal): Promise<void> {
  const { status } = await apiClient.delete(`${path}/${roomId}`, {
    signal,
    timeout: API_REQUEST_TIMEOUT_MS,
  })
  if (status !== 204) throw new Error('채팅방 삭제 결과를 확인할 수 없습니다.')
}
