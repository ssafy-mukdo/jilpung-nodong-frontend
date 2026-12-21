<script setup lang="ts">
import { onUnmounted, ref } from 'vue'
import { MessageCircle, RefreshCw } from '@lucide/vue'
import AuthLayout from '@/layouts/AuthLayout.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseInput from '@/components/ui/BaseInput.vue'
import BaseDialog from '@/components/ui/BaseDialog.vue'
import BaseSkeleton from '@/components/ui/BaseSkeleton.vue'
import LoadingPanel from '@/components/ui/LoadingPanel.vue'

const title = ref('퇴직금 계산에 필요한 자료')
const draft = ref(title.value)
const error = ref('')
const open = ref(false)
const loading = ref(false)
let timer: ReturnType<typeof globalThis.setTimeout>
function reload() {
  if (loading.value) return
  loading.value = true
  timer = globalThis.setTimeout(() => {
    loading.value = false
  }, 1500)
}
onUnmounted(() => globalThis.clearTimeout(timer))
function confirmTitle() {
  if (!draft.value.trim()) {
    error.value = '상담 제목을 입력하세요.'
    return
  }
  open.value = true
}
function save() {
  title.value = draft.value.trim()
  draft.value = title.value
  open.value = false
}
</script>
<template>
  <AuthLayout>
    <h1>상담 제목 변경</h1>
    <form @submit.prevent="confirmTitle">
      <BaseInput
        v-model="draft"
        label="상담 제목"
        maxlength="100"
        :error="error"
        hint="100자까지 입력할 수 있어요."
        @input="error = ''"
      />
      <BaseButton type="submit" :disabled="draft.trim() === title">제목 변경</BaseButton>
    </form>
    <div class="heading">
      <h2>내 상담</h2>
      <BaseButton variant="secondary" :loading="loading" @click="reload"
        ><RefreshCw :size="16" aria-hidden="true" />다시 불러오기</BaseButton
      >
    </div>
    <LoadingPanel :loading="loading" label="상담 목록" class="rooms">
      <template #skeleton>
        <div v-for="width in ['58%', '38%']" :key="width" class="row">
          <BaseSkeleton width="20px" height="20px" radius="50%" />
          <BaseSkeleton :width="width" height="16px" />
        </div>
      </template>
      <div
        v-for="(item, i) in [title, '연차 사용일 변경']"
        :key="i"
        class="row"
        :class="{ selected: !i }"
      >
        <MessageCircle :size="19" aria-hidden="true" /><span>{{ item }}</span>
      </div>
    </LoadingPanel>
    <p class="note">공통 UI 미리보기입니다. 변경 사항은 이 화면에서만 유지됩니다.</p>
    <BaseDialog v-model="open" title="상담 제목을 변경할까요?">
      <p class="new-title">{{ draft.trim() }}</p>
      <template #footer>
        <BaseButton variant="secondary" @click="open = false">취소</BaseButton>
        <BaseButton @click="save">변경하기</BaseButton>
      </template>
    </BaseDialog>
  </AuthLayout>
</template>
<style scoped lang="scss">
h1,
h2,
p {
  margin: 0;
}
h1 {
  font-size: var(--type-heading);
  line-height: 1.4;
  letter-spacing: -0.03em;
  margin-bottom: var(--space-8);
}
h2 {
  font-size: var(--type-title);
}
form {
  display: grid;
  gap: var(--space-6);
}
.heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 40px 0 var(--space-3);
  border-top: 1px solid var(--border);
  padding-top: var(--space-6);
}
.heading button {
  font-size: var(--type-caption);
  width: auto;
  min-height: 40px;
  height: 40px;
  --control-height: 40px;
  padding-inline: 12px;
}
.rooms {
  min-height: 104px;
}
.row {
  padding-inline: 14px;
  min-height: 52px;
  display: flex;
  gap: 12px;
  align-items: center;
  font-size: var(--type-label);
  color: var(--text-secondary);
}
.row svg {
  flex-shrink: 0;
}
.row span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.selected {
  color: var(--selected-text);
  background: var(--selected);
  font-weight: 700;
  border-radius: var(--radius-control);
}
.note {
  margin-top: var(--space-6);
  font-size: var(--type-caption);
  color: var(--text-muted);
}
.new-title {
  overflow-wrap: anywhere;
}
</style>
