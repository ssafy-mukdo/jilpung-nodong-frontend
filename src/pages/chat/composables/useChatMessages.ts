import { isAxiosError, isCancel } from 'axios'
import { onScopeDispose, ref, toValue, watch } from 'vue'
import type { MaybeRefOrGetter } from 'vue'
import { listChatMessages } from '@/api/chatMessageApi'
import { useAuthStore } from '@/stores/authStore'
import type { ChatMessage } from '@/types/chatMessage'

function timestampKey(value: string) {
  return value.replace(
    /(?:\.(\d+))?Z$/,
    (_, fraction: string | undefined) => `.${(fraction ?? '').padEnd(9, '0')}Z`,
  )
}

export function useChatMessages(roomId: MaybeRefOrGetter<number | undefined>) {
  const auth = useAuthStore()
  const messages = ref<ChatMessage[]>([])
  const isLoading = ref(false)
  const isLoadingMore = ref(false)
  const hasLoaded = ref(false)
  const hasMore = ref(false)
  const error = ref<string | null>(null)
  const errorStatus = ref<number | null>(null)
  let controller = new AbortController()
  let cursor: string | undefined
  let pending: Promise<boolean> | undefined
  const failedAppend = ref(false)

  function cancel() {
    controller.abort()
    controller = new AbortController()
    pending = undefined
    isLoading.value = false
    isLoadingMore.value = false
  }

  function upsertMessages(incoming: ChatMessage[]) {
    const merged = new Map(messages.value.map((message) => [message.messageId, message]))
    for (const message of incoming) {
      if (message.roomId === toValue(roomId)) merged.set(message.messageId, message)
    }
    messages.value = [...merged.values()].sort(
      (a, b) =>
        timestampKey(a.createdAt).localeCompare(timestampKey(b.createdAt)) ||
        a.messageId - b.messageId,
    )
  }

  function load(append: boolean): Promise<boolean> {
    if (pending) return pending
    const id = toValue(roomId)
    if (!id || !auth.member || (append && !hasMore.value)) return Promise.resolve(false)
    const signal = controller.signal
    isLoading.value = !append
    isLoadingMore.value = append
    error.value = null
    errorStatus.value = null
    pending = listChatMessages(id, append ? cursor : undefined, 20, signal)
      .then((page) => {
        if (signal.aborted) return false
        if (!append) messages.value = []
        upsertMessages(page.content)
        cursor = page.nextCursor ?? undefined
        hasMore.value = page.hasNext
        hasLoaded.value = true
        return true
      })
      .catch((failure: unknown) => {
        if (signal.aborted || isCancel(failure)) return false
        failedAppend.value = append
        error.value = '대화를 불러오지 못했습니다. 다시 시도해 주세요.'
        errorStatus.value = isAxiosError(failure) ? (failure.response?.status ?? null) : null
        return false
      })
      .finally(() => {
        if (signal.aborted) return
        pending = undefined
        isLoading.value = false
        isLoadingMore.value = false
      })
    return pending
  }

  function refreshMessages() {
    cancel()
    return load(false)
  }

  watch(
    [() => toValue(roomId), () => auth.member],
    () => {
      cancel()
      messages.value = []
      cursor = undefined
      hasLoaded.value = false
      hasMore.value = false
      error.value = null
      errorStatus.value = null
      failedAppend.value = false
      void load(false)
    },
    { immediate: true, flush: 'sync' },
  )
  onScopeDispose(cancel)

  return {
    messages,
    isLoading,
    isLoadingMore,
    hasLoaded,
    hasMore,
    error,
    errorStatus,
    failedAppend,
    loadMessages: () => load(false),
    refreshMessages,
    loadMore: () => load(true),
    retry: () => load(failedAppend.value),
    upsertMessages,
    cancel,
  }
}
