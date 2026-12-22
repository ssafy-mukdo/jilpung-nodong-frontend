// 명세 문서의 admin evaluation 응답 형태를 손으로 옮긴 고정 응답이다.
// src의 타입과 mock은 가져오지 않는다. 둘이 함께 틀리면 테스트가 그대로 통과하기 때문이다.

export const question = '취업특강을 다 들었는데 수료증은 어디서 발급받으면 될까요?'

export const room = {
  roomId: 25,
  title: 'A01 수료증 발급 문의',
  createdAt: '2026-12-20T01:00:00Z',
  updatedAt: '2026-12-22T01:00:00Z',
}

export const roomsPage = {
  content: [room, { ...room, roomId: 26, title: 'B01 훈련장려금 문의' }],
  page: 0,
  size: 20,
  totalElements: 2,
  totalPages: 1,
}

const source = {
  type: 'FAQ',
  id: 19,
  title: '취업특강 수료증 발급은 어떻게 받나요',
  docNo: null,
  answeredAt: null,
}

const baseline = {
  status: 'SUCCESS',
  responseType: 'LLM',
  answer: '담당자의 수료 처리 후 발급할 수 있습니다.',
  sources: [source],
  latencyMs: 8000,
  llmCallCount: 2,
  inputTokens: 1800,
  outputTokens: 200,
  faq: null,
  errorCode: null,
}

const optimized = {
  status: 'SUCCESS',
  responseType: 'FAQ',
  answer: '취업특강 수료증은 관할 고용센터 담당자 수료처리 후 발급이 가능합니다.',
  sources: [source],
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
}

const failed = (errorCode: string) => ({
  status: 'FAILED',
  responseType: null,
  answer: null,
  sources: [],
  latencyMs: 3200,
  llmCallCount: null,
  inputTokens: null,
  outputTokens: null,
  faq: null,
  errorCode,
})

const noComparison = {
  llmCallsSaved: null,
  llmTokenReductionPct: null,
  latencyReductionPct: null,
}

export const faqDetail = {
  evaluationId: 'f8d910c2-d326-43b9-82a3-456bbf2d2917',
  createdAt: '2026-12-22T03:00:00.123456Z',
  content: question,
  status: 'SUCCESS',
  baseline,
  optimized,
  comparison: { llmCallsSaved: 2, llmTokenReductionPct: 100, latencyReductionPct: 85 },
}

// 명세 2절 "실행 및 상세 조회 응답 예시"를 그대로 옮겼다.
export const a01Detail = {
  evaluationId: '20248591-e211-4fa4-8dfa-541e526536fb',
  createdAt: '2026-12-22T07:19:25.926587Z',
  content: question,
  status: 'SUCCESS',
  baseline: {
    status: 'SUCCESS',
    responseType: 'LLM',
    answer:
      '취업특강 수료증은 관할 고용센터 담당자가 수료처리한 후 발급받을 수 있습니다. 워크넷 홈페이지(개인회원 로그인) → 마이페이지 → 온라인 신청관리 → 구직자취업역량강화프로그램 → 기간 설정 및 검색 후 해당 수료된 프로그램 → 수료증 발급에서 신청하시면 됩니다. (출처: 취업특강 수료증 발급은 어떻게 받나요 [C-1238])',
    sources: [source],
    latencyMs: 4923,
    llmCallCount: 2,
    inputTokens: 1697,
    outputTokens: 127,
    faq: null,
    errorCode: null,
  },
  optimized: {
    status: 'SUCCESS',
    responseType: 'FAQ',
    answer:
      '취업특강 수료증은 관할 고용센터 담당자 수료처리 후 발급이 가능합니다.워크넷 홈페이지(개인회원 로그인) → 마이페이지 → 온라인 신청관리 → 구직자취업역량강화프로그램 → 기간 설정 및 검색 후 해당 수료된 프로그램 → 수료증 발급',
    sources: [source],
    latencyMs: 1423,
    llmCallCount: 0,
    inputTokens: 0,
    outputTokens: 0,
    faq: {
      topSimilarity: 0.8644623397047776,
      selectedFaqId: 19,
      decisionStatus: 'ACCEPTED',
      decisionScore: 0.9468690516098174,
      decisionCalls: 1,
      decisionTokens: 480,
      embeddingTokens: 38,
    },
    errorCode: null,
  },
  comparison: {
    llmCallsSaved: 2,
    llmTokenReductionPct: 100,
    latencyReductionPct: 71.0948608572009,
  },
}

// 수치는 명세 6절의 C01이다. 답변과 출처는 명세에 없어 지어냈다.
const ruling = (id: number) => ({
  type: 'RULING',
  id,
  title: `CCTV 감시 관련 질의회시 ${id}`,
  docNo: `근로기준정책과-${id}`,
  answeredAt: '2024-05-14',
})

export const c01Detail = {
  evaluationId: 'd3717929-8da3-4d4c-b594-eaebd4f77d67',
  createdAt: '2026-12-22T07:19:38.900607Z',
  content: '매장에 설치된 CCTV로 사장님이 제 표정까지 지적하는데 어디에 상담해야 하나요?',
  status: 'SUCCESS',
  baseline: {
    status: 'SUCCESS',
    responseType: 'LLM',
    answer: '기준 방식의 CCTV 상담 안내 답변입니다.',
    sources: [ruling(101)],
    latencyMs: 10168,
    llmCallCount: 3,
    inputTokens: 4159,
    outputTokens: 265,
    faq: null,
    errorCode: null,
  },
  optimized: {
    status: 'SUCCESS',
    responseType: 'LLM',
    answer: '개선 방식의 CCTV 상담 안내 답변입니다.',
    sources: [ruling(202)],
    latencyMs: 11570,
    llmCallCount: 3,
    inputTokens: 3805,
    outputTokens: 303,
    faq: {
      topSimilarity: null,
      selectedFaqId: null,
      decisionStatus: 'REJECTED',
      decisionScore: null,
      decisionCalls: 0,
      decisionTokens: null,
      embeddingTokens: 38,
    },
    errorCode: null,
  },
  comparison: {
    llmCallsSaved: 0,
    llmTokenReductionPct: 7.142857142857142,
    latencyReductionPct: -13.788355625491738,
  },
}

export const partialDetail = {
  ...faqDetail,
  status: 'PARTIAL',
  optimized: failed('AI_UNAVAILABLE'),
  comparison: noComparison,
}

export const failedDetail = {
  ...faqDetail,
  status: 'FAILED',
  baseline: failed('AI_UNAVAILABLE'),
  optimized: failed('TOOL_UNAVAILABLE'),
  comparison: noComparison,
}

export const unmeasuredDetail = {
  ...faqDetail,
  baseline: { ...baseline, inputTokens: null },
  optimized: {
    ...optimized,
    outputTokens: null,
    faq: { ...optimized.faq, decisionTokens: null, embeddingTokens: 0 },
  },
  comparison: { llmCallsSaved: 2, llmTokenReductionPct: null, latencyReductionPct: 85 },
}

export const increasedDetail = {
  ...faqDetail,
  comparison: { llmCallsSaved: -1, llmTokenReductionPct: -25, latencyReductionPct: -40 },
}

const longWord = `https://example.test/${'abcdefghij'.repeat(30)}`

export const longRoomsPage = {
  ...roomsPage,
  content: [{ ...room, title: `A01 ${'긴상담방제목'.repeat(30)}` }],
  totalElements: 1,
}

export const longDetail = {
  ...faqDetail,
  content: longWord,
  baseline: {
    ...baseline,
    answer: longWord,
    // FAQ 출처는 문서번호와 답변일이 없으므로 긴 문서번호는 질의회시로 만든다.
    sources: [
      { ...source, type: 'RULING', title: longWord, docNo: longWord, answeredAt: '2024-05-14' },
    ],
  },
  optimized: { ...optimized, answer: `${longWord}\n${longWord}` },
}

const summaryRow = {
  evaluationId: faqDetail.evaluationId,
  createdAt: faqDetail.createdAt,
  content: question,
  status: 'SUCCESS',
  optimizedResponseType: 'FAQ',
}

export const olderRow = {
  evaluationId: '0b0c1c6e-1111-4c3e-9d11-2a0e6f7a0001',
  createdAt: '2026-12-21T03:00:00.654321Z',
  content: '훈련장려금은 언제 지급되나요?',
  status: 'PARTIAL',
  optimizedResponseType: null,
}

export const historyPage = { content: [summaryRow, olderRow], hasNext: false, nextCursor: null }

export const firstHistoryPage = {
  content: [summaryRow, olderRow],
  hasNext: true,
  nextCursor: 'MjAyNi0xMi0yMVQwMzowMDowMFo+/w==',
}

export const secondHistoryPage = {
  content: [
    {
      evaluationId: '0b0c1c6e-1111-4c3e-9d11-2a0e6f7a0002',
      createdAt: '2026-12-20T03:00:00.000001Z',
      content: '출석 인정 서류는 무엇인가요?',
      status: 'FAILED',
      optimizedResponseType: null,
    },
  ],
  hasNext: false,
  nextCursor: null,
}

export const longHistoryPage = {
  ...historyPage,
  content: [{ ...summaryRow, content: longWord }],
}

// 명세 2절 "목록 조회 응답 예시"다.
export const specHistoryPage = {
  content: [c01Detail, a01Detail].map((detail) => ({
    evaluationId: detail.evaluationId,
    createdAt: detail.createdAt,
    content: detail.content,
    status: detail.status,
    optimizedResponseType: detail.optimized.responseType,
  })),
  hasNext: false,
  nextCursor: null,
}

export const emptyHistoryPage = { content: [], hasNext: false, nextCursor: null }

const error = (
  errorCode: string,
  message: string,
  errors: Record<string, string> | null = null,
) => ({
  success: false,
  errorCode,
  message,
  errors,
})

export const errorResponses = {
  400: error('VALIDATION_ERROR', '입력값이 올바르지 않습니다', {
    content: '서버가 거절한 질문입니다.',
    roomId: 'must not be null',
  }),
  403: error('FORBIDDEN', '접근 권한이 없습니다'),
  404: error('NOT_FOUND', '요청한 대상을 찾을 수 없습니다'),
  500: error('INTERNAL_ERROR', '서버 오류가 발생했습니다'),
}

export const roomForbidden = error('CHAT_ROOM_FORBIDDEN', '채팅방 접근 권한이 없습니다')
export const roomNotFound = error('CHAT_ROOM_NOT_FOUND', '채팅방을 찾을 수 없습니다')
export const evaluationNotFound = error('EVALUATION_NOT_FOUND', '답변 비교 이력을 찾을 수 없습니다')
