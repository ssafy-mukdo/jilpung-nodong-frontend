import { API_BASE_URL } from '@/constants/api'
import { useAuthStore } from '@/stores/authStore'
import type {
  ChatStreamAction,
  ChatStreamDone,
  ChatStreamEvent,
  ChatStreamOptions,
} from '@/types/chatStream'

export const CHAT_STREAM_TIMEOUT_MS = 75_000

export class ChatStreamRequestError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly accepted: boolean | 'unknown',
    public readonly status?: number,
    public readonly actions: ChatStreamAction[] = [],
  ) {
    super(message)
    this.name = 'ChatStreamRequestError'
  }
}

const positiveId = (value: unknown) => Number.isSafeInteger(value) && Number(value) > 0
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
const streamAction = (value: unknown): value is ChatStreamAction =>
  value === 'CONNECT_COUNSELOR' || value === 'ASK_BOARD'

function parseEvent(type: string, text: string, roomId: number): ChatStreamEvent {
  const data: unknown = JSON.parse(text)
  if (record(data)) {
    if (
      type === 'meta' &&
      typeof data.requestId === 'string' &&
      data.requestId.length > 0 &&
      data.roomId === roomId &&
      positiveId(data.userMessageId)
    )
      return { type, data: data as unknown as Extract<ChatStreamEvent, { type: 'meta' }>['data'] }
    if (type === 'delta' && typeof data.text === 'string')
      return { type, data: { text: data.text } }
    if (
      type === 'done' &&
      positiveId(data.assistantMessageId) &&
      typeof data.responseType === 'string' &&
      Array.isArray(data.sources) &&
      data.sources.every(
        (source: unknown) =>
          record(source) &&
          (source.type === null || typeof source.type === 'string') &&
          (source.id === null || positiveId(source.id)) &&
          ['title', 'docNo', 'answeredAt'].every(
            (key) => source[key] === null || typeof source[key] === 'string',
          ),
      )
    )
      return { type, data: data as unknown as ChatStreamDone }
    if (
      type === 'error' &&
      typeof data.errorCode === 'string' &&
      typeof data.message === 'string'
    ) {
      const actions = Array.isArray(data.actions) ? data.actions.filter(streamAction) : []
      return { type, data: { errorCode: data.errorCode, message: data.message, actions } }
    }
  }
  throw new Error('잘못된 스트림 이벤트입니다.')
}

export async function streamChatMessage(
  roomId: number,
  content: string,
  options: ChatStreamOptions,
): Promise<ChatStreamDone> {
  if (!positiveId(roomId) || !content.trim() || content.length > 2000) {
    throw new ChatStreamRequestError('질문은 1~2000자로 입력해 주세요.', 'VALIDATION_ERROR', false)
  }
  const controller = new AbortController()
  const abort = () => controller.abort(options.signal?.reason)
  options.signal?.addEventListener('abort', abort, { once: true })
  if (options.signal?.aborted) abort()
  let timedOut = false
  let accepted = false
  let posted = false
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  const resetTimeout = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      timedOut = true
      controller.abort(new DOMException('답변 대기 시간이 초과되었습니다.', 'TimeoutError'))
    }, options.timeoutMs ?? CHAT_STREAM_TIMEOUT_MS)
  }
  // Race every asynchronous operation so cancellation also releases pending refresh/read waits.
  const interrupted = new Promise<never>((_, reject) => {
    controller.signal.addEventListener('abort', () => reject(controller.signal.reason), {
      once: true,
    })
  })
  void interrupted.catch(() => undefined)
  const wait = <T>(operation: Promise<T>) => Promise.race([operation, interrupted])
  try {
    controller.signal.throwIfAborted()
    resetTimeout()
    posted = true
    const response = await wait(
      useAuthStore().authenticatedFetch(`${API_BASE_URL}/chat-rooms/${roomId}/messages`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Accept: 'text/event-stream',
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ content }),
      }),
    )
    if (!response.ok) {
      let body: unknown
      try {
        body = await wait(response.json())
      } catch {
        controller.signal.throwIfAborted()
      }
      const knownRejected =
        [400, 401, 403, 404, 409, 429].includes(response.status) ||
        (response.status === 503 && record(body) && body.errorCode === 'AI_UNAVAILABLE')
      throw new ChatStreamRequestError(
        record(body) && typeof body.message === 'string'
          ? body.message
          : '질문을 전송하지 못했습니다.',
        record(body) && typeof body.errorCode === 'string' ? body.errorCode : 'HTTP_ERROR',
        knownRejected ? false : 'unknown',
        response.status,
      )
    }
    if (
      !response.headers.get('Content-Type')?.toLowerCase().startsWith('text/event-stream') ||
      !response.body
    ) {
      throw new ChatStreamRequestError(
        '답변 스트림을 확인할 수 없습니다.',
        'INVALID_STREAM',
        'unknown',
      )
    }
    reader = response.body.getReader()
    const decoder = new TextDecoder('utf-8', { fatal: true })
    let buffer = ''
    let eventType = ''
    let dataLines: string[] = []
    let completed: ChatStreamDone | undefined
    const line = (value: string) => {
      controller.signal.throwIfAborted()
      if (value === '') {
        if (dataLines.length) {
          let event: ChatStreamEvent
          try {
            event = parseEvent(eventType || 'message', dataLines.join('\n'), roomId)
            if ((event.type === 'meta') === accepted)
              throw new Error('이벤트 순서가 올바르지 않습니다.')
          } catch {
            throw new ChatStreamRequestError(
              '답변 스트림 형식이 올바르지 않습니다.',
              'INVALID_STREAM',
              accepted ? true : 'unknown',
            )
          }
          if (event.type === 'meta') accepted = true
          options.onEvent(event)
          if (event.type === 'done') completed = event.data
          if (event.type === 'error')
            throw new ChatStreamRequestError(
              event.data.message,
              event.data.errorCode,
              true,
              undefined,
              event.data.actions,
            )
        }
        eventType = ''
        dataLines = []
      } else if (!value.startsWith(':')) {
        const colon = value.indexOf(':')
        const field = colon < 0 ? value : value.slice(0, colon)
        const data = colon < 0 ? '' : value.slice(colon + 1).replace(/^ /, '')
        if (field === 'event') eventType = data
        if (field === 'data') dataLines.push(data)
      }
    }
    while (!completed) {
      const chunk = await wait(reader.read())
      if (chunk.done) {
        buffer += decoder.decode()
        while (!completed && /[\r\n]/.test(buffer)) {
          const index = buffer.search(/[\r\n]/)
          const width = buffer[index] === '\r' && buffer[index + 1] === '\n' ? 2 : 1
          const value = buffer.slice(0, index)
          buffer = buffer.slice(index + width)
          line(value)
        }
        if (completed) return completed
        // SSE requires a blank line to dispatch an event; an unfinished frame is not a saved answer.
        throw new ChatStreamRequestError(
          '답변 연결이 완료 전에 끊어졌습니다. 내역을 확인해 주세요.',
          'STREAM_EOF',
          accepted ? true : 'unknown',
        )
      }
      resetTimeout()
      buffer += decoder.decode(chunk.value, { stream: true })
      while (!completed) {
        const match = /[\r\n]/.exec(buffer)
        if (!match) break
        const index = match.index
        if (buffer[index] === '\r' && index === buffer.length - 1) break
        const width = buffer[index] === '\r' && buffer[index + 1] === '\n' ? 2 : 1
        const value = buffer.slice(0, index)
        buffer = buffer.slice(index + width)
        line(value)
      }
    }
    return completed
  } catch (error) {
    if (timedOut)
      throw new ChatStreamRequestError(
        '답변 대기 시간이 초과되었습니다. 내역을 확인해 주세요.',
        'STREAM_TIMEOUT',
        accepted ? true : 'unknown',
      )
    if (options.signal?.aborted)
      throw options.signal.reason ?? new DOMException('요청을 중단했습니다.', 'AbortError')
    if (error instanceof ChatStreamRequestError) throw error
    throw new ChatStreamRequestError(
      '답변 연결을 확인할 수 없습니다. 내역을 확인해 주세요.',
      'STREAM_CONNECTION',
      accepted ? true : posted ? 'unknown' : false,
    )
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', abort)
    void reader?.cancel().catch(() => undefined)
    controller.abort()
  }
}
