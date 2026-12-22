import type { JevResult, MetricsResponseType } from '@/types/adminMetrics'

export const EVALUATION_CONTENT_MAX_LENGTH = 2000

export type EvaluationStatus = 'SUCCESS' | 'PARTIAL' | 'FAILED'
export type AdminEvaluationScenario =
  'faq' | 'llm' | 'partial' | 'failed' | 'unmeasured' | 'empty' | 'forbidden'

export interface EvaluationSource {
  type: 'FAQ' | 'RULING'
  id: number
  title: string
  docNo: string | null
  answeredAt: string | null
}

export interface EvaluationFaq {
  topSimilarity: number | null
  selectedFaqId: number | null
  decisionStatus: JevResult | null
  decisionScore: number | null
  decisionCalls: number | null
  decisionTokens: number | null
  embeddingTokens: number | null
}

export interface EvaluationResult {
  status: 'SUCCESS' | 'FAILED'
  responseType: MetricsResponseType | null
  answer: string | null
  sources: EvaluationSource[]
  latencyMs: number | null
  llmCallCount: number | null
  inputTokens: number | null
  outputTokens: number | null
  faq: EvaluationFaq | null
  errorCode: string | null
}

export interface EvaluationBase {
  evaluationId: string
  createdAt: string
  content: string
  status: EvaluationStatus
}

export interface EvaluationComparison {
  llmCallsSaved: number | null
  llmTokenReductionPct: number | null
  latencyReductionPct: number | null
}

export interface EvaluationDetail extends EvaluationBase {
  baseline: EvaluationResult
  optimized: EvaluationResult
  comparison: EvaluationComparison
}

export interface EvaluationSummary extends EvaluationBase {
  optimizedResponseType: MetricsResponseType | null
}

export interface EvaluationPage {
  content: EvaluationSummary[]
  hasNext: boolean
  nextCursor: string | null
}

export interface EvaluationCompareRequest {
  roomId: number
  content: string
}

export interface AdminEvaluationProvider {
  compare(body: EvaluationCompareRequest, signal?: AbortSignal): Promise<EvaluationDetail>
  list(params: { size?: number; cursor?: string }, signal?: AbortSignal): Promise<EvaluationPage>
  detail(evaluationId: string, signal?: AbortSignal): Promise<EvaluationDetail>
}
