import type { ChatSource } from './chatMessage'

export interface ChatStreamMeta {
  requestId: string
  roomId: number
  userMessageId: number
}

export interface ChatStreamDelta {
  text: string
}

export interface ChatStreamDone {
  assistantMessageId: number
  responseType: string
  sources: ChatSource[]
}

export type ChatStreamAction = 'CONNECT_COUNSELOR' | 'ASK_BOARD'

export interface ChatStreamError {
  errorCode: string
  message: string
  actions: ChatStreamAction[]
}

export type ChatStreamEvent =
  | { type: 'meta'; data: ChatStreamMeta }
  | { type: 'delta'; data: ChatStreamDelta }
  | { type: 'done'; data: ChatStreamDone }
  | { type: 'error'; data: ChatStreamError }

export interface ChatStreamOptions {
  signal?: AbortSignal
  onEvent: (event: ChatStreamEvent) => void
  /** Maximum time without a response chunk, including the initial HTTP response. */
  timeoutMs?: number
}
