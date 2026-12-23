import { enableAutoUnmount, mount } from '@vue/test-utils'
import { afterEach, expect, test, vi } from 'vitest'
import { defineComponent } from 'vue'
import { useSidebarWidth } from './useSidebarWidth'

const key = 'chat-sidebar-width'
const chatOptions = {
  storageKey: key,
  defaultWidth: 336,
  minWidth: 280,
  maxWidth: 480,
  maxRatio: 0.5,
}
const adminKey = 'admin-sidebar-width'
const adminOptions = {
  storageKey: adminKey,
  defaultWidth: 240,
  minWidth: 200,
  maxWidth: 360,
  maxRatio: 0.3,
}

enableAutoUnmount(afterEach)
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  globalThis.localStorage.clear()
})

function setup(options = chatOptions) {
  let sidebar!: ReturnType<typeof useSidebarWidth>
  const wrapper = mount(
    defineComponent({
      setup() {
        sidebar = useSidebarWidth(options)
        return () => null
      },
    }),
  )
  return { wrapper, sidebar }
}

function resizeWindow(width: number) {
  vi.stubGlobal('innerWidth', width)
  globalThis.dispatchEvent(new globalThis.Event('resize'))
}

function press(
  sidebar: ReturnType<typeof useSidebarWidth>,
  pressed: string,
  modifiers: globalThis.KeyboardEventInit = {},
) {
  const event = new globalThis.KeyboardEvent('keydown', {
    key: pressed,
    cancelable: true,
    ...modifiers,
  })
  sidebar.resizeByKey(event)
  return event
}

test('저장값이 없으면 기본 폭을 쓴다', () => {
  const { sidebar } = setup()

  expect(sidebar.width.value).toBe(336)
  expect(sidebar.minWidth).toBe(280)
  expect(sidebar.maxWidth.value).toBe(480)
})

test('저장한 폭을 복원한다', () => {
  globalThis.localStorage.setItem(key, '400')

  expect(setup().sidebar.width.value).toBe(400)
})

test.each(['abc', 'NaN', 'Infinity', '-Infinity', '', '  '])(
  '잘못된 저장값 "%s"는 기본 폭으로 처리한다',
  (stored) => {
    globalThis.localStorage.setItem(key, stored)

    expect(setup().sidebar.width.value).toBe(336)
  },
)

test('저장소가 예외를 던져도 기본 폭으로 동작하고 조절할 수 있다', () => {
  const read = vi.spyOn(globalThis.Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('SecurityError')
  })
  const write = vi.spyOn(globalThis.Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('QuotaExceededError')
  })
  const { sidebar } = setup()

  expect(sidebar.width.value).toBe(336)
  expect(() => press(sidebar, 'ArrowRight')).not.toThrow()
  expect(sidebar.width.value).toBe(352)
  expect(read).toHaveBeenCalled()
  expect(write).toHaveBeenCalled()
})

test.each([
  ['100', 280],
  ['900', 480],
])('저장값 %s는 최소와 최대 안으로 자른다', (stored, expected) => {
  globalThis.localStorage.setItem(key, stored)

  expect(setup().sidebar.width.value).toBe(expected)
})

test.each([
  [701, 350],
  [400, 280],
])('창 너비 %i에서는 최대 폭이 %i이다', (viewport, expected) => {
  vi.stubGlobal('innerWidth', viewport)
  globalThis.localStorage.setItem(key, '480')
  const { sidebar } = setup()

  expect(sidebar.maxWidth.value).toBe(expected)
  expect(sidebar.width.value).toBe(expected)
})

test('창이 좁아졌다가 넓어지면 고른 폭으로 돌아온다', () => {
  globalThis.localStorage.setItem(key, '460')
  const { sidebar } = setup()

  resizeWindow(700)
  expect(sidebar.width.value).toBe(350)
  expect(sidebar.maxWidth.value).toBe(350)

  resizeWindow(1360)
  expect(sidebar.width.value).toBe(460)
  expect(sidebar.maxWidth.value).toBe(480)
})

test('unmount한 뒤에는 창 크기를 따라가지 않는다', () => {
  const { wrapper, sidebar } = setup()

  wrapper.unmount()
  resizeWindow(400)

  expect(sidebar.maxWidth.value).toBe(480)
})

test('좌우 화살표로 16px씩 조절하고 저장한다', () => {
  const { sidebar } = setup()

  expect(press(sidebar, 'ArrowRight').defaultPrevented).toBe(true)
  expect(sidebar.width.value).toBe(352)
  expect(globalThis.localStorage.getItem(key)).toBe('352')

  expect(press(sidebar, 'ArrowLeft').defaultPrevented).toBe(true)
  press(sidebar, 'ArrowLeft')
  expect(sidebar.width.value).toBe(320)
  expect(globalThis.localStorage.getItem(key)).toBe('320')
})

test.each([
  ['280', 'ArrowLeft'],
  ['480', 'ArrowRight'],
])('%s에서 %s를 눌러도 범위를 벗어나지 않는다', (stored, pressed) => {
  globalThis.localStorage.setItem(key, stored)
  const { sidebar } = setup()

  press(sidebar, pressed)

  expect(sidebar.width.value).toBe(Number(stored))
})

test('좁은 창에서는 보이는 폭에서 한 단계 움직이고, 바뀌지 않으면 고른 폭을 지킨다', () => {
  globalThis.localStorage.setItem(key, '480')
  const { sidebar } = setup()
  resizeWindow(700)

  press(sidebar, 'ArrowRight')
  expect(globalThis.localStorage.getItem(key)).toBe('480')

  press(sidebar, 'ArrowLeft')
  expect(sidebar.width.value).toBe(334)
  expect(globalThis.localStorage.getItem(key)).toBe('334')
})

test.each([
  ['ArrowUp', {}],
  ['Home', {}],
  ['End', {}],
  ['ArrowRight', { ctrlKey: true }],
  ['ArrowRight', { metaKey: true }],
  ['ArrowRight', { altKey: true }],
])('%s %o 입력은 무시한다', (pressed, modifiers) => {
  const { sidebar } = setup()

  expect(press(sidebar, pressed, modifiers).defaultPrevented).toBe(false)
  expect(sidebar.width.value).toBe(336)
  expect(globalThis.localStorage.getItem(key)).toBeNull()
})

test('옵션의 저장 키마다 폭을 따로 읽고 저장한다', () => {
  globalThis.localStorage.setItem(key, '400')
  const { sidebar } = setup(adminOptions)

  expect(sidebar.width.value).toBe(240)
  press(sidebar, 'ArrowRight')
  expect(globalThis.localStorage.getItem(adminKey)).toBe('256')
  expect(globalThis.localStorage.getItem(key)).toBe('400')
})

test.each([
  [1360, 360],
  [1000, 300],
  [500, 200],
])('창 너비 %i에서 maxRatio 0.3을 적용한 최대 폭은 %i이다', (viewport, expected) => {
  vi.stubGlobal('innerWidth', viewport)
  globalThis.localStorage.setItem(adminKey, '360')
  const { sidebar } = setup(adminOptions)

  expect(sidebar.maxWidth.value).toBe(expected)
  expect(sidebar.width.value).toBe(expected)
})
