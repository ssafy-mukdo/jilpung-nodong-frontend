import { nextTick, onBeforeUpdate, onUpdated } from 'vue'

type FocusTarget = () => globalThis.HTMLElement | null | undefined

// 누른 버튼이 초점을 가진 채로 사라지거나 비활성화될 때만 초점을 target으로 옮긴다.
// 화면이 바뀌기 직전의 초점을 보므로 그사이 사용자가 다른 곳으로 옮긴 초점은 건드리지 않는다.
// 이 컴포넌트가 다시 그려질 때만 확인하므로 호출한 컴포넌트의 템플릿에 있는 버튼에만 동작한다.
export function useKeepFocus() {
  let pressed: globalThis.Element | null = null
  let fallback: FocusTarget = () => null
  let held = false
  let operation = 0

  onBeforeUpdate(() => {
    held = pressed !== null && globalThis.document.activeElement === pressed
  })
  onUpdated(() => {
    if (!held || !pressed) return
    held = false
    if (pressed.isConnected && !pressed.matches(':disabled')) return
    const next = fallback() ?? null
    next?.focus()
    // 옮겨 간 버튼도 이어서 사라질 수 있어 계속 지켜본다.
    pressed = next
  })

  return async function keepFocus(target: FocusTarget, run: () => unknown) {
    const current = ++operation
    pressed = globalThis.document.activeElement
    fallback = target
    try {
      await run()
      await nextTick()
    } catch (error) {
      // 호출부가 결과를 기다리지 않으므로 거부를 내보내는 대신 여기서 남긴다.
      globalThis.console.error(error)
    } finally {
      if (current === operation) pressed = null
    }
  }
}
