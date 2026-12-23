<script setup lang="ts">
import { ArrowLeft, BarChart3 } from '@lucide/vue'
import { RouterLink } from 'vue-router'
import BrandSignature from '@/components/common/BrandSignature.vue'
import ResizeHandle from '@/components/ui/ResizeHandle.vue'
import { useSidebarWidth } from '@/composables/useSidebarWidth'

defineProps<{ current: 'metrics' | 'evaluations'; preview: boolean }>()

const { width, minWidth, maxWidth, startDrag, moveDrag, endDrag, resizeByKey } = useSidebarWidth({
  storageKey: 'admin-sidebar-width',
  defaultWidth: 240,
  minWidth: 200,
  maxWidth: 360,
  maxRatio: 0.3,
})
</script>

<template>
  <aside
    class="admin-sidebar"
    aria-label="관리자 메뉴"
    :style="{ '--sidebar-width': `${width}px` }"
  >
    <BrandSignature compact />
    <nav aria-label="관리자 화면">
      <RouterLink
        :to="{ name: preview ? 'admin-preview' : 'admin' }"
        :aria-current="current === 'metrics' ? 'page' : undefined"
        :class="{ 'admin-sidebar__selected': current === 'metrics' }"
        ><BarChart3 :size="20" aria-hidden="true" />관리자 통계</RouterLink
      >
      <RouterLink
        :to="{ name: preview ? 'admin-evaluation-preview' : 'admin-evaluations' }"
        :aria-current="current === 'evaluations' ? 'page' : undefined"
        :class="{ 'admin-sidebar__selected': current === 'evaluations' }"
        >답변 비교</RouterLink
      >
    </nav>
    <RouterLink class="admin-sidebar__back" :to="{ name: preview ? 'ui-preview' : 'chat' }"
      ><ArrowLeft :size="18" aria-hidden="true" />{{
        preview ? 'UI 미리보기' : '상담으로 돌아가기'
      }}</RouterLink
    >
    <p>질풍노동 운영 관리</p>
    <ResizeHandle
      class="admin-sidebar__resizer"
      label="관리자 메뉴 너비 조절"
      :value="width"
      :min="minWidth"
      :max="maxWidth"
      @pointerdown="startDrag"
      @pointermove="moveDrag"
      @lostpointercapture="endDrag"
      @keydown="resizeByKey"
    />
  </aside>
</template>

<style scoped lang="scss">
.admin-sidebar {
  position: sticky;
  inset-block-start: 0;
  inline-size: var(--sidebar-width);
  block-size: 100dvh;
  display: flex;
  flex-direction: column;
  gap: var(--space-8);
  padding: 32px 24px;
  background: var(--sidebar);
  .brand-signature {
    align-self: start;
  }
  nav {
    margin-block-start: 24px;
  }
  a {
    display: flex;
    gap: 12px;
    align-items: center;
    min-block-size: 48px;
    padding: 12px;
    border-radius: var(--radius-control);
    color: var(--brand-navy);
    text-decoration: none;
    font-size: var(--type-label);
    &:hover {
      background: var(--surface);
    }
  }
  .admin-sidebar__selected {
    background: var(--selected);
    color: var(--selected-text);
    font-weight: 700;
  }
  .admin-sidebar__back {
    margin-block-start: auto;
  }
  p {
    margin: 0 12px;
    color: var(--text-secondary);
    font-size: var(--type-caption);
  }
}
.admin-sidebar__resizer {
  inset-inline-end: -8px;
}
@media (max-width: 1100px) {
  .admin-sidebar {
    padding-inline: 16px;
  }
}
@media (max-width: 760px) {
  .admin-sidebar {
    position: static;
    flex-direction: row;
    align-items: center;
    gap: 12px;
    inline-size: auto;
    block-size: auto;
    padding: 16px 20px;
    flex-wrap: wrap;
    nav {
      margin: 0 0 0 auto;
    }
    .admin-sidebar__back {
      margin: 0;
      padding: 4px 0;
    }
    > p {
      display: none;
    }
  }
  .admin-sidebar__resizer {
    display: none;
  }
}
// 아이콘이 없는 링크의 글자를 위 링크의 글자 시작선에 맞춘다.
.admin-sidebar nav a + a {
  padding-inline-start: 44px;
}
</style>
