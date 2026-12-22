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
const { isLoading, isLoadingMore, hasLoaded, hasMore, error, errorStatus } = history
const sourceLabels: Record<string, string> = { FAQ: '상담 문답', RULING: '질의회시' }
const showMessages = computed(() => hasLoaded.value || !props.roomId || messages.value.length > 0)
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
  const content = draft.value
  following.value = true
  const submitted = await stream.submit(content)
  if (submitted && draft.value === content) draft.value = ''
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
      <div v-if="isLoading" class="conversation__skeleton" aria-hidden="true">
        <BaseSkeleton width="62%" height="60px" />
        <BaseSkeleton width="76%" height="100px" />
        <BaseSkeleton width="54%" height="60px" />
      </div>
      <div v-else-if="!showMessages && error" class="conversation__state">
        <h2 role="alert">{{ error }}</h2>
        <BaseButton
          v-if="errorStatus !== 403 && errorStatus !== 404"
          variant="secondary"
          @click="pressHistoryButton(history.retry)"
          >다시 시도</BaseButton
        >
        <RouterLink :to="{ name: 'chat' }">상담 목록으로</RouterLink>
      </div>
      <template v-else-if="showMessages">
        <div v-if="hasMore || error" class="conversation__older">
          <p v-if="error" role="alert">{{ error }}</p>
          <RouterLink v-if="errorStatus === 403 || errorStatus === 404" :to="{ name: 'chat' }"
            >상담 목록으로</RouterLink
          >
          <BaseButton
            v-else
            variant="secondary"
            :loading="isLoadingMore"
            :disabled="sending && !hasLoaded"
            @click="pressHistoryButton(() => loadOlder(Boolean(error)))"
            >{{
              error ? (hasLoaded ? '이전 메시지 다시 시도' : '다시 시도') : '이전 메시지 불러오기'
            }}</BaseButton
          >
        </div>
        <div v-if="messages.length === 0 && !sending" class="conversation__state">
          <Wind :size="36" aria-hidden="true" />
          <h2>아직 대화가 없습니다</h2>
          <p>궁금한 노동 문제를 질문해 주세요.</p>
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
            :aria-label="message.messageRole === 'USER' ? '내 질문' : '질풍노도 답변'"
          >
            <div v-if="message.messageRole === 'ASSISTANT'" class="message__author">
              <span><Wind :size="24" aria-hidden="true" /></span><strong>질풍노도</strong>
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
      <div class="conversation__input">
        <label :for="fieldId" class="conversation__sr">상담할 내용</label>
        <textarea
          :id="fieldId"
          ref="composer"
          v-model="draft"
          maxlength="2000"
          :readonly="sending || needsRecovery"
          @keydown="onKeydown"
          @compositionstart="composing = true"
          @compositionend="composing = false"
          rows="2"
          placeholder="상담할 내용을 입력하세요"
          :aria-describedby="`${fieldId}-count ${fieldId}-notice`"
        />
        <div class="conversation__input-footer">
          <span :id="`${fieldId}-count`">{{ draft.length.toLocaleString('ko-KR') }} / 2,000</span
          ><button
            type="button"
            :disabled="!canSend"
            @click="pressComposerButton($event, send)"
            aria-label="질문 전송"
            :aria-describedby="`${fieldId}-notice`"
          >
            <ArrowUp :size="22" aria-hidden="true" />
          </button>
        </div>
      </div>
      <p :id="`${fieldId}-notice`" class="conversation__notice">
        {{ sending ? '답변을 받는 중입니다.' : 'Enter로 전송 · Shift+Enter로 줄바꿈' }}
      </p>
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
      <p class="conversation__disclaimer">
        AI 답변은 참고용입니다. 중요한 내용은 출처를 확인해 주세요.
      </p>
    </div>
  </div>
</template>

<style scoped lang="scss">
.conversation {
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
  padding: 28px max(20px, calc((100% - var(--conversation-width)) / 2)) 32px;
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
  inline-size: min(100%, calc(var(--conversation-width) + 40px));
  margin-inline: auto;
  padding: 4px 20px 20px;
}
.conversation__input {
  padding: 12px 20px;
  background: var(--surface);
  border: 1px solid var(--outline);
  border-radius: var(--radius-panel);
}
.conversation__input:focus-within {
  outline: 2px solid var(--brand-blue);
  outline-offset: 2px;
}
.conversation textarea {
  display: block;
  inline-size: 100%;
  min-block-size: 48px;
  max-block-size: 160px;
  resize: vertical;
  padding: 0;
  border: 0;
  outline: none;
  color: var(--text-primary);
  background: transparent;
  overflow-wrap: anywhere;
}
.conversation textarea::placeholder {
  color: var(--text-muted);
}
.conversation__input-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  color: var(--text-muted);
  font-size: var(--type-caption);
  font-variant-numeric: tabular-nums;
}
.conversation__input-footer button {
  display: grid;
  place-items: center;
  inline-size: 40px;
  block-size: 40px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  color: var(--text-muted);
  background: var(--sidebar);
  cursor: pointer;
  &:not(:disabled) {
    color: var(--on-brand);
    background: var(--brand-blue);
  }
  &:disabled {
    cursor: not-allowed;
  }
}
.conversation__recovery {
  margin-block-start: 12px;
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
.conversation__notice,
.conversation__disclaimer {
  margin: 8px 0 0;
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
  .conversation__history {
    padding: 20px 16px;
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
  .conversation__composer {
    padding: 4px 16px 12px;
  }
}
</style>
