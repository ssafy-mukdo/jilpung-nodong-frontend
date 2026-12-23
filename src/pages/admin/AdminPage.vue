<script setup lang="ts">
import { ArrowLeft, BarChart3, ChevronDown, ChevronUp, Info, RefreshCw } from '@lucide/vue'
import { computed, onMounted, ref, useTemplateRef, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import BrandSignature from '@/components/common/BrandSignature.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseSkeleton from '@/components/ui/BaseSkeleton.vue'
import { useKeepFocus } from '@/composables/useKeepFocus'
import type { AdminMetricsProvider, MetricsRequest } from '@/types/adminMetrics'
import { useAdminMetrics } from './composables/useAdminMetrics'

// 값을 주지 않으면 실제 API를 조회한다. 개발용 미리보기만 mock을 넘긴다.
const props = defineProps<{ provider?: AdminMetricsProvider }>()
const route = useRoute()
const router = useRouter()
const preview = computed(() => route.name === 'admin-preview')
const {
  summary,
  requests,
  from,
  to,
  status,
  responseType,
  loadingSummary,
  loadingRequests,
  loadingMore,
  summaryError,
  requestsError,
  forbidden,
  periodError,
  hasMore,
  faqRatio,
  refresh,
  loadMore,
} = useAdminMetrics({ provider: props.provider })
const expanded = ref<Set<string>>(new Set())
const heading = useTemplateRef<globalThis.HTMLElement>('heading')
onMounted(() => heading.value?.focus({ preventScroll: true }))
watch([from, to, status, responseType], () => {
  expanded.value = new Set()
})
// 화면을 연 뒤 관리자 권한이 회수되면 권한 안내로 바꾼다.
watch(forbidden, (value) => {
  if (value) void router.replace({ name: 'forbidden' })
})
const number = (value: number | null | undefined, fallback = '미집계') =>
  value == null ? fallback : new Intl.NumberFormat('ko-KR').format(value)
const duration = (value: number | null | undefined, fallback = '미집계') =>
  value == null ? fallback : `${number(value)} ms`
// 진행 중인 요청은 값이 아직 없는 것이라 다른 상태와 문구를 나눈다.
const absent = (request: MetricsRequest, label: string) =>
  request.status === 'RUNNING' ? '진행 중' : label
// 검색 관련 값이 하나라도 있으면 검색을 한 요청이라, 나머지 빈 값은 다른 문구를 쓴다.
const searched = (request: MetricsRequest) =>
  request.faqSimilarity != null || request.jevResult != null || request.embeddingTokens != null
const ratio = computed(() =>
  faqRatio.value == null ? '산출 불가' : `${(faqRatio.value * 100).toFixed(1)}%`,
)
const statusLabels: Record<string, string> = {
  SUCCESS: '성공',
  FAILED: '실패',
  CANCELLED: '취소',
  RUNNING: '진행 중',
}
const jevLabels: Record<string, string> = {
  ACCEPTED: '채택',
  REJECTED: '미채택',
  UNDETERMINED: '판정 불가',
  SKIPPED: '건너뜀',
}
const date = (value: string) =>
  new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(value))
const statusMetrics = computed(() =>
  summary.value
    ? [
        { label: '총 요청', value: summary.value.totalRequests, key: 'total' },
        { label: '성공', value: summary.value.successRequests, key: 'success' },
        { label: '실패', value: summary.value.failedRequests, key: 'failed' },
        { label: '취소', value: summary.value.cancelledRequests, key: 'cancelled' },
        { label: '진행 중', value: summary.value.runningRequests, key: 'running' },
      ]
    : [],
)
const usageMetrics = computed(() =>
  summary.value
    ? [
        { label: 'LLM 호출', value: summary.value.llmCallCount },
        { label: '입력 토큰', value: summary.value.inputTokens },
        { label: '출력 토큰', value: summary.value.outputTokens },
        { label: '임베딩 토큰', value: summary.value.embeddingTokens },
        { label: '토큰 미집계 요청', value: summary.value.tokenMissingRequests },
      ]
    : [],
)
function toggle(id: string | number) {
  const key = String(id)
  const next = new Set(expanded.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  expanded.value = next
}
const requestsSection = useTemplateRef<globalThis.HTMLElement>('requestsSection')
const keepFocus = useKeepFocus()
// 누른 버튼이 사라지면 남은 버튼, 새로 붙은 첫 행, 표 순서로 옮긴다.
function loadMoreRows() {
  const firstNewRow = requests.value.length
  void keepFocus(() => {
    const section = requestsSection.value
    return (
      section?.querySelector<globalThis.HTMLElement>(
        '.admin-feedback button, .admin-requests__footer button',
      ) ??
      section?.querySelectorAll<globalThis.HTMLElement>('.admin-expand')[firstNewRow] ??
      section?.querySelector<globalThis.HTMLElement>('.admin-table-scroll')
    )
  }, loadMore)
}
const summaryHeading = useTemplateRef<globalThis.HTMLElement>('summaryHeading')
const requestsHeading = useTemplateRef<globalThis.HTMLElement>('requestsHeading')
// 처음부터 다시 불러오면 다시 시도 버튼이 사라지므로 초점을 그 영역의 제목으로 옮긴다.
function retry(title: globalThis.HTMLElement | null) {
  void keepFocus(() => title, refresh)
}
</script>

<template>
  <div class="admin-page">
    <a class="admin-page__skip" href="#admin-main">통계 본문으로 이동</a>
    <aside class="admin-sidebar" aria-label="관리자 메뉴">
      <BrandSignature compact />
      <nav aria-label="관리자 화면">
        <RouterLink
          :to="{ name: preview ? 'admin-preview' : 'admin' }"
          aria-current="page"
          class="admin-sidebar__selected"
          ><BarChart3 :size="20" aria-hidden="true" />관리자 통계</RouterLink
        >
        <RouterLink :to="{ name: preview ? 'admin-evaluation-preview' : 'admin-evaluations' }"
          >답변 비교</RouterLink
        >
      </nav>
      <RouterLink class="admin-sidebar__back" :to="{ name: preview ? 'ui-preview' : 'chat' }"
        ><ArrowLeft :size="18" aria-hidden="true" />{{
          preview ? 'UI 미리보기' : '상담으로 돌아가기'
        }}</RouterLink
      >
      <p>질풍노동 운영 관리</p>
    </aside>

    <main id="admin-main" class="admin-main">
      <header class="admin-header">
        <h1 ref="heading" tabindex="-1">관리자 통계</h1>
        <BaseButton
          variant="secondary"
          :loading="loadingSummary || loadingRequests"
          :disabled="!!periodError"
          @click="refresh"
          ><RefreshCw :size="17" aria-hidden="true" />새로고침</BaseButton
        >
      </header>
      <p v-if="preview" class="admin-notice">
        <Info :size="18" aria-hidden="true" /><span
          ><strong>모의 데이터</strong> · 실제 운영 지표가 아닙니다. 백엔드 연결 없이
          동작합니다.</span
        >
      </p>
      <section class="admin-period" aria-labelledby="period-heading">
        <div>
          <h2 id="period-heading">조회 기간</h2>
          <p>한국 표준시(KST) · 시작일과 종료일 포함</p>
        </div>
        <div class="admin-period__fields">
          <label for="admin-from"
            >시작일<input
              id="admin-from"
              v-model="from"
              type="date"
              :aria-invalid="!!periodError"
              aria-describedby="period-error"
          /></label>
          <span class="admin-period__separator" aria-hidden="true">~</span>
          <label for="admin-to"
            >종료일<input
              id="admin-to"
              v-model="to"
              type="date"
              :aria-invalid="!!periodError"
              aria-describedby="period-error"
          /></label>
        </div>
        <p v-if="periodError" id="period-error" class="admin-error" role="alert">
          {{ periodError }}
        </p>
        <span v-else id="period-error" class="admin-sr-only"
          >기간을 변경하면 요약과 요청 목록을 다시 조회합니다.</span
        >
      </section>

      <p class="admin-sr-only" role="status">
        {{ loadingSummary ? '요약을 불러오는 중입니다.' : '' }}
      </p>
      <section class="admin-summary" aria-labelledby="summary-heading" :aria-busy="loadingSummary">
        <div class="admin-section-heading">
          <h2 id="summary-heading" ref="summaryHeading" tabindex="-1">기간 요약</h2>
          <span>선택한 기간의 전체 요청 기준</span>
        </div>
        <div v-if="loadingSummary" class="admin-summary__loading">
          <BaseSkeleton v-for="index in 5" :key="index" height="90px" />
        </div>
        <div v-else-if="summaryError" class="admin-feedback" role="alert">
          <p>{{ summaryError }}</p>
          <BaseButton variant="secondary" @click="retry(summaryHeading)">요약 다시 시도</BaseButton>
        </div>
        <template v-else-if="summary">
          <dl class="admin-counts">
            <div
              v-for="metric in statusMetrics"
              :key="metric.key"
              :class="`admin-counts__${metric.key}`"
            >
              <dt>{{ metric.label }}</dt>
              <dd>{{ number(metric.value) }}<small v-if="metric.value != null">건</small></dd>
            </div>
          </dl>
          <div class="admin-response">
            <div class="admin-response__heading">
              <h3>응답 유형</h3>
              <span
                >FAQ 응답 비중 <strong>{{ ratio }}</strong></span
              >
            </div>
            <div
              v-if="faqRatio != null"
              class="admin-response__bar"
              role="img"
              :aria-label="`FAQ 응답 비중 ${ratio}. 나머지는 LLM 응답입니다.`"
            >
              <span :style="{ inlineSize: `${faqRatio * 100}%` }"></span>
            </div>
            <p v-else class="admin-response__empty">비중을 산출할 응답이 없습니다.</p>
            <div class="admin-response__legend">
              <span
                ><i class="admin-response__faq" aria-hidden="true"></i>FAQ
                <b>{{ number(summary.faqResponses) }}건</b></span
              ><span
                ><i class="admin-response__llm" aria-hidden="true"></i>LLM
                <b>{{ number(summary.llmResponses) }}건</b></span
              >
            </div>
            <p class="admin-hint">FAQ ÷ (FAQ + LLM) 기준이며, 판정 채택률과는 다른 지표입니다.</p>
          </div>
          <dl class="admin-usage">
            <div v-for="metric in usageMetrics" :key="metric.label">
              <dt>{{ metric.label }}</dt>
              <dd>{{ number(metric.value) }}</dd>
            </div>
            <div>
              <dt>평균 응답 지연 <span>성공 요청만</span></dt>
              <dd>{{ duration(summary.averageLatencyMs, '산출 불가') }}</dd>
            </div>
          </dl>
        </template>
      </section>

      <section ref="requestsSection" class="admin-requests" aria-labelledby="requests-heading">
        <div class="admin-section-heading">
          <h2 id="requests-heading" ref="requestsHeading" tabindex="-1">요청 내역</h2>
          <span>최신 요청부터 표시 · 시각 KST</span>
        </div>
        <div class="admin-filters">
          <label for="admin-status"
            >상태<select id="admin-status" v-model="status">
              <option value="">전체 상태</option>
              <option value="SUCCESS">성공</option>
              <option value="FAILED">실패</option>
              <option value="CANCELLED">취소</option>
              <option value="RUNNING">진행 중</option>
            </select></label
          >
          <label for="admin-type"
            >응답 유형<select id="admin-type" v-model="responseType">
              <option value="">전체 응답 유형</option>
              <option value="FAQ">FAQ</option>
              <option value="LLM">LLM</option>
            </select></label
          >
          <p>상태·응답 유형 필터는 이 목록에만 적용됩니다.</p>
        </div>
        <p class="admin-sr-only" role="status">
          {{
            loadingRequests ? '요청 목록을 불러오는 중입니다.' : `요청 ${requests.length}건 표시`
          }}
        </p>
        <div :aria-busy="loadingRequests || loadingMore">
          <div v-if="loadingRequests" class="admin-requests__loading">
            <BaseSkeleton v-for="index in 5" :key="index" height="62px" />
          </div>
          <template v-else>
            <div
              v-if="requests.length"
              class="admin-table-scroll"
              role="region"
              aria-label="요청 내역 표, 가로로 스크롤할 수 있습니다"
              tabindex="0"
            >
              <table class="admin-table">
                <caption class="admin-sr-only">
                  선택한 기간의 상담 요청별 처리 결과
                </caption>
                <thead>
                  <tr>
                    <th scope="col">요청 시각</th>
                    <th scope="col">상태</th>
                    <th scope="col">응답</th>
                    <th scope="col">지연</th>
                    <th scope="col"><span class="admin-sr-only">상세</span></th>
                  </tr>
                </thead>
                <tbody>
                  <template v-for="request in requests" :key="request.requestId"
                    ><tr
                      :class="{ 'admin-table__expanded': expanded.has(String(request.requestId)) }"
                    >
                      <th scope="row">
                        <time :datetime="request.createdAt">{{ date(request.createdAt) }}</time>
                      </th>
                      <td>
                        <span
                          class="admin-status"
                          :class="`admin-status--${request.status.toLowerCase()}`"
                          >{{ statusLabels[request.status] ?? request.status }}</span
                        >
                      </td>
                      <td>{{ request.responseType ?? absent(request, '없음') }}</td>
                      <td>{{ duration(request.latencyMs, absent(request, '미집계')) }}</td>
                      <td>
                        <button
                          class="admin-expand"
                          type="button"
                          :aria-label="`요청 ${date(request.createdAt)} 상세 보기`"
                          :aria-expanded="expanded.has(String(request.requestId))"
                          :aria-controls="
                            expanded.has(String(request.requestId))
                              ? `request-${request.requestId}`
                              : undefined
                          "
                          @click="toggle(request.requestId)"
                        >
                          <ChevronUp
                            v-if="expanded.has(String(request.requestId))"
                            :size="18"
                            aria-hidden="true"
                          /><ChevronDown v-else :size="18" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                    <tr
                      v-if="expanded.has(String(request.requestId))"
                      :id="`request-${request.requestId}`"
                      class="admin-table__detail"
                    >
                      <td colspan="5">
                        <dl class="admin-detail">
                          <div>
                            <dt>FAQ 유사도</dt>
                            <dd>
                              {{
                                request.faqSimilarity == null
                                  ? absent(request, searched(request) ? '값 없음' : '검색 안 함')
                                  : request.faqSimilarity.toFixed(4)
                              }}
                            </dd>
                          </div>
                          <div>
                            <dt>Decision Model 판정</dt>
                            <dd>
                              {{
                                request.jevResult == null
                                  ? absent(
                                      request,
                                      searched(request) ? '판정 결과 없음' : '판정 안 함',
                                    )
                                  : (jevLabels[request.jevResult] ?? request.jevResult)
                              }}
                            </dd>
                          </div>
                          <div>
                            <dt>LLM 호출</dt>
                            <dd>{{ number(request.llmCallCount) }}</dd>
                          </div>
                          <div>
                            <dt>입력 토큰</dt>
                            <dd>
                              {{
                                number(
                                  request.inputTokens,
                                  absent(
                                    request,
                                    request.llmCallCount === 0 ? '호출 없음' : '미집계',
                                  ),
                                )
                              }}
                            </dd>
                          </div>
                          <div>
                            <dt>출력 토큰</dt>
                            <dd>
                              {{
                                number(
                                  request.outputTokens,
                                  absent(
                                    request,
                                    request.llmCallCount === 0 ? '호출 없음' : '미집계',
                                  ),
                                )
                              }}
                            </dd>
                          </div>
                          <div>
                            <dt>임베딩 토큰</dt>
                            <dd>
                              {{
                                number(
                                  request.embeddingTokens,
                                  absent(request, searched(request) ? '미집계' : '검색 안 함'),
                                )
                              }}
                            </dd>
                          </div>
                          <div>
                            <dt>오류 코드</dt>
                            <dd>{{ request.errorCode ?? '없음' }}</dd>
                          </div>
                          <div class="admin-detail__model">
                            <dt>모델 호출 내역</dt>
                            <dd>
                              <template v-if="request.modelUsage?.calls.length">
                                <div
                                  v-for="(call, index) in request.modelUsage.calls"
                                  :key="index"
                                  class="admin-model-call"
                                >
                                  <span class="admin-model-call__order"
                                    >{{ index + 1 }}차 호출</span
                                  >
                                  <strong>{{ call.model ?? '모델명 미상' }}</strong>
                                  <span
                                    >입력 {{ number(call.inputTokens) }} / 출력
                                    {{ number(call.outputTokens) }}</span
                                  >
                                </div>
                              </template>
                              <span v-else>{{
                                request.modelUsage === null
                                  ? absent(request, '미집계')
                                  : '호출 없음'
                              }}</span>
                            </dd>
                          </div>
                          <div class="admin-detail__id">
                            <dt>요청 ID <span>서버 로그 대조용</span></dt>
                            <dd>{{ request.requestId }}</dd>
                          </div>
                        </dl>
                      </td>
                    </tr></template
                  >
                </tbody>
              </table>
            </div>
          </template>
        </div>
        <template v-if="!loadingRequests">
          <div v-if="requestsError" class="admin-feedback" role="alert">
            <p>{{ requestsError }}</p>
            <BaseButton
              variant="secondary"
              @click="requests.length ? loadMoreRows() : retry(requestsHeading)"
              >목록 다시 시도</BaseButton
            >
          </div>
          <div v-else-if="!requests.length" class="admin-feedback" role="status">
            <h3>해당하는 요청이 없습니다</h3>
            <p>조회 기간이나 목록 필터를 변경해 주세요.</p>
          </div>
          <div v-else class="admin-requests__footer">
            <span>{{ number(requests.length) }}건 표시</span
            ><BaseButton
              v-if="hasMore"
              variant="secondary"
              :loading="loadingMore"
              @click="loadMoreRows"
              >더 보기<ChevronDown :size="18" aria-hidden="true" /></BaseButton
            ><span v-else>마지막 요청입니다.</span>
          </div>
        </template>
      </section>
    </main>
  </div>
</template>

<style scoped lang="scss">
.admin-page {
  display: grid;
  grid-template-columns: 240px minmax(0, 1fr);
  min-block-size: 100dvh;
  font-variant-numeric: tabular-nums;
}
.admin-sidebar {
  position: sticky;
  inset-block-start: 0;
  block-size: 100dvh;
  display: flex;
  flex-direction: column;
  gap: var(--space-8);
  padding: 32px 24px;
  background: var(--sidebar);
  .brand-signature {
    align-self: start;
  }
  nav {
    margin-block-start: 24px;
  }
  a {
    display: flex;
    gap: 12px;
    align-items: center;
    min-block-size: 48px;
    padding: 12px;
    border-radius: var(--radius-control);
    color: var(--brand-navy);
    text-decoration: none;
    font-size: var(--type-label);
    &:hover {
      background: var(--surface);
    }
  }
  .admin-sidebar__selected {
    background: var(--selected);
    color: var(--selected-text);
    font-weight: 700;
  }
  .admin-sidebar__back {
    margin-block-start: auto;
  }
  p {
    margin: 0 12px;
    color: var(--text-secondary);
    font-size: var(--type-caption);
  }
}
.admin-main {
  min-inline-size: 0;
  max-inline-size: 1440px;
  inline-size: 100%;
  padding: 44px clamp(24px, 4vw, 64px) 48px;
}
.admin-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  margin-block-end: 24px;
  h1 {
    margin: 0;
    color: var(--brand-navy);
    font-size: 2rem;
    letter-spacing: -0.025em;
  }
  .base-button {
    --control-height: 44px;
    flex: none;
  }
}
.admin-notice {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  margin: 24px 0 32px;
  color: var(--text-secondary);
  font-size: var(--type-caption);
  svg {
    flex: none;
    margin-block-start: 2px;
  }
  strong {
    color: var(--brand-navy);
  }
}
h2,
h3,
p,
dl,
dd {
  margin: 0;
}
h2 {
  font-size: 1.125rem;
}
h3 {
  font-size: var(--type-label);
}
.admin-period {
  display: flex;
  flex-wrap: wrap;
  gap: 16px 32px;
  align-items: center;
  justify-content: space-between;
  padding: 20px 24px;
  border: 1px solid var(--border);
  border-radius: var(--radius-panel);
  background: var(--sidebar);
  > div > p {
    margin-block-start: 4px;
    color: var(--text-secondary);
    font-size: var(--type-caption);
  }
}
.admin-period__fields,
.admin-filters {
  display: flex;
  gap: 16px;
  align-items: end;
}
label {
  display: grid;
  gap: 5px;
  font-size: var(--type-caption);
  font-weight: 600;
}
input,
select {
  min-block-size: 44px;
  min-inline-size: 150px;
  max-inline-size: 100%;
  border: 1px solid var(--outline);
  border-radius: var(--radius-control);
  // 축약형은 전역 select의 화살표와 오른쪽 자리를 덮어쓴다.
  padding-block: 8px;
  padding-inline-start: 12px;
  background-color: var(--surface);
  color: var(--text-primary);
  font-size: var(--type-label);
}
input {
  padding-inline-end: 12px;
}
.admin-period__separator {
  align-self: end;
  padding-block-end: 10px;
  color: var(--text-secondary);
}
.admin-error {
  inline-size: 100%;
  color: var(--danger);
  font-size: var(--type-label);
}
.admin-section-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-block: 32px 16px;
  > span {
    color: var(--text-secondary);
    font-size: var(--type-caption);
  }
}
.admin-summary {
  min-inline-size: 0;
}
.admin-counts {
  // 숫자는 나누지 않는다. 자리가 모자라면 그 칸이 넓어지거나 다음 줄로 내려간다.
  display: flex;
  flex-wrap: wrap;
  border: 1px solid var(--border);
  border-radius: var(--radius-panel);
  overflow: hidden;
  background: var(--surface);
  > div {
    flex: 1 1 0;
    padding: 20px 22px;
  }
  dt {
    color: var(--text-secondary);
    font-size: var(--type-label);
  }
  dd {
    margin-block-start: 8px;
    font-size: clamp(1.5rem, 2vw, 2rem);
    font-weight: 700;
    line-height: 1.4;
    white-space: nowrap;
  }
  small {
    margin-inline-start: 6px;
    font-size: var(--type-caption);
    font-weight: 400;
  }
  .admin-counts__total {
    background: var(--brand-navy);
    color: var(--on-brand);
    dt {
      color: var(--on-brand-muted);
    }
  }
  .admin-counts__failed dd {
    color: var(--danger);
  }
}
.admin-response {
  padding: 24px 0;
  border-block-end: 1px solid var(--border);
}
.admin-response__heading,
.admin-response__legend {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
  font-size: var(--type-label);
  strong {
    margin-inline-start: 8px;
    color: var(--selected-text);
  }
}
.admin-response__bar {
  block-size: 14px;
  margin-block: 16px 12px;
  border-radius: 4px;
  overflow: hidden;
  background: var(--brand-blue);
  > span {
    display: block;
    block-size: 100%;
    border-start-start-radius: 4px;
    border-end-start-radius: 4px;
    background: var(--brand-teal);
    // teal 채움만으로는 배경, LLM 구간과 3:1이 안 돼 진한 테두리와 밝은 구분선을 더한다.
    box-shadow:
      inset 0 0 0 1px var(--selected-text),
      2px 0 0 var(--surface);
    transition: inline-size var(--motion-normal) var(--motion-ease);
  }
}
.admin-response__legend {
  flex-wrap: wrap;
  justify-content: start;
  gap: 8px 28px;
  > span {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }
  b {
    font-weight: 650;
    white-space: nowrap;
  }
  i {
    inline-size: 9px;
    block-size: 9px;
    border-radius: 2px;
  }
}
.admin-response__faq {
  background: var(--brand-teal);
  box-shadow: inset 0 0 0 1px var(--selected-text);
}
.admin-response__llm {
  background: var(--brand-blue);
}
.admin-hint {
  margin-block-start: 12px;
  color: var(--text-secondary);
  font-size: var(--type-caption);
}
.admin-response__empty {
  margin-block: 14px;
  color: var(--text-secondary);
  font-size: var(--type-label);
}
.admin-usage {
  display: flex;
  flex-wrap: wrap;
  gap: 20px 32px;
  padding-block: 24px;
  > div {
    flex: 1 1 125px;
  }
  dt {
    color: var(--text-secondary);
    font-size: var(--type-caption);
    span {
      display: block;
      font-size: 0.75rem;
    }
  }
  dd {
    margin-block-start: 8px;
    font-size: 1.125rem;
    font-weight: 650;
    white-space: nowrap;
  }
}
.admin-requests {
  --inset: 24px;

  margin-block-start: 40px;
  border: 1px solid var(--border);
  border-radius: var(--radius-panel);
  overflow: hidden;
  background: var(--surface);
  .admin-section-heading {
    margin: 0;
    padding: 20px var(--inset) 16px;
  }
  .admin-feedback {
    padding-inline: var(--inset);
    border-width: 1px 0 0;
    border-radius: 0;
    background: transparent;
  }
}
.admin-filters {
  flex-wrap: wrap;
  gap: 12px 16px;
  padding: 0 var(--inset) 20px;
  p {
    flex: 1 1 220px;
    align-self: end;
    padding-block-end: 10px;
    color: var(--text-secondary);
    font-size: var(--type-caption);
  }
}
.admin-table-scroll {
  min-inline-size: 0;
  max-inline-size: 100%;
  overflow: auto;
  scrollbar-color: var(--outline) var(--sidebar);
  border-block-start: 1px solid var(--border);
  // 패널이 넘침을 자르므로 초점 테두리를 안쪽에 그린다.
  &:focus-visible {
    outline-offset: -2px;
  }
}
.admin-table {
  inline-size: 100%;
  border-collapse: collapse;
  text-align: start;
  font-size: var(--type-label);
  th {
    text-align: start;
  }
  thead {
    background: var(--sidebar);
    th {
      padding: 12px 16px;
      white-space: nowrap;
      font-size: var(--type-caption);
      color: var(--text-secondary);
      font-weight: 600;
    }
  }
  tbody {
    background: var(--surface);
  }
  tbody th,
  td {
    padding: 12px 16px;
    border-block-start: 1px solid var(--border);
  }
  tbody th {
    min-inline-size: 150px;
    font-weight: 500;
  }
  time {
    white-space: nowrap;
  }
  td {
    white-space: nowrap;
  }
  th:first-child,
  td:first-child {
    padding-inline-start: var(--inset);
  }
  td:last-child {
    inline-size: 60px;
    padding: 6px;
    // 44px 버튼 안 18px 아이콘의 오른쪽 끝을 --inset 선에 맞춘다.
    padding-inline-end: calc(var(--inset) - 13px);
    text-align: end;
  }
  .admin-table__expanded,
  .admin-table__detail {
    background: var(--sidebar);
  }
  .admin-table__detail td {
    padding: 20px var(--inset) 24px;
    text-align: start;
  }
}
.admin-status {
  display: inline-block;
  padding: 3px 9px;
  border-radius: 5px;
  font-size: var(--type-caption);
  color: var(--text-secondary);
  background: var(--sidebar);
  white-space: nowrap;
  &--success {
    color: var(--selected-text);
    background: var(--selected);
  }
  &--failed {
    color: var(--danger);
    background: #f7e8e8;
  }
  &--running {
    color: var(--brand-blue);
    background: #e2eafa;
  }
}
.admin-expand {
  display: inline-grid;
  place-items: center;
  inline-size: 44px;
  block-size: 44px;
  border: 0;
  border-radius: var(--radius-control);
  background: transparent;
  color: var(--brand-navy);
  cursor: pointer;
  transition: background-color var(--motion-fast) var(--motion-ease);
  &:hover {
    background: var(--selected);
  }
}
.admin-detail {
  display: flex;
  flex-wrap: wrap;
  gap: 20px 32px;
  animation: detail-reveal var(--motion-normal) var(--motion-ease);
  > div {
    flex: 1 1 110px;
    white-space: normal;
  }
  dt {
    color: var(--text-secondary);
    font-size: var(--type-caption);
  }
  dd {
    margin-block-start: 4px;
    font-weight: 550;
  }
  .admin-detail__model,
  .admin-detail__id {
    flex-basis: 100%;
  }
  .admin-detail__id {
    dt span {
      margin-inline-start: 8px;
      color: var(--text-muted);
      font-size: 0.75rem;
    }
    dd {
      overflow-wrap: anywhere;
      // 한 번 눌러 전체를 선택해 로그 검색에 붙여 넣는다.
      user-select: all;
    }
  }
  .admin-model-call {
    overflow-wrap: anywhere;
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 16px;
    padding-block: 6px;
    strong {
      font-weight: 600;
    }
    span {
      color: var(--text-secondary);
    }
    .admin-model-call__order {
      font-size: var(--type-caption);
      white-space: nowrap;
    }
  }
}
.admin-requests__footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-block-size: 56px;
  // 14px는 버튼 테두리 1px와 안쪽 여백 13px이다. 버튼 아이콘과 끝 문구를 펼침 아이콘 선에 맞춘다.
  padding-inline: var(--inset) calc(var(--inset) - 14px);
  border-block-start: 1px solid var(--border);
  background: var(--sidebar);
  color: var(--text-secondary);
  font-size: var(--type-caption);
  > span:last-child {
    margin-inline-end: 14px;
  }
  .base-button {
    --control-height: 44px;
    --button-background: transparent;
    --button-border: transparent;
    --button-hover-background: var(--selected);
    padding-inline: 13px;
  }
}
.admin-feedback {
  display: grid;
  justify-items: start;
  gap: 16px;
  padding: 28px 24px;
  border: 1px solid var(--border);
  border-radius: var(--radius-panel);
  background: var(--sidebar);
  p {
    color: var(--text-secondary);
  }
  &[role='alert'] p {
    color: var(--danger);
  }
}
.admin-summary__loading {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 12px;
}
.admin-requests__loading {
  display: grid;
  gap: 8px;
  padding: 0 var(--inset) var(--inset);
}
.admin-sr-only,
.admin-page__skip:not(:focus) {
  position: absolute;
  inset-block-start: 0;
  inset-inline-start: 0;
  inline-size: 1px;
  block-size: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.admin-page__skip:focus {
  position: fixed;
  inset: 8px auto auto 8px;
  padding: 12px;
  background: var(--surface);
  z-index: 10;
  color: var(--brand-blue);
}
@keyframes detail-reveal {
  from {
    clip-path: inset(0 0 100% 0);
  }
  to {
    clip-path: inset(0);
  }
}
@media (min-width: 1600px) {
  .admin-main {
    margin-inline: auto;
  }
}
@media (max-width: 1100px) {
  .admin-page {
    grid-template-columns: 200px minmax(0, 1fr);
  }
  .admin-sidebar {
    padding-inline: 16px;
  }
  .admin-main {
    padding-inline: 24px;
  }
  .admin-counts > div {
    padding: 16px 12px;
  }
}
@media (max-width: 760px) {
  .admin-page {
    display: block;
  }
  .admin-sidebar {
    position: static;
    flex-direction: row;
    align-items: center;
    gap: 12px;
    block-size: auto;
    padding: 16px 20px;
    flex-wrap: wrap;
    nav {
      margin: 0 0 0 auto;
    }
    .admin-sidebar__back {
      margin: 0;
      padding: 4px 0;
    }
    > p {
      display: none;
    }
  }
  .admin-main {
    padding: 28px 20px 36px;
  }
  .admin-header {
    align-items: start;
    h1 {
      font-size: 1.65rem;
    }
    .base-button {
      padding-inline: 12px;
      font-size: var(--type-caption);
    }
  }
  .admin-period {
    padding: 16px;
  }
  .admin-period__fields {
    inline-size: 100%;
    gap: 10px;
    label {
      flex: 1;
      min-inline-size: 0;
    }
    input {
      inline-size: 100%;
      min-inline-size: 0;
      padding-inline: 8px;
    }
  }
  .admin-counts {
    > .admin-counts__total {
      flex-basis: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      dd {
        margin: 0;
      }
    }
    > div {
      flex-basis: 40%;
      padding: 16px 10px;
    }
    dd {
      font-size: 1.4rem;
    }
    small {
      margin-inline-start: 3px;
    }
  }
  .admin-response__heading {
    flex-wrap: wrap;
    gap: 8px;
  }
  .admin-requests {
    --inset: 16px;
  }
  // 오른쪽 여백이 2~3px이라 기본 offset이면 초점 테두리가 잘린다.
  .admin-expand:focus-visible,
  .admin-requests__footer .base-button:focus-visible {
    outline-offset: 0;
  }
  .admin-filters {
    select {
      inline-size: 100%;
      min-inline-size: 0;
    }
    label {
      flex: 1;
      min-inline-size: 0;
    }
    p {
      flex-basis: 100%;
      padding: 0;
    }
  }
  .admin-usage {
    gap: 20px;
    > div {
      flex: 1 1 40%;
    }
  }
  .admin-summary__loading {
    grid-template-columns: repeat(2, 1fr);
  }
  // 순서 표시까지 한 줄에 두면 보이는 폭을 넘어 토큰을 아랫줄로 내린다.
  .admin-model-call > span:last-child {
    flex-basis: 100%;
  }
}
@media (prefers-reduced-motion: reduce) {
  .admin-detail {
    animation: none;
  }
}
// 아이콘이 없는 링크의 글자를 위 링크의 글자 시작선에 맞춘다.
.admin-sidebar nav a + a {
  padding-inline-start: 44px;
}
</style>
