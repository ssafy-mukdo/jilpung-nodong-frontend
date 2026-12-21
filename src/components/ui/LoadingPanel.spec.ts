import { mount } from '@vue/test-utils'
import { expect, it, vi, afterEach } from 'vitest'
import LoadingPanel from './LoadingPanel.vue'
afterEach(() => {
  vi.useRealTimers()
})
it('짧은 로딩은 건너뛰고 지연된 조회에서만 스켈레톤을 노출한다', async () => {
  vi.useFakeTimers()
  const panel = mount(LoadingPanel, {
    props: { loading: true, label: '내 상담' },
    slots: { default: '상담 제목', skeleton: '행 모양' },
  })
  expect(panel.attributes('aria-busy')).toBe('true')
  await vi.advanceTimersByTimeAsync(100)
  expect(panel.text()).toBe('')
  await panel.setProps({ loading: false })
  await vi.advanceTimersByTimeAsync(200)
  expect(panel.text()).toBe('상담 제목')
  await panel.setProps({ loading: true })
  await vi.advanceTimersByTimeAsync(180)
  expect(panel.get('[aria-hidden="true"]').text()).toBe('행 모양')
  await panel.setProps({ loading: false })
  expect(panel.attributes('aria-busy')).toBe('false')
  panel.unmount()
})
