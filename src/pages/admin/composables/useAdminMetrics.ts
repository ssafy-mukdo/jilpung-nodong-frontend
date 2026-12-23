import { isAxiosError } from 'axios'
import { computed, onScopeDispose, ref, watch } from 'vue'
import { adminMetricsApi } from '@/api/adminMetricsApi'
import type {
  AdminMetricsProvider,
  MetricsRequest,
  MetricsResponseType,
  MetricsStatus,
  MetricsSummary,
} from '@/types/adminMetrics'
import { kstDate, metricsPeriod } from '../data/metricsPeriod'

export function useAdminMetrics(options: { provider?: AdminMetricsProvider; now?: Date } = {}) {
  const now = options.now ?? new Date()
  const provider = options.provider ?? adminMetricsApi
  const from = ref(kstDate(new Date(now.getTime() - 6 * 86_400_000)))
  const to = ref(kstDate(now))
  const status = ref<MetricsStatus | ''>('')
  const responseType = ref<MetricsResponseType | ''>('')
  const summary = ref<MetricsSummary | null>(null)
  const requests = ref<MetricsRequest[]>([])
  const loadingSummary = ref(false)
  const loadingRequests = ref(false)
  const loadingMore = ref(false)
  const summaryError = ref('')
  const requestsError = ref('')
  const forbidden = ref(false)
  const hasMore = ref(false)
  const firstPageSize = ref(0)
  const canCollapse = computed(() => requests.value.length > firstPageSize.value)
  const period = computed(() => metricsPeriod(from.value, to.value))
  const periodError = computed(() =>
    period.value ? '' : '시작일과 종료일을 확인해 주세요. 시작일은 종료일보다 늦을 수 없습니다.',
  )
  const faqRatio = computed(() => {
    if (!summary.value) return null
    const count = summary.value.faqResponses + summary.value.llmResponses
    return count ? summary.value.faqResponses / count : null
  })
  let nextCursor: string | undefined
  let firstPageCursor: string | undefined
  let summaryVersion = 0
  let requestsVersion = 0
  let summaryController = new AbortController()
  let requestsController = new AbortController()
  let disposed = false

  function markForbidden(error: unknown) {
    if (isAxiosError(error) && error.response?.status === 403) forbidden.value = true
  }

  async function loadSummary() {
    const version = ++summaryVersion
    summaryController.abort()
    summaryController = new AbortController()
    summaryError.value = ''
    summary.value = null
    loadingSummary.value = Boolean(period.value)
    if (!period.value || disposed) return
    try {
      const result = await provider.summary({ ...period.value }, summaryController.signal)
      if (version === summaryVersion && !disposed) summary.value = result
    } catch (error) {
      if (version === summaryVersion && !disposed) {
        markForbidden(error)
        summaryError.value = '요약 지표를 불러오지 못했습니다. 다시 시도해 주세요.'
      }
    } finally {
      if (version === summaryVersion && !disposed) loadingSummary.value = false
    }
  }

  async function loadRequests(append = false) {
    if (disposed || (append && (loadingMore.value || loadingRequests.value || !hasMore.value)))
      return
    const version = ++requestsVersion
    requestsController.abort()
    requestsController = new AbortController()
    requestsError.value = ''
    if (!append) {
      requests.value = []
      hasMore.value = false
      nextCursor = undefined
    }
    loadingRequests.value = !append && Boolean(period.value)
    loadingMore.value = append && Boolean(period.value)
    if (!period.value) return
    try {
      const result = await provider.requests(
        {
          ...period.value,
          ...(status.value ? { status: status.value } : {}),
          ...(responseType.value ? { responseType: responseType.value } : {}),
          ...(append && nextCursor ? { cursor: nextCursor } : {}),
          size: 20,
        },
        requestsController.signal,
      )
      if (version !== requestsVersion || disposed) return
      const merged = new Map((append ? requests.value : []).map((row) => [row.requestId, row]))
      result.content.forEach((row) => merged.set(row.requestId, row))
      requests.value = [...merged.values()]
      hasMore.value = result.hasNext
      nextCursor = result.nextCursor ?? undefined
      if (!append) {
        firstPageSize.value = requests.value.length
        firstPageCursor = nextCursor
      }
    } catch (error) {
      if (version === requestsVersion && !disposed) {
        markForbidden(error)
        requestsError.value = append
          ? '추가 요청을 불러오지 못했습니다. 더보기를 다시 눌러 주세요.'
          : '요청 목록을 불러오지 못했습니다. 다시 시도해 주세요.'
      }
    } finally {
      if (version === requestsVersion && !disposed) {
        loadingRequests.value = false
        loadingMore.value = false
      }
    }
  }

  async function refresh() {
    await Promise.all([loadSummary(), loadRequests()])
  }
  function loadMore() {
    return loadRequests(true)
  }
  // 첫 페이지만 남긴다. 불러오던 다음 페이지가 접은 목록에 붙지 않도록 함께 취소한다.
  function collapse() {
    if (!canCollapse.value) return
    requestsVersion++
    requestsController.abort()
    loadingMore.value = false
    requestsError.value = ''
    requests.value = requests.value.slice(0, firstPageSize.value)
    nextCursor = firstPageCursor
    hasMore.value = true
  }
  watch([from, to], refresh)
  watch([status, responseType], () => loadRequests())
  onScopeDispose(() => {
    disposed = true
    summaryVersion++
    requestsVersion++
    summaryController.abort()
    requestsController.abort()
  })
  void refresh()
  return {
    summary,
    requests,
    loadingSummary,
    loadingRequests,
    loadingMore,
    summaryError,
    requestsError,
    forbidden,
    hasMore,
    canCollapse,
    from,
    to,
    status,
    responseType,
    periodError,
    faqRatio,
    refresh,
    loadMore,
    collapse,
  }
}
