// 백엔드 admin metrics DTO와 ApiResponse의 직렬화 형태를 그대로 적은 고정 응답이다.
// src의 타입과 mock은 가져오지 않는다. 둘이 함께 틀리면 테스트가 그대로 통과하기 때문이다.
import type { Page } from '@playwright/test'
import { expect } from './fixtures'

export const summary = {
  totalRequests: 3,
  successRequests: 2,
  failedRequests: 1,
  cancelledRequests: 0,
  runningRequests: 0,
  faqResponses: 1,
  llmResponses: 2,
  llmCallCount: 2,
  inputTokens: 1234,
  outputTokens: 567,
  embeddingTokens: 89,
  tokenMissingRequests: 0,
  averageLatencyMs: 1500,
}

export const emptySummary = {
  totalRequests: 0,
  successRequests: 0,
  failedRequests: 0,
  cancelledRequests: 0,
  runningRequests: 0,
  faqResponses: 0,
  llmResponses: 0,
  llmCallCount: 0,
  inputTokens: null,
  outputTokens: null,
  embeddingTokens: null,
  tokenMissingRequests: 0,
  averageLatencyMs: null,
}

export const llmRow = {
  requestId: '7d1f0000-0000-4000-8000-000000000001',
  responseType: 'LLM',
  status: 'SUCCESS',
  faqSimilarity: 0.42,
  jevResult: 'REJECTED',
  llmCallCount: 1,
  inputTokens: 480,
  outputTokens: 120,
  embeddingTokens: 40,
  modelUsage: { calls: [{ model: 'gpt-4.1-mini', inputTokens: 480, outputTokens: 120 }] },
  latencyMs: 1800,
  createdAt: '2026-12-21T02:59:00Z',
  errorCode: null,
}

// 모델을 부르지 않은 FAQ 응답은 calls가 빈 배열이고 토큰이 null이다.
export const faqRow = {
  requestId: '7d1f0000-0000-4000-8000-000000000002',
  responseType: 'FAQ',
  status: 'SUCCESS',
  faqSimilarity: 0.92,
  jevResult: 'ACCEPTED',
  llmCallCount: 0,
  inputTokens: null,
  outputTokens: null,
  embeddingTokens: 12,
  modelUsage: { calls: [] },
  latencyMs: 210,
  createdAt: '2026-12-20T09:00:00Z',
  errorCode: null,
}

export const runningRow = {
  requestId: '7d1f0000-0000-4000-8000-000000000003',
  responseType: null,
  status: 'RUNNING',
  faqSimilarity: null,
  jevResult: null,
  llmCallCount: 0,
  inputTokens: null,
  outputTokens: null,
  embeddingTokens: null,
  modelUsage: null,
  latencyMs: null,
  createdAt: '2026-12-20T08:00:00Z',
  errorCode: null,
}

export const failedRow = {
  requestId: '7d1f0000-0000-4000-8000-000000000004',
  responseType: 'LLM',
  status: 'FAILED',
  faqSimilarity: null,
  jevResult: null,
  llmCallCount: 1,
  inputTokens: null,
  outputTokens: null,
  embeddingTokens: null,
  modelUsage: { calls: [{ model: null, inputTokens: null, outputTokens: null }] },
  latencyMs: 9000,
  createdAt: '2026-12-19T02:00:00Z',
  errorCode: 'AI_UNAVAILABLE',
}

export const twoCallRow = {
  requestId: '7d1f0000-0000-4000-8000-000000000005',
  responseType: 'LLM',
  status: 'SUCCESS',
  faqSimilarity: 0.31,
  jevResult: 'SKIPPED',
  llmCallCount: 2,
  inputTokens: 960,
  outputTokens: 200,
  embeddingTokens: 38,
  modelUsage: {
    calls: [
      { model: 'gpt-4.1-mini', inputTokens: 300, outputTokens: 40 },
      { model: 'gpt-4.1-mini', inputTokens: 660, outputTokens: 160 },
    ],
  },
  latencyMs: 2400,
  createdAt: '2026-12-18T02:00:00Z',
  errorCode: null,
}

// 검색과 판정에 닿기 전에 끝난 요청은 응답 유형과 그 값들이 null이다.
export const unroutedRow = {
  requestId: '7d1f0000-0000-4000-8000-000000000006',
  responseType: null,
  status: 'FAILED',
  faqSimilarity: null,
  jevResult: null,
  llmCallCount: 0,
  inputTokens: null,
  outputTokens: null,
  embeddingTokens: null,
  modelUsage: { calls: [] },
  latencyMs: 350,
  createdAt: '2026-12-17T02:00:00Z',
  errorCode: 'AI_UNAVAILABLE',
}

// 아래 셋은 FAQ 검색은 했지만 검색 관련 값 일부가 비어 있는 끝난 요청이다.
export const undeterminedRow = {
  ...llmRow,
  requestId: '7d1f0000-0000-4000-8000-000000000007',
  faqSimilarity: null,
  jevResult: 'UNDETERMINED',
}

export const unjudgedRow = {
  ...llmRow,
  requestId: '7d1f0000-0000-4000-8000-000000000008',
  faqSimilarity: null,
  jevResult: null,
}

export const unmeasuredEmbeddingRow = {
  ...faqRow,
  requestId: '7d1f0000-0000-4000-8000-000000000009',
  embeddingTokens: null,
}

// 모델은 불렀지만 사용량을 보고받지 못한 끝난 요청이다.
export const unreportedRow = {
  ...llmRow,
  requestId: '7d1f0000-0000-4000-8000-000000000010',
  inputTokens: null,
  outputTokens: null,
  modelUsage: null,
}

// 커서는 {"createdAt","requestId"} JSON을 패딩 없는 Base64URL로 인코딩한 값이다.
export const llmRowCursor =
  'eyJjcmVhdGVkQXQiOiIyMDI2LTEyLTIxVDAyOjU5OjAwWiIsInJlcXVlc3RJZCI6IjdkMWYwMDAwLTAwMDAtNDAwMC04MDAwLTAwMDAwMDAwMDAwMSJ9'
const faqRowCursor =
  'eyJjcmVhdGVkQXQiOiIyMDI2LTEyLTIwVDA5OjAwOjAwWiIsInJlcXVlc3RJZCI6IjdkMWYwMDAwLTAwMDAtNDAwMC04MDAwLTAwMDAwMDAwMDAwMiJ9'
const runningRowCursor =
  'eyJjcmVhdGVkQXQiOiIyMDI2LTEyLTIwVDA4OjAwOjAwWiIsInJlcXVlc3RJZCI6IjdkMWYwMDAwLTAwMDAtNDAwMC04MDAwLTAwMDAwMDAwMDAwMyJ9'

const lastPage = (content: object[]) => ({ content, hasNext: false, nextCursor: null })

// 키는 status|responseType|cursor 순서다.
const pages: Record<string, object> = {
  '||': { content: [llmRow, faqRow, runningRow], hasNext: true, nextCursor: runningRowCursor },
  [`||${runningRowCursor}`]: lastPage([failedRow, twoCallRow]),
  'SUCCESS||': { content: [llmRow, faqRow], hasNext: true, nextCursor: faqRowCursor },
  [`SUCCESS||${faqRowCursor}`]: lastPage([twoCallRow]),
  'SUCCESS|FAQ|': lastPage([faqRow]),
  '|FAQ|': lastPage([faqRow]),
  'FAILED||': lastPage([failedRow]),
}

// 모르는 조합이면 undefined를 돌려줘 예상 밖 요청으로 잡히게 한다.
export function requestsPage(query: Record<string, string>) {
  const { from, status = '', responseType = '', cursor = '' } = query
  if (from === '2026-12-21T00:00:00+09:00') return lastPage([llmRow])
  return pages[`${status}|${responseType}|${cursor}`]
}

export const errorResponses: Record<number, object> = {
  400: {
    success: false,
    errorCode: 'VALIDATION_ERROR',
    message: '입력값이 올바르지 않습니다',
    errors: null,
  },
  403: { success: false, errorCode: 'FORBIDDEN', message: '접근 권한이 없습니다', errors: null },
  500: {
    success: false,
    errorCode: 'INTERNAL_ERROR',
    message: '서버 오류가 발생했습니다',
    errors: null,
  },
}

const success = (data: unknown) => ({ success: true, message: 'success', data })

export async function mockSession(page: Page, role: 'ADMIN' | 'USER' = 'ADMIN') {
  const unexpectedRequests: string[] = []
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const query = Object.fromEntries(url.searchParams)
    const key = `${request.method()} ${url.pathname}`
    if (key === 'POST /api/v1/auth/refresh') {
      await route.fulfill({
        json: success({ accessToken: 'admin-test-access', tokenType: 'Bearer', expiresIn: 1800 }),
      })
    } else if (key === 'GET /api/v1/members/me') {
      expect(request.headers()['authorization']).toBe('Bearer admin-test-access')
      await route.fulfill({
        json: success({
          memberId: 1,
          email: 'admin@example.test',
          nickname: '운영 관리자',
          memberRole: role,
        }),
      })
    } else if (key === 'GET /api/v1/chat-rooms') {
      await route.fulfill({
        json: success({ content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 }),
      })
    } else if (role === 'ADMIN' && key === 'GET /api/v1/admin/metrics/summary') {
      expect(request.headers()['authorization']).toBe('Bearer admin-test-access')
      await route.fulfill({ json: success(summary) })
    } else if (
      role === 'ADMIN' &&
      key === 'GET /api/v1/admin/metrics/requests' &&
      requestsPage(query)
    ) {
      expect(request.headers()['authorization']).toBe('Bearer admin-test-access')
      await route.fulfill({ json: success(requestsPage(query)) })
    } else {
      unexpectedRequests.push(key)
      await route.abort()
    }
  })
  return unexpectedRequests
}

export const details = (page: Page) => page.getByRole('button', { name: /^요청 .+ 상세 보기$/ })

export const onePage = { content: [llmRow], hasNext: false, nextCursor: null }

type MetricsKind = 'summary' | 'requests'
type MetricsReply = { data: unknown } | { status: number } | 'network'

export const measured = (kind: MetricsKind): MetricsReply => ({
  data: kind === 'summary' ? summary : onePage,
})

// mockSession 뒤에 등록해 지표 응답을 바꾸고, 받은 요청 주소를 순서대로 남긴다.
export async function mockMetrics(
  page: Page,
  reply: (kind: MetricsKind, url: URL, count: number) => MetricsReply = measured,
) {
  const urls: Record<MetricsKind, URL[]> = { summary: [], requests: [] }
  await page.route('**/api/v1/admin/metrics/**', async (route) => {
    const url = new URL(route.request().url())
    const kind: MetricsKind = url.pathname.endsWith('/summary') ? 'summary' : 'requests'
    urls[kind].push(url)
    const result = reply(kind, url, urls[kind].length)
    if (result === 'network') await route.abort('failed')
    else if ('status' in result)
      await route.fulfill({ status: result.status, json: errorResponses[result.status] })
    else await route.fulfill({ json: success(result.data) })
  })
  return urls
}
