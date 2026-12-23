import { AxiosError, CanceledError, type AxiosResponse } from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import type { listChatRooms } from '@/api/chatRoomApi'
import type {
  AdminEvaluationProvider,
  EvaluationDetail,
  EvaluationPage,
  EvaluationStatus,
  EvaluationSummary,
} from '@/types/adminEvaluation'
import { useAdminEvaluation } from './useAdminEvaluation'

const createdAt = '2026-12-22T03:00:00Z'
const rowOf = (evaluationId: string, status: EvaluationStatus = 'SUCCESS'): EvaluationSummary => ({
  evaluationId,
  createdAt,
  content: '질문',
  status,
  optimizedResponseType: 'FAQ',
})
const detailOf = (evaluationId: string) =>
  ({
    evaluationId,
    createdAt,
    content: '질문',
    status: 'SUCCESS',
    baseline: { cost: { totalCostUsd: 0.002 } },
    optimized: { responseType: 'FAQ', cost: { totalCostUsd: 0.001 } },
    comparison: { costSavedUsd: 0.001, costReductionPct: 50 },
  }) as EvaluationDetail
const pageOf = (
  ids: string[],
  nextCursor: string | null = null,
  status?: EvaluationStatus,
): EvaluationPage => ({
  content: ids.map((id) => rowOf(id, status)),
  hasNext: nextCursor !== null,
  nextCursor,
})
const roomPage = (ids: number[]) => ({
  content: ids.map((roomId) => ({
    roomId,
    title: `방 ${roomId}`,
    createdAt,
    updatedAt: createdAt,
  })),
  page: 0,
  size: 1,
  totalElements: ids.length,
  totalPages: ids.length,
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
    listRooms: vi.fn<typeof listChatRooms>(async () => roomPage([7])),
  }
}

// 일부 실패 행은 비용을 채우지 않아 상세 요청이 행을 열 때만 나간다.
function partialFakes() {
  const fakes = createFakes()
  fakes.provider.list.mockResolvedValue(pageOf(['a', 'b'], null, 'PARTIAL'))
  return fakes
}

// 상세 응답을 손으로 넘긴다. 실제 요청처럼 취소하면 거절한다.
function holdDetails(fakes: ReturnType<typeof createFakes>) {
  const pending: (ReturnType<typeof deferred<EvaluationDetail>> & {
    id: string
    signal: AbortSignal
  })[] = []
  fakes.provider.detail.mockImplementation((id, signal) => {
    const request = deferred<EvaluationDetail>()
    signal!.addEventListener('abort', () => request.reject(new CanceledError()))
    pending.push({ ...request, id, signal: signal! })
    return request.promise
  })
  return pending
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
    created.demo.content.value = '수료증 발급'
    return created
  }
  afterEach(() => scopes.splice(0).forEach((scope) => scope.stop()))

  it('시작할 때 이력의 첫 페이지만 불러오고 상담방 조회와 비교는 하지 않는다', async () => {
    const { demo, provider, listRooms } = create()
    expect(demo.historyLoading.value).toBe(true)
    await flush()
    expect(provider.list.mock.calls[0]![0]).toEqual({ size: 20 })
    expect(demo.history.value.map((row) => row.evaluationId)).toEqual(['a', 'b'])
    expect(demo.historyLoading.value).toBe(false)
    expect(listRooms).not.toHaveBeenCalled()
    expect(provider.compare).not.toHaveBeenCalled()
  })

  it('질문은 trim 후 1자 이상 2,000자 이하만 보내고 처음에는 오류를 띄우지 않는다', async () => {
    const { demo, provider, listRooms } = create()
    await flush()
    expect(demo.contentError.value).toBe('')
    expect(demo.canCompare.value).toBe(false)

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
    expect(listRooms).not.toHaveBeenCalled()
    await demo.compare()
    expect(provider.compare.mock.calls[0]![0]).toEqual({ roomId: 7, content: '가'.repeat(2000) })
  })

  it('비교를 실행할 때마다 가장 최근 상담방을 새로 조회해 roomId로 보낸다', async () => {
    const { demo, provider, listRooms } = await ready()
    await demo.compare()
    listRooms.mockResolvedValueOnce(roomPage([9]))
    await demo.compare()
    expect(listRooms.mock.calls.map((call) => call.slice(0, 2))).toEqual([
      [0, 1],
      [0, 1],
    ])
    expect(provider.compare.mock.calls.map((call) => call[0].roomId)).toEqual([7, 9])
  })

  it('상담방이 없으면 비교를 보내지 않고 알려 주며 다음 실행에서 지운다', async () => {
    const { demo, provider, listRooms } = await ready()
    listRooms.mockResolvedValueOnce(roomPage([]))
    await demo.compare()
    expect(demo.needsRoom.value).toBe(true)
    expect(demo.compareError.value).toBe('')
    expect(demo.comparing.value).toBe(false)
    expect(provider.compare).not.toHaveBeenCalled()

    await demo.compare()
    expect(demo.needsRoom.value).toBe(false)
    expect(provider.compare).toHaveBeenCalledTimes(1)
  })

  const startFailed = '비교를 시작하지 못했습니다. 다시 실행해 주세요.'
  it.each<[string, unknown]>([
    ['500', httpError(500)],
    ['401', httpError(401)],
    ['코드 없는 403', httpError(403)],
    ['연결 실패', new AxiosError('Network Error', 'ERR_NETWORK')],
    ['시간 초과', new AxiosError('timeout', 'ECONNABORTED')],
    ['형식이 다른 응답', new Error('채팅방 목록을 확인할 수 없습니다.')],
  ])('상담방 조회 실패(%s)는 비교를 보내지 않고 다시 실행을 안내한다', async (_name, error) => {
    const { demo, provider, listRooms } = await ready()
    listRooms.mockRejectedValueOnce(error)
    await demo.compare()
    expect(demo.compareError.value).toBe(startFailed)
    expect(demo.comparing.value).toBe(false)
    expect(demo.forbidden.value).toBe(false)
    expect(demo.needsRoom.value).toBe(false)
    expect(provider.compare).not.toHaveBeenCalled()
    expect(provider.list).toHaveBeenCalledTimes(1)
  })

  it('상담방 조회의 FORBIDDEN은 권한 없음으로 바꾼다', async () => {
    const { demo, provider, listRooms } = await ready()
    listRooms.mockRejectedValueOnce(httpError(403, { errorCode: 'FORBIDDEN' }))
    await demo.compare()
    expect(demo.forbidden.value).toBe(true)
    expect(demo.compareError.value).toBe('')
    expect(provider.compare).not.toHaveBeenCalled()
  })

  it('상담방을 조회하는 동안에도 실행 중이라 다시 실행하지 않는다', async () => {
    const fakes = createFakes()
    const rooms = deferred<ReturnType<typeof roomPage>>()
    fakes.listRooms.mockReturnValueOnce(rooms.promise)
    const { demo, provider, listRooms } = await ready(fakes)
    const first = demo.compare()
    expect(demo.comparing.value).toBe(true)
    expect(demo.canCompare.value).toBe(false)
    const second = demo.compare()
    rooms.resolve(roomPage([7]))
    await Promise.all([first, second])
    expect(listRooms).toHaveBeenCalledTimes(1)
    expect(provider.compare).toHaveBeenCalledTimes(1)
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
    ['400', httpError(400), '입력값을 확인해 주세요. 질문 길이를 확인해 주세요.'],
    ['401', httpError(401), '로그인이 만료되었습니다. 다시 로그인해 주세요.'],
    ['403', httpError(403), '비교를 실행할 권한이 없습니다. 관리자 권한을 확인해 주세요.'],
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
    expect(demo.comparing.value).toBe(false)
    expect(demo.forbidden.value).toBe(false)
    expect(demo.detail.value).toBeNull()
    expect(demo.resultOpen.value).toBe(false)
  })

  it.each([
    [403, 'CHAT_ROOM_FORBIDDEN'],
    [404, 'CHAT_ROOM_NOT_FOUND'],
  ])('비교의 %i %s는 상담방을 다시 조회하도록 다시 실행을 안내한다', async (status, errorCode) => {
    const { demo, provider, listRooms } = await ready()
    provider.compare.mockRejectedValueOnce(httpError(status, { errorCode }))
    await demo.compare()
    expect(demo.compareError.value).toBe(startFailed)
    expect(demo.forbidden.value).toBe(false)
    expect(listRooms).toHaveBeenCalledTimes(1)
    await demo.compare()
    expect(listRooms).toHaveBeenCalledTimes(2)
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

  it('400 항목별 오류는 질문을 고치면 지운다', async () => {
    const { demo, provider } = await ready()
    const errors = { content: '질문을 확인해 주세요.' }
    provider.compare.mockRejectedValueOnce(httpError(400, { errors }))
    await demo.compare()
    expect(demo.fieldErrors.value).toEqual(errors)
    demo.content.value = '수료증 재발급'
    expect(demo.fieldErrors.value).toEqual({})
  })

  it('400의 errors가 null이면 항목별 오류 없이 안내만 한다', async () => {
    const { demo, provider } = await ready()
    provider.compare.mockRejectedValueOnce(httpError(400, { errors: null }))
    await demo.compare()
    expect(demo.fieldErrors.value).toEqual({})
    expect(demo.compareError.value).toBe('입력값을 확인해 주세요. 질문 길이를 확인해 주세요.')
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
    const { demo, provider } = await ready(partialFakes())
    expect(demo.resultOpen.value).toBe(false)
    await demo.openDetail('a')
    expect(provider.detail).toHaveBeenCalledTimes(1)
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
    const { demo, provider } = await ready(partialFakes())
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
    const fakes = partialFakes()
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
    const { demo, provider } = await ready(partialFakes())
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
    // 자동으로 다시 받은 뒤에도 받아 둔 상세는 남는다.
    await demo.openDetail('a')
    expect(provider.detail).toHaveBeenCalledTimes(2)
  })

  it.each([
    [403, true, '', false],
    // 코드 없는 404는 API 미배포나 경로 오류라 이력이 지워진 것으로 보지 않는다.
    [404, false, '저장된 결과를 불러오지 못했습니다. 다시 시도해 주세요.', true],
    [500, false, '저장된 결과를 불러오지 못했습니다. 다시 시도해 주세요.', true],
  ])(
    '상세의 %i 응답은 이전 결과를 남기지 않는다',
    async (status, forbidden, message, retryable) => {
      const { demo, provider } = await ready(partialFakes())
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
    const { demo, provider } = await ready(partialFakes())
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
    const fakes = partialFakes()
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
    const page = deferred<EvaluationPage>()
    const detail = deferred<EvaluationDetail>()
    const run = deferred<EvaluationDetail>()
    const { demo, provider } = await ready(partialFakes())
    provider.list.mockReturnValueOnce(page.promise)
    provider.detail.mockReturnValueOnce(detail.promise)
    provider.compare.mockReturnValueOnce(run.promise)
    void demo.refreshHistory()
    void demo.openDetail('a')
    const detailSignal = provider.detail.mock.calls[0]![1]!
    void demo.compare()
    // 비교를 시작하면 상세 요청이 먼저 취소되므로 따로 확인한다.
    expect(detailSignal.aborted).toBe(true)
    await flush()

    scopes.at(-1)!.stop()
    expect(provider.list.mock.calls.at(-1)![1]!.aborted).toBe(true)
    expect(provider.compare.mock.calls[0]![1]!.aborted).toBe(true)

    page.resolve(pageOf(['late']))
    detail.resolve(detailOf('a'))
    run.resolve(detailOf('run'))
    await flush()
    expect(demo.history.value.map((row) => row.evaluationId)).toEqual(['a', 'b'])
    expect(demo.detail.value).toBeNull()
    expect(provider.list).toHaveBeenCalledTimes(2)
  })

  it('상담방 조회 중에 화면을 벗어나면 취소하고 비교를 보내지 않는다', async () => {
    const fakes = createFakes()
    const rooms = deferred<ReturnType<typeof roomPage>>()
    fakes.listRooms.mockReturnValueOnce(rooms.promise)
    const { demo, provider, listRooms } = await ready(fakes)
    const comparing = demo.compare()
    scopes.at(-1)!.stop()
    expect(listRooms.mock.calls[0]![2]!.aborted).toBe(true)
    rooms.resolve(roomPage([7]))
    await comparing
    expect(provider.compare).not.toHaveBeenCalled()
  })

  it('화면을 벗어나면 조회 중인 상세 요청도 취소한다', async () => {
    const { demo, provider } = await ready(partialFakes())
    provider.detail.mockReturnValueOnce(deferred<EvaluationDetail>().promise)
    void demo.openDetail('a')
    scopes.at(-1)!.stop()
    expect(provider.detail.mock.calls[0]![1]!.aborted).toBe(true)
  })

  describe('비용 결과', () => {
    const many = ['a', 'b', 'c', 'd', 'e', 'f']
    const labels = (demo: ReturnType<typeof useAdminEvaluation>) =>
      demo.history.value.map((row) => demo.costOf(row).label)
    const idsOf = (pending: ReturnType<typeof holdDetails>) => pending.map(({ id }) => id)

    it('불러온 성공 행만 동시에 4건씩 조회해 채우고 나머지는 사유를 적는다', async () => {
      const fakes = createFakes()
      fakes.provider.list.mockResolvedValue({
        content: [...many.map((id) => rowOf(id)), rowOf('p', 'PARTIAL'), rowOf('x', 'FAILED')],
        hasNext: false,
        nextCursor: null,
      })
      const pending = holdDetails(fakes)
      const { demo } = create(fakes)
      await flush()
      expect(idsOf(pending)).toEqual(['a', 'b', 'c', 'd'])
      const waiting = many.map(() => '확인 중')
      expect(labels(demo)).toEqual([...waiting, '일부 실패', '실행 실패'])

      pending[1]!.resolve(detailOf('b'))
      await flush()
      expect(idsOf(pending)).toEqual(['a', 'b', 'c', 'd', 'e'])
      expect(demo.costOf(demo.history.value[1]!)).toEqual({ kind: 'saved', label: '50% 절감' })

      pending.forEach(({ id, resolve }) => resolve(detailOf(id)))
      await flush()
      pending.forEach(({ id, resolve }) => resolve(detailOf(id)))
      await flush()
      expect(idsOf(pending)).toEqual(many)
      const filled = many.map(() => '50% 절감')
      expect(labels(demo)).toEqual([...filled, '일부 실패', '실행 실패'])
    })

    it.each<[string, unknown]>([
      ['500', httpError(500)],
      ['이력 없음', httpError(404, { errorCode: 'EVALUATION_NOT_FOUND' })],
    ])('조회 실패(%s)는 확인 실패로 두고 다시 조회하지 않는다', async (_name, error) => {
      const fakes = createFakes()
      fakes.provider.detail.mockRejectedValueOnce(error)
      const { demo, provider } = await ready(fakes)
      expect(labels(demo)).toEqual(['확인 실패', '50% 절감'])
      expect(demo.forbidden.value).toBe(false)
      expect(provider.list).toHaveBeenCalledTimes(1)

      await demo.compare()
      await flush()
      expect(provider.detail).toHaveBeenCalledTimes(2)
    })

    it('403이면 남은 조회를 멈추고 권한 없음으로 바꾼다', async () => {
      const fakes = createFakes()
      fakes.provider.list.mockResolvedValue(pageOf(many))
      const pending = holdDetails(fakes)
      const { demo } = create(fakes)
      await flush()
      pending[0]!.reject(httpError(403))
      await flush()
      expect(demo.forbidden.value).toBe(true)
      expect(pending).toHaveLength(4)
      expect(pending.slice(1).map(({ signal }) => signal.aborted)).toEqual([true, true, true])
      expect(labels(demo)).not.toContain('확인 실패')
    })

    it('새로고침하면 진행 중인 조회를 취소하고 받은 값을 비워 다시 조회한다', async () => {
      const fakes = createFakes()
      const pending = holdDetails(fakes)
      const { demo } = await ready(fakes)
      pending[0]!.resolve(detailOf('a'))
      await flush()
      expect(labels(demo)).toEqual(['50% 절감', '확인 중'])

      const refreshing = demo.refreshHistory()
      expect(pending[1]!.signal.aborted).toBe(true)
      expect(labels(demo)).toEqual(['확인 중', '확인 중'])
      await refreshing
      await flush()
      expect(idsOf(pending)).toEqual(['a', 'b', 'a', 'b'])
      expect(labels(demo)).toEqual(['확인 중', '확인 중'])
    })

    it('새로고침이 실패해도 남은 행의 비용은 다시 채운다', async () => {
      const { demo, provider } = await ready()
      provider.list.mockRejectedValueOnce(httpError(500))
      await demo.refreshHistory()
      await flush()
      expect(provider.detail.mock.calls.map(([id]) => id)).toEqual(['a', 'b', 'a', 'b'])
      expect(labels(demo)).toEqual(['50% 절감', '50% 절감'])
    })

    it('비교 뒤의 자동 갱신은 받은 행을 다시 조회하지 않고 비교 결과는 바로 채운다', async () => {
      const { demo, provider } = await ready()
      provider.list.mockResolvedValueOnce(pageOf(['run', 'a', 'b']))
      await demo.compare()
      expect(labels(demo)).toEqual(['50% 절감', '50% 절감', '50% 절감'])
      await flush()
      expect(provider.detail.mock.calls.map(([id]) => id)).toEqual(['a', 'b'])
    })

    it('더보기로 받은 행만 추가로 조회한다', async () => {
      const fakes = createFakes()
      fakes.provider.list.mockResolvedValueOnce(pageOf(['a', 'b'], 'next'))
      const { demo, provider } = await ready(fakes)
      provider.list.mockResolvedValueOnce(pageOf(['b', 'c']))
      await demo.loadMoreHistory()
      await flush()
      expect(provider.detail.mock.calls.map(([id]) => id)).toEqual(['a', 'b', 'c'])
    })

    it('받아 둔 상세가 있는 행은 요청 없이 바로 연다', async () => {
      const { demo, provider } = await ready()
      void demo.openDetail('b')
      expect(demo.detail.value).toEqual(detailOf('b'))
      expect(demo.detailLoading.value).toBe(false)
      expect(demo.resultOpen.value).toBe(true)
      expect(demo.selectedId.value).toBe('b')
      expect(provider.detail).toHaveBeenCalledTimes(2)
    })

    it('조회 중인 행을 열면 새 요청 없이 그 응답을 기다린다', async () => {
      const fakes = createFakes()
      const pending = holdDetails(fakes)
      const { demo } = await ready(fakes)
      const opening = demo.openDetail('a')
      expect(demo.detailLoading.value).toBe(true)
      expect(pending).toHaveLength(2)
      pending[0]!.resolve(detailOf('a'))
      await opening
      expect(demo.detail.value).toEqual(detailOf('a'))
      expect(demo.detailLoading.value).toBe(false)
      expect(pending).toHaveLength(2)
    })

    it('기다리던 조회가 새로고침으로 취소되면 열린 패널은 다시 요청한다', async () => {
      const fakes = createFakes()
      const pending = holdDetails(fakes)
      const { demo } = await ready(fakes)
      const opening = demo.openDetail('a')
      void demo.refreshHistory()
      await flush()
      const retried = pending.filter(({ id, signal }) => id === 'a' && !signal.aborted)
      expect(retried).toHaveLength(1)
      retried[0]!.resolve(detailOf('a'))
      await opening
      await flush()
      expect(demo.detail.value).toEqual(detailOf('a'))
      expect(demo.detailError.value).toBe('')
      expect(demo.detailLoading.value).toBe(false)
      expect(labels(demo)[0]).toBe('50% 절감')
    })

    it('행을 열어 받던 요청을 닫아 취소해도 비용 조회는 다시 받아 채운다', async () => {
      const fakes = createFakes()
      fakes.provider.list.mockResolvedValue(pageOf(many.slice(0, 5)))
      const pending = holdDetails(fakes)
      const { demo } = await ready(fakes)
      void demo.openDetail('e')
      pending[0]!.resolve(detailOf('a'))
      await flush()
      expect(idsOf(pending)).toEqual(['a', 'b', 'c', 'd', 'e'])

      demo.closeDetail()
      await flush()
      expect(idsOf(pending)).toEqual(['a', 'b', 'c', 'd', 'e', 'e'])
      expect(pending[5]!.signal.aborted).toBe(false)
      pending[5]!.resolve(detailOf('e'))
      await flush()
      expect(labels(demo)[4]).toBe('50% 절감')
      expect(demo.resultOpen.value).toBe(false)
    })

    it('화면을 벗어나면 진행 중인 조회를 취소하고 더 보내지 않는다', async () => {
      const fakes = createFakes()
      fakes.provider.list.mockResolvedValue(pageOf(many))
      const pending = holdDetails(fakes)
      create(fakes)
      await flush()
      scopes.at(-1)!.stop()
      await flush()
      expect(pending.map(({ signal }) => signal.aborted)).toEqual([true, true, true, true])
    })
  })
})
