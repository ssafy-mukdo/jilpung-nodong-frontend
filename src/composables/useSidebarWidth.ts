import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

const KEY_STEP = 16

interface SidebarWidthOptions {
  storageKey: string
  defaultWidth: number
  minWidth: number
  maxWidth: number
  // 창 너비 가운데 사이드바가 차지할 수 있는 가장 큰 비율
  maxRatio: number
}

function readWidth(storageKey: string, defaultWidth: number) {
  try {
    // Number(null)과 Number('')는 0이라서 값이 없는 경우를 먼저 거른다.
    const stored = globalThis.localStorage.getItem(storageKey)?.trim()
    const width = stored ? Number(stored) : defaultWidth
    return Number.isFinite(width) ? width : defaultWidth
  } catch {
    return defaultWidth
  }
}

export function useSidebarWidth({
  storageKey,
  defaultWidth,
  minWidth,
  maxWidth: widthLimit,
  maxRatio,
}: SidebarWidthOptions) {
  // 사용자가 고른 폭은 따로 두어 창이 좁아졌다 넓어지면 그 폭으로 돌아온다.
  const preferred = ref(readWidth(storageKey, defaultWidth))
  const viewportWidth = ref(globalThis.innerWidth)
  const maxWidth = computed(() =>
    Math.max(minWidth, Math.min(widthLimit, Math.floor(viewportWidth.value * maxRatio))),
  )
  const clamp = (value: number) => Math.min(Math.max(value, minWidth), maxWidth.value)
  const width = computed(() => clamp(preferred.value))
  let drag: { pointerId: number; startX: number; startWidth: number } | null = null

  function followViewport() {
    viewportWidth.value = globalThis.innerWidth
  }
  onMounted(() => globalThis.addEventListener('resize', followViewport))
  onBeforeUnmount(() => globalThis.removeEventListener('resize', followViewport))

  // 보이는 폭이 달라질 때만 바꾼다. 좁은 창에서 한계 너머로 조절해도 고른 폭이 남는다.
  function choose(value: number) {
    const next = clamp(Math.round(value))
    if (next !== width.value) preferred.value = next
  }

  function save() {
    try {
      globalThis.localStorage.setItem(storageKey, String(preferred.value))
    } catch {
      // 저장하지 못해도 이번 화면에서는 고른 폭을 그대로 쓴다.
    }
  }

  function startDrag(event: globalThis.PointerEvent) {
    if (event.button !== 0) return
    const handle = event.currentTarget as globalThis.Element
    handle.setPointerCapture(event.pointerId)
    drag = { pointerId: event.pointerId, startX: event.clientX, startWidth: width.value }
  }

  function moveDrag(event: globalThis.PointerEvent) {
    if (drag?.pointerId !== event.pointerId) return
    choose(drag.startWidth + event.clientX - drag.startX)
  }

  // pointerup과 pointercancel 뒤에 모두 오는 lostpointercapture에 연결한다.
  function endDrag(event: globalThis.PointerEvent) {
    if (drag?.pointerId !== event.pointerId) return
    drag = null
    save()
  }

  function resizeByKey(event: globalThis.KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    choose(width.value + (event.key === 'ArrowLeft' ? -KEY_STEP : KEY_STEP))
    save()
  }

  return { width, minWidth, maxWidth, startDrag, moveDrag, endDrag, resizeByKey }
}
