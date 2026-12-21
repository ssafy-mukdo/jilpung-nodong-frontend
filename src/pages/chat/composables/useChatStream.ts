import { computed, onScopeDispose, ref, watch } from 'vue'
import type { MaybeRefOrGetter } from 'vue'
import { toValue } from 'vue'
import { streamChatMessage } from '@/api/chatStreamApi'
import { useAuthStore } from '@/stores/authStore'
import { useChatRoomStore } from '@/stores/chatRoomStore'
import type { ChatMessage } from '@/types/chatMessage'
import { useChatMessages } from './useChatMessages'
import { readSubmission, writeSubmission } from '../drafts'

export function useChatStream(
  roomId: MaybeRefOrGetter<number | undefined>,
  created: (id: number) => void,
) {
  const auth = useAuthStore()
  const rooms = useChatRoomStore()
  const activeId = ref(toValue(roomId))
  const history = useChatMessages(activeId)
  const sending = ref(false)
  const notice = ref('')
  const noticeIsError = ref(false)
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
    if (sending.value || !activeId.value) return
    const signal = controller.signal
    sending.value = true
    await history.loadMessages()
    if (signal.aborted) return
    sending.value = false
    needsRecovery.value = !!history.error.value
    if (!needsRecovery.value) {
      optimistic.value = []
      writeSubmission(activeId.value!, '')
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
    preservedQuestion.value = content
    const signal = controller.signal
    let accepted = false
    let posted = false
    try {
      if (!activeId.value) {
        const room = await rooms.createRoom()
        if (signal.aborted) return false
        activeId.value = room.roomId
        created(room.roomId)
        await history.loadMessages()
        if (signal.aborted) return false
      }
      const id = activeId.value!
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
      return true
    } catch (failure) {
      if (signal.aborted) return false
      const rejected =
        !posted ||
        (!accepted &&
          typeof failure === 'object' &&
          failure !== null &&
          'accepted' in failure &&
          failure.accepted === false)
      noticeIsError.value = true
      if (rejected) {
        if (activeId.value) writeSubmission(activeId.value, '')
        optimistic.value = []
        notice.value = '질문을 전송하지 못했습니다. 작성 내용을 확인한 뒤 다시 보내 주세요.'
        return false
      }
      notice.value = accepted
        ? '질문은 접수됐지만 답변을 완료하지 못했습니다. 저장된 대화를 확인합니다.'
        : '연결이 끊겨 질문 접수 여부를 확인합니다. 질문은 자동으로 다시 보내지 않습니다.'
      needsRecovery.value = true
      await history.loadMessages()
      if (signal.aborted) return false
      needsRecovery.value = !!history.error.value
      if (!needsRecovery.value) {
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
    needsRecovery,
    preservedQuestion,
    submit,
    recover,
  }
}
