export const CHAT_ROOM_TITLE_MAX_LENGTH = 100

export interface ChatRoom {
  roomId: number
  title: string
  createdAt: string
  updatedAt: string
}

export interface ChatRoomPage {
  content: ChatRoom[]
  page: number
  size: number
  totalElements: number
  totalPages: number
}

export interface UpdateChatRoomRequest {
  title: string
}
