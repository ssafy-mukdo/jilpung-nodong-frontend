import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { h } from 'vue'
import BaseInput from './BaseInput.vue'

describe('BaseInput', () => {
  it('문자열 값을 양방향으로 갱신한다', async () => {
    const wrapper = mount(BaseInput, { props: { label: '이름', modelValue: '홍길동' } })
    const input = wrapper.get('input')

    expect(input.element.value).toBe('홍길동')

    await input.setValue('김질풍')

    expect(wrapper.emitted('update:modelValue')).toEqual([['김질풍']])

    await wrapper.setProps({ modelValue: '이노도' })

    expect(input.element.value).toBe('이노도')
  })

  it('숫자 입력을 문자열로 전달하며 입력한 숫자 앞의 0을 유지한다', async () => {
    const wrapper = mount(BaseInput, {
      props: { label: '참조 번호', modelValue: '' },
      attrs: { type: 'number' },
    })

    await wrapper.get('input').setValue('007')

    expect(wrapper.emitted('update:modelValue')).toEqual([['007']])
  })

  it('한글 조합이 끝나면 입력값을 전달한다', async () => {
    const wrapper = mount(BaseInput, { props: { label: '질문', modelValue: '' } })
    const input = wrapper.get('input')

    await input.trigger('compositionstart')
    input.element.value = 'ㅎ'
    await input.trigger('input')

    expect(wrapper.emitted('update:modelValue')).toBeUndefined()

    input.element.value = '한'
    await input.trigger('compositionend')

    expect(wrapper.emitted('update:modelValue')).toEqual([['한']])
  })

  it('서로 다른 기본 ID를 생성하고 각 레이블을 입력 요소에 연결한다', () => {
    const wrapper = mount({
      render: () => [
        h(BaseInput, { label: '이름', modelValue: '' }),
        h(BaseInput, { label: '이메일', modelValue: '' }),
      ],
    })
    const inputIds = wrapper.findAll('input').map(({ element }) => element.id)
    const labelTargets = wrapper.findAll('label').map(({ element }) => element.htmlFor)

    expect(new Set(inputIds).size).toBe(2)
    expect(inputIds.every(Boolean)).toBe(true)
    expect(labelTargets).toEqual(inputIds)
  })

  it('명시한 ID로 도움말과 오류를 연결하고 기존 설명을 유지한다', async () => {
    const wrapper = mount(BaseInput, {
      props: { label: '이메일', id: 'email', modelValue: '', hint: '업무 이메일을 입력하세요.' },
      attrs: { 'aria-describedby': 'form-note' },
    })
    const input = wrapper.get('input')

    expect(wrapper.get('label').attributes('for')).toBe('email')
    expect(input.element.id).toBe('email')
    expect(wrapper.get('#email-hint').text()).toBe('업무 이메일을 입력하세요.')
    expect(input.attributes('aria-describedby')).toBe('form-note email-hint')
    expect(input.attributes('aria-invalid')).toBeUndefined()

    await wrapper.setProps({ error: '이메일 형식을 확인하세요.' })

    expect(wrapper.get('#email-error').text()).toBe('이메일 형식을 확인하세요.')
    expect(input.attributes('aria-describedby')).toBe('form-note email-hint email-error')
    expect(input.attributes('aria-invalid')).toBe('true')

    await wrapper.setProps({ error: undefined })

    expect(input.attributes('aria-describedby')).toBe('form-note email-hint')
    expect(input.attributes('aria-invalid')).toBeUndefined()
  })

  it('네이티브 속성과 이벤트를 입력 요소에 전달한다', async () => {
    const onBlur = vi.fn()
    const wrapper = mount(BaseInput, {
      props: { label: '이메일', modelValue: '' },
      attrs: { name: 'email', type: 'email', required: true, disabled: true, onBlur },
    })
    const input = wrapper.get('input')

    expect(input.element.name).toBe('email')
    expect(input.element.type).toBe('email')
    expect(input.element.required).toBe(true)
    expect(input.element.disabled).toBe(true)
    expect(wrapper.attributes('name')).toBeUndefined()

    input.element.dispatchEvent(new FocusEvent('blur'))

    expect(onBlur).toHaveBeenCalledOnce()
  })
})
