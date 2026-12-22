import { AxiosError, CanceledError, type AxiosResponse } from 'axios'
import type {
  AdminEvaluationProvider,
  AdminEvaluationScenario,
  EvaluationCost,
  EvaluationDetail,
  EvaluationModelCost,
  EvaluationResult,
  EvaluationSource,
} from '@/types/adminEvaluation'
import type { ChatRoom, ChatRoomPage } from '@/types/chatRoom'

// 개발 서버 미리보기 전용. [목업] 표시로 운영 빌드에 섞이지 않았는지 확인한다.
type Kind = 'faq' | 'llm' | 'partial' | 'failed' | 'unmeasured' | 'nocost' | 'costup' | 'unpriced'
type Outcome = Pick<EvaluationDetail, 'status' | 'baseline' | 'optimized' | 'comparison'>

const SHORT_DELAY_MS = 150
const HISTORY_COUNT = 45
const historyKinds: Kind[] = ['faq', 'llm', 'partial', 'faq', 'unmeasured', 'failed']
const questions = [
  '취업특강을 다 들었는데 수료증은 어디서 발급받으면 될까요?',
  '1년 미만 근로자도 연차휴가를 받을 수 있나요?',
  '퇴사한 뒤 마지막 달 임금은 언제까지 받아야 하나요?',
  '주 15시간 미만으로 일하면 주휴수당이 없나요?',
]

const faqSource = (): EvaluationSource => ({
  type: 'FAQ',
  id: 19,
  title: '취업특강 수료증 발급은 어떻게 받나요',
  docNo: null,
  answeredAt: null,
})
const rulingSource = (): EvaluationSource => ({
  type: 'RULING',
  id: 102,
  title: '연차유급휴가 산정 기준 질의',
  docNo: '근로기준정책과-1234',
  answeredAt: '2024-05-14',
})

// 모델 행의 금액은 비용 계약의 예시 값이다.
const answerCost = (): EvaluationModelCost => ({
  role: 'ANSWER',
  model: 'gpt-4.1-mini',
  inputTokens: 1800,
  outputTokens: 200,
  totalTokens: 2000,
  costUsd: 0.000391,
})
const decisionCost = (totalTokens: number): EvaluationModelCost => ({
  role: 'DECISION',
  model: 'gemini-decision-1',
  inputTokens: null,
  outputTokens: null,
  totalTokens,
  costUsd: 0.000019,
})
const embeddingCost = (): EvaluationModelCost => ({
  role: 'EMBEDDING',
  model: 'text-embedding-3-small',
  inputTokens: 24,
  outputTokens: 0,
  totalTokens: 24,
  costUsd: 0.000002,
})

// 서버처럼 금액을 소수 여덟 자리로 맞춘다.
const round8 = (value: number) => Math.round(value * 1e8) / 1e8

function costOf(...models: EvaluationModelCost[]): EvaluationCost {
  const priced = models.flatMap((row) => (row.costUsd == null ? [] : [row.costUsd]))
  return {
    currency: 'USD',
    totalCostUsd: priced.length ? round8(priced.reduce((sum, value) => sum + value, 0)) : null,
    hasUnpricedModel: priced.length < models.length,
    models,
  }
}

// 서버처럼 어느 한쪽이라도 비용을 다 계산하지 못했으면 비교하지 않는다.
function withSavings(outcome: Outcome): Outcome {
  const base = outcome.baseline.cost?.totalCostUsd
  const optimized = outcome.optimized.cost?.totalCostUsd
  const unpriced =
    outcome.baseline.cost?.hasUnpricedModel || outcome.optimized.cost?.hasUnpricedModel
  const saved = !unpriced && base && optimized != null ? round8(base - optimized) : null
  return {
    ...outcome,
    comparison: {
      ...outcome.comparison,
      costSavedUsd: saved,
      costReductionPct: saved == null ? null : (saved / base!) * 100,
    },
  }
}

const llmResult = (answer: string, latencyMs: number): EvaluationResult => ({
  status: 'SUCCESS',
  responseType: 'LLM',
  answer: `[목업] ${answer}`,
  sources: [faqSource(), rulingSource()],
  latencyMs,
  llmCallCount: 2,
  inputTokens: 1800,
  outputTokens: 200,
  faq: null,
  errorCode: null,
  cost: costOf(answerCost()),
})
const faqResult = (): EvaluationResult => ({
  status: 'SUCCESS',
  responseType: 'FAQ',
  answer: '[목업] 취업특강 수료증은 관할 고용센터 담당자 수료처리 후 발급이 가능합니다.',
  sources: [faqSource()],
  latencyMs: 1200,
  llmCallCount: 0,
  inputTokens: 0,
  outputTokens: 0,
  faq: {
    topSimilarity: 0.8645,
    selectedFaqId: 19,
    decisionStatus: 'ACCEPTED',
    decisionScore: 0.95,
    decisionCalls: 1,
    decisionTokens: 620,
    embeddingTokens: 24,
  },
  errorCode: null,
  // FAQ를 채택하면 답변 LLM을 부르지 않으므로 ANSWER 행이 없다.
  cost: costOf(decisionCost(620), embeddingCost()),
})
const failedResult = (errorCode: string): EvaluationResult => ({
  status: 'FAILED',
  responseType: null,
  answer: null,
  sources: [],
  // 서버는 실패한 경로에도 실패까지 걸린 시간을 담는다.
  latencyMs: 3200,
  llmCallCount: null,
  inputTokens: null,
  outputTokens: null,
  faq: null,
  errorCode,
  cost: null,
})

const baselineAnswer = () => llmResult('담당자의 수료 처리 후 발급할 수 있습니다.', 8000)
const noComparison = () => ({
  llmCallsSaved: null,
  llmTokenReductionPct: null,
  latencyReductionPct: null,
  costSavedUsd: null,
  costReductionPct: null,
})

// FAQ가 기각되면 판정과 임베딩 비용만큼 개선 방식이 더 비싸다.
function llmOutcome(): Outcome {
  return withSavings({
    status: 'SUCCESS',
    baseline: baselineAnswer(),
    optimized: {
      ...llmResult('수료 처리가 끝나면 발급 메뉴에서 받을 수 있습니다.', 8640),
      faq: {
        topSimilarity: 0.4213,
        selectedFaqId: null,
        decisionStatus: 'REJECTED',
        decisionScore: 0.21,
        decisionCalls: 1,
        decisionTokens: 580,
        embeddingTokens: 24,
      },
      cost: costOf(answerCost(), decisionCost(580), embeddingCost()),
    },
    comparison: { llmCallsSaved: 0, llmTokenReductionPct: 0, latencyReductionPct: -8 },
  })
}

const outcomes: Record<Kind, () => Outcome> = {
  faq: () =>
    withSavings({
      status: 'SUCCESS',
      baseline: { ...baselineAnswer(), sources: [faqSource()] },
      optimized: faqResult(),
      comparison: { llmCallsSaved: 2, llmTokenReductionPct: 100, latencyReductionPct: 85 },
    }),
  llm: llmOutcome,
  partial: () => ({
    status: 'PARTIAL',
    baseline: baselineAnswer(),
    optimized: failedResult('TOOL_UNAVAILABLE'),
    comparison: noComparison(),
  }),
  failed: () => ({
    status: 'FAILED',
    baseline: failedResult('AI_UNAVAILABLE'),
    optimized: failedResult('TOOL_UNAVAILABLE'),
    comparison: noComparison(),
  }),
  unmeasured: () => {
    const outcome = llmOutcome()
    const missing = { inputTokens: null, outputTokens: null }
    const answer = { ...answerCost(), ...missing, totalTokens: null, costUsd: null }
    return withSavings({
      ...outcome,
      baseline: { ...outcome.baseline, ...missing, cost: costOf(answer) },
      optimized: {
        ...outcome.optimized,
        ...missing,
        cost: costOf(answer, decisionCost(580), embeddingCost()),
      },
      comparison: { ...outcome.comparison, llmTokenReductionPct: null },
    })
  },
  nocost: () => {
    // 비용을 주기 전 서버의 응답에는 비용 키 자체가 없다.
    const outcome = outcomes.faq()
    delete outcome.baseline.cost
    delete outcome.optimized.cost
    delete outcome.comparison.costSavedUsd
    delete outcome.comparison.costReductionPct
    return outcome
  },
  costup: llmOutcome,
  unpriced: () => {
    const outcome = outcomes.faq()
    const { optimized } = outcome
    // 판정 사용량을 받지 못하면 토큰과 비용을 모두 알 수 없다.
    const decision = { ...decisionCost(620), totalTokens: null, costUsd: null }
    return withSavings({
      ...outcome,
      optimized: {
        ...optimized,
        faq: { ...optimized.faq!, decisionTokens: null },
        cost: costOf(decision, embeddingCost()),
      },
    })
  },
}

function wait(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      reject(new CanceledError())
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort)
      resolve()
    }, ms)
    if (signal?.aborted) abort()
    else signal?.addEventListener('abort', abort, { once: true })
  })
}

// 서버의 createdAt처럼 소수 여섯 자리로 만든다.
const isoMicros = (date: Date) => date.toISOString().replace('Z', '587Z')

function httpError(status: number, errorCode: string, message: string) {
  return new AxiosError(message, AxiosError.ERR_BAD_REQUEST, undefined, undefined, {
    status,
    data: { success: false, errorCode, message, errors: null },
  } as AxiosResponse)
}

export function createAdminEvaluationMock({
  scenario = 'faq',
  delayMs = 1200,
  now = new Date(),
}: { scenario?: AdminEvaluationScenario; delayMs?: number; now?: Date } = {}) {
  const compareKind: Kind = scenario === 'empty' || scenario === 'forbidden' ? 'faq' : scenario
  const rows: EvaluationDetail[] = Array.from(
    { length: scenario === 'empty' || scenario === 'forbidden' ? 0 : HISTORY_COUNT },
    (_, index) => ({
      evaluationId: `e7a10000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      createdAt: isoMicros(new Date(now.getTime() - (index + 1) * 3_600_000)),
      content: questions[index % questions.length]!,
      ...outcomes[historyKinds[index % historyKinds.length]!](),
    }),
  )
  const rooms: ChatRoom[] = ['수료증 발급 문의', '연차휴가 상담', '퇴직 정산 상담'].map(
    (title, index) => {
      const createdAt = new Date(now.getTime() - (index + 1) * 86_400_000).toISOString()
      return { roomId: index + 1, title: `[목업] ${title}`, createdAt, updatedAt: createdAt }
    },
  )
  let created = 0

  async function respond(ms: number, signal?: AbortSignal) {
    await wait(ms, signal)
    if (scenario === 'forbidden') throw httpError(403, 'FORBIDDEN', '접근 권한이 없습니다')
  }

  const provider: AdminEvaluationProvider = {
    async compare({ content }, signal) {
      await respond(delayMs, signal)
      const detail: EvaluationDetail = {
        evaluationId: `e7a10000-0000-4000-9000-${String(++created).padStart(12, '0')}`,
        createdAt: isoMicros(new Date()),
        content,
        ...outcomes[compareKind](),
      }
      rows.unshift(detail)
      return structuredClone(detail)
    },
    async list({ size = 20, cursor }, signal) {
      await respond(SHORT_DELAY_MS, signal)
      // 새 비교가 앞에 끼어도 중복이 없도록 위치 대신 마지막 식별자를 커서로 쓴다.
      const cursorIndex = cursor ? rows.findIndex((row) => row.evaluationId === cursor) : -1
      if (cursor && cursorIndex === -1)
        throw httpError(400, 'VALIDATION_ERROR', '입력값이 올바르지 않습니다')
      const page = rows.slice(cursorIndex + 1, cursorIndex + 1 + size)
      const hasNext = cursorIndex + 1 + size < rows.length
      return {
        content: page.map((row) => ({
          evaluationId: row.evaluationId,
          createdAt: row.createdAt,
          content: row.content,
          status: row.status,
          optimizedResponseType: row.optimized.responseType,
        })),
        hasNext,
        nextCursor: hasNext ? page.at(-1)!.evaluationId : null,
      }
    },
    async detail(evaluationId, signal) {
      await respond(SHORT_DELAY_MS, signal)
      const row = rows.find((item) => item.evaluationId === evaluationId)
      if (!row) throw httpError(404, 'EVALUATION_NOT_FOUND', '답변 비교 이력을 찾을 수 없습니다')
      return structuredClone(row)
    },
  }

  async function listRooms(
    page: number,
    size: number,
    signal?: AbortSignal,
  ): Promise<ChatRoomPage> {
    await wait(SHORT_DELAY_MS, signal)
    return {
      content: structuredClone(rooms.slice(page * size, (page + 1) * size)),
      page,
      size,
      totalElements: rooms.length,
      totalPages: Math.ceil(rooms.length / size),
    }
  }

  return { provider, listRooms }
}
