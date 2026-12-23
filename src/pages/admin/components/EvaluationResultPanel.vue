<script setup lang="ts">
import { ChevronDown, X } from '@lucide/vue'
import { computed, useTemplateRef, watch } from 'vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import type {
  EvaluationDetail,
  EvaluationFaq,
  EvaluationResult,
  EvaluationSource,
  EvaluationStatus,
} from '@/types/adminEvaluation'
import {
  changeLabel,
  costOutcome,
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
  formatScore,
  formatSimilarity,
  formatUsdPer1000,
  responseTypeLabel,
  sourceTypeLabel,
} from '../data/evaluationFormat'

const props = defineProps<{
  open: boolean
  detail: EvaluationDetail | null
  loading: boolean
  error: string
  retryable: boolean
}>()
const emit = defineEmits<{ close: []; retry: [] }>()

const dialog = useTemplateRef<globalThis.HTMLDialogElement>('dialog')
const heading = useTemplateRef<globalThis.HTMLElement>('heading')
const body = useTemplateRef<globalThis.HTMLElement>('body')
watch(
  [dialog, () => props.open],
  ([element, open]) => {
    if (!element || element.open === open) return
    if (!open) return element.close()
    element.showModal()
    if (body.value) body.value.scrollTop = 0
    heading.value?.focus({ preventScroll: true })
  },
  { flush: 'post' },
)
// Esc가 cancel 없이 바로 닫는 브라우저 동작에도 화면 상태를 맞춘다.
function handleClose() {
  if (!dialog.value?.open && props.open) emit('close')
}
// 안에서 끌기 시작해 배경에서 놓아도 click은 dialog가 받으므로 누른 곳도 본다.
let pressedBackdrop = false
function handlePointerDown(event: globalThis.Event) {
  pressedBackdrop = event.target === dialog.value
}
function handleClick(event: globalThis.Event) {
  if (pressedBackdrop && event.target === dialog.value) emit('close')
}
// 다시 시도 버튼은 누르면 사라지므로 제목으로 먼저 옮긴다.
function retry() {
  heading.value?.focus({ preventScroll: true })
  emit('retry')
}

// 화살표는 읽어 주는 방식이 제각각이라 보이는 글과 읽어 줄 글을 따로 만든다.
// 좁은 화면에서는 화살표 뒤에서만 줄이 바뀌도록 각 값 안의 공백을 묶는다.
const unbroken = (value: string) => value.replace(/ /g, '\u00a0')
const arrowPair = (before: string, after: string) => ({
  shown: `${unbroken(before)}\u00a0→ ${unbroken(after)}`,
  spoken: `${before}에서 ${after}${after.endsWith('미만') ? '으로' : '로'}`,
})
// 일부 모델을 빼고 더한 총합에는 그 사실을 붙인다.
const summaryTotal = ({ cost }: EvaluationResult) =>
  cost?.hasUnpricedModel && cost.totalCostUsd != null
    ? `${formatUsdPer1000(cost.totalCostUsd)} (일부만 반영)`
    : formatUsdPer1000(cost?.totalCostUsd)
const costSummary = computed(() => {
  if (!props.detail) return null
  const { baseline, optimized, comparison } = props.detail
  const noCost = baseline.cost == null && optimized.cost == null
  const unpriced = Boolean(baseline.cost?.hasUnpricedModel || optimized.cost?.hasUnpricedModel)
  const { kind, label } = costOutcome(props.detail)
  if (kind === 'unavailable') {
    return {
      change: null,
      // 빈 문자열이면 비용 정보가 아예 없는 응답이다.
      totals: noCost
        ? ''
        : `1,000건당 금액: 기준 방식 ${summaryTotal(baseline)}, 개선 방식 ${summaryTotal(optimized)}`,
      unpriced,
    }
  }
  return {
    change: {
      ...arrowPair(
        formatUsdPer1000(baseline.cost?.totalCostUsd),
        formatUsdPer1000(optimized.cost?.totalCostUsd),
      ),
      label,
      kind,
      note:
        kind === 'same'
          ? '1,000건당 기준'
          : `1,000건당 기준, ${formatCostSaved(comparison?.costSavedUsd)}`,
    },
    totals: '',
    unpriced,
  }
})
// 응답 시간은 양쪽 값과 서버가 계산한 비율이 모두 있을 때만 비교한다.
const latencySummary = computed(() => {
  if (!props.detail) return null
  const { baseline, optimized, comparison } = props.detail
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
  props.detail
    ? [
        { key: 'baseline', title: '기준 방식 (Baseline)', result: props.detail.baseline },
        { key: 'optimized', title: '개선 방식 (Optimized)', result: props.detail.optimized },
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
  <dialog
    ref="dialog"
    class="eval-result"
    aria-labelledby="eval-result-heading"
    @cancel.prevent="emit('close')"
    @close="handleClose"
    @pointerdown="handlePointerDown"
    @click="handleClick"
  >
    <header class="eval-result__header">
      <h2 id="eval-result-heading" ref="heading" tabindex="-1">비교 결과</h2>
      <button
        type="button"
        class="eval-result__close"
        aria-label="닫기"
        title="닫기"
        @click="emit('close')"
      >
        <X :size="20" aria-hidden="true" />
      </button>
    </header>
    <!-- 모달 바깥은 읽히지 않아 안에 상시 status를 둔다. -->
    <p class="admin-sr-only" role="status">
      {{ loading ? '저장된 결과를 불러오는 중입니다.' : '' }}
    </p>
    <div ref="body" class="eval-result__body" :aria-busy="loading">
      <p v-if="loading" class="admin-feedback" aria-hidden="true">
        저장된 결과를 불러오는 중입니다.
      </p>
      <div v-else-if="error" class="admin-feedback" role="alert">
        <p>{{ error }}</p>
        <BaseButton v-if="retryable" variant="secondary" @click="retry">다시 시도</BaseButton>
      </div>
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
                  <p class="eval-summary__saved">
                    <span class="eval-summary__pair">
                      <span aria-hidden="true">{{ costSummary.change.shown }}</span>
                      <span class="admin-sr-only">{{ costSummary.change.spoken }}</span>
                    </span>
                    <span
                      class="eval-summary__badge"
                      :class="`eval-summary__badge--${costSummary.change.kind}`"
                      >{{ costSummary.change.label }}</span
                    >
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
                  <span class="eval-summary__pair">
                    <span aria-hidden="true">{{ latencySummary.change.shown }}</span>
                    <span class="admin-sr-only">{{ latencySummary.change.spoken }}</span>
                  </span>
                  <span class="eval-summary__badge">{{ latencySummary.change.label }}</span>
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
            <div class="eval-card__reply">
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
            </div>
            <div class="eval-card__figures">
              <div class="eval-card__group">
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
              </div>
              <div class="eval-card__group">
                <h4>지표</h4>
                <dl class="eval-metrics">
                  <div v-for="[label, value] in metricRows(card.result)" :key="label">
                    <dt>{{ label }}</dt>
                    <dd>{{ value }}</dd>
                  </div>
                </dl>
              </div>
              <div v-if="card.result.faq" class="eval-card__group">
                <h4>FAQ 지표</h4>
                <dl class="eval-metrics">
                  <div v-for="[label, value] in faqRows(card.result.faq)" :key="label">
                    <dt>{{ label }}</dt>
                    <dd>{{ value }}</dd>
                  </div>
                </dl>
              </div>
            </div>
            <!-- 다른 이력을 열면 다시 접히도록 key를 준다. -->
            <details
              v-if="card.result.sources.length"
              :key="detail.evaluationId"
              class="eval-card__sources"
            >
              <summary>
                출처 {{ card.result.sources.length }}건<ChevronDown :size="16" aria-hidden="true" />
              </summary>
              <ul class="eval-sources">
                <li v-for="source in card.result.sources" :key="`${source.type}-${source.id}`">
                  <p>
                    <span class="admin-status">{{ sourceTypeLabel(source.type) }}</span>
                    {{ source.title }}
                  </p>
                  <p v-if="sourceMeta(source)" class="eval-hint">{{ sourceMeta(source) }}</p>
                </li>
              </ul>
            </details>
            <p v-else class="eval-card__sources eval-card__sources--empty eval-hint">
              출처가 없습니다.
            </p>
          </article>
        </div>
      </template>
    </div>
  </dialog>
</template>

<style scoped lang="scss">
.eval-result {
  position: fixed;
  inset: 0 0 0 auto;
  inline-size: min(920px, 100%);
  max-inline-size: 100%;
  block-size: 100dvh;
  max-block-size: 100dvh;
  margin: 0 0 0 auto;
  border: 0;
  border-inline-start: 1px solid var(--border);
  padding: 0;
  overflow: hidden;
  background: var(--background);
  color: var(--text-primary);
  // 닫히는 동안에는 [open]이 없어 방향은 여기서 정한다.
  flex-direction: column;
  translate: 100% 0;
  transition:
    translate var(--motion-normal) var(--motion-ease),
    display var(--motion-normal) allow-discrete,
    overlay var(--motion-normal) allow-discrete;
  .base-button {
    --control-height: 44px;
  }

  &::backdrop {
    background: color-mix(in srgb, var(--brand-navy) 40%, transparent);
    opacity: 0;
    transition:
      opacity var(--motion-normal) var(--motion-ease),
      display var(--motion-normal) allow-discrete,
      overlay var(--motion-normal) allow-discrete;
  }

  &:not([open]),
  &:not([open])::backdrop {
    pointer-events: none;
  }

  &[open] {
    display: flex;
    translate: none;

    &::backdrop {
      opacity: 1;
    }
  }
}

@starting-style {
  .eval-result[open] {
    translate: 100% 0;

    &::backdrop {
      opacity: 0;
    }
  }
}

.eval-result__header {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
  padding: var(--space-3) var(--space-6);
  border-block-end: 1px solid var(--border);
}
.eval-result__close {
  display: grid;
  flex: none;
  place-items: center;
  inline-size: 44px;
  block-size: 44px;
  border: 0;
  border-radius: var(--radius-control);
  padding: 0;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
  &:hover {
    background: var(--sidebar);
    color: var(--text-primary);
  }
  &:focus-visible {
    outline: 2px solid var(--brand-blue);
    outline-offset: 2px;
  }
}
.eval-result__body {
  container-type: inline-size;
  flex: 1;
  min-block-size: 0;
  overflow: auto;
  overscroll-behavior: contain;
  padding: var(--space-6);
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
.eval-hint {
  color: var(--text-secondary);
  font-size: var(--type-caption);
}
.eval-question,
.eval-card {
  border: 1px solid var(--border);
  border-radius: var(--radius-panel);
  background: var(--surface);
}
.eval-question {
  padding: var(--space-6);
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
  align-items: center;
  gap: var(--space-1) var(--space-3);
}
.eval-summary__saved {
  font-size: var(--type-heading);
}
// 비율은 한 덩어리로 두고, 금액 쌍은 자리가 모자랄 때만 화살표 뒤에서 줄을 바꾼다.
.eval-summary__pair {
  position: relative;
}
// 옆의 금액과 섞여 읽히지 않게 이력 표와 같은 색 배지로 나눈다.
.eval-summary__badge {
  border-radius: 5px;
  padding: 4px 12px;
  background: var(--border);
  color: var(--text-secondary);
  font-size: var(--type-label);
  white-space: nowrap;
  .eval-summary__saved & {
    font-size: var(--type-title);
  }
  &--saved {
    background: var(--selected);
    color: var(--selected-text);
  }
  &--loss {
    background: #f7e8e8;
    color: var(--danger);
  }
}
.eval-summary__totals {
  color: var(--text-secondary);
  font-size: var(--type-label);
  font-weight: 400;
}
.eval-cards {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--space-4);
  margin-block-start: var(--space-4);
}
@container (min-width: 680px) {
  .eval-cards {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
// 머리글, 답변, 수치, 출처의 시작선을 두 카드가 함께 쓴다.
.eval-card {
  display: grid;
  grid-row: span 4;
  grid-template-rows: subgrid;
  grid-template-columns: minmax(0, 1fr);
  row-gap: 0;
  min-inline-size: 0;
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    padding: var(--space-6) var(--space-6) var(--space-4);
  }
}
.eval-card__reply,
.eval-card__group {
  display: grid;
  align-content: start;
  gap: var(--space-4);
}
.eval-card__reply {
  padding: 0 var(--space-6) var(--space-6);
}
.eval-card__figures {
  border-block: 1px solid var(--border);
  padding: var(--space-6);
  background: var(--background);
}
.eval-card__group + .eval-card__group {
  margin-block-start: var(--space-4);
  border-block-start: 1px solid var(--border);
  padding-block-start: var(--space-4);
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
.eval-card__sources {
  padding: var(--space-2) var(--space-6);
  summary {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-block-size: 44px;
    color: var(--selected-text);
    font-size: var(--type-label);
    cursor: pointer;
    &::-webkit-details-marker {
      display: none;
    }
    svg {
      margin-inline-start: auto;
      transition: rotate var(--motion-normal) var(--motion-ease);
    }
  }
  &[open] summary svg {
    rotate: 180deg;
  }
  &--empty {
    display: flex;
    align-items: center;
    min-block-size: 44px;
  }
}
.eval-sources {
  display: grid;
  gap: var(--space-3);
  padding: var(--space-2) 0 0;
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
.admin-sr-only {
  position: absolute;
  inset-block-start: 0;
  inset-inline-start: 0;
  inline-size: 1px;
  block-size: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
@media (max-width: 767px) {
  .eval-result__header {
    padding-inline: var(--space-4);
  }
  .eval-result__body {
    padding: var(--space-4);
  }
}
@media (prefers-reduced-motion: reduce) {
  .eval-result,
  .eval-result::backdrop,
  .eval-card__sources summary svg {
    transition: none;
  }
}
</style>
