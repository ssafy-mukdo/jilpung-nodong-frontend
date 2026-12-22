import type {
  AdminMetricsProvider,
  AdminMetricsScenario,
  JevResult,
  MetricsPeriod,
  MetricsRequest,
  MetricsSummary,
} from '@/types/adminMetrics'

const DAY = 86_400_000
export function kstDate(date: Date) {
  return new Date(date.getTime() + 9 * 3_600_000).toISOString().slice(0, 10)
}

/** Both calendar dates are inclusive in the UI; the API upper bound is exclusive. */
export function metricsPeriod(from: string, to: string): MetricsPeriod | null {
  const valid = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
    const date = new Date(`${value}T00:00:00+09:00`)
    return Number.isFinite(date.getTime()) && kstDate(date) === value
  }
  if (!valid(from) || !valid(to) || from > to) return null
  const nextDay = kstDate(new Date(new Date(`${to}T00:00:00+09:00`).getTime() + DAY))
  return { from: `${from}T00:00:00+09:00`, to: `${nextDay}T00:00:00+09:00` }
}

export function createMetricsFixtures(now = new Date(), unmeasured = false): MetricsRequest[] {
  return Array.from({ length: 63 }, (_, index) => {
    const running = index % 17 === 0
    const status = running
      ? 'RUNNING'
      : index % 11 === 0
        ? 'CANCELLED'
        : index % 7 === 0
          ? 'FAILED'
          : 'SUCCESS'
    const responseType = running ? null : index % 3 === 0 ? 'FAQ' : 'LLM'
    const llmCallCount = running || responseType === 'FAQ' ? 0 : index % 4 === 0 ? 2 : 1
    const missing = running || unmeasured || index % 13 === 0
    const inputTokens = missing ? null : llmCallCount * (480 + index * 9)
    const outputTokens = missing ? null : llmCallCount * (120 + index * 3)
    const result: JevResult[] = ['ACCEPTED', 'REJECTED', 'UNDETERMINED', 'SKIPPED']
    return {
      requestId: `c1090000-0000-4000-8000-${String(999999 - index).padStart(12, '0')}`,
      createdAt: new Date(now.getTime() - 60_000 - index * (DAY / 10)).toISOString(),
      status,
      responseType,
      faqSimilarity: missing ? null : responseType === 'FAQ' ? 0.92 : 0.42,
      jevResult: missing ? null : responseType === 'FAQ' ? 'ACCEPTED' : result[index % 4]!,
      llmCallCount,
      inputTokens,
      outputTokens,
      embeddingTokens: missing ? null : 40 + index,
      modelUsage: missing
        ? null
        : {
            calls: Array.from({ length: llmCallCount }, () => ({
              model: 'demo-chat-model',
              inputTokens: 480 + index * 9,
              outputTokens: 120 + index * 3,
            })),
          },
      latencyMs: missing ? null : responseType === 'FAQ' ? 160 + index * 3 : 1800 + index * 24,
      errorCode: status === 'FAILED' ? 'LLM_RESPONSE_ERROR' : null,
    }
  })
}

export function summarizeMetrics(rows: MetricsRequest[]): MetricsSummary {
  const sum = (field: 'inputTokens' | 'outputTokens' | 'embeddingTokens') => {
    const measured = rows.map((row) => row[field]).filter((value) => value !== null)
    return measured.length ? measured.reduce((total, value) => total + value, 0) : null
  }
  const latencies = rows
    .filter((row) => row.status === 'SUCCESS' && row.latencyMs !== null)
    .map((row) => row.latencyMs!)
  return {
    totalRequests: rows.length,
    successRequests: rows.filter((row) => row.status === 'SUCCESS').length,
    failedRequests: rows.filter((row) => row.status === 'FAILED').length,
    cancelledRequests: rows.filter((row) => row.status === 'CANCELLED').length,
    runningRequests: rows.filter((row) => row.status === 'RUNNING').length,
    faqResponses: rows.filter((row) => row.responseType === 'FAQ').length,
    llmResponses: rows.filter((row) => row.responseType === 'LLM').length,
    llmCallCount: rows.reduce((total, row) => total + row.llmCallCount, 0),
    inputTokens: sum('inputTokens'),
    outputTokens: sum('outputTokens'),
    embeddingTokens: sum('embeddingTokens'),
    tokenMissingRequests: rows.filter(
      (row) =>
        row.status !== 'RUNNING' &&
        row.llmCallCount > 0 &&
        (row.inputTokens === null || row.outputTokens === null),
    ).length,
    averageLatencyMs: latencies.length
      ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
      : null,
  }
}

export function createAdminMetricsMock(
  options: { scenario?: AdminMetricsScenario; now?: Date; delayMs?: number } = {},
): AdminMetricsProvider {
  const scenario = options.scenario ?? 'default'
  const rows = scenario === 'empty' ? [] : createMetricsFixtures(options.now, scenario === 'null')
  const failures = { summary: scenario === 'error', requests: scenario === 'error' }
  function wait(kind: keyof typeof failures, signal?: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
      const abort = () => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
        reject(new DOMException('Aborted', 'AbortError'))
      }
      const timer = setTimeout(
        () => {
          signal?.removeEventListener('abort', abort)
          if (failures[kind]) {
            failures[kind] = false
            reject(new Error('예시 지표를 불러오지 못했습니다. 다시 시도해 주세요.'))
          } else resolve()
        },
        options.delayMs ?? (scenario === 'loading' ? 1800 : 350),
      )
      if (signal?.aborted) abort()
      else signal?.addEventListener('abort', abort, { once: true })
    })
  }
  const inPeriod = (params: MetricsPeriod) =>
    rows.filter(
      (row) =>
        Date.parse(row.createdAt) >= Date.parse(params.from) &&
        Date.parse(row.createdAt) < Date.parse(params.to),
    )
  return {
    async summary(params, signal) {
      await wait('summary', signal)
      return summarizeMetrics(inPeriod(params))
    },
    async requests(params, signal) {
      await wait('requests', signal)
      const size = params.size ?? 20
      if (!Number.isInteger(size) || size < 1 || size > 100)
        throw new Error('조회 개수는 1~100이어야 합니다.')
      const filtered = inPeriod(params).filter(
        (row) =>
          (!params.status || row.status === params.status) &&
          (!params.responseType || row.responseType === params.responseType),
      )
      const cursorIndex = params.cursor
        ? filtered.findIndex((row) => row.requestId === params.cursor)
        : -1
      if (params.cursor && cursorIndex === -1) throw new Error('목록을 새로 조회해 주세요.')
      const content = filtered.slice(cursorIndex + 1, cursorIndex + 1 + size)
      const hasNext = cursorIndex + 1 + size < filtered.length
      return {
        content: structuredClone(content),
        hasNext,
        nextCursor: hasNext ? content.at(-1)!.requestId : null,
      }
    },
  }
}
