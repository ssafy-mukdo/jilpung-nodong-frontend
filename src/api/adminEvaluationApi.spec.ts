import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios'
import { afterEach, expect, it, vi } from 'vitest'
import type { EvaluationCompareRequest } from '@/types/adminEvaluation'
import { adminEvaluationApi, EVALUATION_COMPARE_TIMEOUT_MS } from './adminEvaluationApi'
import { apiClient } from './client'

const originalAdapter = apiClient.defaults.adapter
const detail = { evaluationId: 'f8d910c2', baseline: { sources: [] }, optimized: { sources: [] } }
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

it('비교 실행은 roomId와 content만 담아 한 번 보내고 150초까지 기다린다', async () => {
  const adapter = respond({ success: true, data: detail })
  const { signal } = new AbortController()
  const body = { roomId: 25, content: '수료증 발급', mode: 'BASELINE' } as EvaluationCompareRequest

  await expect(adminEvaluationApi.compare(body, signal)).resolves.toEqual(detail)

  expect(adapter).toHaveBeenCalledTimes(1)
  const config = adapter.mock.calls[0]![0]
  expect(config.method).toBe('post')
  expect(requestUrl(config).pathname).toBe('/api/v1/admin/evaluations/compare')
  expect(JSON.parse(config.data as string)).toEqual({ roomId: 25, content: '수료증 발급' })
  expect(config.signal).toBe(signal)
  expect(config.timeout).toBe(EVALUATION_COMPARE_TIMEOUT_MS)
  expect(EVALUATION_COMPARE_TIMEOUT_MS).toBe(150_000)
})

it('이력은 기본 20건을 요청하고 빈 cursor는 보내지 않는다', async () => {
  const adapter = respond({ success: true, data: list })
  const { signal } = new AbortController()

  await expect(adminEvaluationApi.list({ cursor: '' }, signal)).resolves.toEqual(list)

  const config = adapter.mock.calls[0]![0]
  const url = requestUrl(config)
  expect(config.method).toBe('get')
  expect(url.pathname).toBe('/api/v1/admin/evaluations')
  expect(Object.fromEntries(url.searchParams)).toEqual({ size: '20' })
  expect(config.signal).toBe(signal)
  expect(config.timeout).toBe(15000)
})

it('이력의 size와 cursor는 가공하지 않고 그대로 보낸다', async () => {
  const cursor = 'eyJ0Ijo+/x_-Q=='
  const adapter = respond({ success: true, data: list })

  await adminEvaluationApi.list({ size: 50, cursor })

  expect(Object.fromEntries(requestUrl(adapter.mock.calls[0]![0]).searchParams)).toEqual({
    size: '50',
    cursor,
  })
})

it('상세는 식별자를 인코딩해 조회한다', async () => {
  const adapter = respond({ success: true, data: detail })
  const { signal } = new AbortController()

  await expect(adminEvaluationApi.detail('a/b?c', signal)).resolves.toEqual(detail)

  const config = adapter.mock.calls[0]![0]
  expect(config.method).toBe('get')
  expect(requestUrl(config).pathname).toBe('/api/v1/admin/evaluations/a%2Fb%3Fc')
  expect(config.signal).toBe(signal)
  expect(config.timeout).toBe(15000)
})

it('sources가 null이면 빈 배열로 바꾼다', async () => {
  respond({
    success: true,
    data: { ...detail, baseline: { sources: null }, optimized: { sources: null } },
  })

  await expect(adminEvaluationApi.compare({ roomId: 1, content: '질문' })).resolves.toEqual(detail)
  await expect(adminEvaluationApi.detail('f8d910c2')).resolves.toEqual(detail)
})

it('성공 응답이 아니거나 형식이 다른 응답은 실패로 처리한다', async () => {
  for (const data of [
    { success: false, data: null },
    '<!doctype html>',
    { success: true, data: { ...detail, evaluationId: 1 } },
    { success: true, data: { ...detail, baseline: null } },
    { success: true, data: { ...detail, optimized: undefined } },
  ]) {
    respond(data)
    await expect(adminEvaluationApi.compare({ roomId: 1, content: '질문' })).rejects.toThrow(
      '비교 결과를 확인할 수 없습니다.',
    )
    await expect(adminEvaluationApi.detail('f8d910c2')).rejects.toThrow(
      '비교 결과를 확인할 수 없습니다.',
    )
    await expect(adminEvaluationApi.list({})).rejects.toThrow('비교 이력을 확인할 수 없습니다.')
  }
})
