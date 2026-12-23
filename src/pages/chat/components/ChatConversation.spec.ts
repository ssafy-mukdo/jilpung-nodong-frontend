import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import ChatConversation from './ChatConversation.vue'
import { clearDrafts, writeSubmission } from '@/stores/chatDrafts'
import { useAuthStore } from '@/stores/authStore'
import { useChatRoomStore } from '@/stores/chatRoomStore'
import { streamChatMessage } from '@/api/chatStreamApi'

vi.mock('@/api/chatStreamApi', () => ({ streamChatMessage: vi.fn() }))
const state = vi.hoisted(() => ({ current: null as unknown }))
vi.mock('../composables/useChatMessages', () => ({ useChatMessages: () => state.current }))

function setup() {
  const pinia = createPinia()
  const wrapper = mount(ChatConversation, {
    props: { roomId: 1 },
    attachTo: document.body,
    global: { plugins: [pinia], stubs: { RouterLink: { template: '<a><slot /></a>' } } },
  })
  return { wrapper, auth: useAuthStore(pinia), rooms: useChatRoomStore(pinia) }
}
const message = (id: number, role: 'USER' | 'ASSISTANT') => ({
  messageId: id,
  roomId: 1,
  replyToMessageId: null,
  messageRole: role,
  content: '<script>긴 URL https://example.test/' + '경로'.repeat(80) + '\n줄바꿈</script>',
  sources:
    role === 'ASSISTANT'
      ? [{ type: 'LAW', id: 1, title: '근로기준법', docNo: '제1조', answeredAt: null }]
      : [],
  createdAt: '2026-12-21T06:00:00Z',
})
function history() {
  return {
    messages: ref([message(1, 'USER'), message(2, 'ASSISTANT')]),
    isLoading: ref(false),
    isLoadingMore: ref(false),
    hasLoaded: ref(true),
    hasMore: ref(true),
    error: ref<string | null>(null),
    errorStatus: ref<number | null>(null),
    failedAppend: ref(false),
    retry: vi.fn(),
    loadMore: vi.fn(),
    loadMessages: vi.fn(),
    upsertMessages: vi.fn(),
  }
}
function locked(field: globalThis.HTMLTextAreaElement) {
  expect(field.getAttribute('aria-disabled')).toBe(String(field.readOnly))
  return field.readOnly
}
beforeEach(() => {
  clearDrafts()
  vi.mocked(streamChatMessage).mockReset()
  state.current = history()
})

describe('대화 상세', () => {
  it('일반 텍스트와 날짜·시각을 표시하고 출처를 닫아도 버튼 초점을 유지한다', async () => {
    const { wrapper } = setup()
    expect(wrapper.findAll('article')).toHaveLength(2)
    expect(wrapper.find('script').exists()).toBe(false)
    expect(wrapper.findAll('time')).toHaveLength(2)
    expect(wrapper.findAll('.conversation__date')).toHaveLength(1)
    const toggle = wrapper.get('.message__sources-toggle')
    ;(toggle.element as globalThis.HTMLButtonElement).focus()
    await toggle.trigger('click')
    expect(toggle.attributes('aria-expanded')).toBe('true')
    expect(wrapper.get('.message__sources').text()).toContain('근로기준법')
    await toggle.trigger('click')
    expect(wrapper.find('.message__sources').exists()).toBe(false)
    expect(document.activeElement).toBe(toggle.element)
    expect(wrapper.get('[aria-label="질문 전송"]').attributes('disabled')).toBeDefined()
    wrapper.unmount()
  })

  it('출처 종류를 한글로 표시하고 모르는 값은 그대로 둔다', async () => {
    const current = state.current as ReturnType<typeof history>
    current.messages.value = [
      {
        ...message(2, 'ASSISTANT'),
        sources: ['FAQ', 'RULING', 'LAW'].map((type, index) => ({
          type,
          id: index + 1,
          title: '근로기준법',
          docNo: '제1조',
          answeredAt: null,
        })),
      },
    ]
    const { wrapper } = setup()
    await wrapper.get('.message__sources-toggle').trigger('click')
    expect(
      wrapper.findAll('.message__sources li > span:first-of-type').map((type) => type.text()),
    ).toEqual(['상담 문답', '질의회시', 'LAW'])
    wrapper.unmount()
  })

  it('출처 없이 저장이 끝난 답변에만 근거 자료가 없다고 안내한다', async () => {
    const current = state.current as ReturnType<typeof history>
    current.messages.value = [
      message(1, 'USER'),
      { ...message(2, 'ASSISTANT'), sources: [] },
      { ...message(3, 'ASSISTANT'), sources: undefined as never },
      message(4, 'ASSISTANT'),
      { ...message(5, 'ASSISTANT'), sources: [], content: '' },
      { ...message(-2, 'ASSISTANT'), sources: [] },
    ]
    const { wrapper } = setup()
    expect(
      wrapper
        .findAll('article')
        .map((article) => article.text().includes('참고한 근거 자료가 없는 답변입니다.')),
    ).toEqual([false, true, true, false, false, false])
    wrapper.unmount()
  })

  it('공백·초과 입력을 차단하고 ShiftEnter·IME를 지키며 Enter 전송 중 중복을 막는다', async () => {
    const { wrapper, auth } = setup()
    auth.member = { memberId: 1 } as never
    await flushPromises()
    const field = wrapper.get('textarea')
    const send = wrapper.get('[aria-label="질문 전송"]')
    await field.setValue('   ')
    expect(send.attributes('disabled')).toBeDefined()
    await field.setValue('x'.repeat(2001))
    expect(send.attributes('disabled')).toBeDefined()
    await field.setValue('상담 질문')
    await field.trigger('keydown', { key: 'Enter', shiftKey: true })
    await field.trigger('keydown', { key: 'Enter', isComposing: true })
    await field.trigger('compositionstart')
    await field.trigger('keydown', { key: 'Enter' })
    expect(streamChatMessage).not.toHaveBeenCalled()
    await field.trigger('compositionend')
    vi.mocked(streamChatMessage).mockImplementation(() => new Promise(() => {}))
    await field.trigger('keydown', { key: 'Enter' })
    await field.trigger('keydown', { key: 'Enter' })
    await send.trigger('click')
    expect(streamChatMessage).toHaveBeenCalledTimes(1)
    expect(field.attributes('readonly')).toBeDefined()
    expect(wrapper.text()).toContain('답변을 준비하고 있습니다')
    wrapper.unmount()
  })

  it('질문을 보내면 입력란을 비우고 답변이 끝날 때까지 잠근다', async () => {
    let finish!: () => void
    vi.mocked(streamChatMessage).mockImplementation(
      () => new Promise((resolve) => (finish = resolve as () => void)),
    )
    const { wrapper, auth, rooms } = setup()
    rooms.loadRooms = vi.fn()
    auth.member = { memberId: 1 } as never
    await flushPromises()
    const field = wrapper.get('textarea')
    await field.setValue('상담 질문')
    await wrapper.get('[aria-label="질문 전송"]').trigger('click')
    expect(field.element.value).toBe('')
    expect(locked(field.element)).toBe(true)
    expect(wrapper.text()).toContain('상담 질문')
    finish()
    await flushPromises()
    expect(field.element.value).toBe('')
    expect(locked(field.element)).toBe(false)
    wrapper.unmount()
  })

  it('저장되지 않고 거절된 질문은 입력란에 되돌린다', async () => {
    vi.mocked(streamChatMessage).mockRejectedValue({ status: 503, accepted: false })
    const { wrapper, auth } = setup()
    auth.member = { memberId: 1 } as never
    await flushPromises()
    const field = wrapper.get('textarea')
    await field.setValue('상담 질문')
    await wrapper.get('[aria-label="질문 전송"]').trigger('click')
    await flushPromises()
    expect(field.element.value).toBe('상담 질문')
    expect(locked(field.element)).toBe(false)
    wrapper.unmount()
  })

  it('답변을 받다가 방을 옮기면 보낸 질문을 어느 방의 입력란에도 남기지 않는다', async () => {
    vi.mocked(streamChatMessage).mockImplementation(
      (_id, _content, options) =>
        new Promise((_resolve, reject) =>
          options.signal!.addEventListener('abort', () => reject(new Error('aborted'))),
        ),
    )
    const { wrapper, auth } = setup()
    auth.member = { memberId: 1 } as never
    await flushPromises()
    const field = wrapper.get('textarea')
    await field.setValue('상담 질문')
    await wrapper.get('[aria-label="질문 전송"]').trigger('click')
    await wrapper.setProps({ roomId: 2 })
    await flushPromises()
    expect(field.element.value).toBe('')
    expect(locked(field.element)).toBe(false)
    await wrapper.setProps({ roomId: 1 })
    await flushPromises()
    expect(field.element.value).toBe('')
    wrapper.unmount()
  })

  it('주소가 늦게 바뀌어도 새 상담에서 보낸 질문이 입력란에 다시 나타나지 않는다', async () => {
    vi.mocked(streamChatMessage).mockImplementation(() => new Promise(() => {}))
    const { wrapper, auth, rooms } = setup()
    auth.member = { memberId: 1 } as never
    rooms.createRoom = vi.fn().mockResolvedValue({ roomId: 100 })
    await wrapper.setProps({ roomId: undefined })
    await flushPromises()
    const field = wrapper.get('textarea')
    await field.setValue('첫 질문')
    await wrapper.get('[aria-label="질문 전송"]').trigger('click')
    await flushPromises()
    expect(streamChatMessage).toHaveBeenCalledTimes(1)
    expect(field.element.value).toBe('')
    await wrapper.setProps({ roomId: 100 })
    expect(field.element.value).toBe('')
    wrapper.unmount()
  })

  it('방이 만들어지기 전에 다른 상담으로 가도 새 상담에 쓴 질문은 남는다', async () => {
    const { wrapper, auth, rooms } = setup()
    auth.member = { memberId: 1 } as never
    rooms.createRoom = vi.fn(() => new Promise<never>(() => {}))
    await wrapper.setProps({ roomId: undefined })
    await flushPromises()
    const field = wrapper.get('textarea')
    await field.setValue('첫 질문')
    await wrapper.get('[aria-label="질문 전송"]').trigger('click')
    expect(rooms.createRoom).toHaveBeenCalledTimes(1)
    expect(locked(field.element)).toBe(true)
    await wrapper.setProps({ roomId: 2 })
    expect(field.element.value).toBe('')
    await wrapper.setProps({ roomId: undefined })
    expect(field.element.value).toBe('첫 질문')
    wrapper.unmount()
  })

  it('방별 메모리 초안을 복원하고 세션 변경 시 삭제한다', async () => {
    const { wrapper, auth } = setup()
    await wrapper.get('textarea').setValue('첫 방 초안')
    await wrapper.setProps({ roomId: 2 })
    expect((wrapper.get('textarea').element as globalThis.HTMLTextAreaElement).value).toBe('')
    await wrapper.get('textarea').setValue('다른 방 초안')
    await wrapper.setProps({ roomId: 1 })
    expect((wrapper.get('textarea').element as globalThis.HTMLTextAreaElement).value).toBe(
      '첫 방 초안',
    )
    expect(wrapper.get('textarea').attributes('maxlength')).toBe('2000')
    auth.member = {
      memberId: 99,
      email: 'new@example.test',
      nickname: '새 사용자',
      memberRole: 'USER',
    }
    await flushPromises()
    expect((wrapper.get('textarea').element as globalThis.HTMLTextAreaElement).value).toBe('')
    wrapper.unmount()
  })

  it('과거 메시지를 추가할 때 높이 차만큼 읽던 위치를 유지한다', async () => {
    const current = state.current as ReturnType<typeof history>
    const { wrapper } = setup()
    const element = wrapper.get('[aria-label="대화 내역"]').element as globalThis.HTMLElement
    let height = 500
    Object.defineProperty(element, 'scrollHeight', { get: () => height })
    element.scrollTop = 90
    current.loadMore.mockImplementation(async () => {
      height = 800
      current.messages.value.unshift(message(3, 'USER'))
    })
    await wrapper.get('.conversation__older button').trigger('click')
    await flushPromises()
    expect(element.scrollTop).toBe(390)
    wrapper.unmount()
  })

  it('이미 받은 대화를 다시 받는 동안에는 대화를 스켈레톤으로 바꾸지 않는다', async () => {
    const current = state.current as ReturnType<typeof history>
    const { wrapper } = setup()
    const first = wrapper.get('article').element
    current.isLoading.value = true
    await flushPromises()
    expect(wrapper.find('.conversation__skeleton').exists()).toBe(false)
    expect(wrapper.get('article').element).toBe(first)
    expect(wrapper.get('[aria-label="대화 내역"]').attributes('aria-busy')).toBe('true')
    wrapper.unmount()
  })

  it('다시 받기에 실패하면 대화 위에는 오류를 띄우지 않고 이전 메시지는 계속 불러온다', async () => {
    writeSubmission(1, '확인하지 못한 질문')
    const current = state.current as ReturnType<typeof history>
    current.error.value = '대화를 불러오지 못했습니다.'
    const { wrapper } = setup()
    const region = wrapper.get('[aria-label="대화 내역"]')
    expect(region.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.get('.conversation__recovery').text()).toContain('대화 내역 다시 확인')
    const older = region.get('.conversation__older button')
    expect(older.text()).toBe('이전 메시지 불러오기')
    await older.trigger('click')
    expect(current.loadMore).toHaveBeenCalledOnce()
    expect(current.retry).not.toHaveBeenCalled()

    current.failedAppend.value = true
    await flushPromises()
    expect(region.get('[role="alert"]').text()).toBe('대화를 불러오지 못했습니다.')
    expect(older.text()).toBe('이전 메시지 다시 시도')
    wrapper.unmount()
  })

  it('최초 조회 완료 시 최신 위치로 이동하고 빈 대화를 안내한다', async () => {
    const current = state.current as ReturnType<typeof history>
    current.hasLoaded.value = false
    current.isLoading.value = true
    const { wrapper } = setup()
    const element = wrapper.get('[aria-label="대화 내역"]').element as globalThis.HTMLElement
    Object.defineProperty(element, 'scrollHeight', { value: 900 })
    expect(wrapper.get('[aria-label="대화 내역"]').attributes('aria-busy')).toBe('true')
    current.hasLoaded.value = true
    await flushPromises()
    expect(element.scrollTop).toBe(0)
    current.isLoading.value = false
    await flushPromises()
    expect(element.scrollTop).toBe(900)
    current.messages.value = []
    await flushPromises()
    expect(wrapper.text()).toContain('아직 대화가 없습니다')
    expect(wrapper.text()).toContain(
      'AI 상담을 통해 쉽고 빠르게 소중한 권리와 의무를 지킬 수 있습니다',
    )
    wrapper.unmount()
  })

  it('입력창 아래 한 줄에 평소에는 참고 안내를, 답변을 받는 동안에는 진행 상태를 보여준다', async () => {
    vi.mocked(streamChatMessage).mockImplementation(() => new Promise(() => {}))
    const { wrapper, auth } = setup()
    auth.member = { memberId: 1 } as never
    await flushPromises()
    const input = wrapper.get('textarea')
    const lines = () => wrapper.findAll('.conversation__composer > p').map((line) => line.text())
    const expectDescribed = () => {
      for (const id of input.attributes('aria-describedby')!.split(' '))
        expect(document.getElementById(id), id).not.toBeNull()
    }
    expect(lines()).toEqual(['AI 답변은 참고용입니다. 중요한 내용은 출처를 확인해 주세요.'])
    expectDescribed()

    await input.setValue('퇴직금이 궁금합니다.')
    await wrapper.get('[aria-label="질문 전송"]').trigger('click')
    await flushPromises()
    expect(lines()).toEqual(['답변을 받는 중입니다.'])
    expectDescribed()
    wrapper.unmount()
  })

  it.each([403, 404])('%s 메시지 오류에서 목록 복귀만 제공한다', async (status) => {
    const current = state.current as ReturnType<typeof history>
    current.hasLoaded.value = false
    current.error.value = '대화에 접근할 수 없습니다.'
    current.errorStatus.value = status
    const { wrapper } = setup()
    expect(wrapper.get('[role="alert"]').text()).toContain('접근')
    expect(wrapper.text()).toContain('상담 목록으로')
    expect(wrapper.find('.conversation__state button').exists()).toBe(false)
    wrapper.unmount()
  })
})
