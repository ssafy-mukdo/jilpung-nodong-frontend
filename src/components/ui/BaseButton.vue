<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    variant?: 'primary' | 'secondary' | 'danger'
    loading?: boolean
    disabled?: boolean
    type?: 'button' | 'submit' | 'reset'
  }>(),
  { variant: 'primary', type: 'button' },
)

const emit = defineEmits<{ click: [event: globalThis.MouseEvent] }>()

function handleClick(event: globalThis.MouseEvent) {
  if (props.loading || props.disabled) {
    event.preventDefault()
    event.stopPropagation()
    return
  }

  emit('click', event)
}
</script>

<template>
  <button
    class="base-button"
    :class="`base-button--${variant}`"
    :type="type"
    :disabled="disabled"
    :aria-disabled="loading || undefined"
    :aria-busy="loading || undefined"
    @click="handleClick"
  >
    <span class="base-button__content">
      <slot />
    </span>
    <span v-if="loading" class="base-button__spinner" aria-hidden="true" />
  </button>
</template>

<style scoped lang="scss">
.base-button {
  --button-background: var(--brand-blue);
  --button-hover-background: var(--brand-navy);
  --button-border: transparent;
  --button-text: var(--on-brand);

  position: relative;
  display: inline-grid;
  place-items: center;
  min-block-size: var(--control-height);
  padding: var(--space-2) var(--space-5);
  border: 1px solid var(--button-border);
  border-radius: var(--radius-control);
  background-color: var(--button-background);
  color: var(--button-text);
  font-weight: 700;
  line-height: 1.5;
  cursor: pointer;
  transition:
    background-color var(--motion-fast) var(--motion-ease),
    color var(--motion-fast) var(--motion-ease);

  &:hover:not(:disabled, [aria-disabled='true']) {
    background-color: var(--button-hover-background);
  }

  &:focus-visible {
    outline: 2px solid var(--brand-blue);
    outline-offset: 2px;
  }

  &[aria-busy='true'] {
    cursor: progress;
  }

  &:disabled {
    border-color: var(--border);
    background-color: var(--background);
    color: var(--text-muted);
    cursor: not-allowed;
  }
}

.base-button--secondary {
  --button-background: var(--surface);
  --button-hover-background: var(--background);
  --button-border: var(--border);
  --button-text: var(--brand-navy);
}

.base-button--danger {
  --button-background: var(--danger);
  --button-hover-background: color-mix(in srgb, var(--danger) 85%, var(--brand-navy));
}

.base-button__content {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
}

[aria-busy='true'] .base-button__content {
  opacity: 0;
}

.base-button__spinner {
  position: absolute;
  inset: 0;
  inline-size: 1.125em;
  block-size: 1.125em;
  margin: auto;
  border: 2px solid currentColor;
  border-inline-end-color: transparent;
  border-radius: 50%;
  animation: spin 750ms linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(1turn);
  }
}

@media (prefers-reduced-motion: reduce) {
  .base-button__spinner {
    animation: none;
  }
}
</style>
