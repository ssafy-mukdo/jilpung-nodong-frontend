import { isAxiosError, isCancel } from 'axios'
import { computed, onScopeDispose, ref, watch } from 'vue'
import { adminEvaluationApi } from '@/api/adminEvaluationApi'
import { listChatRooms } from '@/api/chatRoomApi'
import {
  EVALUATION_CONTENT_MAX_LENGTH,
  type AdminEvaluationProvider,
  type EvaluationDetail,
  type EvaluationSummary,
} from '@/types/adminEvaluation'
import type { ErrorResponse } from '@/types/api'
import type { ChatRoom } from '@/types/chatRoom'

const PAGE_SIZE = 20

export function useAdminEvaluation(
  options: { provider?: AdminEvaluationProvider; listRooms?: typeof listChatRooms } = {},
) {
  const provider = options.provider ?? adminEvaluationApi
  const listRooms = options.listRooms ?? listChatRooms
  const rooms = ref<ChatRoom[]>([])
  const roomsLoading = ref(false)
  const roomsError = ref('')
  const roomsMoreFailed = ref(false)
  const roomsHasMore = ref(false)
  const roomId = ref<number | null>(null)
  const content = ref('')
  const touched = ref(false)
  const comparing = ref(false)
  const compareError = ref('')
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
    return (
      roomId.value !== null &&
      length > 0 &&
      length <= EVALUATION_CONTENT_MAX_LENGTH &&
      !hasNul() &&
      !comparing.value
    )
  })
  // 서버 DB가 저장하지 못하는 문자라 보내기 전에 막는다.
  function hasNul() {
    return content.value.includes('\u0000')
  }
  let nextRoomsPage = 0
  let nextCursor: string | undefined
  let historyAppendFailed = false
  let roomsVersion = 0
  let historyVersion = 0
  let detailVersion = 0
  let roomsController = new AbortController()
  let historyController = new AbortController()
  let detailController = new AbortController()
  let compareController = new AbortController()
  let disposed = false

  const statusOf = (error: unknown) => (isAxiosError(error) ? error.response?.status : undefined)
  // 배포 전 404처럼 본문이 ErrorResponse가 아닐 수 있다.
  const errorCodeOf = (error: unknown) =>
    isAxiosError<ErrorResponse>(error) ? error.response?.data?.errorCode : undefined

  async function fetchRooms(page: number) {
    if (disposed) return
    const version = ++roomsVersion
    roomsController.abort()
    roomsController = new AbortController()
    roomsError.value = ''
    roomsLoading.value = true
    try {
      const result = await listRooms(page, PAGE_SIZE, roomsController.signal)
      if (version !== roomsVersion || disposed) return
      const merged = new Map((page ? rooms.value : []).map((room) => [room.roomId, room]))
      result.content.forEach((room) => merged.set(room.roomId, room))
      rooms.value = [...merged.values()]
      nextRoomsPage = page + 1
      roomsHasMore.value = nextRoomsPage < result.totalPages
      if (!page && roomId.value !== null && !merged.has(roomId.value)) roomId.value = null
    } catch {
      if (version === roomsVersion && !disposed) {
        roomsMoreFailed.value = page > 0
        roomsError.value = page
          ? '추가 상담방을 불러오지 못했습니다. 더보기를 다시 눌러 주세요.'
          : '상담방 목록을 불러오지 못했습니다. 다시 시도해 주세요.'
      }
    } finally {
      if (version === roomsVersion && !disposed) roomsLoading.value = false
    }
  }
  function loadRooms() {
    return fetchRooms(0)
  }
  async function loadMoreRooms() {
    if (!roomsLoading.value && roomsHasMore.value) await fetchRooms(nextRoomsPage)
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
      }
    }
  }
  function refreshHistory() {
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
    detail.value = null
    detailError.value = ''
    detailRetryable.value = false
    detailLoading.value = true
    try {
      const result = await provider.detail(evaluationId, detailController.signal)
      if (version !== detailVersion || disposed) return
      detail.value = result
    } catch (error) {
      if (version !== detailVersion || disposed) return
      const status = statusOf(error)
      if (status === 404 && errorCodeOf(error) === 'EVALUATION_NOT_FOUND') {
        selectedId.value = null
        detailError.value = '이력을 찾을 수 없습니다. 이력 목록을 다시 불러옵니다.'
        void refreshHistory()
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
      const errors = error.response.data?.errors ?? {}
      // roomId 문구는 검증기 기본 문구(영문일 수 있음)라 화면 문구로 바꾼다.
      fieldErrors.value = errors.roomId
        ? { ...errors, roomId: '상담방을 다시 선택해 주세요.' }
        : errors
      compareError.value = '입력값을 확인해 주세요. 질문 길이와 선택한 상담방을 확인해 주세요.'
    } else if (error.response.status === 401) {
      compareError.value = '로그인이 만료되었습니다. 다시 로그인해 주세요.'
    } else if (error.response.status === 403) {
      const code = errorCodeOf(error)
      if (code === 'FORBIDDEN') forbidden.value = true
      else if (code === 'CHAT_ROOM_FORBIDDEN') {
        releaseRoom('본인 상담방만 사용할 수 있습니다. 상담방 목록을 다시 불러옵니다.')
      } else {
        // 방 소유권 문제일 수 있어 화면 전체를 권한 없음으로 바꾸지 않는다.
        compareError.value =
          '비교를 실행할 권한이 없습니다. 관리자 권한과 본인 상담방인지 확인해 주세요.'
      }
    } else if (error.response.status === 404) {
      if (errorCodeOf(error) === 'CHAT_ROOM_NOT_FOUND') {
        releaseRoom('상담방을 찾을 수 없습니다. 상담방 목록을 다시 불러옵니다.')
      } else {
        compareError.value = '답변 비교 API를 찾을 수 없습니다. 서버 배포 상태를 확인해 주세요.'
      }
    } else {
      compareError.value = unknown
    }
  }
  function releaseRoom(message: string) {
    compareError.value = message
    roomId.value = null
    void loadRooms()
  }

  async function compare() {
    if (disposed || !canCompare.value) return
    const body = { roomId: roomId.value!, content: content.value.trim() }
    comparing.value = true
    compareError.value = ''
    detailError.value = ''
    fieldErrors.value = {}
    // 늦게 도착한 이력 상세가 실행 결과를 덮지 않게 한다.
    closeDetail()
    compareController = new AbortController()
    try {
      // 서버에 저장됐을 수 있으므로 실패해도 다시 보내지 않는다.
      const result = await provider.compare(body, compareController.signal)
      if (disposed) return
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
      void refreshHistory()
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
  watch(
    roomId,
    () => {
      delete fieldErrors.value.roomId
    },
    { flush: 'sync' },
  )
  onScopeDispose(() => {
    disposed = true
    roomsVersion++
    historyVersion++
    detailVersion++
    roomsController.abort()
    historyController.abort()
    detailController.abort()
    compareController.abort()
  })
  void loadRooms()
  void refreshHistory()
  return {
    rooms,
    roomsLoading,
    roomsError,
    roomsMoreFailed,
    roomsHasMore,
    roomId,
    content,
    contentLength,
    contentError,
    canCompare,
    comparing,
    compareError,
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
    loadRooms,
    loadMoreRooms,
    compare,
    refreshHistory,
    loadMoreHistory,
    retryHistory,
    openDetail,
    closeDetail,
  }
}
