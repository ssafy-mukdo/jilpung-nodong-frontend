import type {
  AdminEvaluationProvider,
  EvaluationDetail,
  EvaluationPage,
  EvaluationResult,
} from '@/types/adminEvaluation'
import type { ApiResponse } from '@/types/api'
import { apiClient, API_REQUEST_TIMEOUT_MS } from './client'

const path = '/admin/evaluations'

// 서버가 두 경로를 모두 실행한 뒤 한 번에 응답하므로 일반 요청보다 길게 기다린다.
export const EVALUATION_COMPARE_TIMEOUT_MS = 150_000

// sources가 null로 와도 화면이 깨지지 않게 배열로 맞춘다.
function withSources(result: EvaluationResult): EvaluationResult {
  return { ...result, sources: Array.isArray(result.sources) ? result.sources : [] }
}

function unwrapDetail(data: ApiResponse<EvaluationDetail>): EvaluationDetail {
  if (
    !data?.success ||
    typeof data.data?.evaluationId !== 'string' ||
    typeof data.data.baseline !== 'object' ||
    !data.data.baseline ||
    typeof data.data.optimized !== 'object' ||
    !data.data.optimized
  ) {
    throw new Error('비교 결과를 확인할 수 없습니다.')
  }
  const { baseline, optimized } = data.data
  return { ...data.data, baseline: withSources(baseline), optimized: withSources(optimized) }
}

export const adminEvaluationApi: AdminEvaluationProvider = {
  async compare({ roomId, content }, signal) {
    const { data } = await apiClient.post<ApiResponse<EvaluationDetail>>(
      `${path}/compare`,
      { roomId, content },
      { signal, timeout: EVALUATION_COMPARE_TIMEOUT_MS },
    )
    return unwrapDetail(data)
  },

  async list({ size = 20, cursor }, signal) {
    const { data } = await apiClient.get<ApiResponse<EvaluationPage>>(path, {
      // axios는 undefined만 빼고 빈 문자열은 보낸다.
      params: { size, cursor: cursor || undefined },
      signal,
      timeout: API_REQUEST_TIMEOUT_MS,
    })
    if (!data?.success || !Array.isArray(data.data?.content)) {
      throw new Error('비교 이력을 확인할 수 없습니다.')
    }
    return data.data
  },

  async detail(evaluationId, signal) {
    const { data } = await apiClient.get<ApiResponse<EvaluationDetail>>(
      `${path}/${encodeURIComponent(evaluationId)}`,
      { signal, timeout: API_REQUEST_TIMEOUT_MS },
    )
    return unwrapDetail(data)
  },
}
