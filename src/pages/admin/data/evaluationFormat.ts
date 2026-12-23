import type {
  EvaluationCostRole,
  EvaluationDetail,
  EvaluationModelCost,
  EvaluationSource,
  EvaluationStatus,
} from '@/types/adminEvaluation'
import type { JevResult, MetricsResponseType } from '@/types/adminMetrics'

// 0은 실제 0이므로 값이 없을 때만 이 표시를 쓴다.
const EMPTY = '—'
const numberFormat = new Intl.NumberFormat('ko-KR')
// Intl은 십진 표기 기준으로 반올림(HALF_UP)하고 지수 표기를 쓰지 않는다.
const usdFormat = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})
const dateTimeFormat = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
})

export function formatCount(value: number | null | undefined) {
  return value == null ? EMPTY : numberFormat.format(value)
}

export function formatLatency(ms: number | null | undefined) {
  return ms == null ? EMPTY : `${numberFormat.format(ms)} ms`
}

export function formatGenerationTokens(
  input: number | null | undefined,
  output: number | null | undefined,
) {
  return input == null || output == null ? EMPTY : formatCount(input + output)
}

export function formatSimilarity(value: number | null | undefined) {
  return value == null ? EMPTY : value.toFixed(4)
}

export const formatScore = formatSimilarity

export function formatReductionPct(
  value: number | null | undefined,
  { down, up }: { down: string; up: string },
) {
  if (value == null || !Number.isFinite(value)) return EMPTY
  if (!value) return '0%'
  const word = value > 0 ? down : up
  // 반올림하면 0이 되어도 실제 0은 아니므로 0%와 구분한다.
  const amount = Math.round(Math.abs(value) * 10) / 10
  if (!amount) return word ? `0.1% 미만 ${word}` : '0.1% 미만'
  return `${numberFormat.format(amount)}% ${word}`
}

// 요청 1건의 금액은 너무 작아 읽기 어려우므로 1,000건으로 환산해 보여준다.
export function formatUsdPer1000(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return EMPTY
  if (!value) return '$0'
  // 곱셈의 부동소수 오차가 반올림을 바꾸지 않게 유효 숫자 열두 자리로 맞춘다.
  const amount = usdFormat.format(Number((Math.abs(value) * 1000).toPrecision(12)))
  if (amount === '0.00') return '$0.01 미만'
  return `${value < 0 ? '-' : ''}$${amount}`
}

export function formatCostSaved(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return EMPTY
  if (!value) return '$0'
  return `${formatUsdPer1000(Math.abs(value))} ${value > 0 ? '절감' : '손해'}`
}

const NO_CHANGE = '변동 없음'
export const changeLabel = (rate: number, words: { down: string; up: string }) =>
  rate === 0 ? NO_CHANGE : formatReductionPct(rate, words)

export type CostOutcomeKind = 'saved' | 'loss' | 'same' | 'unavailable'

// 패널 요약과 이력 표가 같은 비교를 다르게 말하지 않게 판정을 한곳에 둔다.
// 절감액과 절감률은 서버가 계산한 값만 쓰고 다시 계산하지 않는다.
export function costOutcome({ baseline, optimized, comparison }: EvaluationDetail): {
  kind: CostOutcomeKind
  label: string
} {
  const before = baseline.cost?.totalCostUsd
  const after = optimized.cost?.totalCostUsd
  const saved = comparison?.costSavedUsd
  const rate = comparison?.costReductionPct
  // 계산하지 못한 모델이 있으면 비교 값이 와도 절감률이 부풀려질 수 있어 비교하지 않는다.
  const unpriced = baseline.cost?.hasUnpricedModel || optimized.cost?.hasUnpricedModel
  // 유한하지 않은 비율은 표시할 수 없으므로 비교 불가로 둔다.
  if (
    unpriced ||
    before == null ||
    after == null ||
    saved == null ||
    rate == null ||
    !Number.isFinite(rate)
  ) {
    return { kind: 'unavailable', label: '비교 불가' }
  }
  const label = saved ? changeLabel(rate, { down: '절감', up: '손해' }) : NO_CHANGE
  if (label === NO_CHANGE) return { kind: 'same', label }
  return { kind: rate < 0 ? 'loss' : 'saved', label }
}

export function formatModelTokens({
  inputTokens,
  outputTokens,
  totalTokens,
}: Pick<EvaluationModelCost, 'inputTokens' | 'outputTokens' | 'totalTokens'>) {
  if (inputTokens != null && outputTokens != null) {
    return `입력 ${formatCount(inputTokens)}, 출력 ${formatCount(outputTokens)} 토큰`
  }
  if (totalTokens != null) return `${formatCount(totalTokens)} 토큰`
  if (inputTokens != null) return `입력 ${formatCount(inputTokens)} 토큰`
  return outputTokens == null ? '토큰 미측정' : `출력 ${formatCount(outputTokens)} 토큰`
}

export function formatKstDateTime(iso: string | null | undefined) {
  const date = new Date(iso ?? '')
  return Number.isNaN(date.getTime()) ? EMPTY : dateTimeFormat.format(date)
}

const statusLabels: Record<EvaluationStatus, string> = {
  SUCCESS: '성공',
  PARTIAL: '일부 실패',
  FAILED: '실패',
}
const decisionLabels: Record<JevResult, string> = {
  ACCEPTED: '채택',
  REJECTED: '탈락',
  UNDETERMINED: '보류',
  SKIPPED: '기준 미달로 생략',
}
const sourceTypeLabels: Record<EvaluationSource['type'], string> = {
  FAQ: 'FAQ',
  RULING: '질의회시',
}
const costRoleLabels: Record<EvaluationCostRole, string> = {
  ANSWER: '답변 생성',
  DECISION: 'FAQ 판정',
  EMBEDDING: 'FAQ 검색 임베딩',
}
const errorLabels: Record<string, string> = {
  AI_UNAVAILABLE: 'AI 응답을 받지 못했습니다',
  TOOL_UNAVAILABLE: '자료 검색 도구를 사용할 수 없습니다',
}

export function evaluationStatusLabel(status: EvaluationStatus | null | undefined) {
  return status == null ? EMPTY : (statusLabels[status] ?? status)
}

export function responseTypeLabel(type: MetricsResponseType | null | undefined) {
  return type ?? EMPTY
}

export function decisionLabel(status: JevResult | null | undefined) {
  return status == null ? EMPTY : (decisionLabels[status] ?? status)
}

export function sourceTypeLabel(type: EvaluationSource['type'] | null | undefined) {
  return type == null ? EMPTY : (sourceTypeLabels[type] ?? type)
}

export function costRoleLabel(role: EvaluationModelCost['role']) {
  return costRoleLabels[role as EvaluationCostRole] ?? role
}

export function errorCodeLabel(code: string | null | undefined) {
  return code == null ? EMPTY : (errorLabels[code] ?? '답변을 만들지 못했습니다')
}
