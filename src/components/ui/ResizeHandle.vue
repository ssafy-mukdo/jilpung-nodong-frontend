<script setup lang="ts">
defineProps<{ label: string; value: number; min: number; max: number }>()
</script>

<template>
  <div
    class="resize-handle"
    role="separator"
    tabindex="0"
    aria-orientation="vertical"
    :aria-label="label"
    :aria-valuenow="value"
    :aria-valuemin="min"
    :aria-valuemax="max"
  />
</template>

<style scoped lang="scss">
// 레이아웃 칸을 차지하지 않게 띄운다. 가로 위치와 숨김은 부모 class가 정한다.
.resize-handle {
  position: absolute;
  z-index: 1;
  inset-block: 0;
  inline-size: 10px;
  cursor: col-resize;
  touch-action: none;
  user-select: none;

  &::after {
    content: '';
    position: absolute;
    inset-block: 0;
    inset-inline-start: 1px;
    inline-size: 2px;
    transition: background-color var(--motion-fast) var(--motion-ease);
  }

  &:hover::after,
  &:active::after,
  &:focus-visible::after {
    background: var(--brand-blue);
  }

  // 전역 outline은 화면 위아래에서 잘려 선으로 대신한다. 투명 outline은 강제 색상 모드에서 보인다.
  &:focus-visible {
    outline: 2px solid transparent;
    outline-offset: -2px;
  }
}
</style>
