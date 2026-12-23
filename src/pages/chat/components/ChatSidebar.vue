<script setup lang="ts">
import {
  ArrowRight,
  BarChart3,
  LogOut,
  MessageCircle,
  MessageCirclePlus,
  Search,
  UserCog,
  X,
} from '@lucide/vue'
import { computed, nextTick, ref, useTemplateRef } from 'vue'
import { RouterLink } from 'vue-router'
import BrandSignature from '@/components/common/BrandSignature.vue'
import BaseButton from '@/components/ui/BaseButton.vue'
import BaseSkeleton from '@/components/ui/BaseSkeleton.vue'
import { useKeepFocus } from '@/composables/useKeepFocus'
import { useAuthStore } from '@/stores/authStore'
import { useChatRoomStore } from '@/stores/chatRoomStore'
import type { ChatRoom } from '@/types/chatRoom'

defineProps<{ logoutPending: boolean; mutationPending: boolean; canReturnToRoom: boolean }>()

const emit = defineEmits<{
  create: []
  logout: []
  select: [roomId?: number]
}>()

const auth = useAuthStore()
const chat = useChatRoomStore()
const searchOpen = ref(false)
const query = ref('')
const searchInput = useTemplateRef<globalThis.HTMLInputElement>('searchInput')
const searchButton = useTemplateRef<globalThis.HTMLButtonElement>('searchButton')
const returnButton = useTemplateRef<globalThis.HTMLButtonElement>('returnButton')
const heading = useTemplateRef<globalThis.HTMLElement>('heading')
defineExpose({
  focusReturn: () => returnButton.value?.focus(),
  focusHeading: () => heading.value?.focus({ preventScroll: true }),
})
const timeFormatter = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' })
const dateFormatter = new Intl.DateTimeFormat('ko-KR', { month: 'numeric', day: 'numeric' })
const fullDateFormatter = new Intl.DateTimeFormat('ko-KR', {
  dateStyle: 'full',
  timeStyle: 'short',
})

const searchTerm = computed(() => query.value.trim().toLocaleLowerCase('ko-KR'))
const groups = computed(() => {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const recent = new Date(today)
  recent.setDate(recent.getDate() - 7)
  const results = [
    { label: '오늘', from: today, format: timeFormatter, rooms: [] as ChatRoom[] },
    { label: '지난 7일', from: recent, format: dateFormatter, rooms: [] as ChatRoom[] },
    { label: '이전', from: null, format: dateFormatter, rooms: [] as ChatRoom[] },
  ]

  for (const room of chat.rooms) {
    if (!room.title.toLocaleLowerCase('ko-KR').includes(searchTerm.value)) continue
    const updatedAt = new Date(room.updatedAt)
    results.find((group) => !group.from || updatedAt >= group.from)?.rooms.push(room)
  }
  return results.filter((group) => group.rooms.length)
})

const historyNav = useTemplateRef<globalThis.HTMLElement>('historyNav')
const keepFocus = useKeepFocus()
function roomRows() {
  return Array.from(
    historyNav.value?.querySelectorAll<globalThis.HTMLElement>('.chat-sidebar__row') ?? [],
  )
}
// 누른 버튼이 사라지면 남은 버튼, 새로 붙은 첫 상담, 목록 제목 순서로 옮긴다.
function pressListButton(load: () => unknown) {
  const seen = new Set(roomRows().map((row) => row.getAttribute('href')))
  void keepFocus(
    () =>
      historyNav.value?.querySelector<globalThis.HTMLElement>('.chat-sidebar__feedback button') ??
      roomRows().find((row) => !seen.has(row.getAttribute('href'))) ??
      heading.value,
    load,
  )
}

const nickname = computed(() => auth.member?.nickname ?? '')
const initial = computed(() => Array.from(nickname.value.trim())[0] ?? '')

async function toggleSearch() {
  searchOpen.value = !searchOpen.value
  if (!searchOpen.value) query.value = ''
  await nextTick()
  // 아직 접혀 있는 검색 바가 포커스 때문에 안쪽으로 스크롤되지 않게 한다.
  if (searchOpen.value) searchInput.value?.focus({ preventScroll: true })
  else searchButton.value?.focus()
}

function handleRoomLink(event: globalThis.MouseEvent, roomId: number) {
  if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
    emit('select', roomId)
  }
}
</script>

<template>
  <aside class="chat-sidebar" aria-label="내 상담">
    <div class="chat-sidebar__top">
      <div class="chat-sidebar__brand">
        <BrandSignature compact />
        <button
          v-if="canReturnToRoom"
          ref="returnButton"
          type="button"
          class="chat-sidebar__icon chat-sidebar__return"
          aria-label="선택한 상담으로 돌아가기"
          @click="emit('select')"
        >
          <ArrowRight :size="20" aria-hidden="true" />
        </button>
      </div>
      <BaseButton
        class="chat-sidebar__new"
        :disabled="logoutPending || mutationPending"
        @click="emit('create')"
      >
        <MessageCirclePlus :size="18" aria-hidden="true" />
        새 상담
      </BaseButton>
    </div>

    <div class="chat-sidebar__heading">
      <h2 ref="heading" tabindex="-1">내 상담</h2>
      <button
        ref="searchButton"
        type="button"
        class="chat-sidebar__icon"
        :aria-label="searchOpen ? '상담 검색 닫기' : '상담 검색'"
        :aria-expanded="searchOpen"
        aria-controls="chat-room-search"
        @click="toggleSearch"
      >
        <X v-if="searchOpen" :size="20" aria-hidden="true" />
        <Search v-else :size="20" aria-hidden="true" />
      </button>
    </div>

    <Transition name="chat-sidebar__search">
      <div v-show="searchOpen" id="chat-room-search" class="chat-sidebar__search" role="search">
        <div class="chat-sidebar__search-body">
          <input
            ref="searchInput"
            v-model="query"
            type="search"
            placeholder="상담 제목 검색"
            aria-label="상담 제목 검색"
            aria-describedby="chat-room-search-hint"
            @keydown.esc.stop.prevent="toggleSearch"
          />
          <p id="chat-room-search-hint">불러온 상담 제목에서 검색합니다.</p>
        </div>
      </div>
    </Transition>

    <p v-if="chat.isLoadingRooms && !chat.hasLoadedRooms" class="chat-sr-only" role="status">
      상담 목록을 불러오는 중입니다.
    </p>

    <nav
      ref="historyNav"
      class="chat-sidebar__history"
      aria-label="상담 목록"
      :aria-busy="chat.isLoadingRooms || chat.isLoadingMore"
    >
      <template v-if="chat.isLoadingRooms && !chat.hasLoadedRooms">
        <div class="chat-sidebar__skeleton" aria-hidden="true">
          <BaseSkeleton width="32px" height="12px" />
          <BaseSkeleton v-for="row in 6" :key="row" height="51px" />
        </div>
      </template>

      <template v-else>
        <template v-for="group in groups" :key="group.label">
          <h3>{{ group.label }}</h3>
          <ul>
            <li v-for="room in group.rooms" :key="room.roomId">
              <RouterLink
                :to="{ name: 'chat-room', params: { roomId: room.roomId } }"
                :title="room.title"
                class="chat-sidebar__row"
                exact-active-class="chat-sidebar__row--selected"
                @click="handleRoomLink($event, room.roomId)"
              >
                <MessageCircle :size="18" aria-hidden="true" />
                <span class="chat-sidebar__title">{{ room.title }}</span>
                <time
                  :datetime="room.updatedAt"
                  :title="fullDateFormatter.format(new Date(room.updatedAt))"
                >
                  {{ group.format.format(new Date(room.updatedAt)) }}
                </time>
              </RouterLink>
            </li>
          </ul>
        </template>

        <div v-if="chat.listError" class="chat-sidebar__feedback" role="alert">
          <p>{{ chat.listError }}</p>
          <BaseButton variant="secondary" @click="pressListButton(() => chat.retryList())">
            다시 시도
          </BaseButton>
        </div>
        <p
          v-else-if="chat.hasLoadedRooms && groups.length === 0"
          class="chat-sidebar__feedback"
          role="status"
        >
          {{
            searchTerm && chat.rooms.length ? '검색 결과가 없습니다.' : '아직 상담 내역이 없습니다.'
          }}
        </p>

        <div v-if="chat.hasMore && !chat.listError" class="chat-sidebar__feedback">
          <BaseButton
            variant="secondary"
            :loading="chat.isLoadingMore"
            @click="pressListButton(() => chat.loadMore())"
          >
            더 보기
          </BaseButton>
        </div>
      </template>
    </nav>

    <footer class="chat-sidebar__account">
      <span class="chat-sidebar__avatar" aria-hidden="true">{{ initial }}</span>
      <span class="chat-sidebar__nickname" :title="nickname">{{ nickname }}</span>
      <div class="chat-sidebar__menu">
        <RouterLink
          class="chat-sidebar__icon"
          :to="{ name: 'member' }"
          aria-label="회원정보 관리"
          title="회원정보 관리"
        >
          <UserCog :size="18" aria-hidden="true" />
        </RouterLink>
        <RouterLink
          v-if="auth.member?.memberRole === 'ADMIN'"
          class="chat-sidebar__icon"
          :to="{ name: 'admin' }"
          aria-label="관리자 통계"
          title="관리자 통계"
        >
          <BarChart3 :size="18" aria-hidden="true" />
        </RouterLink>
        <BaseButton
          class="chat-sidebar__logout"
          variant="secondary"
          :loading="logoutPending"
          aria-label="로그아웃"
          title="로그아웃"
          @click="emit('logout')"
        >
          <LogOut :size="18" aria-hidden="true" />
        </BaseButton>
      </div>
    </footer>
  </aside>
</template>

<style scoped lang="scss">
.chat-sidebar {
  display: flex;
  min-inline-size: 0;
  min-block-size: 0;
  flex-direction: column;
  background: var(--sidebar);
}

.chat-sidebar__top {
  display: grid;
  gap: var(--space-3);
  // 위 여백은 로고를 대화 헤더 제목과 같은 높이에 맞춘 값이다.
  padding: var(--space-5) 26px var(--space-4);
}

.chat-sidebar__brand,
.chat-sidebar__heading,
.chat-sidebar__account {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.chat-sidebar__brand {
  min-block-size: 44px;
}

.chat-sidebar__new {
  --control-height: 40px;

  padding-block: 0;
  font-size: var(--type-label);
  font-weight: 600;
}

.chat-sidebar__heading {
  padding-inline: 28px 16px;

  h2 {
    margin: 0;
    font-size: 1.125rem;
  }
}

.chat-sidebar__icon {
  display: inline-grid;
  flex: none;
  place-items: center;
  inline-size: var(--icon-size, 44px);
  block-size: var(--icon-size, 44px);
  padding: 0;
  border: 0;
  border-radius: var(--radius-control);
  color: var(--text-secondary);
  background: transparent;
  cursor: pointer;
  transition:
    background-color var(--motion-fast) var(--motion-ease),
    color var(--motion-fast) var(--motion-ease);

  &:hover {
    color: var(--brand-navy);
    background: var(--surface);
  }
}

.chat-sidebar__return {
  display: none;
}

.chat-sidebar__search {
  display: grid;
  grid-template-rows: 1fr;
  margin-inline: 26px;

  // 높이와 투명도를 함께 바꿔 아래 목록이 검색 바를 따라 움직이게 한다.
  &-enter-active,
  &-leave-active {
    transition:
      grid-template-rows var(--motion-normal) var(--motion-ease),
      opacity var(--motion-normal) var(--motion-ease);
  }

  &-enter-from,
  &-leave-to {
    grid-template-rows: 0fr;
    opacity: 0;
  }

  input {
    inline-size: 100%;
    min-block-size: 44px;
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--outline);
    border-radius: var(--radius-control);
    color: var(--text-primary);
    background: var(--surface);
    line-height: 1.5;
    transition: border-color var(--motion-fast) var(--motion-ease);

    &::placeholder {
      color: var(--text-muted);
    }

    // 포커스는 테두리 색과 커서로 알리고, 투명 외곽선은 고대비 모드에서만 보인다.
    &:focus-visible {
      border-color: var(--text-secondary);
      outline-color: transparent;
    }
  }

  p {
    margin: var(--space-1) 0 var(--space-2);
    color: var(--text-secondary);
    font-size: var(--type-caption);
  }
}

.chat-sidebar__search-body {
  min-block-size: 0;
  overflow: hidden;
}

.chat-sidebar__history {
  flex: 1 1 auto;
  min-block-size: 44px;
  overflow: auto;
  scrollbar-color: var(--outline) transparent;
  scrollbar-width: thin;
  padding: 0 14px var(--space-2);

  h3 {
    margin: var(--space-4) 14px var(--space-2);
    color: var(--text-secondary);
    font-size: var(--type-caption);
    font-weight: 500;
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
}

.chat-sidebar__row {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr) auto;
  align-items: center;
  gap: 11px;
  min-block-size: 51px;
  padding: var(--space-2) 14px;
  border-radius: var(--radius-control);
  color: var(--text-primary);
  font-size: var(--type-label);
  font-weight: 550;
  text-decoration: none;
  transition:
    color var(--motion-fast) var(--motion-ease),
    background-color var(--motion-fast) var(--motion-ease);

  svg,
  time {
    color: var(--text-secondary);
  }

  time {
    white-space: nowrap;
    font-size: 0.75rem;
    font-weight: 400;
    font-variant-numeric: tabular-nums;
  }

  &:hover {
    background: var(--surface);
  }

  &:focus-visible {
    outline-offset: -2px;
  }

  &--selected,
  &--selected:hover {
    color: var(--selected-text);
    background: var(--selected);
    font-weight: 750;

    svg,
    time {
      color: inherit;
    }
  }
}

.chat-sidebar__title,
.chat-sidebar__nickname {
  min-inline-size: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chat-sidebar__feedback {
  margin: var(--space-4) 14px;
  color: var(--text-secondary);
  font-size: var(--type-label);

  p {
    margin: 0 0 var(--space-2);
  }

  .base-button {
    --control-height: 44px;

    inline-size: 100%;
  }
}

.chat-sidebar__skeleton {
  display: grid;
  gap: var(--space-2);
  padding-top: var(--space-4);

  :first-child {
    margin-inline-start: 14px;
  }
}

.chat-sidebar__account {
  gap: 10px;
  // 모바일 터치 영역 44px에 구분선 1px을 더한 높이다.
  min-block-size: 45px;
  margin-inline: 26px;
  border-block-start: 1px solid var(--border);
  color: var(--text-primary);
  font-size: var(--type-label);
  font-weight: 650;
}

.chat-sidebar__avatar {
  display: grid;
  flex: none;
  place-items: center;
  inline-size: 26px;
  block-size: 26px;
  border-radius: 50%;
  color: var(--on-brand);
  background: var(--brand-navy);
  font-size: var(--type-caption);
}

.chat-sidebar__nickname {
  flex: 1;
}

.chat-sidebar__menu {
  --icon-size: 32px;

  display: flex;
  flex: none;
  // 버튼 여백만큼 밀어 마지막 아이콘을 구분선 오른쪽 끝에 맞춘다.
  margin-inline-end: calc((18px - var(--icon-size)) / 2);
}

.chat-sidebar__logout {
  --control-height: var(--icon-size);
  --button-background: transparent;
  --button-hover-background: var(--surface);
  --button-border: transparent;
  --button-text: var(--text-secondary);

  inline-size: var(--icon-size);
  padding: 0;
}

.chat-sr-only {
  position: absolute;
  inline-size: 1px;
  block-size: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

@media (max-width: 720px) {
  .chat-sidebar__return {
    display: inline-grid;
  }

  .chat-sidebar__new {
    --control-height: 44px;
  }

  .chat-sidebar__menu {
    --icon-size: 44px;
  }
}

@media (max-height: 640px) {
  .chat-sidebar__top {
    gap: var(--space-2);
    padding-block: var(--space-2);
  }
}
</style>
