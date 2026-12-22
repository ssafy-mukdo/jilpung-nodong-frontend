import { mount } from '@vue/test-utils'
import { expect, test, vi } from 'vitest'
import { defineComponent } from 'vue'
import { useKeepFocus } from './useKeepFocus'

test('실행한 작업이 실패해도 거부를 내보내지 않고 오류를 콘솔에 남긴다', async () => {
  const log = vi.spyOn(globalThis.console, 'error').mockImplementation(() => {})
  let keepFocus!: ReturnType<typeof useKeepFocus>
  mount(
    defineComponent({
      setup() {
        keepFocus = useKeepFocus()
        return () => null
      },
    }),
  )
  const error = new Error('요청 실패')

  await expect(
    keepFocus(
      () => null,
      () => Promise.reject(error),
    ),
  ).resolves.toBeUndefined()

  expect(log).toHaveBeenCalledWith(error)
  log.mockRestore()
})
