<script setup lang="ts">
import { Info } from '@lucide/vue'
import { computed, nextTick, onMounted, useTemplateRef, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import type { listChatRooms } from '@/api/chatRoomApi'
import BaseButton from '@/components/ui/BaseButton.vue'
import { useKeepFocus } from '@/composables/useKeepFocus'
import {
  EVALUATION_CONTENT_MAX_LENGTH,
  type AdminEvaluationProvider,
  type EvaluationStatus,
} from '@/types/adminEvaluation'
import AdminSidebar from './components/AdminSidebar.vue'
import EvaluationResultPanel from './components/EvaluationResultPanel.vue'
import { useAdminEvaluation } from './composables/useAdminEvaluation'
import {
  evaluationStatusLabel,
  formatCount,
  formatKstDateTime,
  responseTypeLabel,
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
  resultOpen,
  selectedId,
  detailLoading,
  detailError,
  detailRetryable,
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
// 패널을 연 버튼이다. 닫히면 초점을 돌려준다.
let opener: globalThis.HTMLElement | null = null
function selectHistory(evaluationId: string, event: globalThis.Event) {
  opener = event.currentTarget as globalThis.HTMLElement
  void openDetail(evaluationId)
}

// 끼워 넣거나 aria-busy 안에 둔 안내는 읽히지 않을 수 있어 바깥의 상시 status에서 알린다.
const roomsAnnouncement = computed(() =>
  roomsLoading.value && !rooms.value.length ? '상담방 목록을 불러오는 중입니다.' : '',
)
const compareAnnouncement = computed(() =>
  comparing.value ? '두 방식으로 답변을 만드는 중입니다. 최대 2분 30초가 걸릴 수 있습니다.' : '',
)
const historyAnnouncement = computed(() =>
  historyLoading.value ? '비교 이력을 불러오는 중입니다.' : '',
)

const keepFocus = useKeepFocus()
const roomSelect = useTemplateRef<globalThis.HTMLSelectElement>('roomSelect')
function pressRoomButton(load: () => unknown) {
  void keepFocus(() => roomSelect.value, load)
}
const runButton = useTemplateRef<InstanceType<typeof BaseButton>>('runButton')
const runNotice = useTemplateRef<globalThis.HTMLElement>('runNotice')
function runCompare() {
  const button = runButton.value!.$el as globalThis.HTMLButtonElement
  opener = button
  // 실행 버튼이 잠기면 안내로 옮긴다. 실패 뒤에도 잠겨 있으면 상담방을 다시 골라야 한다.
  void keepFocus(() => {
    if (comparing.value) return runNotice.value
    return button.disabled ? roomSelect.value : button
  }, compare)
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
// 연 버튼이 사라졌거나 잠겼으면 이력 제목으로 옮긴다.
async function closeResult() {
  closeDetail()
  await nextTick()
  const target = opener?.isConnected && !opener.matches(':disabled') ? opener : historyHeading.value
  target?.focus({ preventScroll: true })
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
const statusClass = (status: EvaluationStatus) => `admin-status--${status.toLowerCase()}`
</script>

<template>
  <div class="admin-page">
    <a class="admin-page__skip" href="#admin-main">답변 비교 본문으로 이동</a>
    <AdminSidebar current="evaluations" :preview="preview" />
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
      <p class="admin-sr-only" role="status">{{ compareAnnouncement }}</p>
      <section class="eval-section" aria-labelledby="eval-form-heading">
        <div class="eval-section__heading">
          <h2 id="eval-form-heading">새 비교</h2>
        </div>
        <form class="eval-form" novalidate @submit.prevent="runCompare">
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
          <div class="eval-form__run">
            <BaseButton ref="runButton" type="submit" :disabled="!canCompare">비교 실행</BaseButton>
            <p v-if="compareAnnouncement" ref="runNotice" class="eval-hint" tabindex="-1">
              {{ compareAnnouncement }}
            </p>
          </div>
          <p v-if="compareError" class="admin-error" role="alert">{{ compareError }}</p>
        </form>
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
    <EvaluationResultPanel
      :open="resultOpen"
      :detail="detail"
      :loading="detailLoading"
      :error="detailError"
      :retryable="detailRetryable"
      @close="closeResult"
      @retry="selectedId && openDetail(selectedId)"
    />
  </div>
</template>

<style scoped lang="scss">
.admin-page {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  min-block-size: 100dvh;
  font-variant-numeric: tabular-nums;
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
.eval-form__run {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
}
.eval-hint {
  color: var(--text-secondary);
  font-size: var(--type-caption);
  &--over {
    color: var(--danger);
  }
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
  .admin-main {
    padding-inline: 24px;
  }
}
@media (max-width: 760px) {
  .admin-page {
    display: block;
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
</style>
