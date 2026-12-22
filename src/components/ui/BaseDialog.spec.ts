import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { defineComponent, nextTick } from 'vue'
import BaseDialog from './BaseDialog.vue'

enableAutoUnmount(afterEach)

beforeAll(() => {
  // jsdom exposes HTMLDialogElement but omits its modal methods.
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = true
        this.querySelector('button')?.focus()
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = false
        queueMicrotask(() => this.dispatchEvent(new Event('close')))
      },
    },
  })
})

afterAll(() => {
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
})

function mountDialog(initiallyOpen = false) {
  const wrapper = mount(
    defineComponent({
      components: { BaseDialog },
      data: () => ({ open: initiallyOpen }),
      template: `
        <div>
          <button type="button" @click="open = true">열기</button>
          <BaseDialog v-model="open" title="참고 출처">
            <p>근로기준법</p>
            <template #footer><button type="button">확인</button></template>
          </BaseDialog>
        </div>
      `,
    }),
    { attachTo: document.body },
  )

  return {
    wrapper,
    dialog: wrapper.get<HTMLDialogElement>('dialog'),
    opener: wrapper.get('button'),
  }
}

describe('BaseDialog', () => {
  it('초기 모델이 열려 있으면 제목과 슬롯을 표시한다', async () => {
    const { dialog } = mountDialog(true)
    await nextTick()

    expect(dialog.element.open).toBe(true)
    expect(dialog.attributes('aria-labelledby')).toBe(dialog.get('h2').attributes('id'))
    expect(dialog.get('h2').text()).toBe('참고 출처')
    expect(dialog.get('p').text()).toBe('근로기준법')
    expect(dialog.get('footer').text()).toBe('확인')
  })

  it('부모가 모델을 닫으면 열기 버튼으로 초점을 돌린다', async () => {
    const { wrapper, dialog, opener } = mountDialog()
    expect(dialog.element.open).toBe(false)

    opener.element.focus()
    await opener.trigger('click')
    expect(dialog.element.open).toBe(true)
    expect(document.activeElement).toBe(dialog.get('button[aria-label="닫기"]').element)

    wrapper.vm.open = false
    await nextTick()
    expect(dialog.element.open).toBe(false)
    expect(document.activeElement).toBe(opener.element)
  })

  it('닫기 버튼을 누르면 모델을 닫고 초점을 돌린다', async () => {
    const { wrapper, dialog, opener } = mountDialog()
    opener.element.focus()
    await opener.trigger('click')

    await dialog.get('button[aria-label="닫기"]').trigger('click')

    expect(wrapper.vm.open).toBe(false)
    expect(dialog.element.open).toBe(false)
    expect(document.activeElement).toBe(opener.element)
  })

  it('Escape로 발생하는 취소 이벤트를 모델과 동기화한다', async () => {
    const { wrapper, dialog, opener } = mountDialog()
    opener.element.focus()
    await opener.trigger('click')

    const cancel = new Event('cancel', { cancelable: true })
    dialog.element.dispatchEvent(cancel)
    await nextTick()

    expect(cancel.defaultPrevented).toBe(true)
    expect(wrapper.vm.open).toBe(false)
    expect(dialog.element.open).toBe(false)
    expect(document.activeElement).toBe(opener.element)
  })

  it('브라우저에서 닫혔는데 부모가 닫기를 거부하면 다시 열어 모델과 맞춘다', async () => {
    const wrapper = mount(
      defineComponent({
        components: { BaseDialog },
        data: () => ({ open: false, locked: false }),
        methods: {
          setOpen(open: boolean) {
            if (!this.locked) this.open = open
          },
        },
        template: `
          <div>
            <button type="button" @click="open = true">열기</button>
            <BaseDialog :model-value="open" title="처리 중" @update:model-value="setOpen">
              <p>요청을 처리하고 있습니다.</p>
            </BaseDialog>
          </div>
        `,
      }),
      { attachTo: document.body },
    )
    const dialog = wrapper.get<HTMLDialogElement>('dialog')
    const opener = wrapper.get('button')
    opener.element.focus()
    await opener.trigger('click')

    wrapper.vm.locked = true
    dialog.element.close()
    await flushPromises()

    expect(wrapper.vm.open).toBe(true)
    expect(dialog.element.open).toBe(true)
    expect(document.activeElement).toBe(dialog.get('button[aria-label="닫기"]').element)

    wrapper.vm.locked = false
    await dialog.get('button[aria-label="닫기"]').trigger('click')

    expect(dialog.element.open).toBe(false)
    expect(document.activeElement).toBe(opener.element)
  })

  it('브라우저에서 닫히면 모델과 초점을 복원한다', async () => {
    const { wrapper, dialog, opener } = mountDialog()
    opener.element.focus()
    await opener.trigger('click')

    dialog.element.close()
    await nextTick()

    expect(wrapper.vm.open).toBe(false)
    expect(document.activeElement).toBe(opener.element)
  })
})
