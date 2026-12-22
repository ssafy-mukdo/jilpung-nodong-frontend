import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '@/stores/authStore'
import { streamChatMessage } from './chatStreamApi'

const meta = { requestId: 'request-1', roomId: 1, userMessageId: 10 }
const done = {
  assistantMessageId: 11,
  responseType: 'FAQ',
  sources: [{ type: 'FAQ', id: 2, title: '근로', docNo: null, answeredAt: null }],
}
const frame = (name: string, data: unknown, ending = '\n') =>
  `event: ${name}${ending}data: ${JSON.stringify(data)}${ending}${ending}`
const valid = () =>
  frame('meta', meta) + frame('delta', { text: '안녕하세요😀' }) + frame('done', done)
function stream(text: string, bytewise = false) {
  const bytes = new TextEncoder().encode(text)
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        if (bytewise) bytes.forEach((byte) => controller.enqueue(new Uint8Array([byte])))
        else controller.enqueue(bytes)
        controller.close()
      },
    }),
    { headers: { 'Content-Type': 'text/event-stream;charset=UTF-8' } },
  )
}

describe('POST SSE transport', () => {
  let fetchMock: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    setActivePinia(createPinia())
    fetchMock = vi.spyOn(useAuthStore(), 'authenticatedFetch')
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('POST 한 번으로 byte 경계의 UTF-8, CRLF 및 multiline data를 누적한다', async () => {
    const wire =
      ': heartbeat\r\n\r\n' +
      frame('meta', meta, '\r\n') +
      'event: delta\r\ndata: {\r\ndata: "text":"안녕하세요😀"}\r\n\r\n' +
      frame('done', done, '\r\n')
    fetchMock.mockResolvedValue(stream(wire, true))
    const onEvent = vi.fn()
    await expect(streamChatMessage(1, '질문', { onEvent })).resolves.toEqual(done)
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/chat-rooms/1/messages',
      expect.objectContaining({ method: 'POST', body: '{"content":"질문"}' }),
    )
    expect(onEvent.mock.calls.map(([event]) => event.type)).toEqual(['meta', 'delta', 'done'])
    expect(onEvent.mock.calls[1]?.[0].data.text).toBe('안녕하세요😀')
  })

  it.each([400, 401, 403, 404, 409, 429, 503])(
    'HTTP %i JSON 오류는 접수 전 오류로 전달한다',
    async (status) => {
      fetchMock.mockResolvedValue(
        new Response(
          JSON.stringify({ success: false, errorCode: 'AI_UNAVAILABLE', message: '사용 불가' }),
          { status },
        ),
      )
      await expect(streamChatMessage(1, '질문', { onEvent: vi.fn() })).rejects.toMatchObject({
        code: 'AI_UNAVAILABLE',
        status,
        accepted: false,
      })
      expect(fetchMock).toHaveBeenCalledOnce()
    },
  )

  it('SSE error는 수신 이벤트로 전달하고 접수 후 실패로 끝난다', async () => {
    fetchMock.mockResolvedValue(
      stream(
        frame('meta', meta) + frame('error', { errorCode: 'AI_UNAVAILABLE', message: '실패' }),
      ),
    )
    const onEvent = vi.fn()
    await expect(streamChatMessage(1, '질문', { onEvent })).rejects.toMatchObject({
      code: 'AI_UNAVAILABLE',
      accepted: true,
    })
    expect(onEvent.mock.calls.map(([event]) => event.type)).toEqual(['meta', 'error'])
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it.each([
    {
      kind: '정상',
      actions: ['CONNECT_COUNSELOR', 'ASK_BOARD'],
      expected: ['CONNECT_COUNSELOR', 'ASK_BOARD'],
    },
    { kind: '누락된', actions: undefined, expected: [] },
    { kind: '배열이 아닌', actions: 'ASK_BOARD', expected: [] },
    {
      kind: '모르는 값이 섞인',
      actions: ['ASK_BOARD', 'CALL_POLICE', 1, null],
      expected: ['ASK_BOARD'],
    },
  ])('SSE error의 $kind actions를 안내 동작 목록으로 전달한다', async ({ actions, expected }) => {
    fetchMock.mockResolvedValue(
      stream(
        frame('meta', meta) +
          frame('error', { errorCode: 'TOOL_UNAVAILABLE', message: '실패', actions }),
      ),
    )
    const onEvent = vi.fn()
    await expect(streamChatMessage(1, '질문', { onEvent })).rejects.toMatchObject({
      code: 'TOOL_UNAVAILABLE',
      accepted: true,
      actions: expected,
    })
    expect(onEvent.mock.calls[1]?.[0].data.actions).toEqual(expected)
  })

  it.each(['', frame('meta', meta), frame('meta', meta) + frame('done', done).trimEnd()])(
    'done 없이 끊긴 연결을 성공으로 처리하지 않는다',
    async (wire) => {
      fetchMock.mockResolvedValue(stream(wire))
      await expect(streamChatMessage(1, '질문', { onEvent: vi.fn() })).rejects.toMatchObject({
        code: 'STREAM_EOF',
        accepted: wire ? true : 'unknown',
      })
      expect(fetchMock).toHaveBeenCalledOnce()
    },
  )

  it('HTTP500, 네트워크 실패는 접수 불확실이며 재전송하지 않는다', async () => {
    fetchMock.mockResolvedValueOnce(new Response('bad gateway', { status: 500 }))
    await expect(streamChatMessage(1, '질문', { onEvent: vi.fn() })).rejects.toMatchObject({
      status: 500,
      accepted: 'unknown',
    })
    fetchMock.mockRejectedValueOnce(new TypeError('network'))
    await expect(streamChatMessage(1, '질문', { onEvent: vi.fn() })).rejects.toMatchObject({
      code: 'STREAM_CONNECTION',
      accepted: 'unknown',
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it.each([
    frame('delta', { text: 'before meta' }),
    frame('meta', { ...meta, roomId: 2 }),
    frame('meta', meta) + frame('done', { ...done, sources: [{}] }),
  ])('잘못된 순서/방/출처 이벤트를 거부한다', async (wire) => {
    fetchMock.mockResolvedValue(stream(wire))
    await expect(streamChatMessage(1, '질문', { onEvent: vi.fn() })).rejects.toMatchObject({
      code: 'INVALID_STREAM',
    })
  })

  it('방 전환 abort는 pending reader를 취소하고 이벤트를 더 전달하지 않는다', async () => {
    const cancel = vi.fn()
    fetchMock.mockResolvedValue(
      new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(new TextEncoder().encode(frame('meta', meta)))
          },
          cancel,
        }),
        { headers: { 'Content-Type': 'text/event-stream' } },
      ),
    )
    const controller = new AbortController()
    const onEvent = vi.fn(() => controller.abort())
    await expect(
      streamChatMessage(1, '질문', { signal: controller.signal, onEvent }),
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(cancel).toHaveBeenCalledOnce()
    expect(onEvent).toHaveBeenCalledOnce()
  })

  it('abort 뒤 같은 chunk에 남아 있는 delta도 전달하지 않는다', async () => {
    fetchMock.mockResolvedValue(stream(valid()))
    const controller = new AbortController()
    const onEvent = vi.fn(() => controller.abort())
    await expect(
      streamChatMessage(1, '질문', { signal: controller.signal, onEvent }),
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(onEvent).toHaveBeenCalledOnce()
  })

  it('CR만 사용하는 프레임의 EOF에서도 완전한 done은 처리한다', async () => {
    fetchMock.mockResolvedValue(stream(frame('meta', meta, '\r') + frame('done', done, '\r'), true))
    await expect(streamChatMessage(1, '질문', { onEvent: vi.fn() })).resolves.toEqual(done)
  })

  it('초기 응답 무한 대기를 타임아웃으로 끝낸다', async () => {
    vi.useFakeTimers()
    fetchMock.mockReturnValue(new Promise(() => {}))
    const result = expect(
      streamChatMessage(1, '질문', { onEvent: vi.fn(), timeoutMs: 50 }),
    ).rejects.toMatchObject({ code: 'STREAM_TIMEOUT', accepted: 'unknown' })
    await vi.advanceTimersByTimeAsync(50)
    await result
  })

  it('빈 질문과 2000자 초과 질문은 POST 전에 막는다', async () => {
    for (const content of [' ', '가'.repeat(2001)])
      await expect(streamChatMessage(1, content, { onEvent: vi.fn() })).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
        accepted: false,
      })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('하나의 응답에 done 뒤의 프레임이 붙어 있어도 완료 이후 이벤트를 전달하지 않는다', async () => {
    fetchMock.mockResolvedValue(stream(valid() + frame('delta', { text: 'late' })))
    const onEvent = vi.fn()
    await streamChatMessage(1, '질문', { onEvent })
    expect(onEvent).toHaveBeenCalledTimes(3)
  })
})
