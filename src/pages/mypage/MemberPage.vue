<script setup lang="ts">
import { ArrowLeft } from '@lucide/vue'
import { nextTick, onMounted, ref, useTemplateRef, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import BrandSignature from '@/components/common/BrandSignature.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseDialog from '@/components/ui/BaseDialog.vue'
import BaseInput from '@/components/ui/BaseInput.vue'
import BaseSkeleton from '@/components/ui/BaseSkeleton.vue'
import { useMemberProfile } from './composables/useMemberProfile'

const router = useRouter()

const {
  member,
  loading,
  loadError,
  load,
  nickname,
  nicknameError,
  nicknameStatus,
  nicknameFailure,
  savingNickname,
  saveNickname,
  clearNicknameFeedback,
  withdrawalPassword,
  withdrawalError,
  withdrawalFailure,
  withdrawing,
  withdraw,
  clearWithdrawalFeedback,
  resetWithdrawal,
} = useMemberProfile()

const dialogOpen = ref(false)
const page = useTemplateRef<globalThis.HTMLElement>('page')
const heading = useTemplateRef<globalThis.HTMLElement>('heading')

onMounted(() => {
  heading.value?.focus({ preventScroll: true })
  load()
})

watch(dialogOpen, (open) => {
  if (!open) resetWithdrawal()
})

async function focusField(id: string) {
  await nextTick()
  page.value?.querySelector<globalThis.HTMLInputElement>(`#${id}`)?.focus()
}

async function submitNickname() {
  if (!(await saveNickname()) && nicknameError.value) await focusField('member-nickname')
}

function setDialogOpen(open: boolean) {
  if (!withdrawing.value) dialogOpen.value = open
}

// A second Escape closes a native dialog even when its cancel event is prevented.
function keepOpenWhilePending(event: globalThis.KeyboardEvent) {
  if (withdrawing.value) event.preventDefault()
}

async function submitWithdrawal() {
  if (await withdraw()) {
    await router.replace({ name: 'login', state: { withdrawn: true } })
  } else if (withdrawalError.value) {
    await focusField('member-withdrawal-password')
  }
}

function retryLoad() {
  heading.value?.focus({ preventScroll: true })
  load()
}
</script>

<template>
  <div ref="page" class="member-page">
    <div class="member-page__masthead">
      <div class="member-page__header-inner">
        <BrandSignature class="member-page__brand" compact />
        <RouterLink class="member-page__back" :to="{ name: 'chat' }">
          <ArrowLeft :size="18" aria-hidden="true" />
          상담으로 돌아가기
        </RouterLink>
      </div>
    </div>

    <main class="member-page__main">
      <h1 ref="heading" tabindex="-1">회원정보 관리</h1>

      <p class="member-page__sr-only" role="status">
        {{ loading ? '회원정보를 불러오는 중입니다.' : '' }}
      </p>
      <div class="member-page__body">
        <div v-if="loading" class="member-page__loading" aria-busy="true">
          <div class="member-page__section">
            <BaseSkeleton width="8rem" height="1.5rem" />
            <div class="member-page__fields">
              <BaseSkeleton width="4rem" />
              <BaseSkeleton height="var(--control-height)" />
              <BaseSkeleton width="4rem" />
              <BaseSkeleton height="var(--control-height)" />
              <BaseSkeleton width="8rem" height="var(--control-height)" />
            </div>
          </div>
        </div>

        <div v-else-if="loadError" class="member-page__section">
          <h2>회원정보 조회 오류</h2>
          <div class="member-page__fields">
            <p class="member-page__error" role="alert">{{ loadError }} 다시 시도해 주세요.</p>
            <BaseButton variant="secondary" @click="retryLoad">다시 시도</BaseButton>
          </div>
        </div>

        <template v-else-if="member">
          <section class="member-page__section" aria-labelledby="member-profile-title">
            <h2 id="member-profile-title">기본 정보</h2>
            <form
              class="member-page__fields"
              aria-labelledby="member-profile-title"
              novalidate
              @submit.prevent="submitNickname"
            >
              <BaseInput label="이메일" :model-value="member.email" type="email" readonly />
              <BaseInput
                id="member-nickname"
                v-model="nickname"
                label="닉네임"
                hint="앞뒤 공백을 제외하고 2~20자를 입력해 주세요."
                :error="nicknameError"
                :readonly="savingNickname"
                required
                autocomplete="off"
                @update:model-value="clearNicknameFeedback"
              />
              <BaseButton type="submit" :loading="savingNickname">닉네임 저장</BaseButton>
              <p v-if="nicknameFailure" class="member-page__error" role="alert">
                {{ nicknameFailure }}
              </p>
              <p class="member-page__status" role="status">{{ nicknameStatus }}</p>
            </form>
          </section>

          <section class="member-page__section" aria-labelledby="member-withdrawal-title">
            <h2 id="member-withdrawal-title">회원 탈퇴</h2>
            <div class="member-page__fields">
              <p class="member-page__detail">
                탈퇴하면 계정과 상담 내역이 삭제되며 되돌릴 수 없습니다.
              </p>
              <BaseButton
                class="member-page__withdrawal"
                variant="secondary"
                @click="dialogOpen = true"
              >
                회원 탈퇴
              </BaseButton>
            </div>
          </section>
        </template>
      </div>
    </main>

    <BaseDialog
      :model-value="dialogOpen"
      title="회원 탈퇴 확인"
      aria-describedby="member-withdrawal-warning"
      @update:model-value="setDialogOpen"
      @keydown.esc="keepOpenWhilePending"
    >
      <p id="member-withdrawal-warning" class="member-page__dialog-copy">
        비밀번호를 입력하면 회원 탈퇴가 진행됩니다. 계정과 상담 내역은 삭제되며 되돌릴 수 없습니다.
      </p>
      <form id="member-withdrawal-form" novalidate @submit.prevent="submitWithdrawal">
        <BaseInput
          id="member-withdrawal-password"
          v-model="withdrawalPassword"
          label="비밀번호"
          type="password"
          autocomplete="current-password"
          :error="withdrawalError"
          :readonly="withdrawing"
          required
          @update:model-value="clearWithdrawalFeedback"
        />
        <p
          v-if="withdrawalFailure"
          class="member-page__error member-page__dialog-error"
          role="alert"
        >
          {{ withdrawalFailure }}
        </p>
      </form>
      <template #footer>
        <BaseButton variant="secondary" :disabled="withdrawing" @click="dialogOpen = false">
          취소
        </BaseButton>
        <BaseButton
          variant="danger"
          type="submit"
          form="member-withdrawal-form"
          :loading="withdrawing"
        >
          탈퇴 확인
        </BaseButton>
      </template>
    </BaseDialog>
  </div>
</template>

<style scoped lang="scss">
.member-page__masthead {
  background: var(--brand-navy);
  color: var(--on-brand);

  .member-page__brand {
    color: var(--on-brand);

    :deep(svg) {
      color: var(--brand-mint);
    }
  }
}

.member-page__header-inner,
.member-page__main {
  width: min(calc(100% - clamp(32px, 8vw, 80px)), var(--conversation-width));
  margin-inline: auto;
}

.member-page__header-inner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  column-gap: var(--space-4);
  padding-block: var(--space-3);
}

.member-page__back {
  display: inline-flex;
  gap: var(--space-2);
  align-items: center;
  min-block-size: 44px;
  color: var(--on-brand);
  font-size: var(--type-label);
  text-decoration-thickness: 1px;
  text-underline-offset: 4px;

  &:hover {
    color: var(--brand-mint);
  }

  &:focus-visible {
    outline-color: var(--brand-mint);
  }
}

.member-page__main {
  padding-block: clamp(24px, 5vw, 52px) 56px;

  h1 {
    margin: 0 0 var(--space-6);
    color: var(--brand-navy);
    font-size: clamp(1.75rem, 3.2vw, var(--type-heading));
    line-height: 1.3;
    letter-spacing: -0.025em;
  }
}

.member-page__body {
  border-block: 1px solid var(--border);
}

.member-page__section {
  display: grid;
  grid-template-columns: minmax(10rem, 1fr) minmax(0, 1.55fr);
  align-items: start;
  gap: var(--space-6);
  padding-block: var(--space-8);

  & + & {
    border-block-start: 1px solid var(--border);
  }

  h2 {
    margin: 0;
    color: var(--brand-navy);
    font-size: var(--type-title);
    line-height: 1.4;
  }
}

.member-page__fields {
  display: grid;
  gap: var(--space-4);
  justify-items: start;

  :deep(.base-input) {
    inline-size: 100%;
  }

  :deep(input[readonly]) {
    color: var(--text-secondary);
    background: var(--sidebar);
  }
}

.member-page__detail,
.member-page__dialog-copy {
  margin: 0;
  color: var(--text-secondary);
  font-size: var(--type-label);
}

.member-page__dialog-copy {
  margin-block: var(--space-2) var(--space-4);
}

.member-page__dialog-error {
  margin-block-start: var(--space-3);
}

.member-page__status,
.member-page__error {
  margin: 0;
  font-size: var(--type-label);
  font-weight: 600;
}

.member-page__status {
  color: var(--selected-text);

  &:empty {
    position: absolute;
  }
}

.member-page__error {
  color: var(--danger);
}

.member-page__withdrawal {
  --button-border: var(--danger);
  --button-text: var(--danger);
}

.member-page__sr-only {
  position: absolute;
  inline-size: 1px;
  block-size: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

@media (max-width: 640px) {
  .member-page__section {
    grid-template-columns: 1fr;
    gap: var(--space-4);
    padding-block: var(--space-6);
  }
}
</style>
