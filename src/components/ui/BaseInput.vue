<script setup lang="ts">
import { computed, useId, useTemplateRef } from 'vue'
import type { InputHTMLAttributes } from 'vue'

defineOptions({ inheritAttrs: false })

const props = defineProps<{
  label: string
  hint?: string
  error?: string
  modelValue: string
  id?: string
}>()

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const generatedId = useId()
const input = useTemplateRef<globalThis.HTMLInputElement>('input')
const inputId = computed(() => props.id || generatedId)
const hintId = computed(() => `${inputId.value}-hint`)
const errorId = computed(() => `${inputId.value}-error`)

const value = computed({
  get: () => props.modelValue,
  set: (nextValue) => {
    // Keep the native value when Vue casts a number input's value.
    emit('update:modelValue', input.value?.value ?? String(nextValue))
  },
})

function describedBy(externalDescription: unknown) {
  return (
    [
      typeof externalDescription === 'string' ? externalDescription : undefined,
      props.hint ? hintId.value : undefined,
      props.error ? errorId.value : undefined,
    ]
      .filter(Boolean)
      .join(' ') || undefined
  )
}
</script>

<template>
  <div class="base-input">
    <label class="base-input__label" :for="inputId">{{ label }}</label>
    <input
      :id="inputId"
      ref="input"
      v-model="value"
      v-bind="$attrs"
      class="base-input__control"
      :aria-describedby="describedBy($attrs['aria-describedby'])"
      :aria-invalid="error ? true : ($attrs['aria-invalid'] as InputHTMLAttributes['aria-invalid'])"
    />
    <p v-if="hint" :id="hintId" class="base-input__hint">{{ hint }}</p>
    <p v-if="error" :id="errorId" class="base-input__error" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped lang="scss">
.base-input {
  display: grid;
  gap: var(--space-2);
}

.base-input__label {
  color: var(--text-primary);
  font-size: 0.875rem;
  font-weight: 700;
  line-height: 1.5;
}

.base-input__control {
  inline-size: 100%;
  min-inline-size: 0;
  min-block-size: var(--control-height);
  padding: var(--space-2) var(--space-4);
  border: 1px solid var(--outline);
  border-radius: var(--radius-control);
  background-color: var(--surface);
  color: var(--text-primary);
  caret-color: var(--brand-blue);
  line-height: 1.5;
  transition: border-color var(--motion-fast) var(--motion-ease);

  &::placeholder {
    color: var(--text-muted);
  }

  &:focus-visible {
    border-color: var(--brand-blue);
    outline: 2px solid var(--brand-blue);
    outline-offset: 2px;
  }

  &[aria-invalid='true'] {
    border-color: var(--danger);
  }

  &:disabled {
    background-color: var(--background);
    color: var(--text-muted);
    cursor: not-allowed;
  }
}

.base-input__hint,
.base-input__error {
  margin: 0;
  font-size: 0.875rem;
  line-height: 1.5;
}

.base-input__hint {
  color: var(--text-secondary);
}

.base-input__error {
  color: var(--danger);
}
</style>
