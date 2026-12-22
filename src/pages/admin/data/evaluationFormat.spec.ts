import { expect, it } from 'vitest'
import {
  costRoleLabel,
  decisionLabel,
  errorCodeLabel,
  evaluationStatusLabel,
  formatCallsSaved,
  formatCostSaved,
  formatCount,
  formatGenerationTokens,
  formatKstDateTime,
  formatLatency,
  formatModelTokens,
  formatReductionPct,
  formatScore,
  formatSimilarity,
  formatUsd,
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
  expect(formatCallsSaved(0)).toBe('0회')
  for (const value of [null, undefined]) {
    expect(formatCount(value)).toBe('—')
    expect(formatLatency(value)).toBe('—')
    expect(formatSimilarity(value)).toBe('—')
    expect(formatScore(value)).toBe('—')
    expect(formatReductionPct(value, tokens)).toBe('—')
    expect(formatCallsSaved(value)).toBe('—')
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

it('절감률은 부호에 따라 낱말을 바꾸고 소수 둘째 자리까지 표시한다', () => {
  expect(formatReductionPct(85, latency)).toBe('85% 단축')
  expect(formatReductionPct(100, tokens)).toBe('100% 감소')
  expect(formatReductionPct(-12, latency)).toBe('12% 증가')
  expect(formatReductionPct(71.0948608572009, latency)).toBe('71.09% 단축')
  expect(formatReductionPct(-13.788355625491738, latency)).toBe('13.79% 증가')
  expect(formatReductionPct(7.142857142857142, tokens)).toBe('7.14% 감소')
  expect(formatReductionPct(-0.5, tokens)).toBe('0.5% 증가')
  expect(formatReductionPct(-0.004, tokens)).toBe('0%')
})

it('호출 횟수 차이는 감소와 증가로 표시한다', () => {
  expect(formatCallsSaved(2)).toBe('2회 감소')
  expect(formatCallsSaved(-1)).toBe('1회 증가')
})

it.each<[number | null | undefined, string]>([
  [0, '$0'],
  [-0, '$0'],
  [0.000001, '$0.000001'],
  [0.0000004, '$0.000001 미만'],
  [0.0000005, '$0.000001'],
  [1e-7, '$0.000001 미만'],
  [0.000412, '$0.000412'],
  [0.1, '$0.100000'],
  [0.999999, '$0.999999'],
  [0.9999995, '$1.00'],
  [1, '$1.00'],
  [1.00499999, '$1.00'],
  [1.005, '$1.01'],
  [1234.5, '$1,234.50'],
  [-0.000019, '-$0.000019'],
  [-1234.5, '-$1,234.50'],
  [-0.0000004, '$0.000001 미만'],
  [null, '—'],
  [undefined, '—'],
  [Number.NaN, '—'],
  [Number.POSITIVE_INFINITY, '—'],
  [Number.NEGATIVE_INFINITY, '—'],
])('금액 %s은 %s로 표시하고 지수 표기를 쓰지 않는다', (value, expected) => {
  expect(formatUsd(value)).toBe(expected)
  expect(formatUsd(value)).not.toMatch(/e/i)
})

it('절감액은 부호를 떼고 절감과 증가를 낱말로 구분한다', () => {
  expect(formatCostSaved(0.0001)).toBe('$0.000100 절감')
  expect(formatCostSaved(-0.000019)).toBe('$0.000019 증가')
  expect(formatCostSaved(1234.5)).toBe('$1,234.50 절감')
  expect(formatCostSaved(0.0000004)).toBe('$0.000001 미만 절감')
  expect(formatCostSaved(-1e-7)).toBe('$0.000001 미만 증가')
  expect(formatCostSaved(0)).toBe('$0')
  expect(formatCostSaved(-0)).toBe('$0')
  for (const value of [null, undefined, Number.NaN, Infinity, -Infinity]) {
    expect(formatCostSaved(value)).toBe('—')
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
