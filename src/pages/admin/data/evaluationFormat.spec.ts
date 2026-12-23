import { expect, it } from 'vitest'
import type { EvaluationDetail } from '@/types/adminEvaluation'
import {
  costOutcome,
  costRoleLabel,
  decisionLabel,
  errorCodeLabel,
  evaluationStatusLabel,
  formatCostSaved,
  formatCount,
  formatGenerationTokens,
  formatKstDateTime,
  formatLatency,
  formatModelTokens,
  formatReductionPct,
  formatScore,
  formatSimilarity,
  formatUsdPer1000,
  responseTypeLabel,
  sourceTypeLabel,
} from './evaluationFormat'

const latency = { down: '단축', up: '증가' }
const tokens = { down: '감소', up: '증가' }

it('0은 값으로 표시하고 null과 undefined만 빈 표시를 쓴다', () => {
  expect(formatCount(0)).toBe('0')
  expect(formatLatency(0)).toBe('0 ms')
  expect(formatGenerationTokens(0, 0)).toBe('0')
  expect(formatSimilarity(0)).toBe('0.0000')
  expect(formatScore(0)).toBe('0.0000')
  expect(formatReductionPct(0, tokens)).toBe('0%')
  for (const value of [null, undefined]) {
    expect(formatCount(value)).toBe('—')
    expect(formatLatency(value)).toBe('—')
    expect(formatSimilarity(value)).toBe('—')
    expect(formatScore(value)).toBe('—')
    expect(formatReductionPct(value, tokens)).toBe('—')
    expect(formatKstDateTime(value)).toBe('—')
    expect(evaluationStatusLabel(value)).toBe('—')
    expect(responseTypeLabel(value)).toBe('—')
    expect(decisionLabel(value)).toBe('—')
    expect(sourceTypeLabel(value)).toBe('—')
    expect(errorCodeLabel(value)).toBe('—')
  }
})

it('숫자에 천 단위 구분을 넣고 생성 토큰은 둘 다 있을 때만 더한다', () => {
  expect(formatCount(12345)).toBe('12,345')
  expect(formatLatency(1200)).toBe('1,200 ms')
  expect(formatGenerationTokens(1800, 200)).toBe('2,000')
  expect(formatGenerationTokens(1800, null)).toBe('—')
  expect(formatGenerationTokens(null, 200)).toBe('—')
  expect(formatSimilarity(0.8645)).toBe('0.8645')
  expect(formatScore(0.95)).toBe('0.9500')
})

it('절감률은 부호에 따라 낱말을 바꾸고 소수 첫째 자리까지 표시한다', () => {
  expect(formatReductionPct(85, latency)).toBe('85% 단축')
  expect(formatReductionPct(100, tokens)).toBe('100% 감소')
  expect(formatReductionPct(-12, latency)).toBe('12% 증가')
  expect(formatReductionPct(94.62915601023018, tokens)).toBe('94.6% 감소')
  expect(formatReductionPct(71.0948608572009, latency)).toBe('71.1% 단축')
  expect(formatReductionPct(-13.788355625491738, latency)).toBe('13.8% 증가')
  expect(formatReductionPct(7.142857142857142, tokens)).toBe('7.1% 감소')
  expect(formatReductionPct(-0.5, tokens)).toBe('0.5% 증가')
  expect(formatReductionPct(0.05, tokens)).toBe('0.1% 감소')
})

it('정확히 0일 때만 0%로 적고 반올림해 0이 되는 값은 0.1% 미만으로 적는다', () => {
  expect(formatReductionPct(0, latency)).toBe('0%')
  expect(formatReductionPct(-0, latency)).toBe('0%')
  expect(formatReductionPct(0.03, latency)).toBe('0.1% 미만 단축')
  expect(formatReductionPct(-0.03, latency)).toBe('0.1% 미만 증가')
  expect(formatReductionPct(0.04, tokens)).toBe('0.1% 미만 감소')
  const noWords = { down: '', up: '' }
  expect(formatReductionPct(0.03, noWords)).toBe('0.1% 미만')
  expect(formatReductionPct(-0.03, noWords)).toBe('0.1% 미만')
})

it('유한하지 않은 비율은 빈 표시를 쓴다', () => {
  for (const value of [Number.NaN, Infinity, -Infinity]) {
    expect(formatReductionPct(value, latency)).toBe('—')
  }
})

it.each<[number | null | undefined, string]>([
  [0, '$0'],
  [-0, '$0'],
  [0.000391, '$0.39'],
  [0.000021, '$0.02'],
  [0.000019, '$0.02'],
  [0.000002, '$0.01 미만'],
  [4e-7, '$0.01 미만'],
  [0.0000049, '$0.01 미만'],
  [0.000005, '$0.01'],
  // 1,000을 곱한 값이 0.035보다 조금 작게 나와도 올림한다.
  [0.000035, '$0.04'],
  [0.000385, '$0.39'],
  [0.001005, '$1.01'],
  [0.002088, '$2.09'],
  [1.2345, '$1,234.50'],
  [-0.000021, '-$0.02'],
  [-1.2345, '-$1,234.50'],
  [-4e-7, '$0.01 미만'],
  [null, '—'],
  [undefined, '—'],
  [Number.NaN, '—'],
  [Number.POSITIVE_INFINITY, '—'],
  [Number.NEGATIVE_INFINITY, '—'],
])('금액 %s은 1,000건으로 환산해 %s로 표시하고 지수 표기를 쓰지 않는다', (value, expected) => {
  expect(formatUsdPer1000(value)).toBe(expected)
  expect(formatUsdPer1000(value)).not.toMatch(/e/i)
})

it('절감액은 1,000건으로 환산해 부호를 떼고 절감과 손해를 낱말로 구분한다', () => {
  expect(formatCostSaved(0.00037)).toBe('$0.37 절감')
  expect(formatCostSaved(-0.000021)).toBe('$0.02 손해')
  expect(formatCostSaved(1.2345)).toBe('$1,234.50 절감')
  expect(formatCostSaved(4e-7)).toBe('$0.01 미만 절감')
  expect(formatCostSaved(-4e-7)).toBe('$0.01 미만 손해')
  expect(formatCostSaved(0)).toBe('$0')
  expect(formatCostSaved(-0)).toBe('$0')
  for (const value of [null, undefined, Number.NaN, Infinity, -Infinity]) {
    expect(formatCostSaved(value)).toBe('—')
  }
})

const compared = (
  costSavedUsd: number | null | undefined,
  costReductionPct: number | null | undefined,
  { before = 0.002 as number | null, after = 0.001 as number | null, unpriced = false } = {},
) =>
  ({
    baseline: { cost: { totalCostUsd: before, hasUnpricedModel: false } },
    optimized: { cost: { totalCostUsd: after, hasUnpricedModel: unpriced } },
    comparison: { costSavedUsd, costReductionPct },
  }) as EvaluationDetail

it.each<[number, number, string, string]>([
  [0.00037, 94.62915601023018, 'saved', '94.6% 절감'],
  [-0.000021, -5.370843989769821, 'loss', '5.4% 손해'],
  [1e-9, 0.03, 'saved', '0.1% 미만 절감'],
  [-1e-9, -0.03, 'loss', '0.1% 미만 손해'],
  [0, 0, 'same', '변동 없음'],
  [0, 12, 'same', '변동 없음'],
  [0.001, 0, 'same', '변동 없음'],
])('절감액 %s, 비율 %s의 비용 결과는 %s(%s)다', (saved, rate, kind, label) => {
  expect(costOutcome(compared(saved, rate))).toEqual({ kind, label })
})

it('비용을 비교할 값이 모자라거나 계산하지 못한 모델이 있으면 비교 불가다', () => {
  const unavailable = { kind: 'unavailable', label: '비교 불가' }
  for (const detail of [
    compared(null, 50),
    compared(undefined, 50),
    compared(0.001, null),
    compared(0.001, undefined),
    compared(0.001, Number.NaN),
    compared(0.001, Infinity),
    compared(0.001, 50, { before: null }),
    compared(0.001, 50, { after: null }),
    compared(0.001, 50, { unpriced: true }),
    { ...compared(0.001, 50), baseline: {} } as EvaluationDetail,
    { ...compared(0.001, 50), comparison: undefined } as unknown as EvaluationDetail,
  ]) {
    expect(costOutcome(detail)).toEqual(unavailable)
  }
})

it('비용 역할은 한국어로 바꾸고 모르는 값은 원문 그대로 둔다', () => {
  expect(['ANSWER', 'DECISION', 'EMBEDDING', 'RERANK'].map(costRoleLabel)).toEqual([
    '답변 생성',
    'FAQ 판정',
    'FAQ 검색 임베딩',
    'RERANK',
  ])
})

it('모델 토큰은 입력과 출력, 총합, 한쪽 값, 미측정 순으로 표시한다', () => {
  const tokens = (
    inputTokens: number | null,
    outputTokens: number | null,
    totalTokens: number | null,
  ) => formatModelTokens({ inputTokens, outputTokens, totalTokens })
  expect(tokens(1830, 412, 2242)).toBe('입력 1,830, 출력 412 토큰')
  expect(tokens(0, 0, 0)).toBe('입력 0, 출력 0 토큰')
  expect(tokens(null, null, 310)).toBe('310 토큰')
  expect(tokens(96, null, 96)).toBe('96 토큰')
  expect(tokens(null, null, 0)).toBe('0 토큰')
  expect(tokens(1800, null, null)).toBe('입력 1,800 토큰')
  expect(tokens(null, 200, null)).toBe('출력 200 토큰')
  expect(tokens(null, 0, null)).toBe('출력 0 토큰')
  expect(tokens(null, null, null)).toBe('토큰 미측정')
})

it('시각은 한국 시간으로 표시하고 해석할 수 없으면 빈 표시를 쓴다', () => {
  expect(formatKstDateTime('2026-12-22T03:00:00Z')).toBe('12. 22. 12:00:00')
  expect(formatKstDateTime('2026-12-22T15:00:00Z')).toBe('12. 23. 00:00:00')
  // 서버의 createdAt은 마이크로초까지 내려온다.
  expect(formatKstDateTime('2026-12-22T07:19:25.926587Z')).toBe('12. 22. 16:19:25')
  expect(formatKstDateTime('날짜 아님')).toBe('—')
})

it('상태, 경로, 판정, 출처, 오류 코드를 한국어로 바꾼다', () => {
  expect((['SUCCESS', 'PARTIAL', 'FAILED'] as const).map(evaluationStatusLabel)).toEqual([
    '성공',
    '일부 실패',
    '실패',
  ])
  expect((['FAQ', 'LLM'] as const).map(responseTypeLabel)).toEqual(['FAQ', 'LLM'])
  expect((['ACCEPTED', 'REJECTED', 'UNDETERMINED', 'SKIPPED'] as const).map(decisionLabel)).toEqual(
    ['채택', '탈락', '보류', '기준 미달로 생략'],
  )
  expect((['FAQ', 'RULING'] as const).map(sourceTypeLabel)).toEqual(['FAQ', '질의회시'])
  expect(errorCodeLabel('AI_UNAVAILABLE')).toBe('AI 응답을 받지 못했습니다')
  expect(errorCodeLabel('TOOL_UNAVAILABLE')).toBe('자료 검색 도구를 사용할 수 없습니다')
  expect(errorCodeLabel('SOMETHING_ELSE')).toBe('답변을 만들지 못했습니다')
})
