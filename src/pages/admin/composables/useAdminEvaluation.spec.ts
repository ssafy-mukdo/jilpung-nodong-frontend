import { AxiosError, CanceledError, type AxiosResponse } from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import type { listChatRooms } from '@/api/chatRoomApi'
import type {
  AdminEvaluationProvider,
  EvaluationDetail,
  EvaluationPage,
  EvaluationSummary,
} from '@/types/adminEvaluation'
import { useAdminEvaluation } from './useAdminEvaluation'

const createdAt = '2026-12-22T03:00:00Z'
const rowOf = (evaluationId: string): EvaluationSummary => ({
  evaluationId,
  createdAt,
  content: '질문',
  status: 'SUCCESS',
  optimizedResponseType: 'FAQ',
})
const detailOf = (evaluationId: string) =>
  ({
    evaluationId,
    createdAt,
    content: '질문',
    status: 'SUCCESS',
    optimized: { responseType: 'FAQ' },
  }) as EvaluationDetail
const pageOf = (ids: string[], nextCursor: string | null = null): EvaluationPage => ({
  content: ids.map(rowOf),
  hasNext: nextCursor !== null,
  nextCursor,
})
const roomPage = (ids: number[], page = 0, totalPages = 1) => ({
  content: ids.map((roomId) => ({
    roomId,
    title: `방 ${roomId}`,
    createdAt,
    updatedAt: createdAt,
  })),
  page,
  size: 20,
  totalElements: ids.length,
  totalPages,
})
const httpError = (status: number, data?: unknown) =>
  new AxiosError('request failed', undefined, undefined, undefined, {
    status,
    data,
  } as AxiosResponse)
const flush = () => new Promise<void>((resolve) => setTimeout(resolve))

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve
    reject = onReject
  })
  return { promise, resolve, reject }
}

function createFakes() {
  return {
    provider: {
      compare: vi.fn<AdminEvaluationProvider['compare']>(async () => detailOf('run')),
      list: vi.fn<AdminEvaluationProvider['list']>(async () => pageOf(['a', 'b'])),
      detail: vi.fn<AdminEvaluationProvider['detail']>(async (id) => detailOf(id)),
    },
    listRooms: vi.fn<typeof listChatRooms>(async () => roomPage([1, 2])),
  }
}

describe('useAdminEvaluation', () => {
  const scopes: ReturnType<typeof effectScope>[] = []
  function create(fakes = createFakes()) {
    const scope = effectScope()
    scopes.push(scope)
    return { ...fakes, demo: scope.run(() => useAdminEvaluation(fakes))! }
  }
  async function ready(fakes = createFakes()) {
    const created = create(fakes)
    await flush()
    created.demo.roomId.value = 1
    created.demo.content.value = '수료증 발급'
    return created
  }
  afterEach(() => scopes.splice(0).forEach((scope) => scope.stop()))

  it('시작할 때 상담방과 이력의 첫 페이지를 불러오고 비교는 실행하지 않는다', async () => {
    const { demo, provider, listRooms } = create()
    expect(demo.roomsLoading.value).toBe(true)
    expect(demo.historyLoading.value).toBe(true)
    await flush()
    expect(listRooms.mock.calls[0]!.slice(0, 2)).toEqual([0, 20])
    expect(provider.list.mock.calls[0]![0]).toEqual({ size: 20 })
    expect(demo.rooms.value.map((room) => room.roomId)).toEqual([1, 2])
    expect(demo.history.value.map((row) => row.evaluationId)).toEqual(['a', 'b'])
    expect(demo.roomsLoading.value).toBe(false)
    expect(demo.historyLoading.value).toBe(false)
    expect(provider.compare).not.toHaveBeenCalled()
  })

  it('질문은 trim 후 1자 이상 2,000자 이하만 보내고 처음에는 오류를 띄우지 않는다', async () => {
    const { demo, provider } = create()
    await flush()
    expect(demo.contentError.value).toBe('')
    expect(demo.canCompare.value).toBe(false)

    demo.roomId.value = 1
    demo.content.value = '   '
    expect(demo.contentError.value).toBe('질문을 입력해 주세요.')
    expect(demo.canCompare.value).toBe(false)
    await demo.compare()

    demo.content.value = '가'.repeat(2001)
    expect(demo.contentError.value).toBe('질문은 2,000자 이내로 입력해 주세요.')
    expect(demo.canCompare.value).toBe(false)
    await demo.compare()

    demo.content.value = ''
    expect(demo.contentError.value).toBe('질문을 입력해 주세요.')

    demo.content.value = `  ${'가'.repeat(2000)}  `
    expect(demo.contentLength.value).toBe(2000)
    expect(demo.contentError.value).toBe('')
    expect(demo.canCompare.value).toBe(true)

    demo.roomId.value = null
    expect(demo.canCompare.value).toBe(false)
    await demo.compare()
    expect(provider.compare).not.toHaveBeenCalled()

    demo.roomId.value = 2
    await demo.compare()
    expect(provider.compare.mock.calls[0]![0]).toEqual({ roomId: 2, content: '가'.repeat(2000) })
  })

  it('연달아 눌러도 한 번만 보내고 성공하면 결과 패널을 열고 새 행을 앞에 넣은 뒤 이력을 갱신한다', async () => {
    const fakes = createFakes()
    const pending = deferred<EvaluationDetail>()
    const reload = deferred<EvaluationPage>()
    fakes.provider.compare.mockReturnValue(pending.promise)
    fakes.provider.list.mockResolvedValueOnce(pageOf(['a'], 'next'))
    const { demo, provider } = await ready(fakes)

    const first = demo.compare()
    const second = demo.compare()
    expect(demo.comparing.value).toBe(true)
    expect(demo.canCompare.value).toBe(false)
    expect(demo.resultOpen.value).toBe(false)
    provider.list.mockReturnValueOnce(reload.promise)
    pending.resolve(detailOf('run'))
    await Promise.all([first, second])

    expect(provider.compare).toHaveBeenCalledTimes(1)
    expect(demo.comparing.value).toBe(false)
    expect(demo.detail.value).toEqual(detailOf('run'))
    expect(demo.resultOpen.value).toBe(true)
    expect(demo.selectedId.value).toBe('run')
    expect(demo.content.value).toBe('수료증 발급')
    // 목록을 다시 받기 전에도 방금 결과를 다시 열 행이 있다.
    expect(demo.history.value).toEqual([rowOf('run'), rowOf('a')])
    expect(provider.list).toHaveBeenCalledTimes(2)
    expect(provider.list.mock.calls[1]![0]).toEqual({ size: 20 })
    reload.resolve(pageOf(['run', 'a']))
    await flush()
    expect(demo.history.value.map((row) => row.evaluationId)).toEqual(['run', 'a'])
  })

  it('성공 후 이력 갱신에 실패해도 비교 결과와 새 행, 기존 이력은 남긴다', async () => {
    const { demo, provider } = await ready()
    provider.list.mockRejectedValueOnce(httpError(500))
    await demo.compare()
    await flush()
    expect(demo.detail.value?.evaluationId).toBe('run')
    expect(demo.resultOpen.value).toBe(true)
    expect(demo.compareError.value).toBe('')
    expect(demo.history.value.map((row) => row.evaluationId)).toEqual(['run', 'a', 'b'])
    expect(demo.historyError.value).toBe('비교 이력을 불러오지 못했습니다. 다시 시도해 주세요.')
  })

  const unknown =
    '비교 결과를 확인하지 못했습니다. 저장됐는지 알 수 없으니 내 비교 이력을 새로고침해 확인해 주세요.'
  const timeout =
    '응답 시간이 초과되었습니다. 서버에서 비교가 계속 진행됐을 수 있으니 다시 실행하기 전에 내 비교 이력을 새로고침해 확인해 주세요.'
  const apiMissing = '답변 비교 API를 찾을 수 없습니다. 서버 배포 상태를 확인해 주세요.'
  it.each<[string, unknown, string]>([
    ['취소', new CanceledError(), ''],
    ['취소 코드', new AxiosError('canceled', 'ERR_CANCELED'), ''],
    ['시간 초과', new AxiosError('timeout', 'ECONNABORTED'), timeout],
    ['연결 시간 초과', new AxiosError('timeout', 'ETIMEDOUT'), timeout],
    [
      '연결 실패',
      new AxiosError('Network Error', 'ERR_NETWORK'),
      '서버에 연결하지 못했습니다. 비교가 저장됐는지 알 수 없으니 내 비교 이력을 새로고침해 확인해 주세요.',
    ],
    ['400', httpError(400), '입력값을 확인해 주세요. 질문 길이와 선택한 상담방을 확인해 주세요.'],
    ['401', httpError(401), '로그인이 만료되었습니다. 다시 로그인해 주세요.'],
    [
      '403',
      httpError(403),
      '비교를 실행할 권한이 없습니다. 관리자 권한과 본인 상담방인지 확인해 주세요.',
    ],
    ['404 코드 없음', httpError(404), apiMissing],
    ['404 NOT_FOUND', httpError(404, { errorCode: 'NOT_FOUND' }), apiMissing],
    ['404 HTML 본문', httpError(404, '<html></html>'), apiMissing],
    ['500', httpError(500), unknown],
    ['형식이 다른 응답', new Error('비교 결과를 확인할 수 없습니다.'), unknown],
  ])('비교 실패(%s)는 안내만 하고 다시 보내지 않는다', async (_name, error, message) => {
    const { demo, provider, listRooms } = await ready()
    provider.compare.mockRejectedValue(error)
    await demo.compare()
    await flush()
    expect(demo.compareError.value).toBe(message)
    expect(provider.compare).toHaveBeenCalledTimes(1)
    expect(provider.list).toHaveBeenCalledTimes(1)
    expect(listRooms).toHaveBeenCalledTimes(1)
    expect(demo.roomId.value).toBe(1)
    expect(demo.comparing.value).toBe(false)
    expect(demo.forbidden.value).toBe(false)
    expect(demo.detail.value).toBeNull()
    expect(demo.resultOpen.value).toBe(false)
  })

  it('비교의 CHAT_ROOM_FORBIDDEN은 상담방 선택을 풀고 목록을 새로 불러온다', async () => {
    const { demo, provider, listRooms } = await ready()
    provider.compare.mockRejectedValue(httpError(403, { errorCode: 'CHAT_ROOM_FORBIDDEN' }))
    await demo.compare()
    await flush()
    expect(demo.compareError.value).toBe(
      '본인 상담방만 사용할 수 있습니다. 상담방 목록을 다시 불러옵니다.',
    )
    expect(demo.roomId.value).toBeNull()
    expect(listRooms).toHaveBeenCalledTimes(2)
    expect(demo.forbidden.value).toBe(false)
  })

  it('비교의 FORBIDDEN은 목록과 상세의 403처럼 권한 없음으로 바꾼다', async () => {
    const { demo, provider, listRooms } = await ready()
    provider.compare.mockRejectedValue(httpError(403, { errorCode: 'FORBIDDEN' }))
    await demo.compare()
    await flush()
    expect(demo.forbidden.value).toBe(true)
    expect(demo.compareError.value).toBe('')
    expect(listRooms).toHaveBeenCalledTimes(1)
  })

  it('NUL 문자가 있는 질문은 안내만 하고 보내지 않는다', async () => {
    const { demo, provider } = await ready()
    demo.content.value = '수료증\u0000 발급'
    expect(demo.contentError.value).toBe('질문에 사용할 수 없는 문자가 포함되어 있습니다.')
    expect(demo.canCompare.value).toBe(false)
    await demo.compare()
    expect(provider.compare).not.toHaveBeenCalled()
    demo.content.value = '수료증 발급'
    expect(demo.contentError.value).toBe('')
    expect(demo.canCompare.value).toBe(true)
  })

  it('400 항목별 오류는 해당 값을 바꾸면 그 항목 것만 지운다', async () => {
    const { demo, provider } = await ready()
    const errors = { content: '질문을 확인해 주세요.', roomId: 'must not be null' }
    provider.compare.mockRejectedValueOnce(httpError(400, { errors }))
    await demo.compare()
    const roomMessage = '상담방을 다시 선택해 주세요.'
    expect(demo.fieldErrors.value).toEqual({ content: errors.content, roomId: roomMessage })
    demo.content.value = '수료증 재발급'
    expect(demo.fieldErrors.value).toEqual({ roomId: roomMessage })
    demo.roomId.value = 2
    expect(demo.fieldErrors.value).toEqual({})
  })

  it('400의 errors가 null이면 항목별 오류 없이 안내만 한다', async () => {
    const { demo, provider } = await ready()
    provider.compare.mockRejectedValueOnce(httpError(400, { errors: null }))
    await demo.compare()
    expect(demo.fieldErrors.value).toEqual({})
    expect(demo.compareError.value).toBe(
      '입력값을 확인해 주세요. 질문 길이와 선택한 상담방을 확인해 주세요.',
    )
  })

  it('400은 항목별 오류를 담고 다음 실행에서 지운다', async () => {
    const { demo, provider } = await ready()
    const errors = { content: '질문을 입력해 주세요.' }
    provider.compare.mockRejectedValueOnce(httpError(400, { errors }))
    await demo.compare()
    expect(demo.fieldErrors.value).toEqual(errors)
    await demo.compare()
    expect(demo.fieldErrors.value).toEqual({})
    expect(demo.compareError.value).toBe('')
  })

  const roomNotFound = () => httpError(404, { errorCode: 'CHAT_ROOM_NOT_FOUND' })

  it('비교의 CHAT_ROOM_NOT_FOUND는 상담방 선택을 풀고 목록을 새로 불러온다', async () => {
    const { demo, provider, listRooms } = await ready()
    provider.compare.mockRejectedValue(roomNotFound())
    listRooms.mockResolvedValueOnce(roomPage([2]))
    await demo.compare()
    await flush()
    expect(demo.compareError.value).toBe(
      '상담방을 찾을 수 없습니다. 상담방 목록을 다시 불러옵니다.',
    )
    expect(demo.roomId.value).toBeNull()
    expect(listRooms).toHaveBeenCalledTimes(2)
    expect(demo.rooms.value.map((room) => room.roomId)).toEqual([2])
  })

  it('비교 404 뒤 상담방 재조회가 실패해도 다시 불러와 복구한다', async () => {
    const { demo, provider, listRooms } = await ready()
    provider.compare.mockRejectedValue(roomNotFound())
    listRooms.mockRejectedValueOnce(new Error('연결 실패'))
    await demo.compare()
    await flush()
    expect(demo.roomsError.value).toBe('상담방 목록을 불러오지 못했습니다. 다시 시도해 주세요.')
    expect(demo.roomsMoreFailed.value).toBe(false)
    listRooms.mockResolvedValueOnce(roomPage([2]))
    await demo.loadRooms()
    expect(demo.roomsError.value).toBe('')
    expect(demo.rooms.value.map((room) => room.roomId)).toEqual([2])
  })

  it('상담방 더보기 실패는 첫 페이지 실패와 구분한다', async () => {
    const fakes = createFakes()
    fakes.listRooms.mockResolvedValueOnce(roomPage([1, 2], 0, 2))
    const { demo, listRooms } = create(fakes)
    await flush()
    listRooms.mockRejectedValueOnce(new Error('연결 실패'))
    await demo.loadMoreRooms()
    expect(demo.roomsMoreFailed.value).toBe(true)
    listRooms.mockRejectedValueOnce(new Error('연결 실패'))
    await demo.loadRooms()
    expect(demo.roomsMoreFailed.value).toBe(false)
  })

  it('상담방은 이어 붙이며 중복을 빼고, 새로 불러온 목록에 없는 선택은 해제한다', async () => {
    const fakes = createFakes()
    fakes.listRooms.mockResolvedValueOnce(roomPage([1, 2], 0, 2))
    const { demo, listRooms } = create(fakes)
    await flush()
    expect(demo.roomsHasMore.value).toBe(true)
    listRooms.mockResolvedValueOnce(roomPage([2, 3], 1, 2))
    await demo.loadMoreRooms()
    expect(listRooms.mock.calls[1]!.slice(0, 2)).toEqual([1, 20])
    expect(demo.rooms.value.map((room) => room.roomId)).toEqual([1, 2, 3])
    expect(demo.roomsHasMore.value).toBe(false)
    await demo.loadMoreRooms()
    expect(listRooms).toHaveBeenCalledTimes(2)

    demo.roomId.value = 3
    listRooms.mockRejectedValueOnce(new Error('연결 실패'))
    await demo.loadRooms()
    expect(demo.roomsError.value).toBe('상담방 목록을 불러오지 못했습니다. 다시 시도해 주세요.')
    expect(demo.roomId.value).toBe(3)
    await demo.loadRooms()
    expect(demo.roomsError.value).toBe('')
    expect(demo.roomId.value).toBeNull()
  })

  it.each([
    [403, true, '비교 이력을 불러오지 못했습니다. 다시 시도해 주세요.'],
    [400, false, '이력 조회 조건이 올바르지 않습니다. 새로고침해 주세요.'],
    [500, false, '비교 이력을 불러오지 못했습니다. 다시 시도해 주세요.'],
  ])('이력 조회의 %i 응답을 구분한다', async (status, forbidden, message) => {
    const fakes = createFakes()
    fakes.provider.list.mockRejectedValue(httpError(status))
    const { demo } = create(fakes)
    await flush()
    expect(demo.forbidden.value).toBe(forbidden)
    expect(demo.historyError.value).toBe(message)
  })

  it('더보기는 서버가 준 커서를 그대로 보내고 실패해도 행과 커서를 유지한다', async () => {
    const fakes = createFakes()
    const cursor = 'eyJ0Ijo+/x_-Q=='
    fakes.provider.list.mockResolvedValueOnce(pageOf(['a', 'b'], cursor))
    const { demo, provider } = create(fakes)
    await flush()

    provider.list.mockRejectedValueOnce(httpError(500))
    await demo.loadMoreHistory()
    expect(demo.history.value).toHaveLength(2)
    expect(demo.historyHasMore.value).toBe(true)
    expect(demo.historyError.value).toBe(
      '추가 이력을 불러오지 못했습니다. 더보기를 다시 눌러 주세요.',
    )

    provider.list.mockResolvedValueOnce(pageOf(['b', 'c']))
    const first = demo.loadMoreHistory()
    expect(demo.historyLoadingMore.value).toBe(true)
    await Promise.all([first, demo.loadMoreHistory()])
    expect(provider.list).toHaveBeenCalledTimes(3)
    expect(provider.list.mock.calls[1]![0]).toEqual({ size: 20, cursor })
    expect(provider.list.mock.calls[2]![0]).toEqual({ size: 20, cursor })
    expect(demo.history.value.map((row) => row.evaluationId)).toEqual(['a', 'b', 'c'])
    expect(demo.historyHasMore.value).toBe(false)
    expect(demo.historyLoadingMore.value).toBe(false)
    expect(demo.historyError.value).toBe('')

    await demo.refreshHistory()
    expect(provider.list.mock.calls[3]![0]).toEqual({ size: 20 })
  })

  it('다시 시도는 더보기 실패면 같은 커서로 이어 받고 첫 페이지 실패면 새로 받는다', async () => {
    const fakes = createFakes()
    fakes.provider.list.mockRejectedValueOnce(httpError(500))
    const { demo, provider } = create(fakes)
    await flush()

    provider.list.mockResolvedValueOnce(pageOf(['a'], 'next'))
    await demo.retryHistory()
    expect(provider.list.mock.calls[1]![0]).toEqual({ size: 20 })

    provider.list.mockRejectedValueOnce(httpError(500))
    await demo.loadMoreHistory()
    provider.list.mockResolvedValueOnce(pageOf(['b'], 'last'))
    await demo.retryHistory()
    expect(provider.list.mock.calls[3]![0]).toEqual({ size: 20, cursor: 'next' })
    expect(demo.history.value.map((row) => row.evaluationId)).toEqual(['a', 'b'])

    // 거절된 커서(400)는 다시 보내지 않는다.
    provider.list.mockRejectedValueOnce(httpError(400))
    await demo.loadMoreHistory()
    await demo.retryHistory()
    expect(provider.list.mock.calls[5]![0]).toEqual({ size: 20 })
  })

  it('더보기 실패는 400이어도 첫 페이지 실패와 구분해 알려 준다', async () => {
    const fakes = createFakes()
    fakes.provider.list.mockResolvedValueOnce(pageOf(['a'], 'next'))
    const { demo, provider } = create(fakes)
    await flush()
    for (const status of [500, 400]) {
      provider.list.mockRejectedValueOnce(httpError(status))
      await demo.loadMoreHistory()
      expect(demo.historyMoreFailed.value).toBe(true)
    }
    provider.list.mockRejectedValueOnce(httpError(500))
    await demo.refreshHistory()
    expect(demo.historyMoreFailed.value).toBe(false)
    expect(demo.historyError.value).not.toBe('')
  })

  it('이력을 열면 패널을 열고 저장된 상세만 조회하며 비교는 실행하지 않는다', async () => {
    const { demo, provider } = await ready()
    expect(demo.resultOpen.value).toBe(false)
    await demo.openDetail('a')
    expect(provider.detail.mock.calls[0]![0]).toBe('a')
    expect(demo.detail.value?.evaluationId).toBe('a')
    expect(demo.resultOpen.value).toBe(true)
    expect(demo.selectedId.value).toBe('a')
    expect(provider.compare).not.toHaveBeenCalled()
    demo.closeDetail()
    expect(demo.resultOpen.value).toBe(false)
    expect(demo.selectedId.value).toBeNull()
    // 닫히는 동안 보이도록 내용은 남기고 다음에 열 때 비운다.
    expect(demo.detail.value?.evaluationId).toBe('a')
  })

  it('받기 전에 패널을 열어 이전 결과를 비우고, 닫으면 조회를 취소한다', async () => {
    const { demo, provider } = await ready()
    provider.detail.mockRejectedValueOnce(httpError(500))
    await demo.openDetail('a')
    await demo.openDetail('a')
    expect(demo.detailError.value).toBe('')
    expect(demo.detailRetryable.value).toBe(false)
    demo.closeDetail()

    const slow = deferred<EvaluationDetail>()
    provider.detail.mockReturnValueOnce(slow.promise)
    const opening = demo.openDetail('b')
    expect(demo.resultOpen.value).toBe(true)
    expect(demo.detail.value).toBeNull()
    expect(demo.selectedId.value).toBe('b')
    expect(demo.detailLoading.value).toBe(true)

    demo.closeDetail()
    expect(provider.detail.mock.calls[2]![1]!.aborted).toBe(true)
    expect(demo.detailLoading.value).toBe(false)
    slow.resolve(detailOf('b'))
    await opening
    expect(demo.resultOpen.value).toBe(false)
    expect(demo.selectedId.value).toBeNull()
    expect(demo.detail.value).toBeNull()
  })

  it('연달아 고르면 이전 요청을 취소하고 마지막 선택만 반영한다', async () => {
    const fakes = createFakes()
    const first = deferred<EvaluationDetail>()
    const second = deferred<EvaluationDetail>()
    fakes.provider.detail.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { demo, provider } = await ready(fakes)
    const older = demo.openDetail('a')
    const newer = demo.openDetail('b')
    expect(provider.detail.mock.calls[0]![1]!.aborted).toBe(true)
    second.resolve(detailOf('b'))
    await newer
    first.resolve(detailOf('a'))
    await older
    expect(demo.detail.value?.evaluationId).toBe('b')
    expect(demo.selectedId.value).toBe('b')
    expect(demo.detailLoading.value).toBe(false)
  })

  it('상세의 EVALUATION_NOT_FOUND는 패널에 안내만 남기고 목록을 새로 불러온다', async () => {
    const { demo, provider } = await ready()
    await demo.openDetail('a')
    provider.detail.mockRejectedValueOnce(httpError(404, { errorCode: 'EVALUATION_NOT_FOUND' }))
    await demo.openDetail('b')
    await flush()
    expect(demo.resultOpen.value).toBe(true)
    expect(demo.detail.value).toBeNull()
    expect(demo.selectedId.value).toBeNull()
    expect(demo.detailError.value).toBe('이력을 찾을 수 없습니다. 이력 목록을 다시 불러옵니다.')
    expect(demo.detailRetryable.value).toBe(false)
    expect(demo.detailLoading.value).toBe(false)
    expect(provider.list).toHaveBeenCalledTimes(2)
  })

  it.each([
    [403, true, '', false],
    // 코드 없는 404는 API 미배포나 경로 오류라 이력이 지워진 것으로 보지 않는다.
    [404, false, '저장된 결과를 불러오지 못했습니다. 다시 시도해 주세요.', true],
    [500, false, '저장된 결과를 불러오지 못했습니다. 다시 시도해 주세요.', true],
  ])(
    '상세의 %i 응답은 이전 결과를 남기지 않는다',
    async (status, forbidden, message, retryable) => {
      const { demo, provider } = await ready()
      await demo.openDetail('a')
      provider.detail.mockRejectedValueOnce(httpError(status))
      await demo.openDetail('b')
      expect(demo.forbidden.value).toBe(forbidden)
      expect(demo.detailError.value).toBe(message)
      expect(demo.detailRetryable.value).toBe(retryable)
      expect(demo.detail.value).toBeNull()
      // 다시 시도가 같은 이력을 열 수 있게 요청한 id를 남긴다.
      expect(demo.selectedId.value).toBe('b')
      expect(demo.resultOpen.value).toBe(true)
      expect(demo.detailLoading.value).toBe(false)
    },
  )

  it('비교를 시작하면 이전 상세 오류를 지운다', async () => {
    const { demo, provider } = await ready()
    provider.detail.mockRejectedValueOnce(httpError(500))
    await demo.openDetail('a')
    expect(demo.detailError.value).not.toBe('')
    const run = deferred<EvaluationDetail>()
    provider.compare.mockReturnValueOnce(run.promise)
    const comparing = demo.compare()
    expect(demo.detailError.value).toBe('')
    run.resolve(detailOf('run'))
    await comparing
  })

  it('비교를 실행하면 조회 중인 상세를 버리고 실행 중에는 이력을 열지 않는다', async () => {
    const fakes = createFakes()
    const oldDetail = deferred<EvaluationDetail>()
    const run = deferred<EvaluationDetail>()
    fakes.provider.detail.mockReturnValueOnce(oldDetail.promise)
    fakes.provider.compare.mockReturnValueOnce(run.promise)
    const { demo, provider } = await ready(fakes)
    const opening = demo.openDetail('a')
    const comparing = demo.compare()
    expect(provider.detail.mock.calls[0]![1]!.aborted).toBe(true)
    expect(demo.detailLoading.value).toBe(false)
    expect(demo.resultOpen.value).toBe(false)
    await demo.openDetail('b')
    expect(provider.detail).toHaveBeenCalledTimes(1)
    run.resolve(detailOf('run'))
    await comparing
    oldDetail.resolve(detailOf('a'))
    await opening
    expect(demo.detail.value?.evaluationId).toBe('run')
    expect(demo.selectedId.value).toBe('run')
    expect(demo.resultOpen.value).toBe(true)
  })

  it('화면을 벗어나면 진행 중인 요청을 모두 취소하고 늦은 응답을 버린다', async () => {
    const fakes = createFakes()
    const rooms = deferred<ReturnType<typeof roomPage>>()
    const page = deferred<EvaluationPage>()
    const detail = deferred<EvaluationDetail>()
    const run = deferred<EvaluationDetail>()
    const { demo, provider, listRooms } = await ready(fakes)
    listRooms.mockReturnValueOnce(rooms.promise)
    provider.list.mockReturnValueOnce(page.promise)
    provider.detail.mockReturnValueOnce(detail.promise)
    provider.compare.mockReturnValueOnce(run.promise)
    void demo.loadRooms()
    void demo.refreshHistory()
    void demo.openDetail('a')
    const detailSignal = provider.detail.mock.calls[0]![1]!
    void demo.compare()
    // 비교를 시작하면 상세 요청이 먼저 취소되므로 따로 확인한다.
    expect(detailSignal.aborted).toBe(true)

    scopes.at(-1)!.stop()
    expect(listRooms.mock.calls.at(-1)![2]!.aborted).toBe(true)
    expect(provider.list.mock.calls.at(-1)![1]!.aborted).toBe(true)
    expect(provider.compare.mock.calls[0]![1]!.aborted).toBe(true)

    rooms.resolve(roomPage([9]))
    page.resolve(pageOf(['late']))
    detail.resolve(detailOf('a'))
    run.resolve(detailOf('run'))
    await flush()
    expect(demo.rooms.value.map((room) => room.roomId)).toEqual([1, 2])
    expect(demo.history.value.map((row) => row.evaluationId)).toEqual(['a', 'b'])
    expect(demo.detail.value).toBeNull()
    expect(provider.list).toHaveBeenCalledTimes(2)
  })

  it('화면을 벗어나면 조회 중인 상세 요청도 취소한다', async () => {
    const { demo, provider } = await ready()
    provider.detail.mockReturnValueOnce(deferred<EvaluationDetail>().promise)
    void demo.openDetail('a')
    scopes.at(-1)!.stop()
    expect(provider.detail.mock.calls[0]![1]!.aborted).toBe(true)
  })
})
