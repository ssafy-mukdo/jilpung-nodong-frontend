import type {
  EvaluationCostRole,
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
  return `${formatUsdPer1000(Math.abs(value))} ${value > 0 ? '절감' : '증가'}`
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
