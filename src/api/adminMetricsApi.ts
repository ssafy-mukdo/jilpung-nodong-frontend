import type { AdminMetricsProvider, MetricsPage, MetricsSummary } from '@/types/adminMetrics'
import type { ApiResponse } from '@/types/api'
import { apiClient, API_REQUEST_TIMEOUT_MS } from './client'

const path = '/admin/metrics'

export const adminMetricsApi: AdminMetricsProvider = {
  async summary({ from, to }, signal) {
    const { data } = await apiClient.get<ApiResponse<MetricsSummary>>(`${path}/summary`, {
      params: { from, to },
      signal,
      timeout: API_REQUEST_TIMEOUT_MS,
    })
    if (!data?.success || typeof data.data?.totalRequests !== 'number') {
      throw new Error('요약 지표를 확인할 수 없습니다.')
    }
    return data.data
  },

  async requests({ from, to, status, responseType, cursor, size }, signal) {
    const { data } = await apiClient.get<ApiResponse<MetricsPage>>(`${path}/requests`, {
      // axios는 undefined만 빼고 빈 문자열은 보낸다. 서버는 빈 cursor를 400으로 거절한다.
      params: {
        from,
        to,
        status: status || undefined,
        responseType: responseType || undefined,
        cursor: cursor || undefined,
        size,
      },
      signal,
      timeout: API_REQUEST_TIMEOUT_MS,
    })
    if (!data?.success || !Array.isArray(data.data?.content)) {
      throw new Error('요청 목록을 확인할 수 없습니다.')
    }
    return data.data
  },
}
