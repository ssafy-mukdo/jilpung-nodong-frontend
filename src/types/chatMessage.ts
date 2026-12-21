export interface ChatSource {
  type: string | null
  id: number | null
  title: string | null
  docNo: string | null
  answeredAt: string | null
}

export interface ChatMessage {
  messageId: number
  roomId: number
  replyToMessageId: number | null
  messageRole: 'USER' | 'ASSISTANT'
  content: string
  sources: ChatSource[]
  createdAt: string
}

export interface ChatMessageCursorPage {
  content: ChatMessage[]
  hasNext: boolean
  nextCursor: string | null
}
