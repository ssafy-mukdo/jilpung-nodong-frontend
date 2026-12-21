import { expect, it } from 'vitest'
import { apiClient } from './client'

it('백엔드의 API 경로와 요청 설정을 사용한다', () => {
  expect(apiClient.getUri({ url: '/members/me' })).toBe('/api/v1/members/me')
  expect(apiClient.defaults.withCredentials).toBe(true)
  expect(apiClient.defaults.headers['X-Requested-With']).toBe('XMLHttpRequest')
})
