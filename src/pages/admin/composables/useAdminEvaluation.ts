import { isAxiosError, isCancel } from 'axios'
import { computed, onScopeDispose, ref, shallowReactive, watch } from 'vue'
import { adminEvaluationApi } from '@/api/adminEvaluationApi'
import { listChatRooms } from '@/api/chatRoomApi'
import { costOutcome } from '../data/evaluationFormat'
import {
  EVALUATION_CONTENT_MAX_LENGTH,
  type AdminEvaluationProvider,
  type EvaluationDetail,
  type EvaluationSummary,
} from '@/types/adminEvaluation'
import type { ErrorResponse } from '@/types/api'

const PAGE_SIZE = 20
const COST_CONCURRENCY = 4
// 비교가 끝나지 않은 행은 조회하지 않고 상태를 그대로 보여준다.
const UNCOMPARED = { PARTIAL: '일부 실패', FAILED: '실행 실패' }
const START_FAILED = '비교를 시작하지 못했습니다. 다시 실행해 주세요.'

export function useAdminEvaluation(
  options: { provider?: AdminEvaluationProvider; listRooms?: typeof listChatRooms } = {},
) {
  const provider = options.provider ?? adminEvaluationApi
  const listRooms = options.listRooms ?? listChatRooms
  const content = ref('')
  const touched = ref(false)
  const comparing = ref(false)
  const compareError = ref('')
  // 상담이 하나도 없으면 비교를 보낼 수 없다.
  const needsRoom = ref(false)
  const fieldErrors = ref<Record<string, string>>({})
  const history = ref<EvaluationSummary[]>([])
  const historyLoading = ref(false)
  const historyLoadingMore = ref(false)
  const historyError = ref('')
  const historyMoreFailed = ref(false)
  const historyHasMore = ref(false)
  const detail = ref<EvaluationDetail | null>(null)
  const resultOpen = ref(false)
  const selectedId = ref<string | null>(null)
  const detailLoading = ref(false)
  const detailError = ref('')
  const detailRetryable = ref(false)
  const forbidden = ref(false)
  const contentLength = computed(() => content.value.trim().length)
  const contentError = computed(() => {
    // 화면을 열자마자 오류를 띄우지 않는다.
    if (!touched.value) return ''
    const { length } = content.value.trim()
    if (!length) return '질문을 입력해 주세요.'
    if (hasNul()) return '질문에 사용할 수 없는 문자가 포함되어 있습니다.'
    return length > EVALUATION_CONTENT_MAX_LENGTH ? '질문은 2,000자 이내로 입력해 주세요.' : ''
  })
  const canCompare = computed(() => {
    const { length } = content.value.trim()
    return length > 0 && length <= EVALUATION_CONTENT_MAX_LENGTH && !hasNul() && !comparing.value
  })
  // 서버 DB가 저장하지 못하는 문자라 보내기 전에 막는다.
  function hasNul() {
    return content.value.includes('\u0000')
  }
  let nextCursor: string | undefined
  let historyAppendFailed = false
  let historyVersion = 0
  let detailVersion = 0
  let historyController = new AbortController()
  let detailController = new AbortController()
  let compareController = new AbortController()
  let disposed = false
  // 이력 표의 비용 결과는 상세에만 있어 받은 상세를 모아 둔다.
  const details = shallowReactive(new Map<string, EvaluationDetail>())
  const failedCosts = shallowReactive(new Set<string>())
  const filling = new Set<string>()
  const inFlight = new Map<string, { signal: AbortSignal; request: Promise<EvaluationDetail> }>()
  let costController = new AbortController()

  const statusOf = (error: unknown) => (isAxiosError(error) ? error.response?.status : undefined)
  // 배포 전 404처럼 본문이 ErrorResponse가 아닐 수 있다.
  const errorCodeOf = (error: unknown) =>
    isAxiosError<ErrorResponse>(error) ? error.response?.data?.errorCode : undefined

  // 비용 채우기와 행 열기가 같은 상세를 겹쳐 요청하지 않게 한다.
  function fetchDetail(evaluationId: string, signal: AbortSignal): Promise<EvaluationDetail> {
    const pending = inFlight.get(evaluationId)
    if (pending && !pending.signal.aborted) {
      return pending.request.catch((error) => {
        // 먼저 보낸 쪽이 취소해서 실패했으면 내 신호로 다시 보낸다.
        if (!pending.signal.aborted || signal.aborted) throw error
        return fetchDetail(evaluationId, signal)
      })
    }
    const request = provider.detail(evaluationId, signal)
    const entry = { signal, request }
    const release = () => {
      if (inFlight.get(evaluationId) === entry) inFlight.delete(evaluationId)
    }
    inFlight.set(evaluationId, entry)
    void request.then(release, release)
    return request
  }
  function fillCosts() {
    if (disposed || forbidden.value) return
    for (const { evaluationId, status } of history.value) {
      if (filling.size >= COST_CONCURRENCY) return
      if (status !== 'SUCCESS' || filling.has(evaluationId)) continue
      if (!details.has(evaluationId) && !failedCosts.has(evaluationId)) void fillCost(evaluationId)
    }
  }
  async function fillCost(evaluationId: string) {
    const { signal } = costController
    filling.add(evaluationId)
    try {
      const result = await fetchDetail(evaluationId, signal)
      if (signal.aborted) return
      details.set(evaluationId, result)
    } catch (error) {
      if (signal.aborted) return
      if (statusOf(error) === 403) {
        forbidden.value = true
        costController.abort()
        return
      }
      failedCosts.add(evaluationId)
    }
    filling.delete(evaluationId)
    fillCosts()
  }
  function costOf({ evaluationId, status }: EvaluationSummary) {
    if (status !== 'SUCCESS') return { kind: 'none', label: UNCOMPARED[status] ?? status }
    const cached = details.get(evaluationId)
    if (cached) return costOutcome(cached)
    return { kind: 'none', label: failedCosts.has(evaluationId) ? '확인 실패' : '확인 중' }
  }

  async function loadHistory(append = false) {
    if (
      disposed ||
      (append && (historyLoading.value || historyLoadingMore.value || !historyHasMore.value))
    )
      return
    const version = ++historyVersion
    historyController.abort()
    historyController = new AbortController()
    historyError.value = ''
    historyMoreFailed.value = false
    historyLoading.value = !append
    historyLoadingMore.value = append
    try {
      const result = await provider.list(
        { size: PAGE_SIZE, ...(append && nextCursor ? { cursor: nextCursor } : {}) },
        historyController.signal,
      )
      if (version !== historyVersion || disposed) return
      const merged = new Map((append ? history.value : []).map((row) => [row.evaluationId, row]))
      result.content.forEach((row) => merged.set(row.evaluationId, row))
      history.value = [...merged.values()]
      historyHasMore.value = result.hasNext
      nextCursor = result.nextCursor ?? undefined
    } catch (error) {
      if (version === historyVersion && !disposed) {
        const status = statusOf(error)
        if (status === 403) forbidden.value = true
        // 400은 커서가 거절된 것일 수 있어 같은 커서로 다시 보내지 않는다.
        historyAppendFailed = append && status !== 400
        historyMoreFailed.value = append
        historyError.value =
          status === 400
            ? '이력 조회 조건이 올바르지 않습니다. 새로고침해 주세요.'
            : append
              ? '추가 이력을 불러오지 못했습니다. 더보기를 다시 눌러 주세요.'
              : '비교 이력을 불러오지 못했습니다. 다시 시도해 주세요.'
      }
    } finally {
      if (version === historyVersion && !disposed) {
        historyLoading.value = false
        historyLoadingMore.value = false
        fillCosts()
      }
    }
  }
  function refreshHistory() {
    // 단가는 조회 시점 설정을 따르므로 직접 새로고침하면 비용도 다시 받는다.
    costController.abort()
    costController = new AbortController()
    filling.clear()
    details.clear()
    failedCosts.clear()
    return loadHistory()
  }
  function loadMoreHistory() {
    return loadHistory(true)
  }
  function retryHistory() {
    return historyAppendFailed ? loadMoreHistory() : refreshHistory()
  }

  function cancelDetail() {
    detailVersion++
    detailController.abort()
    detailLoading.value = false
  }
  function closeDetail() {
    // 패널이 밀려 나가는 동안 내용이 먼저 사라지지 않게 결과와 오류는 다음에 열 때 비운다.
    resultOpen.value = false
    selectedId.value = null
    cancelDetail()
  }
  async function openDetail(evaluationId: string) {
    if (disposed || comparing.value) return
    cancelDetail()
    const version = detailVersion
    detailController = new AbortController()
    resultOpen.value = true
    selectedId.value = evaluationId
    const cached = details.get(evaluationId)
    detail.value = cached ?? null
    detailError.value = ''
    detailRetryable.value = false
    if (cached) return
    detailLoading.value = true
    const { signal: costs } = costController
    try {
      const result = await fetchDetail(evaluationId, detailController.signal)
      // 새로고침 전에 보낸 응답은 모아 두지 않는다.
      if (!costs.aborted) details.set(evaluationId, result)
      if (version !== detailVersion || disposed) return
      detail.value = result
    } catch (error) {
      if (version !== detailVersion || disposed) return
      const status = statusOf(error)
      if (status === 404 && errorCodeOf(error) === 'EVALUATION_NOT_FOUND') {
        selectedId.value = null
        detailError.value = '이력을 찾을 수 없습니다. 이력 목록을 다시 불러옵니다.'
        void loadHistory()
      } else if (status === 403) forbidden.value = true
      else {
        detailError.value = '저장된 결과를 불러오지 못했습니다. 다시 시도해 주세요.'
        detailRetryable.value = true
      }
    } finally {
      if (version === detailVersion && !disposed) detailLoading.value = false
    }
  }

  function showCompareError(error: unknown) {
    if (isCancel(error) || (isAxiosError(error) && error.code === 'ERR_CANCELED')) return
    const unknown =
      '비교 결과를 확인하지 못했습니다. 저장됐는지 알 수 없으니 내 비교 이력을 새로고침해 확인해 주세요.'
    if (!isAxiosError<ErrorResponse>(error)) {
      compareError.value = unknown
    } else if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
      compareError.value =
        '응답 시간이 초과되었습니다. 서버에서 비교가 계속 진행됐을 수 있으니 다시 실행하기 전에 내 비교 이력을 새로고침해 확인해 주세요.'
    } else if (!error.response) {
      compareError.value =
        '서버에 연결하지 못했습니다. 비교가 저장됐는지 알 수 없으니 내 비교 이력을 새로고침해 확인해 주세요.'
    } else if (error.response.status === 400) {
      fieldErrors.value = error.response.data?.errors ?? {}
      compareError.value = '입력값을 확인해 주세요. 질문 길이를 확인해 주세요.'
    } else if (error.response.status === 401) {
      compareError.value = '로그인이 만료되었습니다. 다시 로그인해 주세요.'
    } else if (error.response.status === 403) {
      const code = errorCodeOf(error)
      if (code === 'FORBIDDEN') forbidden.value = true
      else if (code === 'CHAT_ROOM_FORBIDDEN') compareError.value = START_FAILED
      // 방 소유권 문제일 수 있어 화면 전체를 권한 없음으로 바꾸지 않는다.
      else compareError.value = '비교를 실행할 권한이 없습니다. 관리자 권한을 확인해 주세요.'
    } else if (error.response.status === 404) {
      compareError.value =
        errorCodeOf(error) === 'CHAT_ROOM_NOT_FOUND'
          ? START_FAILED
          : '답변 비교 API를 찾을 수 없습니다. 서버 배포 상태를 확인해 주세요.'
    } else {
      compareError.value = unknown
    }
  }

  // 서버는 roomId를 소유권 확인에만 쓰지만 필수 값이라 가장 최근 상담방을 보낸다.
  // 비교를 보내기 전에 막히면 여기서 안내하고 undefined를 돌려준다.
  async function findRoomId(signal: AbortSignal) {
    try {
      const [room] = (await listRooms(0, 1, signal)).content
      if (!room && !disposed) needsRoom.value = true
      return room?.roomId
    } catch (error) {
      if (disposed) return
      if (errorCodeOf(error) === 'FORBIDDEN') forbidden.value = true
      else compareError.value = START_FAILED
    }
  }

  async function compare() {
    if (disposed || !canCompare.value) return
    const question = content.value.trim()
    comparing.value = true
    compareError.value = ''
    needsRoom.value = false
    detailError.value = ''
    fieldErrors.value = {}
    // 늦게 도착한 이력 상세가 실행 결과를 덮지 않게 한다.
    closeDetail()
    compareController = new AbortController()
    try {
      const roomId = await findRoomId(compareController.signal)
      if (roomId === undefined || disposed) return
      // 서버에 저장됐을 수 있으므로 실패해도 다시 보내지 않는다.
      const result = await provider.compare({ roomId, content: question }, compareController.signal)
      if (disposed) return
      details.set(result.evaluationId, result)
      detail.value = result
      resultOpen.value = true
      selectedId.value = result.evaluationId
      detailError.value = ''
      // 목록을 다시 받지 못해도 방금 결과를 다시 열 행은 남긴다.
      const { evaluationId, createdAt, content, status, optimized } = result
      history.value = [
        {
          evaluationId,
          createdAt,
          content,
          status,
          optimizedResponseType: optimized.responseType,
        },
        ...history.value.filter((row) => row.evaluationId !== evaluationId),
      ]
      void loadHistory()
    } catch (error) {
      if (!disposed) showCompareError(error)
    } finally {
      if (!disposed) comparing.value = false
    }
  }

  watch(
    content,
    () => {
      touched.value = true
      delete fieldErrors.value.content
    },
    { flush: 'sync' },
  )
  onScopeDispose(() => {
    disposed = true
    historyVersion++
    detailVersion++
    historyController.abort()
    detailController.abort()
    compareController.abort()
    costController.abort()
  })
  void loadHistory()
  return {
    content,
    contentLength,
    contentError,
    canCompare,
    comparing,
    compareError,
    needsRoom,
    fieldErrors,
    history,
    historyLoading,
    historyLoadingMore,
    historyError,
    historyMoreFailed,
    historyHasMore,
    detail,
    resultOpen,
    selectedId,
    detailLoading,
    detailError,
    detailRetryable,
    forbidden,
    compare,
    refreshHistory,
    loadMoreHistory,
    retryHistory,
    openDetail,
    closeDetail,
    costOf,
  }
}
