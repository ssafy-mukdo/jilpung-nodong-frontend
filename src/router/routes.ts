import type { RouteRecordRaw } from 'vue-router'
import HomePage from '@/pages/home/HomePage.vue'

const loadChatPage = () => import('@/pages/chat/ChatPage.vue')

export const routes: RouteRecordRaw[] = [
  { path: '/', name: 'home', component: HomePage, meta: { guestOnly: true } },
  {
    path: '/signup',
    name: 'signup',
    component: () => import('@/pages/signup/SignupPage.vue'),
    meta: { guestOnly: true },
  },
  {
    path: '/login',
    name: 'login',
    component: () => import('@/pages/login/LoginPage.vue'),
    meta: { guestOnly: true },
  },
  {
    path: '/chat',
    name: 'chat',
    component: loadChatPage,
    meta: { requiresAuth: true },
  },
  {
    path: '/chat/:roomId',
    name: 'chat-room',
    component: loadChatPage,
    meta: { requiresAuth: true },
  },
]

if (import.meta.env.DEV) {
  routes.push({
    path: '/dev/ui',
    name: 'ui-preview',
    component: () => import('@/pages/preview/UiPreviewPage.vue'),
  })
}
