import { mount } from '@vue/test-utils'
import { it, expect } from 'vitest'
import { router } from './router'
import App from './App.vue'

it('기본 경로에서 질풍노도 화면을 표시한다', async () => {
  await router.push('/')
  await router.isReady()
  const wrapper = mount(App, { global: { plugins: [router] } })
  expect(wrapper.get('main h1').text()).toBe('질풍노도')
  wrapper.unmount()
})
