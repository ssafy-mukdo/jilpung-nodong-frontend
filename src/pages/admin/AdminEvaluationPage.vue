<script setup lang="ts">
import { ArrowLeft, BarChart3, Info } from '@lucide/vue'
import { computed, nextTick, onMounted, useTemplateRef, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import type { listChatRooms } from '@/api/chatRoomApi'
import BrandSignature from '@/components/common/BrandSignature.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import { useKeepFocus } from '@/composables/useKeepFocus'
import {
  EVALUATION_CONTENT_MAX_LENGTH,
  type AdminEvaluationProvider,
  type EvaluationFaq,
  type EvaluationResult,
  type EvaluationSource,
  type EvaluationStatus,
} from '@/types/adminEvaluation'
import { useAdminEvaluation } from './composables/useAdminEvaluation'
import {
  costRoleLabel,
  decisionLabel,
  errorCodeLabel,
  evaluationStatusLabel,
  formatCostSaved,
  formatCount,
  formatGenerationTokens,
  formatKstDateTime,
  formatLatency,
  formatModelTokens,
  formatReductionPct,
  formatScore,
  formatSimilarity,
  formatUsdPer1000,
  responseTypeLabel,
  sourceTypeLabel,
} from './data/evaluationFormat'

// 값을 주지 않으면 실제 API를 조회한다. 개발용 미리보기만 mock을 넘긴다.
const props = defineProps<{
  provider?: AdminEvaluationProvider
  listRooms?: typeof listChatRooms
}>()
const route = useRoute()
const router = useRouter()
const preview = computed(() => route.name === 'admin-evaluation-preview')
const {
  rooms,
  roomsLoading,
  roomsError,
  roomsMoreFailed,
  roomsHasMore,
  roomId,
  content,
  contentLength,
  contentError,
  canCompare,
  comparing,
  compareError,
  fieldErrors,
  history,
  historyLoading,
  historyLoadingMore,
  historyError,
  historyMoreFailed,
  historyHasMore,
  detail,
  detailSource,
  selectedId,
  detailLoading,
  detailError,
  forbidden,
  loadRooms,
  loadMoreRooms,
  compare,
  refreshHistory,
  loadMoreHistory,
  retryHistory,
  openDetail,
  closeDetail,
} = useAdminEvaluation({ provider: props.provider, listRooms: props.listRooms })
const heading = useTemplateRef<globalThis.HTMLElement>('heading')
onMounted(() => heading.value?.focus({ preventScroll: true }))
// 화면을 연 뒤 관리자 권한이 회수되면 권한 안내로 바꾼다.
watch(forbidden, (value) => {
  if (value) void router.replace({ name: 'forbidden' })
})
const resultHeading = useTemplateRef<globalThis.HTMLElement>('resultHeading')
// 결과 영역이 이력 표보다 위에 있어, 불러온 뒤에는 초점을 결과로 옮긴다.
async function selectHistory(evaluationId: string, event: globalThis.Event) {
  // currentTarget은 await 뒤에 비므로 먼저 잡아 둔다.
  const trigger = event.currentTarget
  if (!(await openDetail(evaluationId))) return
  await nextTick()
  const active = globalThis.document.activeElement
  // 불러오는 동안 다른 곳으로 초점을 옮겼으면 그대로 둔다.
  if (active === trigger || active === globalThis.document.body) resultHeading.value?.focus()
}

// 끼워 넣거나 aria-busy 안에 둔 안내는 읽히지 않을 수 있어 바깥의 상시 status에서 알린다.
const roomsAnnouncement = computed(() =>
  roomsLoading.value && !rooms.value.length ? '상담방 목록을 불러오는 중입니다.' : '',
)
const resultAnnouncement = computed(() => {
  if (comparing.value)
    return '두 방식으로 답변을 만드는 중입니다. 최대 2분 30초가 걸릴 수 있습니다.'
  return detailLoading.value ? '저장된 결과를 불러오는 중입니다.' : ''
})
const historyAnnouncement = computed(() =>
  historyLoading.value ? '비교 이력을 불러오는 중입니다.' : '',
)

const keepFocus = useKeepFocus()
const roomSelect = useTemplateRef<globalThis.HTMLSelectElement>('roomSelect')
function pressRoomButton(load: () => unknown) {
  void keepFocus(() => roomSelect.value, load)
}
// 실행 버튼과 닫기 버튼은 누른 뒤 비활성화되거나 사라지므로 결과 제목으로 옮긴다.
function pressResultButton(action: () => unknown) {
  void keepFocus(() => resultHeading.value, action)
}
const historySection = useTemplateRef<globalThis.HTMLElement>('historySection')
const historyHeading = useTemplateRef<globalThis.HTMLElement>('historyHeading')
// 처음부터 다시 불러오면 누른 버튼이 사라지거나 비활성화되므로 이력 제목으로 옮긴다.
function reloadHistory(load: () => unknown) {
  void keepFocus(() => historyHeading.value, load)
}
// 누른 버튼이 사라지면 남은 버튼, 새로 붙은 첫 행, 이력 제목 순서로 옮긴다.
function appendHistory(load: () => unknown) {
  const firstNewRow = history.value.length
  void keepFocus(() => {
    const section = historySection.value
    return (
      section?.querySelector<globalThis.HTMLElement>(
        '.admin-feedback button, .eval-history__more',
      ) ??
      section?.querySelectorAll<globalThis.HTMLElement>('.eval-history__question')[firstNewRow] ??
      historyHeading.value
    )
  }, load)
}

const contentDescribedBy = computed(() =>
  [
    'eval-content-count',
    contentError.value && 'eval-content-error',
    fieldErrors.value.content && 'eval-content-server-error',
    'eval-notice',
  ]
    .filter(Boolean)
    .join(' '),
)
// 화살표는 읽어 주는 방식이 제각각이라 보이는 글과 읽어 줄 글을 따로 만든다.
// 좁은 화면에서는 화살표 뒤에서만 줄이 바뀌도록 각 값 안의 공백을 묶는다.
const unbroken = (value: string) => value.replace(/ /g, '\u00a0')
const arrowPair = (before: string, after: string) => ({
  shown: `${unbroken(before)}\u00a0→ ${unbroken(after)}`,
  spoken: `${before}에서 ${after}${after.endsWith('미만') ? '으로' : '로'}`,
})
const NO_CHANGE = '변동 없음'
const changeLabel = (rate: number, words: { down: string; up: string }) =>
  rate === 0 ? NO_CHANGE : formatReductionPct(rate, words)
// 일부 모델을 빼고 더한 총합에는 그 사실을 붙인다.
const summaryTotal = ({ cost }: EvaluationResult) =>
  cost?.hasUnpricedModel && cost.totalCostUsd != null
    ? `${formatUsdPer1000(cost.totalCostUsd)} (일부만 반영)`
    : formatUsdPer1000(cost?.totalCostUsd)
// 절감액과 절감률은 서버가 계산한 값만 쓰고 다시 계산하지 않는다.
const costSummary = computed(() => {
  if (!detail.value) return null
  const { baseline, optimized, comparison } = detail.value
  const before = baseline.cost?.totalCostUsd
  const after = optimized.cost?.totalCostUsd
  const saved = comparison?.costSavedUsd
  const rate = comparison?.costReductionPct
  const noCost = baseline.cost == null && optimized.cost == null
  const unpriced = Boolean(baseline.cost?.hasUnpricedModel || optimized.cost?.hasUnpricedModel)
  // 계산하지 못한 모델이 있으면 비교 값이 와도 절감률이 부풀려질 수 있어 비교하지 않는다.
  const missing = before == null || after == null || saved == null || rate == null
  // 유한하지 않은 비율은 표시할 수 없으므로 비교 불가로 둔다.
  if (unpriced || missing || !Number.isFinite(rate)) {
    return {
      change: null,
      // 빈 문자열이면 비용 정보가 아예 없는 응답이다.
      totals: noCost
        ? ''
        : `1,000건당 금액: 기준 방식 ${summaryTotal(baseline)}, 개선 방식 ${summaryTotal(optimized)}`,
      unpriced,
    }
  }
  const label = saved ? changeLabel(rate, { down: '절감', up: '증가' }) : NO_CHANGE
  const unchanged = label === NO_CHANGE
  return {
    change: {
      ...arrowPair(formatUsdPer1000(before), formatUsdPer1000(after)),
      label,
      increased: !unchanged && rate < 0,
      note: unchanged ? '1,000건당 기준' : `1,000건당 기준, ${formatCostSaved(saved)}`,
    },
    totals: '',
    unpriced,
  }
})
// 응답 시간은 양쪽 값과 서버가 계산한 비율이 모두 있을 때만 비교한다.
const latencySummary = computed(() => {
  if (!detail.value) return null
  const { baseline, optimized, comparison } = detail.value
  const rate = comparison?.latencyReductionPct
  const missing = baseline.latencyMs == null || optimized.latencyMs == null || rate == null
  if (missing || !Number.isFinite(rate)) return { change: null }
  return {
    change: {
      ...arrowPair(formatLatency(baseline.latencyMs), formatLatency(optimized.latencyMs)),
      label: changeLabel(rate, { down: '단축', up: '증가' }),
    },
  }
})
const cards = computed(() =>
  detail.value
    ? [
        { key: 'baseline', title: '기준 방식 (Baseline)', result: detail.value.baseline },
        { key: 'optimized', title: '개선 방식 (Optimized)', result: detail.value.optimized },
      ]
    : [],
)
const metricRows = (result: EvaluationResult) => [
  ['응답 시간', formatLatency(result.latencyMs)],
  ['생성 LLM 호출 수', formatCount(result.llmCallCount)],
]
// 비용을 주기 전 서버의 응답은 생성 LLM 토큰만 한 줄로 남긴다.
const legacyTokens = ({ inputTokens, outputTokens }: EvaluationResult) =>
  inputTokens == null || outputTokens == null
    ? ''
    : `생성 LLM 토큰 ${formatGenerationTokens(inputTokens, outputTokens)} (입력 ${formatCount(inputTokens)}, 출력 ${formatCount(outputTokens)})`
const faqRows = (faq: EvaluationFaq) => [
  ['검색 1위 유사도', formatSimilarity(faq.topSimilarity)],
  ['선택 FAQ', faq.selectedFaqId == null ? '—' : `#${faq.selectedFaqId}`],
  ['판정', decisionLabel(faq.decisionStatus)],
  ['판정 점수', formatScore(faq.decisionScore)],
  ['FAQ 판정 호출 수', formatCount(faq.decisionCalls)],
]
// 값이 없는 항목은 줄에서 빼고, FAQ 출처처럼 둘 다 없으면 줄을 만들지 않는다.
const sourceMeta = ({ docNo, answeredAt }: EvaluationSource) =>
  [docNo && `문서번호 ${docNo}`, answeredAt && `답변일 ${answeredAt}`].filter(Boolean).join(', ')
const statusClass = (status: EvaluationStatus) => `admin-status--${status.toLowerCase()}`
</script>

<template>
  <div class="admin-page">
    <a class="admin-page__skip" href="#admin-main">답변 비교 본문으로 이동</a>
    <aside class="admin-sidebar" aria-label="관리자 메뉴">
      <BrandSignature compact />
      <nav aria-label="관리자 화면">
        <RouterLink :to="{ name: preview ? 'admin-preview' : 'admin' }"
          ><BarChart3 :size="20" aria-hidden="true" />관리자 통계</RouterLink
        >
        <RouterLink
          :to="{ name: preview ? 'admin-evaluation-preview' : 'admin-evaluations' }"
          aria-current="page"
          class="admin-sidebar__selected"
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
        <div>
          <h1 ref="heading" tabindex="-1">답변 비교</h1>
          <p>같은 질문을 두 방식으로 실행해 답변과 지표를 비교합니다.</p>
        </div>
      </header>
      <p v-if="preview" class="admin-notice">
        <Info :size="18" aria-hidden="true" /><span
          ><strong>모의 데이터</strong> 개발 서버에서 확인하는 미리보기입니다. 백엔드 연결 없이
          동작합니다.</span
        >
      </p>

      <p class="admin-sr-only" role="status">{{ roomsAnnouncement }}</p>
      <section class="eval-section" aria-labelledby="eval-form-heading">
        <div class="eval-section__heading">
          <h2 id="eval-form-heading">새 비교</h2>
        </div>
        <form class="eval-form" novalidate @submit.prevent="pressResultButton(compare)">
          <div class="eval-field">
            <label for="eval-room">상담방</label>
            <select
              id="eval-room"
              ref="roomSelect"
              v-model="roomId"
              :disabled="comparing"
              :aria-invalid="fieldErrors.roomId ? true : undefined"
              :aria-describedby="fieldErrors.roomId ? 'eval-room-error' : undefined"
            >
              <option :value="null" disabled>상담방을 선택해 주세요.</option>
              <option v-for="room in rooms" :key="room.roomId" :value="room.roomId">
                {{ room.title }}
              </option>
            </select>
            <p v-if="fieldErrors.roomId" id="eval-room-error" class="admin-error" role="alert">
              {{ fieldErrors.roomId }}
            </p>
            <p v-if="roomsAnnouncement" class="eval-hint" aria-hidden="true">
              {{ roomsAnnouncement }}
            </p>
            <p v-if="roomsError" class="admin-error" role="alert">{{ roomsError }}</p>
            <BaseButton
              v-if="roomsError && !roomsMoreFailed"
              variant="secondary"
              :disabled="comparing"
              @click="pressRoomButton(loadRooms)"
              >상담방 다시 불러오기</BaseButton
            >
            <p v-if="!roomsLoading && !roomsError && !rooms.length" class="eval-hint">
              먼저 상담 화면에서 상담방을 만들어 주세요.
              <RouterLink :to="{ name: 'chat' }">상담 화면으로 이동</RouterLink>
            </p>
            <BaseButton
              v-if="roomsHasMore"
              variant="secondary"
              :loading="roomsLoading"
              :disabled="comparing"
              @click="pressRoomButton(loadMoreRooms)"
              >상담방 더 보기</BaseButton
            >
          </div>
          <div class="eval-field">
            <label for="eval-content">질문</label>
            <textarea
              id="eval-content"
              v-model="content"
              rows="5"
              :disabled="comparing"
              :aria-invalid="contentError || fieldErrors.content ? true : undefined"
              :aria-describedby="contentDescribedBy"
            ></textarea>
            <p
              id="eval-content-count"
              class="eval-hint"
              :class="{ 'eval-hint--over': contentLength > EVALUATION_CONTENT_MAX_LENGTH }"
            >
              {{ formatCount(contentLength) }} / {{ formatCount(EVALUATION_CONTENT_MAX_LENGTH) }}
            </p>
            <p v-if="contentError" id="eval-content-error" class="admin-error" role="alert">
              {{ contentError }}
            </p>
            <p
              v-if="fieldErrors.content"
              id="eval-content-server-error"
              class="admin-error"
              role="alert"
            >
              {{ fieldErrors.content }}
            </p>
          </div>
          <p id="eval-notice" class="eval-hint">
            모델 호출 비용이 발생하며 질문과 답변은 비교 이력에 저장됩니다. 개인정보를 입력하지
            마세요.
          </p>
          <BaseButton type="submit" :disabled="!canCompare">비교 실행</BaseButton>
          <p v-if="compareError" class="admin-error" role="alert">{{ compareError }}</p>
        </form>
      </section>

      <p class="admin-sr-only" role="status">{{ resultAnnouncement }}</p>
      <section
        class="eval-section"
        aria-labelledby="eval-result-heading"
        :aria-busy="comparing || detailLoading"
      >
        <div class="eval-section__heading">
          <h2 id="eval-result-heading" ref="resultHeading" tabindex="-1">비교 결과</h2>
          <template v-if="detail && detailSource === 'history' && !comparing">
            <span class="eval-hint">이력에서 불러온 결과</span>
            <BaseButton variant="secondary" @click="pressResultButton(closeDetail)"
              >닫기</BaseButton
            >
          </template>
        </div>
        <p v-if="detailError" class="admin-error" role="alert">{{ detailError }}</p>
        <p v-if="resultAnnouncement" class="admin-feedback" aria-hidden="true">
          {{ resultAnnouncement }}
        </p>
        <template v-else-if="detail">
          <div class="eval-question">
            <p class="eval-question__content">{{ detail.content }}</p>
            <dl class="eval-question__meta">
              <div>
                <dt>실행 시각 (KST)</dt>
                <dd>{{ formatKstDateTime(detail.createdAt) }}</dd>
              </div>
              <div>
                <dt>전체 상태</dt>
                <dd>
                  <span class="admin-status" :class="statusClass(detail.status)">{{
                    evaluationStatusLabel(detail.status)
                  }}</span>
                </dd>
              </div>
            </dl>
          </div>
          <section class="eval-summary" aria-labelledby="eval-summary-heading">
            <h3 id="eval-summary-heading">비교 요약</h3>
            <dl>
              <div v-if="costSummary">
                <dt>비용</dt>
                <dd class="eval-summary__cost">
                  <template v-if="costSummary.change">
                    <p
                      class="eval-summary__saved"
                      :class="{ 'eval-summary__saved--increased': costSummary.change.increased }"
                    >
                      <span class="eval-summary__chunk eval-summary__chunk--pair">
                        <span aria-hidden="true">{{ costSummary.change.shown }}</span>
                        <span class="admin-sr-only">{{ costSummary.change.spoken }}</span>
                      </span>
                      <span class="eval-summary__chunk">{{ costSummary.change.label }}</span>
                    </p>
                    <p class="eval-hint">{{ costSummary.change.note }}</p>
                  </template>
                  <p v-else-if="costSummary.totals" class="eval-summary__saved">비교 불가</p>
                  <p v-else>비용 정보 없음</p>
                  <p v-if="costSummary.unpriced" class="eval-hint">
                    비용을 계산하지 못한 모델이 있어 절감액을 비교하지 않습니다.
                  </p>
                  <p v-if="costSummary.totals" class="eval-summary__totals">
                    {{ costSummary.totals }}
                  </p>
                </dd>
              </div>
              <div v-if="latencySummary">
                <dt>응답 시간</dt>
                <dd>
                  <p v-if="latencySummary.change" class="eval-summary__latency">
                    <span class="eval-summary__chunk eval-summary__chunk--pair">
                      <span aria-hidden="true">{{ latencySummary.change.shown }}</span>
                      <span class="admin-sr-only">{{ latencySummary.change.spoken }}</span>
                    </span>
                    <span class="eval-summary__chunk">{{ latencySummary.change.label }}</span>
                  </p>
                  <p v-else>비교 불가</p>
                </dd>
              </div>
            </dl>
            <p class="eval-hint">
              비용은 모델의 공식 정가와 측정된 토큰으로 계산한 추정값이며 실제 청구 금액과 다를 수
              있습니다. 자료 검색 도구가 쓰는 임베딩 비용은 양쪽 모두 포함하지 않습니다. 모델명과
              단가는 조회 시점의 설정을 따르므로 지난 이력은 실행 당시와 다를 수 있습니다.
            </p>
            <p v-if="costSummary?.change || costSummary?.totals" class="eval-hint">
              금액은 이번 실행 1건의 비용을 1,000건으로 환산한 값입니다.
            </p>
          </section>
          <div class="eval-cards">
            <article
              v-for="card in cards"
              :key="card.key"
              class="eval-card"
              :aria-labelledby="`eval-card-${card.key}`"
            >
              <header>
                <h3 :id="`eval-card-${card.key}`">{{ card.title }}</h3>
                <span class="admin-status" :class="statusClass(card.result.status)">{{
                  evaluationStatusLabel(card.result.status)
                }}</span>
              </header>
              <dl class="eval-metrics">
                <div>
                  <dt>응답 경로</dt>
                  <dd>{{ responseTypeLabel(card.result.responseType) }}</dd>
                </div>
              </dl>
              <div v-if="card.result.status === 'FAILED'" class="eval-card__failure">
                <p>이 방식은 답변을 만들지 못했습니다.</p>
                <dl class="eval-metrics">
                  <div>
                    <dt>실패 사유</dt>
                    <dd>{{ errorCodeLabel(card.result.errorCode) }}</dd>
                  </div>
                  <div>
                    <dt>오류 코드</dt>
                    <dd>{{ card.result.errorCode ?? '—' }}</dd>
                  </div>
                </dl>
              </div>
              <p v-else class="eval-card__answer">{{ card.result.answer ?? '—' }}</p>
              <h4>출처</h4>
              <ul v-if="card.result.sources.length" class="eval-sources">
                <li v-for="source in card.result.sources" :key="`${source.type}-${source.id}`">
                  <p>
                    <span class="admin-status">{{ sourceTypeLabel(source.type) }}</span>
                    {{ source.title }}
                  </p>
                  <p v-if="sourceMeta(source)" class="eval-hint">{{ sourceMeta(source) }}</p>
                </li>
              </ul>
              <p v-else class="eval-hint">출처가 없습니다.</p>
              <h4>비용</h4>
              <template v-if="card.result.cost">
                <p class="eval-hint">1,000건당 비용</p>
                <p class="eval-cost__total">
                  {{ formatUsdPer1000(card.result.cost.totalCostUsd) }}
                </p>
                <ul v-if="card.result.cost.models.length" class="eval-cost__models">
                  <li v-for="row in card.result.cost.models" :key="`${row.role}-${row.model}`">
                    <p class="eval-cost__name">
                      {{ costRoleLabel(row.role) }}
                      <span>{{ row.model }}</span>
                    </p>
                    <p class="eval-cost__amount">
                      {{ row.costUsd == null ? '비용 미산정' : formatUsdPer1000(row.costUsd) }}
                    </p>
                    <p class="eval-hint">{{ formatModelTokens(row) }}</p>
                  </li>
                </ul>
                <p v-if="card.result.cost.hasUnpricedModel" class="eval-hint">
                  {{
                    card.result.cost.totalCostUsd == null
                      ? '비용을 계산하지 못한 모델이 있어 총합을 구하지 못했습니다.'
                      : '비용을 계산하지 못한 모델이 있어 총합은 일부만 반영한 값입니다.'
                  }}
                </p>
                <p v-if="!card.result.cost.models.length" class="eval-hint">
                  모델별 내역이 없습니다.
                </p>
              </template>
              <template v-else>
                <p class="eval-hint">비용 정보 없음</p>
                <p v-if="legacyTokens(card.result)" class="eval-hint">
                  {{ legacyTokens(card.result) }}
                </p>
              </template>
              <h4>지표</h4>
              <dl class="eval-metrics">
                <div v-for="[label, value] in metricRows(card.result)" :key="label">
                  <dt>{{ label }}</dt>
                  <dd>{{ value }}</dd>
                </div>
              </dl>
              <template v-if="card.result.faq">
                <h4>FAQ 지표</h4>
                <dl class="eval-metrics">
                  <div v-for="[label, value] in faqRows(card.result.faq)" :key="label">
                    <dt>{{ label }}</dt>
                    <dd>{{ value }}</dd>
                  </div>
                </dl>
              </template>
            </article>
          </div>
        </template>
        <p v-else class="eval-hint">
          비교를 실행하거나 이력에서 항목을 선택하면 결과가 여기에 표시됩니다.
        </p>
      </section>

      <p class="admin-sr-only" role="status">{{ historyAnnouncement }}</p>
      <section ref="historySection" class="eval-section" aria-labelledby="eval-history-heading">
        <div class="eval-section__heading">
          <h2 id="eval-history-heading" ref="historyHeading" tabindex="-1">내 비교 이력</h2>
          <BaseButton
            v-if="!historyError || historyMoreFailed"
            variant="secondary"
            :disabled="comparing || historyLoading"
            @click="reloadHistory(refreshHistory)"
            >새로고침</BaseButton
          >
        </div>
        <div v-if="historyError" class="admin-feedback" role="alert">
          <p>{{ historyError }}</p>
          <BaseButton
            variant="secondary"
            :disabled="comparing"
            @click="historyMoreFailed ? appendHistory(retryHistory) : reloadHistory(retryHistory)"
            >다시 시도</BaseButton
          >
        </div>
        <p v-if="historyAnnouncement" class="eval-hint" aria-hidden="true">
          {{ historyAnnouncement }}
        </p>
        <p v-else-if="!historyError && !history.length" class="eval-hint">
          아직 비교 이력이 없습니다.
        </p>
        <div v-if="history.length" class="admin-table-scroll">
          <table class="admin-table" aria-labelledby="eval-history-heading">
            <thead>
              <tr>
                <th scope="col">실행 시각 (KST)</th>
                <th scope="col">질문</th>
                <th scope="col">상태</th>
                <th scope="col">개선 방식 응답 경로</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in history"
                :key="row.evaluationId"
                :class="{ 'is-selected': row.evaluationId === selectedId }"
              >
                <td class="eval-history__time">{{ formatKstDateTime(row.createdAt) }}</td>
                <th scope="row">
                  <button
                    type="button"
                    class="eval-history__question"
                    :disabled="comparing"
                    :aria-current="row.evaluationId === selectedId ? 'true' : undefined"
                    @click="selectHistory(row.evaluationId, $event)"
                  >
                    {{ row.content }}
                  </button>
                </th>
                <td>
                  <span class="admin-status" :class="statusClass(row.status)">{{
                    evaluationStatusLabel(row.status)
                  }}</span>
                </td>
                <td>{{ responseTypeLabel(row.optimizedResponseType) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <BaseButton
          v-if="historyHasMore"
          class="eval-history__more"
          variant="secondary"
          :loading="historyLoadingMore"
          :disabled="comparing"
          @click="appendHistory(loadMoreHistory)"
          >더 보기</BaseButton
        >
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
  .base-button {
    --control-height: 44px;
  }
}
.admin-header {
  h1 {
    margin: 0;
    color: var(--brand-navy);
    font-size: 2rem;
    letter-spacing: -0.025em;
  }
  p {
    margin: 8px 0 0;
    color: var(--text-secondary);
    font-size: var(--type-label);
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
h4,
p,
ul,
dl,
dd {
  margin: 0;
}
h2 {
  font-size: 1.125rem;
}
h3,
h4 {
  font-size: var(--type-label);
}
dt {
  color: var(--text-secondary);
  font-size: var(--type-caption);
}
.admin-error {
  inline-size: 100%;
  color: var(--danger);
  font-size: var(--type-label);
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
.eval-section {
  margin-block-start: var(--space-8);
}
.eval-section__heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
  margin-block-end: var(--space-4);
  h2 {
    margin-inline-end: auto;
  }
}
.eval-form,
.eval-field {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  justify-items: start;
}
.eval-form {
  gap: var(--space-4);
  padding: var(--space-6);
  border: 1px solid var(--border);
  border-radius: var(--radius-panel);
  background: var(--sidebar);
}
.eval-field {
  inline-size: 100%;
  gap: var(--space-2);
}
label {
  font-size: var(--type-caption);
  font-weight: 600;
}
select,
textarea {
  inline-size: 100%;
  min-inline-size: 0;
  min-block-size: 44px;
  border: 1px solid var(--outline);
  border-radius: var(--radius-control);
  // 축약형은 전역 select의 화살표와 오른쪽 자리를 덮어쓴다.
  padding-block: 8px;
  padding-inline-start: 12px;
  background-color: var(--surface);
  color: var(--text-primary);
  font-size: var(--type-label);
  &[aria-invalid='true'] {
    border-color: var(--danger);
  }
  &:disabled {
    background-color: var(--background);
    color: var(--text-muted);
    cursor: not-allowed;
  }
}
textarea {
  padding-inline-end: 12px;
  resize: vertical;
}
.eval-hint {
  color: var(--text-secondary);
  font-size: var(--type-caption);
  &--over {
    color: var(--danger);
  }
}
.eval-question,
.eval-card {
  border: 1px solid var(--border);
  border-radius: var(--radius-panel);
  padding: var(--space-6);
  background: var(--surface);
}
.eval-question__content {
  white-space: pre-wrap;
  font-weight: 600;
}
.eval-question__meta {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-6);
  margin-block-start: var(--space-3);
  div {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
}
.eval-summary {
  margin-block-start: var(--space-4);
  border-radius: var(--radius-panel);
  padding: var(--space-6);
  background: var(--sidebar);
  dl {
    display: grid;
    gap: var(--space-4);
    margin-block: var(--space-3);
  }
  dd {
    color: var(--brand-navy);
    font-size: var(--type-title);
    font-weight: 700;
  }
}
.eval-summary__cost {
  display: grid;
  gap: var(--space-2);
  .eval-hint {
    font-weight: 400;
  }
}
.eval-summary__saved,
.eval-summary__latency {
  display: flex;
  flex-wrap: wrap;
  column-gap: var(--space-3);
}
.eval-summary__saved {
  font-size: var(--type-heading);
  &--increased {
    color: var(--danger);
  }
}
// 비율은 한 덩어리로 두고, 금액 쌍은 자리가 모자랄 때만 화살표 뒤에서 줄을 바꾼다.
.eval-summary__chunk {
  position: relative;
  white-space: nowrap;
  &--pair {
    white-space: normal;
  }
}
.eval-summary__totals {
  color: var(--text-secondary);
  font-size: var(--type-label);
  font-weight: 400;
}
.eval-cards {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-4);
  margin-block-start: var(--space-4);
}
.eval-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  min-inline-size: 0;
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
  }
}
.eval-card__answer {
  white-space: pre-wrap;
}
.eval-card__failure {
  display: grid;
  gap: var(--space-3);
  border-radius: var(--radius-control);
  padding: var(--space-4);
  background: #f7e8e8;
  color: var(--danger);
}
.eval-sources {
  display: grid;
  gap: var(--space-3);
  padding: 0;
  list-style: none;
}
.eval-cost__total {
  color: var(--brand-navy);
  font-size: var(--type-title);
  font-weight: 700;
}
.eval-cost__models {
  display: grid;
  gap: var(--space-3);
  padding: 0;
  list-style: none;
  li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    column-gap: var(--space-3);
    font-size: var(--type-label);
  }
  .eval-hint {
    grid-column: 1 / -1;
  }
}
.eval-cost__name {
  overflow-wrap: anywhere;
  span {
    margin-inline-start: var(--space-2);
    color: var(--text-secondary);
  }
}
.eval-cost__amount {
  font-weight: 600;
  text-align: end;
}
.eval-metrics {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(7.5rem, 1fr));
  gap: var(--space-3) var(--space-4);
}
.admin-table-scroll {
  min-inline-size: 0;
  max-inline-size: 100%;
  overflow: auto;
  scrollbar-color: var(--outline) var(--sidebar);
  border: 1px solid var(--border);
  border-radius: var(--radius-panel);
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
  tbody tr.is-selected {
    background: var(--selected);
  }
}
.eval-history__time {
  white-space: nowrap;
}
.eval-history__question {
  display: block;
  inline-size: clamp(10rem, 30vw, 24rem);
  min-block-size: 44px;
  overflow: hidden;
  border: 0;
  padding: 0;
  background: none;
  color: var(--brand-blue);
  text-align: start;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
  &:disabled {
    color: var(--text-muted);
    cursor: not-allowed;
  }
}
.eval-history__more {
  margin-block-start: var(--space-4);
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
}
@media (max-width: 767px) {
  .eval-cards {
    grid-template-columns: minmax(0, 1fr);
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
    h1 {
      font-size: 1.65rem;
    }
  }
}
// 아이콘이 없는 링크의 글자를 위 링크의 글자 시작선에 맞춘다.
.admin-sidebar nav a + a {
  padding-inline-start: 44px;
}
</style>
