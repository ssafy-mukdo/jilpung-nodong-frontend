import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import BaseButton from './BaseButton.vue'

describe('BaseButton', () => {
  it('기본 스타일과 버튼 유형으로 슬롯을 표시하고 클릭 이벤트를 전달한다', async () => {
    const wrapper = mount(BaseButton, { slots: { default: '계속' } })
    const button = wrapper.get('button')

    expect(button.classes()).toContain('base-button--primary')
    expect(button.attributes('type')).toBe('button')
    expect(button.text()).toBe('계속')

    await button.trigger('click')

    expect(wrapper.emitted('click')).toEqual([[expect.any(MouseEvent)]])
  })

  it('보조와 위험 스타일, 명시한 버튼 유형을 적용한다', async () => {
    const wrapper = mount(BaseButton, { props: { variant: 'secondary', type: 'reset' } })

    expect(wrapper.get('button').classes()).toContain('base-button--secondary')
    expect(wrapper.get('button').attributes('type')).toBe('reset')

    await wrapper.setProps({ variant: 'danger' })

    expect(wrapper.get('button').classes()).toContain('base-button--danger')
  })

  it('로딩 중에 초점과 버튼 내용을 유지하고 중복 제출을 막는다', async () => {
    const form = document.createElement('form')
    const submit = vi.fn((event: SubmitEvent) => event.preventDefault())
    form.addEventListener('submit', submit)
    document.body.append(form)

    const wrapper = mount(BaseButton, {
      attachTo: form,
      props: { type: 'submit' },
      slots: { default: '질문 보내기' },
    })
    const button = wrapper.get('button')
    button.element.focus()
    button.element.click()

    expect(submit).toHaveBeenCalledTimes(1)

    await wrapper.setProps({ loading: true })
    button.element.click()

    expect(button.text()).toBe('질문 보내기')
    expect(button.attributes('aria-busy')).toBe('true')
    expect(button.attributes('aria-disabled')).toBe('true')
    expect(button.get('.base-button__spinner').attributes('aria-hidden')).toBe('true')
    expect(document.activeElement).toBe(button.element)
    expect(wrapper.emitted('click')).toHaveLength(1)
    expect(submit).toHaveBeenCalledTimes(1)

    await wrapper.setProps({ loading: false })
    button.element.click()

    expect(button.attributes('aria-busy')).toBeUndefined()
    expect(submit).toHaveBeenCalledTimes(2)

    wrapper.unmount()
    form.remove()
  })

  it('비활성 버튼의 기본 동작과 클릭 이벤트를 막는다', () => {
    const wrapper = mount(BaseButton, { props: { disabled: true } })
    const button = wrapper.get('button')

    expect(button.element.disabled).toBe(true)

    button.element.click()

    expect(wrapper.emitted('click')).toBeUndefined()
  })
})
