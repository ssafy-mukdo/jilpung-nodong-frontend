import type { ApiResponse } from '@/types/api'
import type { ChatMessageCursorPage } from '@/types/chatMessage'
import { apiClient, API_REQUEST_TIMEOUT_MS } from './client'

export async function listChatMessages(
  roomId: number,
  cursor?: string,
  size = 20,
  signal?: AbortSignal,
): Promise<ChatMessageCursorPage> {
  const { data } = await apiClient.get<ApiResponse<ChatMessageCursorPage>>(
    `/chat-rooms/${roomId}/messages`,
    { params: { cursor, size }, signal, timeout: API_REQUEST_TIMEOUT_MS },
  )
  const page = data?.data
  if (
    !data?.success ||
    !page ||
    !Array.isArray(page.content) ||
    typeof page.hasNext !== 'boolean' ||
    (page.hasNext
      ? typeof page.nextCursor !== 'string' || !page.nextCursor
      : page.nextCursor !== null) ||
    page.content.some(
      (message) =>
        message.roomId !== roomId ||
        !Number.isSafeInteger(message.messageId) ||
        message.messageId <= 0 ||
        !['USER', 'ASSISTANT'].includes(message.messageRole) ||
        typeof message.content !== 'string' ||
        (message.sources != null && !Array.isArray(message.sources)) ||
        typeof message.createdAt !== 'string' ||
        !Number.isFinite(Date.parse(message.createdAt)),
    )
  ) {
    throw new Error('메시지 목록을 확인할 수 없습니다.')
  }
  return {
    ...page,
    content: page.content.map((message) => ({ ...message, sources: message.sources ?? [] })),
  }
}
