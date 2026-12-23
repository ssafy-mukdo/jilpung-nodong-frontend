import { computed, onScopeDispose, ref, watch } from 'vue'
import type { MaybeRefOrGetter } from 'vue'
import { toValue } from 'vue'
import { streamChatMessage, type ChatStreamRequestError } from '@/api/chatStreamApi'
import { useAuthStore } from '@/stores/authStore'
import { readSubmission, writeSubmission } from '@/stores/chatDrafts'
import { useChatRoomStore } from '@/stores/chatRoomStore'
import type { ChatMessage } from '@/types/chatMessage'
import type { ChatStreamAction } from '@/types/chatStream'
import { useChatMessages } from './useChatMessages'

// Text only: there is no counselor or board screen to link to yet.
const actionGuides: Record<ChatStreamAction, string> = {
  CONNECT_COUNSELOR: '상담사 연결을 요청할 수 있습니다.',
  ASK_BOARD: '게시판에 질문을 남길 수 있습니다.',
}

export function useChatStream(
  roomId: MaybeRefOrGetter<number | undefined>,
  created: (id: number) => void,
  // The question now shows in the conversation and is kept as a submission.
  shown: (id: number) => void = () => {},
) {
  const auth = useAuthStore()
  const rooms = useChatRoomStore()
  const activeId = ref(toValue(roomId))
  const history = useChatMessages(activeId)
  const sending = ref(false)
  const notice = ref('')
  const noticeIsError = ref(false)
  // Kept apart from notice so history recovery messages do not overwrite it.
  const guidance = ref<string[]>([])
  const needsRecovery = ref(!!readSubmission(activeId.value ?? 0))
  const preservedQuestion = ref(readSubmission(activeId.value ?? 0))
  const optimistic = ref<ChatMessage[]>([])
  const messages = computed(() => [
    ...history.messages.value,
    ...optimistic.value.filter(
      (item) => !history.messages.value.some((saved) => saved.messageId === item.messageId),
    ),
  ])
  let controller = new AbortController()
  function cancel() {
    controller.abort()
    controller = new AbortController()
    sending.value = false
    optimistic.value = []
    notice.value = ''
    noticeIsError.value = false
    guidance.value = []
    needsRecovery.value = false
    preservedQuestion.value = ''
  }
  watch(
    () => toValue(roomId),
    (id) => {
      if (id === activeId.value) return
      cancel()
      activeId.value = id
      preservedQuestion.value = readSubmission(id ?? 0)
      needsRecovery.value = !!preservedQuestion.value
    },
    { flush: 'sync' },
  )
  watch(
    () => auth.member,
    () => {
      cancel()
      activeId.value = toValue(roomId)
    },
    { flush: 'sync' },
  )
  onScopeDispose(cancel)

  async function recover() {
    const id = activeId.value
    if (sending.value || !id) return
    const signal = controller.signal
    sending.value = true
    const loaded = await history.refreshMessages()
    if (signal.aborted) return
    sending.value = false
    needsRecovery.value = !loaded
    if (loaded) {
      optimistic.value = []
      writeSubmission(id, '')
      notice.value = '저장된 대화를 다시 확인했습니다. 이전 질문은 자동으로 다시 보내지 않습니다.'
    }
  }
  async function submit(content: string): Promise<boolean> {
    if (
      sending.value ||
      needsRecovery.value ||
      !auth.member ||
      !content.trim() ||
      content.length > 2000
    )
      return false
    sending.value = true
    notice.value = ''
    noticeIsError.value = false
    guidance.value = []
    preservedQuestion.value = content
    const signal = controller.signal
    let accepted = false
    let posted = false
    let id: number | undefined
    let previousTitle: string | undefined
    try {
      if (!activeId.value) {
        const room = await rooms.createRoom()
        if (signal.aborted) return false
        activeId.value = room.roomId
        created(room.roomId)
        await history.loadMessages()
        if (signal.aborted) return false
      }
      id = activeId.value!
      // Only a room's first question gets a generated title.
      previousTitle = history.messages.value.length
        ? undefined
        : (rooms.roomDetails[id]?.title ?? rooms.rooms.find((room) => room.roomId === id)?.title)
      const now = new Date().toISOString()
      optimistic.value = [
        {
          messageId: -1,
          roomId: id,
          messageRole: 'USER',
          content,
          sources: [],
          replyToMessageId: null,
          createdAt: now,
        },
        {
          messageId: -2,
          roomId: id,
          messageRole: 'ASSISTANT',
          content: '',
          sources: [],
          replyToMessageId: null,
          createdAt: now,
        },
      ]
      writeSubmission(id, content)
      posted = true
      shown(id)
      await streamChatMessage(id, content, {
        signal,
        onEvent(event) {
          if (signal.aborted) return
          const question = optimistic.value[0]
          const answer = optimistic.value[1]
          if (!question || !answer) return
          if (event.type === 'meta') {
            accepted = true
            question.messageId = event.data.userMessageId
            answer.replyToMessageId = event.data.userMessageId
          } else if (event.type === 'delta') answer.content += event.data.text
          else if (event.type === 'done') {
            answer.messageId = event.data.assistantMessageId
            answer.sources = event.data.sources
          }
        },
      })
      if (signal.aborted) return false
      history.upsertMessages(optimistic.value)
      optimistic.value = []
      preservedQuestion.value = ''
      writeSubmission(id, '')
      notice.value = '답변이 완료되었습니다.'
      void rooms.loadRooms()
      if (previousTitle !== undefined) void rooms.refreshRoomTitle(id, previousTitle)
      return true
    } catch (failure) {
      if (signal.aborted) return false
      // Stream errors and axios errors from room creation both carry status at the top level.
      const details = (failure ?? {}) as Partial<ChatStreamRequestError>
      const rejected = !posted || (!accepted && details.accepted === false)
      noticeIsError.value = true
      if (rejected) {
        if (activeId.value) writeSubmission(activeId.value, '')
        optimistic.value = []
        const { status } = details
        // A 401 here means the token refresh failed. Before the POST the failure comes from
        // creating the room, where a 5xx or no response says nothing about the input.
        const temporary = status === 401 || (!posted && (!status || status >= 500))
        notice.value =
          posted && status === 503
            ? '지금은 답변 서버에 문제가 있어 질문을 보내지 못했습니다. 잠시 후 다시 시도해 주세요.'
            : temporary
              ? '일시적인 문제로 질문을 보내지 못했습니다. 잠시 후 다시 시도해 주세요.'
              : '질문을 전송하지 못했습니다. 작성 내용을 확인한 뒤 다시 보내 주세요.'
        return false
      }
      // The server titles the room once the question is saved, even if the answer fails.
      if (accepted && previousTitle !== undefined) void rooms.refreshRoomTitle(id!, previousTitle)
      const { message, actions } = details
      if (message && actions?.length)
        guidance.value = [message, ...actions.map((action) => actionGuides[action])]
      notice.value = accepted
        ? '질문은 접수됐지만 답변을 완료하지 못했습니다. 저장된 대화를 확인합니다.'
        : '연결이 끊겨 질문 접수 여부를 확인합니다. 질문은 자동으로 다시 보내지 않습니다.'
      needsRecovery.value = true
      const loaded = await history.refreshMessages()
      if (signal.aborted) return false
      needsRecovery.value = !loaded
      if (loaded) {
        optimistic.value = []
        writeSubmission(activeId.value!, '')
      } else
        notice.value =
          '저장 여부를 확인하지 못했습니다. 대화 내역을 다시 확인한 뒤 질문을 작성해 주세요.'
      return true // Submitted or uncertain: keep a separate copy, never leave it ready to resend.
    } finally {
      if (!signal.aborted) sending.value = false
    }
  }
  return {
    history,
    messages,
    sending,
    notice,
    noticeIsError,
    guidance,
    needsRecovery,
    preservedQuestion,
    submit,
    recover,
  }
}
