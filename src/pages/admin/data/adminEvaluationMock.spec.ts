import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AdminEvaluationScenario, EvaluationSummary } from '@/types/adminEvaluation'
import { createAdminEvaluationMock } from './adminEvaluationMock'
import { costOutcome } from './evaluationFormat'

const now = new Date('2026-12-22T03:00:00Z')
const body = { roomId: 1, content: '수료증 발급' }

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(now)
})
afterEach(() => vi.useRealTimers())

async function run<T>(promise: Promise<T>) {
  const [result] = await Promise.all([promise, vi.runAllTimersAsync()])
  return result
}

it('커서로 넘기면 45건이 끊김과 중복 없이 최신순으로 나온다', async () => {
  const { provider } = createAdminEvaluationMock({ now })
  const rows: EvaluationSummary[] = []
  let cursor: string | undefined
  do {
    const page = await run(provider.list({ size: 20, cursor }))
    rows.push(...page.content)
    cursor = page.nextCursor ?? undefined
  } while (cursor)

  expect(rows).toHaveLength(45)
  expect(new Set(rows.map((row) => row.evaluationId)).size).toBe(45)
  const times = rows.map((row) => row.createdAt)
  expect(times).toEqual([...times].sort().reverse())
  expect(new Set(rows.map((row) => row.status))).toEqual(new Set(['SUCCESS', 'PARTIAL', 'FAILED']))
  const detail = await run(provider.detail(rows[2]!.evaluationId))
  expect(detail.status).toBe(rows[2]!.status)
  await expect(run(provider.detail('없는 이력'))).rejects.toMatchObject({
    response: { status: 404, data: { errorCode: 'EVALUATION_NOT_FOUND' } },
  })
})

it('미리보기 이력의 성공 행에는 절감과 손해가 모두 있다', async () => {
  const { provider } = createAdminEvaluationMock({ now })
  const { content } = await run(provider.list({ size: 20 }))
  const kinds = new Set<string>()
  for (const row of content.filter(({ status }) => status === 'SUCCESS')) {
    kinds.add(costOutcome(await run(provider.detail(row.evaluationId))).kind)
  }
  expect([...kinds]).toEqual(expect.arrayContaining(['saved', 'loss']))
})

it('응답은 서버처럼 마이크로초 시각을 쓰고 실패한 경로에도 걸린 시간을 담는다', async () => {
  const { provider } = createAdminEvaluationMock({ scenario: 'failed', now, delayMs: 0 })
  const result = await run(provider.compare(body))
  expect(result.createdAt).toMatch(/\.\d{6}Z$/)
  for (const path of [result.baseline, result.optimized]) {
    expect(path).toMatchObject({ sources: [], answer: null, responseType: null })
    expect(path.latencyMs).toBeGreaterThan(0)
  }
})

it.each<[AdminEvaluationScenario, string, string, string]>([
  ['faq', 'SUCCESS', 'SUCCESS', 'SUCCESS'],
  ['llm', 'SUCCESS', 'SUCCESS', 'SUCCESS'],
  ['partial', 'PARTIAL', 'SUCCESS', 'FAILED'],
  ['failed', 'FAILED', 'FAILED', 'FAILED'],
  ['unmeasured', 'SUCCESS', 'SUCCESS', 'SUCCESS'],
  ['nocost', 'SUCCESS', 'SUCCESS', 'SUCCESS'],
  ['costup', 'SUCCESS', 'SUCCESS', 'SUCCESS'],
  ['unpriced', 'SUCCESS', 'SUCCESS', 'SUCCESS'],
  ['empty', 'SUCCESS', 'SUCCESS', 'SUCCESS'],
])('%s 시나리오의 비교 상태는 %s이다', async (scenario, status, baseline, optimized) => {
  const { provider } = createAdminEvaluationMock({ scenario, now, delayMs: 0 })
  const result = await run(provider.compare(body))
  expect([result.status, result.baseline.status, result.optimized.status]).toEqual([
    status,
    baseline,
    optimized,
  ])
  for (const answer of [result.baseline.answer, result.optimized.answer]) {
    if (answer !== null) expect(answer.startsWith('[목업] ')).toBe(true)
  }
})

function compareIn(scenario: AdminEvaluationScenario) {
  return run(createAdminEvaluationMock({ scenario, now, delayMs: 0 }).provider.compare(body))
}

// 부동소수점 오차를 없애려고 소수 여덟 자리 정수로 비교한다.
const units = (value: number) => Math.round(value * 1e8)

it.each<AdminEvaluationScenario>([
  'faq',
  'llm',
  'partial',
  'failed',
  'unmeasured',
  'costup',
  'unpriced',
])('%s 시나리오의 비용은 행 합계, 총합, 절감액, 절감률이 서로 맞는다', async (scenario) => {
  const result = await compareIn(scenario)
  for (const path of [result.baseline, result.optimized]) {
    if (path.status === 'FAILED') {
      expect(path.cost).toBeNull()
      continue
    }
    const { models, totalCostUsd, hasUnpricedModel } = path.cost!
    const priced = models.flatMap((row) => (row.costUsd == null ? [] : [units(row.costUsd)]))
    expect(totalCostUsd == null ? null : units(totalCostUsd)).toBe(
      priced.length ? priced.reduce((sum, value) => sum + value, 0) : null,
    )
    expect(hasUnpricedModel).toBe(priced.length < models.length)
  }

  const base = result.baseline.cost?.totalCostUsd
  const optimized = result.optimized.cost?.totalCostUsd
  const { costSavedUsd, costReductionPct } = result.comparison
  // 어느 한쪽이라도 hasUnpricedModel이면 비교 값이 없어야 한다.
  const unpriced = [result.baseline, result.optimized].some((path) => path.cost?.hasUnpricedModel)
  if (!unpriced && base && optimized != null) {
    expect(units(costSavedUsd!)).toBe(units(base) - units(optimized))
    expect(costReductionPct).toBeCloseTo((costSavedUsd! / base) * 100, 8)
  } else {
    expect(costSavedUsd).toBeNull()
    expect(costReductionPct).toBeNull()
  }
})

it('경로마다 실제로 거친 역할만 모델 행으로 넣는다', async () => {
  const roles = async (scenario: AdminEvaluationScenario) => {
    const result = await compareIn(scenario)
    return [result.baseline, result.optimized].map((path) => path.cost!.models.map((m) => m.role))
  }
  expect(await roles('faq')).toEqual([['ANSWER'], ['DECISION', 'EMBEDDING']])
  expect(await roles('llm')).toEqual([['ANSWER'], ['ANSWER', 'DECISION', 'EMBEDDING']])
})

it('costup은 절감액이 음수이고 unpriced는 판정 행의 값이 없어 비교하지 않는다', async () => {
  expect((await compareIn('costup')).comparison.costSavedUsd).toBeLessThan(0)

  const { optimized, comparison } = await compareIn('unpriced')
  expect(optimized.cost!.hasUnpricedModel).toBe(true)
  expect(optimized.cost!.models[0]).toMatchObject({
    role: 'DECISION',
    inputTokens: null,
    outputTokens: null,
    totalTokens: null,
    costUsd: null,
  })
  expect(comparison).toMatchObject({ costSavedUsd: null, costReductionPct: null })
})

it('nocost 시나리오의 응답에는 비용 키 자체가 없다', async () => {
  const { baseline, optimized, comparison } = await compareIn('nocost')
  expect('cost' in baseline).toBe(false)
  expect('cost' in optimized).toBe(false)
  expect('costSavedUsd' in comparison).toBe(false)
  expect('costReductionPct' in comparison).toBe(false)
})

it('비교에 성공하면 새 이력이 맨 앞에 추가되고 이력 없음은 빈 페이지로 시작한다', async () => {
  const { provider, listRooms } = createAdminEvaluationMock({ scenario: 'empty', now })
  expect(await run(provider.list({}))).toEqual({ content: [], hasNext: false, nextCursor: null })

  const first = await run(provider.compare(body))
  const second = await run(provider.compare({ ...body, content: '연차휴가' }))
  const page = await run(provider.list({}))
  expect(page.content.map((row) => row.evaluationId)).toEqual([
    second.evaluationId,
    first.evaluationId,
  ])
  expect(page.content[0]!.content).toBe('연차휴가')

  const rooms = await run(listRooms(1, 2))
  expect(rooms).toMatchObject({ page: 1, size: 2, totalElements: 3, totalPages: 2 })
  expect(rooms.content.map((room) => room.title.startsWith('[목업] '))).toEqual([true])
})

it('비교 도중 취소하면 거절하고 이력에 남기지 않는다', async () => {
  const { provider } = createAdminEvaluationMock({ scenario: 'empty', now })
  const controller = new AbortController()
  const promise = provider.compare(body, controller.signal)
  controller.abort()
  await expect(promise).rejects.toMatchObject({ code: 'ERR_CANCELED' })
  expect((await run(provider.list({}))).content).toEqual([])
})

it('403 시나리오는 이력과 비교를 모두 거절하고 상담방은 돌려준다', async () => {
  const { provider, listRooms } = createAdminEvaluationMock({ scenario: 'forbidden', now })
  const forbidden = {
    response: { status: 403, data: { success: false, errorCode: 'FORBIDDEN', errors: null } },
  }
  await expect(run(provider.compare(body))).rejects.toMatchObject(forbidden)
  await expect(run(provider.list({}))).rejects.toMatchObject(forbidden)
  await expect(run(provider.detail('id'))).rejects.toMatchObject(forbidden)
  expect((await run(listRooms(0, 20))).content).toHaveLength(3)
})
