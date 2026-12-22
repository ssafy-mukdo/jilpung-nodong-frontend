<script setup lang="ts">
/* global HTMLDialogElement, HTMLElement */
import { X } from '@lucide/vue'
import { nextTick, onBeforeUnmount, useId, useTemplateRef, watch } from 'vue'

defineProps<{
  title: string
}>()

const isOpen = defineModel<boolean>({ required: true })
const dialog = useTemplateRef<HTMLDialogElement>('dialog')
const titleId = useId()
let previousFocus: HTMLElement | null = null

watch(
  [dialog, isOpen],
  ([element, open]) => {
    if (!element || element.open === open) return

    if (open) {
      const activeElement = element.ownerDocument.activeElement
      previousFocus = activeElement instanceof HTMLElement ? activeElement : null
      element.showModal()
    } else {
      element.close()
      restoreFocus()
    }
  },
  { flush: 'post' },
)

function restoreFocus() {
  const target = previousFocus
  previousFocus = null
  if (target?.isConnected) target.focus({ preventScroll: true })
}

function requestClose() {
  isOpen.value = false
}

async function handleClose() {
  if (dialog.value?.open) return

  const opener = previousFocus
  restoreFocus()
  requestClose()

  // The parent may refuse to close, so reopen to match its state.
  await nextTick()
  const element = dialog.value
  if (!isOpen.value || !element?.isConnected || element.open) return
  element.showModal()
  previousFocus = opener
}

onBeforeUnmount(() => {
  if (dialog.value?.open) dialog.value.close()
  restoreFocus()
})
</script>

<template>
  <dialog
    ref="dialog"
    class="base-dialog"
    :aria-labelledby="titleId"
    @cancel.prevent="requestClose"
    @close="handleClose"
  >
    <header class="base-dialog__header">
      <h2 :id="titleId" class="base-dialog__title">{{ title }}</h2>
      <button type="button" class="base-dialog__close" aria-label="닫기" @click="requestClose">
        <X :size="20" aria-hidden="true" />
      </button>
    </header>

    <div class="base-dialog__body">
      <slot />
    </div>

    <footer v-if="$slots.footer" class="base-dialog__footer">
      <slot name="footer" />
    </footer>
  </dialog>
</template>

<style scoped lang="scss">
.base-dialog {
  inline-size: 32rem;
  max-inline-size: calc(100% - var(--space-4) * 2);
  max-block-size: calc(100% - var(--space-4) * 2);
  padding: 0;
  overflow: auto;
  overflow-wrap: anywhere;
  color: var(--text-primary);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  opacity: 0;
  translate: 0 var(--space-2);
  transition:
    opacity var(--motion-normal) var(--motion-ease),
    translate var(--motion-normal) var(--motion-ease),
    display var(--motion-normal) allow-discrete,
    overlay var(--motion-normal) allow-discrete;

  &::backdrop {
    background: color-mix(in srgb, var(--brand-navy) 40%, transparent);
    opacity: 0;
    transition:
      opacity var(--motion-normal) var(--motion-ease),
      display var(--motion-normal) allow-discrete,
      overlay var(--motion-normal) allow-discrete;
  }

  &:not([open]),
  &:not([open])::backdrop {
    pointer-events: none;
  }

  &[open] {
    opacity: 1;
    translate: none;

    &::backdrop {
      opacity: 1;
    }
  }
}

@starting-style {
  .base-dialog[open] {
    opacity: 0;
    translate: 0 var(--space-2);

    &::backdrop {
      opacity: 0;
    }
  }
}

.base-dialog__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
  padding: var(--space-4) var(--space-6) var(--space-2);
}

.base-dialog__title {
  margin: 0;
  font-size: 1.25rem;
  line-height: 1.4;
}

.base-dialog__close {
  display: grid;
  flex: none;
  place-items: center;
  inline-size: var(--control-height);
  block-size: var(--control-height);
  padding: 0;
  color: var(--text-secondary);
  background: transparent;
  border: 0;
  border-radius: var(--radius-control);
  cursor: pointer;
  transition:
    background-color var(--motion-fast) var(--motion-ease),
    color var(--motion-fast) var(--motion-ease);

  &:hover {
    color: var(--text-primary);
    background: var(--background);
  }

  &:focus-visible {
    outline: 2px solid var(--brand-blue);
    outline-offset: 2px;
  }
}

.base-dialog__body {
  padding: 0 var(--space-6) var(--space-6);
}

.base-dialog__footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-2);
  padding: var(--space-4) var(--space-6);
  border-block-start: 1px solid var(--border);
}

@media (prefers-reduced-motion: reduce) {
  .base-dialog,
  .base-dialog::backdrop,
  .base-dialog__close {
    transition: none;
  }
}
</style>
