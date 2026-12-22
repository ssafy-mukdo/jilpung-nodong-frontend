<script setup lang="ts">
import { ArrowLeft, Info } from '@lucide/vue'
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import BrandSignature from '@/components/common/BrandSignature.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseDialog from '@/components/ui/BaseDialog.vue'
import BaseInput from '@/components/ui/BaseInput.vue'
import BaseSkeleton from '@/components/ui/BaseSkeleton.vue'
import { demoPassword, useMemberDemo } from './composables/useMemberDemo'

const route = useRoute()
const preview = computed(() => route.name === 'member-preview')
const returnRoute = computed(() => ({ name: preview.value ? 'ui-preview' : 'chat' }))
const returnLabel = computed(() => (preview.value ? 'UI 미리보기로 돌아가기' : '상담으로 돌아가기'))

const {
  member,
  loading,
  loadError,
  withdrawn,
  nickname,
  nicknameError,
  nicknameStatus,
  password,
  passwordErrors,
  passwordStatus,
  withdrawalPassword,
  withdrawalError,
  load,
  saveNickname,
  clearNicknameFeedback,
  changePassword,
  clearPasswordFeedback,
  confirmWithdrawal,
  resetWithdrawal,
} = useMemberDemo(route.query.mockError === 'load')

const dialogOpen = ref(false)
const page = useTemplateRef<globalThis.HTMLElement>('page')
const heading = useTemplateRef<globalThis.HTMLElement>('heading')
const finishedHeading = useTemplateRef<globalThis.HTMLElement>('finishedHeading')
const privacyMessageId = 'member-demo-notice'
const demoPasswordId = 'member-demo-password'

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
  if (!saveNickname()) await focusField('member-nickname')
}

async function submitPassword() {
  const field = changePassword()
  if (field) await focusField(`member-password-${field}`)
}

async function submitWithdrawal() {
  if (!confirmWithdrawal()) {
    await focusField('member-withdrawal-password')
    return
  }
  dialogOpen.value = false
  await nextTick()
  finishedHeading.value?.focus()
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
        <RouterLink class="member-page__back" :to="returnRoute">
          <ArrowLeft :size="18" aria-hidden="true" />
          {{ returnLabel }}
        </RouterLink>
      </div>
    </div>

    <main class="member-page__main">
      <h1 ref="heading" tabindex="-1">회원정보 관리</h1>
      <p :id="privacyMessageId" class="member-page__notice">
        <Info :size="19" aria-hidden="true" />
        <span
          ><strong>모의 화면</strong> · 예시 계정을 사용합니다. 실제 개인정보는 입력하지
          마세요.</span
        >
      </p>

      <p class="member-page__sr-only" role="status">
        {{ loading ? '예시 회원정보를 불러오는 중입니다.' : '' }}
      </p>
      <div class="member-page__body" :aria-busy="loading">
        <div v-if="loading" class="member-page__loading">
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

        <div v-else-if="withdrawn" class="member-page__section">
          <h2 ref="finishedHeading" tabindex="-1">회원 탈퇴 체험 완료</h2>
          <p class="member-page__detail">
            예시 회원정보를 닫았습니다. 실제 계정과 상담 내역은 유지됩니다.
          </p>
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
                :aria-describedby="privacyMessageId"
                required
                autocomplete="off"
                @update:model-value="clearNicknameFeedback"
              />
              <BaseButton type="submit">닉네임 저장</BaseButton>
              <p class="member-page__status" role="status">{{ nicknameStatus }}</p>
            </form>
          </section>

          <section class="member-page__section" aria-labelledby="member-password-title">
            <div>
              <h2 id="member-password-title">비밀번호 변경</h2>
              <p :id="demoPasswordId" class="member-page__detail">
                데모 비밀번호 <strong>{{ demoPassword }}</strong>
              </p>
            </div>
            <form
              class="member-page__fields"
              aria-labelledby="member-password-title"
              autocomplete="off"
              novalidate
              @submit.prevent="submitPassword"
            >
              <BaseInput
                id="member-password-current"
                v-model="password.current"
                label="현재 비밀번호"
                type="password"
                autocomplete="off"
                :aria-describedby="demoPasswordId"
                :error="passwordErrors.current"
                required
                @update:model-value="clearPasswordFeedback('current')"
              />
              <BaseInput
                id="member-password-next"
                v-model="password.next"
                label="새 비밀번호"
                type="password"
                autocomplete="off"
                hint="8자 이상, UTF-8 기준 72바이트 이하"
                :error="passwordErrors.next"
                required
                @update:model-value="clearPasswordFeedback('next')"
              />
              <BaseInput
                id="member-password-confirmation"
                v-model="password.confirmation"
                label="새 비밀번호 확인"
                type="password"
                autocomplete="off"
                :error="passwordErrors.confirmation"
                required
                @update:model-value="clearPasswordFeedback('confirmation')"
              />
              <BaseButton type="submit" variant="secondary">비밀번호 변경</BaseButton>
              <p class="member-page__status" role="status">{{ passwordStatus }}</p>
            </form>
          </section>

          <section class="member-page__section" aria-labelledby="member-withdrawal-title">
            <h2 id="member-withdrawal-title">회원 탈퇴</h2>
            <div class="member-page__fields">
              <p class="member-page__detail">
                데모 비밀번호로 탈퇴 확인 절차를 체험할 수 있습니다.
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

    <BaseDialog v-model="dialogOpen" title="회원 탈퇴 확인">
      <p class="member-page__dialog-copy">
        데모 비밀번호 <strong>{{ demoPassword }}</strong>를 입력하면 체험이 종료됩니다. 실제 계정과
        상담 내역은 유지됩니다.
      </p>
      <form
        id="member-withdrawal-form"
        autocomplete="off"
        novalidate
        @submit.prevent="submitWithdrawal"
      >
        <BaseInput
          id="member-withdrawal-password"
          v-model="withdrawalPassword"
          label="데모 비밀번호"
          type="password"
          autocomplete="off"
          :error="withdrawalError"
          required
          @update:model-value="withdrawalError = ''"
        />
      </form>
      <template #footer>
        <BaseButton variant="secondary" @click="dialogOpen = false">취소</BaseButton>
        <BaseButton variant="danger" type="submit" form="member-withdrawal-form"
          >탈퇴 확인</BaseButton
        >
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
    margin: 0;
    color: var(--brand-navy);
    font-size: clamp(1.75rem, 3.2vw, var(--type-heading));
    line-height: 1.3;
    letter-spacing: -0.025em;
  }
}

.member-page__notice {
  display: flex;
  align-items: baseline;
  gap: var(--space-2);
  width: fit-content;
  margin: var(--space-4) 0 var(--space-6);
  border-radius: var(--radius-control);
  padding: var(--space-2) var(--space-3);
  background: var(--selected);
  color: var(--selected-text);
  font-size: var(--type-label);

  svg {
    align-self: flex-start;
    flex: none;
    margin-block-start: 3px;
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

h2 + .member-page__detail {
  margin-block-start: var(--space-2);
}

.member-page__dialog-copy {
  margin-block: var(--space-2) var(--space-4);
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
