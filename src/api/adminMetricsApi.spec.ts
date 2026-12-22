import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios'
import { afterEach, expect, it, vi } from 'vitest'
import type { MetricsStatus } from '@/types/adminMetrics'
import { adminMetricsApi } from './adminMetricsApi'
import { apiClient } from './client'

const originalAdapter = apiClient.defaults.adapter
const period = { from: '2026-12-15T00:00:00+09:00', to: '2026-12-22T00:00:00+09:00' }
const summary = {
  totalRequests: 1,
  successRequests: 1,
  failedRequests: 0,
  cancelledRequests: 0,
  runningRequests: 0,
  faqResponses: 1,
  llmResponses: 0,
  llmCallCount: 0,
  inputTokens: null,
  outputTokens: 0,
  embeddingTokens: null,
  tokenMissingRequests: 0,
  averageLatencyMs: null,
}
const list = { content: [], hasNext: false, nextCursor: null }

function respond(data: unknown) {
  const adapter = vi.fn<AxiosAdapter>(async (config) => ({
    config,
    status: 200,
    statusText: '',
    headers: {},
    data,
  }))
  apiClient.defaults.adapter = adapter
  return adapter
}

const requestUrl = (config: InternalAxiosRequestConfig) =>
  new URL(apiClient.getUri(config), 'http://localhost')

afterEach(() => {
  apiClient.defaults.adapter = originalAdapter
})

it('요약은 공통 클라이언트로 기간을 params에 담아 조회하고 data를 꺼낸다', async () => {
  const adapter = respond({ success: true, data: summary })
  const { signal } = new AbortController()

  await expect(adminMetricsApi.summary(period, signal)).resolves.toEqual(summary)

  const config = adapter.mock.calls[0]![0]
  const url = requestUrl(config)
  expect(config.method).toBe('get')
  expect(url.pathname).toBe('/api/v1/admin/metrics/summary')
  expect(config.params).toEqual(period)
  expect(Object.fromEntries(url.searchParams)).toEqual(period)
  expect(url.search).toContain('%2B09:00')
  expect(config.signal).toBe(signal)
  expect(config.timeout).toBe(15000)
})

it('목록은 값이 없는 선택 파라미터를 보내지 않는다', async () => {
  const adapter = respond({ success: true, data: list })
  const { signal } = new AbortController()

  await expect(
    adminMetricsApi.requests(
      { ...period, status: '' as MetricsStatus, cursor: '', size: 20 },
      signal,
    ),
  ).resolves.toEqual(list)

  const config = adapter.mock.calls[0]![0]
  const url = requestUrl(config)
  expect(url.pathname).toBe('/api/v1/admin/metrics/requests')
  expect(Object.fromEntries(url.searchParams)).toEqual({ ...period, size: '20' })
  expect(config.signal).toBe(signal)
  expect(config.timeout).toBe(15000)
})

it('목록은 필터와 커서를 가공하지 않고 그대로 보낸다', async () => {
  const cursor = 'eyJ0Ijo+/x_-Q=='
  const adapter = respond({
    success: true,
    data: { content: [], hasNext: true, nextCursor: cursor },
  })

  const result = await adminMetricsApi.requests({
    ...period,
    status: 'FAILED',
    responseType: 'LLM',
    cursor,
    size: 20,
  })

  expect(result.nextCursor).toBe(cursor)
  expect(Object.fromEntries(requestUrl(adapter.mock.calls[0]![0]).searchParams)).toEqual({
    ...period,
    status: 'FAILED',
    responseType: 'LLM',
    cursor,
    size: '20',
  })
})

it('성공 응답이 아니거나 형식이 다른 응답은 실패로 처리한다', async () => {
  for (const data of [{ success: false, data: null }, '<!doctype html>']) {
    respond(data)
    await expect(adminMetricsApi.summary(period)).rejects.toThrow('요약 지표를 확인할 수 없습니다.')
    await expect(adminMetricsApi.requests(period)).rejects.toThrow(
      '요청 목록을 확인할 수 없습니다.',
    )
  }
})
