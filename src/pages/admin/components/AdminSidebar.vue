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
    <div class="admin-sidebar__foot">
      <RouterLink class="admin-sidebar__back" :to="{ name: preview ? 'ui-preview' : 'chat' }"
        ><ArrowLeft :size="16" aria-hidden="true" />{{
          preview ? 'UI 미리보기' : '상담으로 돌아가기'
        }}</RouterLink
      >
      <p>질풍노동 운영 관리</p>
    </div>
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
  .admin-sidebar__foot {
    margin-block-start: auto;
    padding-block-start: 12px;
    border-block-start: 1px solid var(--border);
  }
  .admin-sidebar__back {
    gap: 8px;
    block-size: 36px;
    min-block-size: 0;
    padding: 8px 12px;
    color: var(--text-secondary);
    font-size: var(--type-caption);
    line-height: 1.5;
    white-space: nowrap;
    &:hover {
      color: var(--brand-navy);
    }
  }
  p {
    margin: 4px 12px 0;
    color: var(--text-muted);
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
    .admin-sidebar__foot {
      margin: 0;
      padding: 0;
      border: 0;
      p {
        display: none;
      }
    }
    // 좁은 화면에서는 손가락으로 누르기 쉽게 다른 메뉴와 같은 크기를 유지한다.
    .admin-sidebar__back {
      gap: 12px;
      block-size: auto;
      min-block-size: 48px;
      padding: 4px 0;
      color: var(--brand-navy);
      font-size: var(--type-label);
      line-height: inherit;
      svg {
        inline-size: 18px;
        block-size: 18px;
      }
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
