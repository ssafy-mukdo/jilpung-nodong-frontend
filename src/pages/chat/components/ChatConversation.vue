<script setup lang="ts">
import { ArrowUp, BookOpen, CalendarDays, ChevronDown, Wind } from '@lucide/vue'
import { computed, nextTick, ref, useId, useTemplateRef, watch } from 'vue'
import { RouterLink } from 'vue-router'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseSkeleton from '@/components/ui/BaseSkeleton.vue'
import { useKeepFocus } from '@/composables/useKeepFocus'
import { useAuthStore } from '@/stores/authStore'
import { readDraft, writeDraft } from '@/stores/chatDrafts'
import { useChatStream } from '../composables/useChatStream'

const props = defineProps<{ roomId?: number }>()
const emit = defineEmits<{ created: [id: number] }>()
const auth = useAuthStore()
const stream = useChatStream(
  () => props.roomId,
  (id) => {
    writeDraft(id, draft.value)
    writeDraft(0, '')
    emit('created', id)
  },
  (id) => {
    writeDraft(id, '')
    draft.value = ''
  },
)
const {
  history,
  messages,
  sending,
  notice,
  noticeIsError,
  guidance,
  needsRecovery,
  preservedQuestion,
} = stream
const { isLoading, isLoadingMore, hasLoaded, hasMore, error, errorStatus, failedAppend } = history
const sourceLabels: Record<string, string> = { FAQ: '상담 문답', RULING: '질의회시' }
const showMessages = computed(() => hasLoaded.value || !props.roomId || messages.value.length > 0)
const roomUnavailable = computed(() => errorStatus.value === 403 || errorStatus.value === 404)
// 다시 받기에 실패한 것은 입력창 위에서 안내하므로 대화 위에 겹쳐 띄우지 않는다.
const errorAbove = computed(() =>
  needsRecovery.value && !failedAppend.value && !roomUnavailable.value ? null : error.value,
)
const viewport = useTemplateRef<globalThis.HTMLElement>('viewport')
const composer = useTemplateRef<globalThis.HTMLTextAreaElement>('composer')
const keepFocus = useKeepFocus()
// aria-busy 안의 안내는 읽히지 않을 수 있어 바깥의 status 한 곳에서 알린다.
const announcement = computed(() => {
  if (sending.value && !needsRecovery.value && !messages.value.at(-1)?.content)
    return '답변을 준비하고 있습니다.'
  return isLoading.value ? '대화 내역을 불러오는 중입니다.' : ''
})
const draft = ref(readDraft(props.roomId ?? 0))
const openedSources = ref(new Set<number>())
const fieldId = useId()
const formatter = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' })
const dayFormatter = new Intl.DateTimeFormat('ko-KR', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  weekday: 'long',
})

watch(
  () => auth.member?.memberId,
  () => {
    draft.value = ''
  },
)
watch(
  () => props.roomId,
  (id) => {
    draft.value = readDraft(id ?? 0)
    openedSources.value = new Set()
  },
)
watch(draft, (value) => writeDraft(props.roomId ?? 0, value))
const following = ref(true)
// 입력창이 커지거나 안내가 생기면 마지막 메시지가 밀리므로 맨 아래를 보던 중이면 계속 보여준다.
watch(
  [draft, notice, error],
  () => {
    const element = viewport.value
    if (element && following.value) element.scrollTop = element.scrollHeight
  },
  { flush: 'post' },
)
const composing = ref(false)
let initiallyPositioned = false
const canSend = computed(
  () =>
    !!draft.value.trim() &&
    draft.value.length <= 2000 &&
    !sending.value &&
    !needsRecovery.value &&
    !isLoading.value &&
    !error.value,
)
function trackScroll() {
  const element = viewport.value
  if (element)
    following.value = element.scrollHeight - element.scrollTop - element.clientHeight < 80
}
watch([hasLoaded, isLoading], async ([loaded, loading]) => {
  if (!loaded) initiallyPositioned = false
  if (!loaded || loading || initiallyPositioned) return
  initiallyPositioned = true
  await nextTick()
  const element = viewport.value
  if (element) element.scrollTop = element.scrollHeight
  await globalThis.document?.fonts?.ready
  if (element && following.value && element === viewport.value)
    element.scrollTop = element.scrollHeight
})

watch(
  () => messages.value.map((message) => message.content).join(''),
  async () => {
    if (!following.value) return
    await nextTick()
    const element = viewport.value
    if (element) element.scrollTop = element.scrollHeight
  },
)
async function send() {
  if (!canSend.value || composing.value) return
  following.value = true
  const submitted = await stream.submit(draft.value)
  // 저장되지 않고 거절된 질문만 되돌린다. 방을 옮겨 중단됐으면 되돌릴 질문이 비어 있다.
  if (!submitted && !needsRecovery.value) restoreQuestion()
}
function onKeydown(event: globalThis.KeyboardEvent) {
  if (
    event.key !== 'Enter' ||
    event.shiftKey ||
    event.isComposing ||
    event.keyCode === 229 ||
    composing.value
  )
    return
  event.preventDefault()
  void send()
}
function restoreQuestion() {
  if (!draft.value) draft.value = preservedQuestion.value
}
// 키보드로 누른 때만 입력란으로 옮긴다. 터치에서 옮기면 소프트 키보드가 다시 뜬다.
function pressComposerButton(event: globalThis.MouseEvent, action: () => unknown) {
  if (event.detail) void action()
  else void keepFocus(() => composer.value, action)
}
// 대화 영역의 버튼이 사라지면 대화 영역으로 옮긴다.
function pressHistoryButton(action: () => unknown) {
  void keepFocus(() => viewport.value, action)
}

function dateKey(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('ko-KR')
}
function formatDate(value: string, day = false) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : (day ? dayFormatter : formatter).format(date)
}
async function loadOlder(retry = false) {
  const element = viewport.value
  const height = element?.scrollHeight ?? 0
  const top = element?.scrollTop ?? 0
  if (retry) await history.retry()
  else await history.loadMore()
  await nextTick()
  if (element && props.roomId === messages.value[0]?.roomId) {
    element.scrollTop = top + element.scrollHeight - height
  }
}
function toggleSources(id: number) {
  const next = new Set(openedSources.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  openedSources.value = next
}
</script>

<template>
  <div class="conversation">
    <section
      ref="viewport"
      class="conversation__history"
      aria-label="대화 내역"
      :aria-busy="isLoading || isLoadingMore || sending"
      tabindex="0"
      @scroll="trackScroll"
    >
      <!-- 다시 받을 때 대화를 치우면 읽던 위치를 잃으므로 처음 불러올 때만 쓴다. -->
      <div v-if="isLoading && !hasLoaded" class="conversation__skeleton" aria-hidden="true">
        <BaseSkeleton width="62%" height="60px" />
        <BaseSkeleton width="76%" height="100px" />
        <BaseSkeleton width="54%" height="60px" />
      </div>
      <div v-else-if="!showMessages && error" class="conversation__state">
        <h2 role="alert">{{ error }}</h2>
        <BaseButton
          v-if="!roomUnavailable"
          variant="secondary"
          @click="pressHistoryButton(history.retry)"
          >다시 시도</BaseButton
        >
        <RouterLink :to="{ name: 'chat' }">상담 목록으로</RouterLink>
      </div>
      <template v-else-if="showMessages">
        <div v-if="hasMore || errorAbove" class="conversation__older">
          <p v-if="errorAbove" role="alert">{{ errorAbove }}</p>
          <RouterLink v-if="roomUnavailable" :to="{ name: 'chat' }">상담 목록으로</RouterLink>
          <BaseButton
            v-else
            variant="secondary"
            :loading="isLoadingMore"
            :disabled="sending && !hasLoaded"
            @click="pressHistoryButton(() => loadOlder(Boolean(errorAbove)))"
            >{{
              errorAbove
                ? hasLoaded
                  ? '이전 메시지 다시 시도'
                  : '다시 시도'
                : '이전 메시지 불러오기'
            }}</BaseButton
          >
        </div>
        <div v-if="messages.length === 0 && !sending" class="conversation__state">
          <Wind :size="36" aria-hidden="true" />
          <h2>아직 대화가 없습니다</h2>
          <p>AI 상담을 통해 쉽고 빠르게 소중한 권리와 의무를 지킬 수 있습니다</p>
        </div>
        <template v-for="(message, index) in messages" :key="message.messageId">
          <p
            v-if="
              index === 0 || dateKey(messages[index - 1]!.createdAt) !== dateKey(message.createdAt)
            "
            class="conversation__date"
          >
            <CalendarDays :size="14" aria-hidden="true" />{{ formatDate(message.createdAt, true) }}
          </p>
          <article
            class="message"
            :class="{ 'message--user': message.messageRole === 'USER' }"
            :aria-label="message.messageRole === 'USER' ? '내 질문' : '질풍노동 답변'"
          >
            <div v-if="message.messageRole === 'ASSISTANT'" class="message__author">
              <span><Wind :size="24" aria-hidden="true" /></span><strong>질풍노동</strong>
            </div>
            <div class="message__row">
              <div class="message__bubble">
                <p v-if="message.content" class="message__text">{{ message.content }}</p>
                <span v-else-if="sending" class="conversation__waiting" aria-hidden="true"
                  >답변을 준비하고 있습니다.</span
                >
                <template v-if="message.messageRole === 'ASSISTANT' && message.sources?.length">
                  <button
                    type="button"
                    class="message__sources-toggle"
                    :aria-expanded="openedSources.has(message.messageId)"
                    :aria-controls="`${fieldId}-sources-${message.messageId}`"
                    @click="toggleSources(message.messageId)"
                  >
                    <BookOpen :size="16" aria-hidden="true" />참고 출처
                    {{ message.sources.length }}건<ChevronDown :size="16" aria-hidden="true" />
                  </button>
                  <ul
                    v-if="openedSources.has(message.messageId)"
                    :id="`${fieldId}-sources-${message.messageId}`"
                    class="message__sources"
                  >
                    <li v-for="(source, sourceIndex) in message.sources" :key="sourceIndex">
                      <strong>{{ source.title || '출처 제목 없음' }}</strong><span
                        v-if="source.type"
                        >{{ sourceLabels[source.type] ?? source.type }}</span
                      ><span v-if="source.docNo">문서번호 {{ source.docNo }}</span
                      ><span v-if="source.answeredAt">답변일 {{ source.answeredAt }}</span>
                    </li>
                  </ul>
                </template>
                <p
                  v-else-if="
                    message.messageRole === 'ASSISTANT' && message.messageId > 0 && message.content
                  "
                  class="message__no-sources"
                >
                  참고한 근거 자료가 없는 답변입니다.
                </p>
              </div>
              <time :datetime="message.createdAt">{{ formatDate(message.createdAt) }}</time>
            </div>
          </article>
        </template>
      </template>
    </section>
    <p role="status" class="conversation__sr">{{ announcement }}</p>
    <div class="conversation__composer">
      <div v-if="notice || guidance.length || preservedQuestion" class="conversation__recovery">
        <div v-if="guidance.length" role="alert">
          <p v-if="notice">{{ notice }}</p>
          <p v-for="line in guidance" :key="line">{{ line }}</p>
        </div>
        <p v-else-if="notice" :role="noticeIsError ? 'alert' : 'status'">{{ notice }}</p>
        <BaseButton
          v-if="needsRecovery"
          variant="secondary"
          :loading="sending"
          @click="pressComposerButton($event, stream.recover)"
          >대화 내역 다시 확인</BaseButton
        >
        <BaseButton
          v-if="preservedQuestion && !sending && !needsRecovery && !draft"
          variant="secondary"
          @click="pressComposerButton($event, restoreQuestion)"
          >이전 질문 복원</BaseButton
        >
      </div>
      <div class="conversation__input">
        <label :for="fieldId" class="conversation__sr">상담할 내용</label>
        <textarea
          :id="fieldId"
          ref="composer"
          v-model="draft"
          maxlength="2000"
          :readonly="sending || needsRecovery"
          :aria-disabled="sending"
          @keydown="onKeydown"
          @compositionstart="composing = true"
          @compositionend="composing = false"
          rows="1"
          placeholder="상담할 내용을 입력하세요"
          :aria-describedby="`${fieldId}-count ${fieldId}-notice`"
        />
        <span
          :id="`${fieldId}-count`"
          class="conversation__count"
          :class="{ 'conversation__count--near': draft.length >= 1800 }"
          >{{ draft.length.toLocaleString('ko-KR') }} / 2,000</span
        >
        <button
          type="button"
          :disabled="!canSend"
          @click="pressComposerButton($event, send)"
          aria-label="질문 전송"
          :aria-describedby="`${fieldId}-notice`"
        >
          <ArrowUp :size="18" aria-hidden="true" />
        </button>
      </div>
      <p :id="`${fieldId}-notice`" class="conversation__notice">
        {{
          sending
            ? '답변을 받는 중입니다.'
            : 'AI 답변은 참고용입니다. 중요한 내용은 출처를 확인해 주세요.'
        }}
      </p>
    </div>
  </div>
</template>

<style scoped lang="scss">
.conversation {
  // 말풍선과 입력창이 함께 쓰는 좌우 여백. 좁을 때는 사이드바 계정 영역과 같은 26px이다.
  --conversation-gutter: 26px;
  --conversation-inset: max(
    var(--conversation-gutter),
    calc((100% - var(--conversation-width)) / 2)
  );

  display: flex;
  flex-direction: column;
  min-block-size: 0;
  block-size: 100%;
  inline-size: 100%;
}
.conversation__history {
  flex: 1;
  min-block-size: 0;
  overflow-y: auto;
  overflow-anchor: none;
  padding: 28px var(--conversation-inset) 32px;
}
.conversation__date {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 8px;
  margin: 0 0 26px;
  color: var(--text-muted);
  font-size: var(--type-caption);
}
.message {
  margin-block-end: 22px;
  min-inline-size: 0;
}
.message__author {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-block-end: 8px;
  color: var(--brand-navy);
  font-size: var(--type-label);
}
.message__author > span {
  display: grid;
  place-items: center;
  inline-size: 40px;
  block-size: 40px;
  border-radius: 50%;
  color: var(--brand-mint);
  background: var(--brand-navy);
}
.message__row {
  display: flex;
  align-items: flex-end;
  gap: 10px;
  padding-inline-start: 50px;
}
.message__bubble {
  min-inline-size: 0;
  max-inline-size: min(100%, 70ch);
  padding: 14px 20px;
  border: 1px solid var(--border);
  border-radius: 0 16px 16px;
  background: var(--surface);
}
.message__text {
  margin: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.message time {
  flex: none;
  color: var(--text-muted);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
}
.message--user .message__row {
  flex-direction: row-reverse;
  padding-inline-start: 0;
}
.message--user .message__bubble {
  color: var(--on-brand);
  background: var(--brand-blue);
  border-color: var(--brand-blue);
  border-radius: 16px 0 16px 16px;
}
.message__sources-toggle {
  display: flex;
  align-items: center;
  gap: 8px;
  inline-size: 100%;
  min-block-size: 44px;
  margin-block-start: 12px;
  padding: 10px 0 0;
  border: 0;
  border-block-start: 1px solid var(--border);
  color: var(--selected-text);
  background: transparent;
  cursor: pointer;
  text-align: start;
}
.message__sources-toggle > svg:last-child {
  margin-inline-start: auto;
  transition: rotate var(--motion-normal) var(--motion-ease);
}
.message__sources-toggle[aria-expanded='true'] > svg:last-child {
  rotate: 180deg;
}
.message__sources {
  display: grid;
  gap: 14px;
  padding-inline-start: 20px;
  margin: 8px 0 0;
  overflow-wrap: anywhere;
}
.message__sources li > * {
  display: block;
}
.message__sources span {
  color: var(--text-secondary);
  font-size: var(--type-caption);
}
.message__no-sources {
  margin: 12px 0 0;
  padding-block-start: 10px;
  border-block-start: 1px solid var(--border);
  color: var(--text-secondary);
  font-size: var(--type-caption);
}
.conversation__composer {
  flex: none;
  padding: 8px var(--conversation-inset) 0;
}
.conversation__input {
  display: flex;
  align-items: flex-end;
  gap: 10px;
  padding-inline-start: 16px;
  background: var(--surface);
  border: 1px solid var(--outline);
  border-radius: var(--radius-panel);
  transition:
    border-color var(--motion-fast) var(--motion-ease),
    background-color var(--motion-fast) var(--motion-ease);
  // 상담 검색 바와 같은 포커스 표시다. 투명 외곽선은 고대비 모드에서만 보인다.
  &:has(textarea:focus-visible) {
    border-color: var(--text-secondary);
    outline: 2px solid transparent;
  }
  // disabled로 막으면 초점이 풀려 답변 뒤에 이어 쓰지 못하므로 읽기 전용으로 잠그고 모양만 맞춘다.
  &:has(textarea[aria-disabled='true']) {
    border-color: var(--border);
    background-color: var(--background);
    cursor: not-allowed;
  }
}
.conversation textarea {
  flex: 1;
  field-sizing: content;
  min-inline-size: 0;
  min-block-size: 44px;
  max-block-size: 160px;
  resize: none;
  padding: 10px 0;
  border: 0;
  outline: none;
  // 스크롤된 글이 위아래 테두리에 걸려 잘려 보이지 않도록 안쪽 여백에서 흐려지게 한다.
  mask-image: linear-gradient(transparent, #000 10px calc(100% - 10px), transparent);
  scroll-padding-block: 10px;
  color: var(--text-primary);
  background: transparent;
  line-height: 1.5;
  overflow-wrap: anywhere;
  &[aria-disabled='true'] {
    cursor: not-allowed;
  }
}
// 자동으로 늘어나지 않는 브라우저에서는 두 줄을 보여주고 직접 늘리게 한다.
@supports not (field-sizing: content) {
  .conversation textarea {
    min-block-size: 68px;
    resize: vertical;
  }
}
.conversation textarea::placeholder {
  color: var(--text-muted);
}
.conversation__count {
  flex: none;
  color: var(--text-muted);
  font-size: var(--type-caption);
  font-variant-numeric: tabular-nums;
  line-height: 44px;
}
// 누르는 영역은 44px, 보이는 원은 계정 영역 아이콘과 같은 32px이다.
.conversation__input button {
  display: grid;
  flex: none;
  place-items: center;
  inline-size: 44px;
  block-size: 44px;
  padding: 0;
  border: 6px solid transparent;
  border-radius: 50%;
  color: var(--text-muted);
  background: var(--sidebar) padding-box;
  cursor: pointer;
  &:not(:disabled) {
    color: var(--on-brand);
    background-color: var(--brand-blue);
  }
  &:disabled {
    cursor: not-allowed;
  }
  &:focus-visible {
    outline-offset: -4px;
  }
}
.conversation__recovery {
  margin-block-end: 8px;
  color: var(--text-secondary);
  font-size: var(--type-caption);
}
.conversation__recovery p {
  margin: 0 0 8px;
}
.conversation__waiting {
  color: var(--text-secondary);
}
@media (prefers-reduced-motion: reduce) {
  .message__sources-toggle > svg:last-child {
    transition: none;
  }
}
// 사이드바 계정 영역과 같은 높이라 두 글줄이 나란하고, 입력창은 그만큼 바닥에서 떠 있다.
.conversation__notice {
  display: grid;
  align-items: center;
  min-block-size: 45px;
  margin: 0;
  padding-block: 8px;
  text-align: center;
  color: var(--text-muted);
  font-size: 0.75rem;
}
.conversation__state {
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 12px;
  min-block-size: 200px;
  text-align: center;
}
.conversation__state h2 {
  margin: 0;
  font-size: var(--type-title);
}
.conversation__state p {
  margin: 0;
  color: var(--text-secondary);
  text-wrap: balance;
}
.conversation__older {
  display: grid;
  justify-items: center;
  gap: 8px;
  margin-block-end: 24px;
}
.conversation__older p {
  margin: 0;
}
.conversation__skeleton {
  display: grid;
  gap: 28px;
  padding-block: 30px;
}
.conversation__skeleton > :nth-child(odd) {
  justify-self: end;
}
.conversation__sr {
  position: absolute;
  inline-size: 1px;
  block-size: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
@media (max-width: 720px) {
  .conversation {
    --conversation-gutter: 16px;
  }
  .conversation__history {
    padding-block: 20px;
  }
  .message__row {
    gap: 6px;
    padding-inline-start: 0;
    flex-wrap: wrap;
  }
  .message--user .message__row {
    flex-direction: row;
    justify-content: flex-end;
  }
  .message time {
    inline-size: 100%;
  }
  .message--user time {
    text-align: end;
  }
  .message__bubble {
    padding: 12px 16px;
  }
  // 입력 폭을 넓게 쓰도록 글자 수는 한도에 가까울 때만 보이고, 화면 낭독기에는 늘 알린다.
  .conversation__count:not(.conversation__count--near) {
    position: absolute;
    inline-size: 1px;
    block-size: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  // 글자 수가 보일 때는 버튼과 함께 아래 줄로 내려 입력 폭을 줄이지 않는다.
  .conversation__input:has(.conversation__count--near) {
    flex-wrap: wrap;
    justify-content: space-between;
    row-gap: 0;
    textarea {
      flex-basis: calc(100% - 16px);
      margin-inline-end: 16px;
    }
  }
}
</style>
