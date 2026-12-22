import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AdminEvaluationScenario, EvaluationSummary } from '@/types/adminEvaluation'
import { createAdminEvaluationMock } from './adminEvaluationMock'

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
