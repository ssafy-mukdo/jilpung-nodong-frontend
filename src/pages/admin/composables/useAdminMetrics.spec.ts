import { AxiosError, type AxiosResponse } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick } from 'vue'
import type { AdminMetricsProvider, AdminMetricsScenario, MetricsPage } from '@/types/adminMetrics'
import {
  createAdminMetricsMock,
  createMetricsFixtures,
  summarizeMetrics,
} from '../data/adminMetricsMock'
import { metricsPeriod } from '../data/metricsPeriod'
import { useAdminMetrics } from './useAdminMetrics'

const now = new Date('2026-12-20T16:00:00Z') // Dec 21, 01:00 KST
const period = { from: '2026-12-15T00:00:00+09:00', to: '2026-12-22T00:00:00+09:00' }

describe('admin metrics mock and composable', () => {
  const scopes: ReturnType<typeof effectScope>[] = []
  function create(
    options: { scenario?: AdminMetricsScenario; provider?: AdminMetricsProvider } = {},
  ) {
    const provider = options.provider ?? createAdminMetricsMock({ scenario: options.scenario, now })
    const scope = effectScope()
    scopes.push(scope)
    return scope.run(() => useAdminMetrics({ now, provider }))!
  }
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    scopes.splice(0).forEach((scope) => scope.stop())
    vi.useRealTimers()
  })

  it('converts inclusive KST dates across month/year boundaries and rejects invalid dates', () => {
    expect(metricsPeriod('2026-12-31', '2026-12-31')).toEqual({
      from: '2026-12-31T00:00:00+09:00',
      to: '2027-01-01T00:00:00+09:00',
    })
    expect(metricsPeriod('2026-02-30', '2026-03-01')).toBeNull()
    expect(metricsPeriod('2026-12-21', '2026-12-20')).toBeNull()
    expect(metricsPeriod('', '2026-12-20')).toBeNull()
  })

  it('loads seven KST calendar days, pages without duplicates, and agrees with summary totals', async () => {
    const demo = create()
    expect(demo.from.value).toBe('2026-12-15')
    expect(demo.to.value).toBe('2026-12-21')
    expect(demo.loadingSummary.value).toBe(true)
    await vi.runAllTimersAsync()
    const summary = demo.summary.value!
    expect(summary.totalRequests).toBe(
      summary.successRequests +
        summary.failedRequests +
        summary.cancelledRequests +
        summary.runningRequests,
    )
    expect(demo.requests.value).toHaveLength(20)
    while (demo.hasMore.value) {
      const loading = demo.loadMore()
      await vi.runAllTimersAsync()
      await loading
    }
    expect(demo.requests.value).toHaveLength(summary.totalRequests)
    expect(new Set(demo.requests.value.map((row) => row.requestId)).size).toBe(
      summary.totalRequests,
    )
    expect(demo.requests.value.map((row) => row.createdAt)).toEqual(
      demo.requests.value
        .map((row) => row.createdAt)
        .sort()
        .reverse(),
    )
    expect(summary).toEqual(summarizeMetrics(demo.requests.value))
    expect(demo.faqRatio.value).toBe(
      summary.faqResponses / (summary.faqResponses + summary.llmResponses),
    )
    expect(demo.requests.value[0]).not.toHaveProperty('memberId')
    expect(demo.requests.value[0]).not.toHaveProperty('question')
  })

  it('filters lists independently of summary and resets cursor after changes', async () => {
    const provider = createAdminMetricsMock({ now })
    const listSpy = vi.spyOn(provider, 'requests')
    const summarySpy = vi.spyOn(provider, 'summary')
    const demo = create({ provider })
    await vi.runAllTimersAsync()
    expect(listSpy.mock.calls[0]![0]).toEqual({ ...period, size: 20 })
    void demo.loadMore()
    await vi.runAllTimersAsync()
    expect(listSpy.mock.calls[1]![0].cursor).toBeTruthy()
    demo.status.value = 'SUCCESS'
    demo.responseType.value = 'FAQ'
    await nextTick()
    await vi.runAllTimersAsync()
    expect(demo.requests.value.length).toBeGreaterThan(0)
    expect(
      demo.requests.value.every((row) => row.status === 'SUCCESS' && row.responseType === 'FAQ'),
    ).toBe(true)
    expect(listSpy.mock.calls.at(-1)![0]).toEqual({
      ...period,
      status: 'SUCCESS',
      responseType: 'FAQ',
      size: 20,
    })
    expect(summarySpy).toHaveBeenCalledTimes(1)
    demo.from.value = '2026-12-22'
    await nextTick()
    expect(demo.periodError.value).toBeTruthy()
    expect(demo.requests.value).toEqual([])
    expect(demo.summary.value).toBeNull()
    expect(demo.hasMore.value).toBe(false)
    expect(demo.loadingSummary.value).toBe(false)
  })

  it('retries one-time independent errors and handles empty and unmeasured data', async () => {
    const demo = create({ scenario: 'error' })
    await vi.runAllTimersAsync()
    expect(demo.summaryError.value).toBeTruthy()
    expect(demo.requestsError.value).toBeTruthy()
    void demo.refresh()
    await vi.runAllTimersAsync()
    expect(demo.summaryError.value).toBe('')
    expect(demo.requestsError.value).toBe('')
    expect(demo.requests.value).toHaveLength(20)
    const empty = create({ scenario: 'empty' })
    const unmeasured = create({ scenario: 'null' })
    await vi.runAllTimersAsync()
    expect(empty.requests.value).toEqual([])
    expect(empty.summary.value?.totalRequests).toBe(0)
    expect(empty.faqRatio.value).toBeNull()
    expect(empty.summary.value?.inputTokens).toBeNull()
    expect(unmeasured.summary.value?.inputTokens).toBeNull()
    expect(unmeasured.summary.value?.averageLatencyMs).toBeNull()
    expect(unmeasured.requests.value.every((row) => row.latencyMs === null)).toBe(true)
    expect(unmeasured.summary.value?.tokenMissingRequests).toBeGreaterThan(0)
  })

  it('honors inclusive lower and exclusive upper timestamps and averages successful measured latencies only', async () => {
    const rows = createMetricsFixtures(now)
    const provider = createAdminMetricsMock({ now, delayMs: 0 })
    const promise = provider.requests({ from: rows[1]!.createdAt, to: rows[0]!.createdAt })
    await vi.runAllTimersAsync()
    const result = await promise
    expect(result.content.map((row) => row.requestId)).toEqual([rows[1]!.requestId])
    const summary = summarizeMetrics([
      { ...rows[0]!, status: 'SUCCESS', latencyMs: 100 },
      { ...rows[1]!, status: 'SUCCESS', latencyMs: 200 },
      { ...rows[2]!, status: 'FAILED', latencyMs: 9000 },
      { ...rows[3]!, status: 'SUCCESS', latencyMs: null },
    ])
    expect(summary.averageLatencyMs).toBe(150)
  })

  it('ignores stale responses even if the provider ignores AbortSignal, and ignores responses after disposal', async () => {
    const pending: ((value: MetricsPage) => void)[] = []
    const summary = summarizeMetrics([])
    const provider: AdminMetricsProvider = {
      summary: async () => summary,
      requests: () => new Promise((resolve) => pending.push(resolve)),
    }
    const demo = create({ provider })
    demo.status.value = 'FAILED'
    await nextTick()
    const row = createMetricsFixtures(now)[7]!
    pending[1]!({ content: [row], hasNext: false, nextCursor: null })
    await Promise.resolve()
    expect(demo.requests.value).toEqual([row])
    pending[0]!({ content: [], hasNext: true, nextCursor: 'stale' })
    await Promise.resolve()
    expect(demo.requests.value).toEqual([row])
    expect(demo.hasMore.value).toBe(false)
    void demo.refresh()
    scopes.at(-1)!.stop()
    pending[2]!({ content: [row], hasNext: true, nextCursor: 'disposed' })
    await Promise.resolve()
    expect(demo.requests.value).toEqual([])
  })

  it('preserves the existing page and cursor after a more error, prevents duplicate concurrent more calls, and retries', async () => {
    const provider = createAdminMetricsMock({ now })
    const requests = provider.requests.bind(provider)
    let count = 0
    const spy = vi.spyOn(provider, 'requests').mockImplementation((params, signal) => {
      count++
      return count === 2 ? Promise.reject(new Error('demo append error')) : requests(params, signal)
    })
    const demo = create({ provider })
    await vi.runAllTimersAsync()
    await demo.loadMore()
    expect(demo.requests.value).toHaveLength(20)
    expect(demo.requestsError.value).toContain('추가')
    expect(demo.hasMore.value).toBe(true)
    void demo.loadMore()
    void demo.loadMore()
    await vi.runAllTimersAsync()
    expect(demo.requests.value).toHaveLength(40)
    expect(spy).toHaveBeenCalledTimes(3)
    expect(spy.mock.calls[1]![0].cursor).toBe(spy.mock.calls[2]![0].cursor)
  })

  const httpError = (status: number) =>
    new AxiosError('request failed', undefined, undefined, undefined, { status } as AxiosResponse)

  it.each(['요약', '목록', '더 보기'])('%s 요청이 403이면 권한 없음을 알린다', async (target) => {
    const demo = create({
      provider: {
        summary: async () => {
          if (target === '요약') throw httpError(403)
          return summarizeMetrics([])
        },
        requests: async ({ cursor }) => {
          if (target === '목록' || cursor) throw httpError(403)
          return { content: [], hasNext: true, nextCursor: 'next' }
        },
      },
    })
    await vi.runAllTimersAsync()
    if (target === '더 보기') {
      expect(demo.forbidden.value).toBe(false)
      await demo.loadMore()
    }
    expect(demo.forbidden.value).toBe(true)
  })

  it('접으면 첫 페이지만 남기고 더 보기를 첫 페이지 다음부터 다시 조회한다', async () => {
    const source = createAdminMetricsMock({ now })
    const list = vi.fn(source.requests)
    const demo = create({ provider: { ...source, requests: list } })
    const more = async () => {
      const loading = demo.loadMore()
      await vi.runAllTimersAsync()
      await loading
    }
    await vi.runAllTimersAsync()
    const firstPage = demo.requests.value.map((row) => row.requestId)
    expect(demo.canCollapse.value).toBe(false)

    while (demo.hasMore.value) await more()
    expect(demo.canCollapse.value).toBe(true)
    demo.collapse()
    expect(demo.requests.value.map((row) => row.requestId)).toEqual(firstPage)
    expect(demo.canCollapse.value).toBe(false)
    expect(demo.hasMore.value).toBe(true)

    const secondPageQuery = list.mock.calls[1]![0]
    await more()
    expect(list.mock.lastCall![0]).toEqual(secondPageQuery)
    expect(demo.requests.value.length).toBeGreaterThan(firstPage.length)
  })

  it('더 보기를 불러오는 중에 접으면 요청을 취소하고 늦은 응답을 붙이지 않는다', async () => {
    const source = createAdminMetricsMock({ now })
    const list = vi.fn(source.requests)
    const demo = create({ provider: { ...source, requests: list } })
    await vi.runAllTimersAsync()
    void demo.loadMore()
    await vi.runAllTimersAsync()
    void demo.loadMore()
    expect(demo.loadingMore.value).toBe(true)

    demo.collapse()
    expect(list.mock.lastCall![1]!.aborted).toBe(true)
    expect(demo.loadingMore.value).toBe(false)
    await vi.runAllTimersAsync()
    expect(demo.requests.value).toHaveLength(20)
    expect(demo.requestsError.value).toBe('')
  })

  it('403이 아닌 오류는 권한 없음으로 보지 않고 기존 오류 문구를 남긴다', async () => {
    const demo = create({
      provider: {
        summary: () => Promise.reject(httpError(500)),
        requests: () => Promise.reject(httpError(500)),
      },
    })
    await vi.runAllTimersAsync()
    expect(demo.forbidden.value).toBe(false)
    expect(demo.summaryError.value).toBe('요약 지표를 불러오지 못했습니다. 다시 시도해 주세요.')
    expect(demo.requestsError.value).toBe('요청 목록을 불러오지 못했습니다. 다시 시도해 주세요.')
  })

  it('exposes a finite loading state and cancels pending mock timers on disposal', async () => {
    const demo = create({ scenario: 'loading' })
    await vi.advanceTimersByTimeAsync(1000)
    expect(demo.loadingRequests.value).toBe(true)
    await vi.advanceTimersByTimeAsync(800)
    expect(demo.loadingRequests.value).toBe(false)
    const pending = create()
    expect(vi.getTimerCount()).toBe(2)
    scopes.at(-1)!.stop()
    expect(vi.getTimerCount()).toBe(0)
    await vi.runAllTimersAsync()
    expect(pending.requests.value).toEqual([])
  })
})
