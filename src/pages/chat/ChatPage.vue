<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import BrandSignature from '@/components/common/BrandSignature.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import { useAuthStore } from '@/stores/authStore'

const auth = useAuthStore()
const router = useRouter()
const pending = ref(false)

async function handleLogout() {
  if (pending.value) return

  pending.value = true
  let logoutFailed = false
  try {
    await auth.logout()
  } catch {
    logoutFailed = true
  }

  try {
    await router.replace({ name: 'login', state: { logoutFailed } })
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <div class="chat">
    <header class="chat-header">
      <BrandSignature compact />
      <div class="chat-account">
        <span>{{ auth.member?.nickname }}</span>
        <BaseButton variant="secondary" :loading="pending" @click="handleLogout">
          로그아웃
        </BaseButton>
      </div>
    </header>

    <main class="chat-content">
      <h1>상담 내역</h1>
      <p>상담 내역 조회 기능을 준비하고 있습니다.</p>
    </main>
  </div>
</template>

<style scoped lang="scss">
.chat {
  min-height: 100dvh;
  background-color: var(--background);
}

.chat-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3) var(--space-6);
  padding: var(--space-3) clamp(var(--space-5), 5vw, 80px);
  border-bottom: 1px solid var(--border);
  background-color: var(--sidebar);
}

.chat-account {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3) var(--space-4);
  color: var(--brand-navy);
  font-size: var(--type-label);
}

.chat-content {
  max-inline-size: calc(var(--conversation-width) + 2 * var(--space-5));
  margin-inline: auto;
  padding: clamp(var(--space-8), 7vw, 88px) var(--space-5) var(--space-8);

  h1 {
    margin: 0 0 var(--space-3);
    font-size: var(--type-heading);
    line-height: 1.4;
  }

  p {
    margin: 0;
    color: var(--text-secondary);
  }
}
</style>
