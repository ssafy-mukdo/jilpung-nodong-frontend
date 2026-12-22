import type {
  AdminEvaluationProvider,
  EvaluationDetail,
  EvaluationModelCost,
  EvaluationPage,
  EvaluationResult,
} from '@/types/adminEvaluation'
import type { ApiResponse } from '@/types/api'
import { apiClient, API_REQUEST_TIMEOUT_MS } from './client'

const path = '/admin/evaluations'

// 서버가 두 경로를 모두 실행한 뒤 한 번에 응답하므로 일반 요청보다 길게 기다린다.
export const EVALUATION_COMPARE_TIMEOUT_MS = 150_000

// sources나 cost.models가 null로 와도 화면이 깨지지 않게 배열로 맞춘다.
function withArrays(result: EvaluationResult): EvaluationResult {
  const { cost, sources } = result
  return {
    ...result,
    sources: Array.isArray(sources) ? sources : [],
    // cost가 없거나 null인 응답은 그대로 둔다.
    ...(cost && { cost: { ...cost, models: modelRows(cost.models) } }),
  }
}

// 모델 행에 null처럼 객체가 아닌 원소가 섞여 와도 화면이 깨지지 않게 뺀다.
function modelRows(models: EvaluationModelCost[]): EvaluationModelCost[] {
  return Array.isArray(models) ? models.filter((row) => row && typeof row === 'object') : []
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
  return { ...data.data, baseline: withArrays(baseline), optimized: withArrays(optimized) }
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
