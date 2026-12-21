import { enableAutoUnmount, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import BaseSkeleton from './BaseSkeleton.vue'

enableAutoUnmount(afterEach)

describe('BaseSkeleton', () => {
  it('기본 크기의 장식 블록을 접근성 트리에서 숨긴다', () => {
    const wrapper = mount(BaseSkeleton)

    expect(wrapper.attributes('aria-hidden')).toBe('true')
    expect(wrapper.element.style.width).toBe('100%')
    expect(wrapper.element.style.height).toBe('1rem')
    expect(wrapper.element.style.borderRadius).toBe('var(--radius-control)')
  })

  it('CSS 크기와 모서리 값을 받아 변경을 반영한다', async () => {
    const wrapper = mount(BaseSkeleton, {
      props: { width: 'calc(100% - 2rem)', height: '24px', radius: '50%' },
    })

    expect(wrapper.element.style.width).toBe('calc(100% - 2rem)')
    expect(wrapper.element.style.height).toBe('24px')
    expect(wrapper.element.style.borderRadius).toBe('50%')

    await wrapper.setProps({ height: '32px' })

    expect(wrapper.element.style.height).toBe('32px')
  })
})
