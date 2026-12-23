<script setup lang="ts">
import { ArrowLeft, MessageCircle, Pencil, Trash2 } from '@lucide/vue'
import { isAxiosError, isCancel } from 'axios'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseDialog from '@/components/ui/BaseDialog.vue'
import BaseInput from '@/components/ui/BaseInput.vue'
import BaseSkeleton from '@/components/ui/BaseSkeleton.vue'
import { useKeepFocus } from '@/composables/useKeepFocus'
import { useAuthStore } from '@/stores/authStore'
import { useChatRoomStore } from '@/stores/chatRoomStore'
import { CHAT_ROOM_TITLE_MAX_LENGTH } from '@/types/chatRoom'
import ChatSidebar from './components/ChatSidebar.vue'
import ChatConversation from './components/ChatConversation.vue'
import { useSidebarWidth } from './composables/useSidebarWidth'

const auth = useAuthStore()
const chat = useChatRoomStore()
const route = useRoute()
const router = useRouter()

const roomParam = computed(() => route.params.roomId)
const roomId = computed(() => {
  const value = roomParam.value
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return undefined
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) ? parsed : undefined
})
const isRoomRoute = computed(() => route.name === 'chat-room')
const room = computed(() =>
  roomId.value === undefined ? undefined : chat.roomDetails[roomId.value],
)
const showList = ref(false)
const newConversation = ref(!isRoomRoute.value)
const listShown = computed(() => showList.value || (!isRoomRoute.value && !newConversation.value))
async function startConversation() {
  newConversation.value = true
  showList.value = false
  await router.push({ name: 'chat' })
  // Already on /chat the route does not change, so the route watcher cannot move focus.
  void focusNarrowHeading()
}
// 첫 질문으로 방이 생겨 주소가 바뀔 때는 입력란에 있던 초점을 옮기지 않는다.
let keepComposerFocus = false
async function onRoomCreated(id: number) {
  keepComposerFocus = true
  try {
    await router.replace({ name: 'chat-room', params: { roomId: id } })
  } finally {
    keepComposerFocus = false
  }
}
const roomHeading = useTemplateRef<globalThis.HTMLElement>('roomHeading')
const sidebar = useTemplateRef<InstanceType<typeof ChatSidebar>>('sidebar')
const loadingDetail = ref(false)
const detailError = ref('')
const canRetryDetail = ref(false)
const reloadDetail = ref(0)
const keepFocus = useKeepFocus()
function retryDetail() {
  void keepFocus(
    () => roomHeading.value,
    () => {
      reloadDetail.value += 1
    },
  )
}
const logoutPending = ref(false)
const {
  width: sidebarWidth,
  minWidth: sidebarMinWidth,
  maxWidth: sidebarMaxWidth,
  startDrag,
  moveDrag,
  endDrag,
  resizeByKey,
} = useSidebarWidth()

type RoomAction = 'rename' | 'delete'
type DialogAction = { kind: 'rename' | 'delete'; roomId: number; roomTitle: string }

const action = ref<DialogAction | null>(null)
const dialogOpen = ref(false)
const titleDraft = ref('')
const actionError = ref('')
const actionUnavailable = ref(false)
const isSubmitting = ref(false)
let actionGeneration = 0
onBeforeUnmount(() => {
  actionGeneration += 1
})
const dialogTitle = computed(() => {
  if (action.value?.kind === 'rename') return '상담 제목 변경'
  return '상담방을 삭제할까요?'
})
const headline = computed(() => {
  if (!isRoomRoute.value) return newConversation.value ? '새 상담' : '상담 내역'
  if (room.value && !loadingDetail.value && !detailError.value) return room.value.title
  return '상담방'
})

onMounted(() => {
  void chat.loadRooms()
})

watch(
  [isRoomRoute, roomParam, reloadDetail],
  async ([hasRoom], _, onCleanup) => {
    let current = true
    onCleanup(() => {
      current = false
    })

    detailError.value = ''
    canRetryDetail.value = false
    loadingDetail.value = false
    if (!hasRoom) return

    const id = roomId.value
    if (id === undefined) {
      detailError.value = '상담방 주소를 확인해 주세요.'
      return
    }

    loadingDetail.value = !chat.roomDetails[id]
    try {
      await chat.getRoom(id)
    } catch (error) {
      if (!current || isCancel(error)) return
      const accessError = roomAccessError(error)
      canRetryDetail.value = !accessError
      detailError.value = accessError || '상담방을 불러오지 못했습니다.'
    } finally {
      if (current) loadingDetail.value = false
    }
  },
  { immediate: true },
)

watch(
  [isRoomRoute, roomParam],
  ([hasRoom]) => {
    if (hasRoom) newConversation.value = false
    actionGeneration += 1
    // 목록이 열려 있었다면 입력란이 가려져 있었으므로 초점을 제목으로 옮긴다.
    const composerFocusKept = keepComposerFocus && !showList.value
    showList.value = false
    dialogOpen.value = false
    action.value = null
    actionError.value = ''
    actionUnavailable.value = false
    if (!composerFocusKept) void focusNarrowHeading()
  },
  { flush: 'sync' },
)

function roomAccessError(error: unknown) {
  if (!isAxiosError(error)) return ''
  if (error.response?.status === 403) return '이 상담방에 접근할 권한이 없습니다.'
  if (error.response?.status === 404) return '상담방을 찾을 수 없습니다.'
  return ''
}

async function focusNarrowHeading() {
  if (!globalThis.matchMedia?.('(max-width: 720px)').matches) return
  await nextTick()
  if (listShown.value) sidebar.value?.focusHeading()
  else roomHeading.value?.focus({ preventScroll: true })
}

function showSelectedRoom(selectedId?: number) {
  if (!isRoomRoute.value || (selectedId !== undefined && selectedId !== roomId.value)) return
  showList.value = false
  void focusNarrowHeading()
}

async function showRoomList() {
  showList.value = true
  await nextTick()
  // The sidebar return button stays available even when a deep-linked room is not on this page.
  // A new conversation has no room to return to, so there the list heading takes focus.
  if (isRoomRoute.value) sidebar.value?.focusReturn()
  else sidebar.value?.focusHeading()
}

function openAction(nextAction: RoomAction) {
  if (isSubmitting.value) return
  {
    const selected = room.value
    if (!selected) return
    action.value = { kind: nextAction, roomId: selected.roomId, roomTitle: selected.title }
    if (nextAction === 'rename') titleDraft.value = selected.title
  }
  actionError.value = ''
  actionUnavailable.value = false
  dialogOpen.value = true
}

async function closeAction() {
  if (isSubmitting.value) return
  dialogOpen.value = false
  if (actionUnavailable.value) {
    await nextTick()
    roomHeading.value?.focus({ preventScroll: true })
  }
}

async function submitAction() {
  const operation = action.value
  if (!operation || !dialogOpen.value || isSubmitting.value || actionUnavailable.value) return

  const title = titleDraft.value.trim()
  if (operation.kind === 'rename' && (!title || title.length > CHAT_ROOM_TITLE_MAX_LENGTH)) {
    actionError.value = '상담 제목을 1~100자로 입력해 주세요.'
    return
  }

  const generation = actionGeneration
  const isCurrentAction = () =>
    generation === actionGeneration && action.value === operation && dialogOpen.value
  isSubmitting.value = true
  actionError.value = ''

  try {
    if (operation.kind === 'rename') {
      await chat.renameRoom(operation.roomId, title)
      if (isCurrentAction()) dialogOpen.value = false
    } else {
      await chat.deleteRoom(operation.roomId)
      if (isCurrentAction()) {
        dialogOpen.value = false
        await router.replace({ name: 'chat' })
        await nextTick()
        if (globalThis.matchMedia?.('(max-width: 720px)').matches) {
          sidebar.value?.focusHeading()
        } else {
          roomHeading.value?.focus({ preventScroll: true })
        }
      }
    }
  } catch (error) {
    if (isCancel(error) || !isCurrentAction()) return
    const fallback = {
      rename: '제목을 저장하지 못했습니다. 다시 시도해 주세요.',
      delete: '상담방을 삭제하지 못했습니다. 다시 시도해 주세요.',
    }
    const accessError = roomAccessError(error)
    actionError.value = accessError || fallback[operation.kind]
    if (accessError) {
      actionUnavailable.value = true
      detailError.value = accessError
      canRetryDetail.value = false
    }
  } finally {
    isSubmitting.value = false
  }
}

async function handleLogout() {
  if (logoutPending.value) return

  logoutPending.value = true
  let logoutFailed = false
  try {
    await auth.logout()
  } catch {
    logoutFailed = true
  }

  try {
    await router.replace({ name: 'login', state: { logoutFailed } })
  } finally {
    logoutPending.value = false
  }
}
</script>

<template>
  <div
    class="chat"
    :class="{ 'chat--list': listShown }"
    :style="{ '--sidebar-width': `${sidebarWidth}px` }"
  >
    <ChatSidebar
      ref="sidebar"
      class="chat__sidebar"
      :can-return-to-room="isRoomRoute && showList"
      :logout-pending="logoutPending"
      :mutation-pending="isSubmitting"
      @create="startConversation"
      @logout="handleLogout"
      @select="showSelectedRoom"
    />

    <div
      class="chat__resizer"
      role="separator"
      tabindex="0"
      aria-orientation="vertical"
      aria-label="상담 목록 너비 조절"
      :aria-valuenow="sidebarWidth"
      :aria-valuemin="sidebarMinWidth"
      :aria-valuemax="sidebarMaxWidth"
      @pointerdown="startDrag"
      @pointermove="moveDrag"
      @lostpointercapture="endDrag"
      @keydown="resizeByKey"
    />

    <main class="chat__main" aria-labelledby="chat-heading">
      <header class="chat__header">
        <button
          v-if="isRoomRoute || newConversation"
          type="button"
          class="chat__icon chat__back"
          aria-label="상담 목록"
          @click="showRoomList"
        >
          <ArrowLeft :size="22" aria-hidden="true" />
        </button>
        <h1 id="chat-heading" ref="roomHeading" tabindex="-1" :title="headline">
          {{ headline }}
        </h1>
        <div v-if="room && !loadingDetail && !detailError" class="chat__tools">
          <button
            type="button"
            class="chat__icon"
            aria-label="제목 변경"
            title="제목 변경"
            :disabled="isSubmitting"
            @click="openAction('rename')"
          >
            <Pencil :size="19" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="chat__icon"
            aria-label="상담 삭제"
            title="상담 삭제"
            :disabled="isSubmitting"
            @click="openAction('delete')"
          >
            <Trash2 :size="19" aria-hidden="true" />
          </button>
        </div>
      </header>

      <p v-if="loadingDetail" class="chat-sr-only" role="status">상담방을 불러오는 중입니다.</p>
      <ChatConversation
        v-if="
          ((room && roomId) || (!isRoomRoute && newConversation)) && !loadingDetail && !detailError
        "
        :room-id="roomId"
        @created="onRoomCreated"
      />
      <section v-else class="chat__content" :aria-busy="loadingDetail">
        <div v-if="loadingDetail" class="chat__detail-skeleton" aria-hidden="true">
          <BaseSkeleton width="48px" height="48px" radius="50%" />
          <BaseSkeleton width="144px" height="20px" />
        </div>

        <div v-else-if="detailError" class="chat__state">
          <MessageCircle :size="28" aria-hidden="true" />
          <h2 role="alert">{{ detailError }}</h2>
          <div class="chat__state-actions">
            <BaseButton v-if="canRetryDetail" variant="secondary" @click="retryDetail">
              다시 시도
            </BaseButton>
            <RouterLink :to="{ name: 'chat' }">상담 목록으로</RouterLink>
          </div>
        </div>

        <div v-else class="chat__state">
          <MessageCircle :size="28" aria-hidden="true" />
          <h2>상담을 선택해 주세요</h2>
          <p>왼쪽 목록에서 이전 상담을 열거나 새 상담방을 만들 수 있습니다.</p>
        </div>
      </section>
    </main>

    <BaseDialog :model-value="dialogOpen" :title="dialogTitle" @update:model-value="closeAction">
      <form v-if="action" class="chat__dialog" @submit.prevent="submitAction">
        <BaseInput
          v-if="action.kind === 'rename'"
          v-model="titleDraft"
          label="상담 제목"
          :maxlength="CHAT_ROOM_TITLE_MAX_LENGTH"
          :error="actionError"
          :readonly="isSubmitting || actionUnavailable"
          autocomplete="off"
          autofocus
        />
        <p v-else>
          <strong>{{ action.roomTitle }}</strong> 상담방과 대화가 삭제됩니다.
        </p>

        <p v-if="actionError && action.kind !== 'rename'" class="chat__dialog-error" role="alert">
          {{ actionError }}
        </p>

        <div class="chat__dialog-actions">
          <BaseButton variant="secondary" :disabled="isSubmitting" @click="closeAction">
            취소
          </BaseButton>
          <BaseButton
            type="submit"
            :variant="action.kind === 'delete' ? 'danger' : 'primary'"
            :loading="isSubmitting"
            :disabled="actionUnavailable"
          >
            {{ action.kind === 'rename' ? '저장' : '삭제' }}
          </BaseButton>
        </div>
      </form>
    </BaseDialog>
  </div>
</template>

<style scoped lang="scss">
.chat {
  position: relative;
  display: grid;
  grid-template-columns: var(--sidebar-width) minmax(0, 1fr);
  block-size: 100dvh;
  background: var(--background);
}

// 그리드 칸을 차지하지 않게 띄운다. 목록 스크롤바를 가리지 않도록 대화 쪽에 더 넓게 둔다.
.chat__resizer {
  position: absolute;
  z-index: 1;
  inset-block: 0;
  inset-inline-start: calc(var(--sidebar-width) - 2px);
  inline-size: 10px;
  cursor: col-resize;
  touch-action: none;
  user-select: none;

  &::after {
    content: '';
    position: absolute;
    inset-block: 0;
    inset-inline-start: 1px;
    inline-size: 2px;
    transition: background-color var(--motion-fast) var(--motion-ease);
  }

  &:hover::after,
  &:active::after,
  &:focus-visible::after {
    background: var(--brand-blue);
  }

  // 전역 outline은 화면 위아래에서 잘려 선으로 대신한다. 투명 outline은 강제 색상 모드에서 보인다.
  &:focus-visible {
    outline: 2px solid transparent;
    outline-offset: -2px;
  }
}

.chat__main {
  display: flex;
  min-inline-size: 0;
  min-block-size: 0;
  flex-direction: column;
}

.chat__header {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-block-size: 85px;
  padding: var(--space-3) 26px var(--space-3) 38px;
  border-block-end: 1px solid var(--border);
  background: var(--surface);

  h1 {
    min-inline-size: 0;
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--type-title);
    line-height: 1.4;
  }
}

.chat__tools {
  display: flex;
  flex: none;
  gap: var(--space-1);
  margin-inline-start: auto;
}

.chat__icon {
  display: grid;
  place-items: center;
  flex: none;
  inline-size: 44px;
  block-size: 44px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-control);
  color: var(--text-secondary);
  background: transparent;
  cursor: pointer;
  transition:
    background-color var(--motion-fast) var(--motion-ease),
    color var(--motion-fast) var(--motion-ease);

  &:hover:not(:disabled) {
    color: var(--brand-navy);
    background: var(--sidebar);
  }

  &:disabled {
    color: var(--text-muted);
    cursor: progress;
  }
}

.chat__back {
  display: none;
}

.chat__content {
  display: grid;
  flex: 1;
  place-items: center;
  min-block-size: 0;
  overflow: auto;
  inline-size: min(100%, calc(var(--conversation-width) + var(--space-5) * 2));
  margin-inline: auto;
  padding: var(--space-6) var(--space-5);
}

.chat__state,
.chat__detail-skeleton {
  display: grid;
  justify-items: center;
  gap: var(--space-3);
  text-align: center;
  color: var(--text-secondary);
}

.chat__state {
  svg {
    box-sizing: content-box;
    padding: 10px;
    border-radius: 50%;
    color: var(--brand-navy);
    background: var(--sidebar);
  }

  h2 {
    margin: 0;
    color: var(--text-primary);
    font-size: var(--type-title);
    font-weight: 700;
    line-height: 1.4;
  }

  p {
    margin: 0;
  }
}

.chat__state-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: var(--space-2) var(--space-4);

  .base-button {
    --control-height: 44px;
  }

  a {
    display: inline-flex;
    align-items: center;
    min-block-size: 44px;
    color: var(--brand-navy);
    text-underline-offset: 0.2em;
  }
}

.chat__dialog {
  display: grid;
  gap: var(--space-5);

  p {
    margin: 0;
  }
}

.chat__dialog-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-2);
}

.chat__dialog-error {
  color: var(--danger);
  font-size: var(--type-label);
}

.chat-sr-only {
  position: absolute;
  inline-size: 1px;
  block-size: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

@media (max-width: 720px) {
  .chat {
    grid-template-columns: minmax(0, 1fr);
  }

  .chat__sidebar,
  .chat__resizer,
  .chat--list .chat__main {
    display: none;
  }

  .chat--list .chat__sidebar {
    display: flex;
  }

  .chat__back {
    display: grid;
  }

  .chat__header {
    min-block-size: 68px;
    padding: var(--space-2) var(--space-3);
  }

  .chat__header h1 {
    font-size: 1.125rem;
  }
}
</style>
