import type { ApiResponse } from '@/types/api'
import type { LoginRequest, TokenResponse } from '@/types/auth'
import { apiClient, API_REQUEST_TIMEOUT_MS } from './client'

async function requestToken(path: '/auth/login' | '/auth/refresh', credentials?: LoginRequest) {
  const { data } = await apiClient.post<ApiResponse<TokenResponse>>(path, credentials, {
    timeout: API_REQUEST_TIMEOUT_MS,
  })
  if (!data?.success || !data.data?.accessToken || data.data.tokenType !== 'Bearer') {
    throw new Error('인증 토큰을 확인할 수 없습니다.')
  }
  return data.data
}

export function login(credentials: LoginRequest): Promise<TokenResponse> {
  return requestToken('/auth/login', credentials)
}

export function refresh(): Promise<TokenResponse> {
  return requestToken('/auth/refresh')
}

export async function logout(): Promise<void> {
  await apiClient.post('/auth/logout', undefined, { timeout: API_REQUEST_TIMEOUT_MS })
}
