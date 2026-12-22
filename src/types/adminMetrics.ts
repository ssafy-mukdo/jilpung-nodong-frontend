export type MetricsStatus = 'SUCCESS' | 'FAILED' | 'CANCELLED' | 'RUNNING'
export type MetricsResponseType = 'FAQ' | 'LLM'
export type JevResult = 'ACCEPTED' | 'REJECTED' | 'UNDETERMINED' | 'SKIPPED'
export type AdminMetricsScenario = 'default' | 'error' | 'empty' | 'null' | 'loading'

export interface MetricsSummary {
  totalRequests: number
  successRequests: number
  failedRequests: number
  cancelledRequests: number
  runningRequests: number
  faqResponses: number
  llmResponses: number
  llmCallCount: number
  inputTokens: number | null
  outputTokens: number | null
  embeddingTokens: number | null
  tokenMissingRequests: number
  averageLatencyMs: number | null
}

export interface MetricsRequest {
  requestId: string
  createdAt: string
  status: MetricsStatus
  responseType: MetricsResponseType | null
  faqSimilarity: number | null
  jevResult: JevResult | null
  llmCallCount: number
  inputTokens: number | null
  outputTokens: number | null
  embeddingTokens: number | null
  modelUsage: {
    calls: { model: string | null; inputTokens: number | null; outputTokens: number | null }[]
  } | null
  latencyMs: number | null
  errorCode: string | null
}

export interface MetricsPeriod {
  from: string
  to: string
}
export interface MetricsListParams extends MetricsPeriod {
  status?: MetricsStatus
  responseType?: MetricsResponseType
  cursor?: string
  size?: number
}
export interface MetricsPage {
  content: MetricsRequest[]
  hasNext: boolean
  nextCursor: string | null
}
export interface AdminMetricsProvider {
  summary(params: MetricsPeriod, signal?: AbortSignal): Promise<MetricsSummary>
  requests(params: MetricsListParams, signal?: AbortSignal): Promise<MetricsPage>
}
