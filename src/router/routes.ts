import type { RouteRecordRaw } from 'vue-router'
import HomePage from '@/pages/home/HomePage.vue'

const loadChatPage = () => import('@/pages/chat/ChatPage.vue')
const loadAdminPage = () => import('@/pages/admin/AdminPage.vue')
const loadMemberPage = () => import('@/pages/mypage/MemberPage.vue')

export const routes: RouteRecordRaw[] = [
  {
    path: '/admin',
    name: 'admin',
    component: loadAdminPage,
    meta: { requiresAuth: true, requiresAdmin: true },
  },
  {
    path: '/admin/evaluations',
    name: 'admin-evaluations',
    component: () => import('@/pages/admin/AdminEvaluationPage.vue'),
    meta: { requiresAuth: true, requiresAdmin: true },
  },
  { path: '/403', name: 'forbidden', component: () => import('@/pages/error/ForbiddenPage.vue') },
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
  {
    path: '/member',
    name: 'member',
    component: loadMemberPage,
    meta: { requiresAuth: true },
  },
]

if (import.meta.env.DEV) {
  routes.push({
    path: '/dev/admin',
    name: 'admin-preview',
    component: () => import('@/pages/admin/AdminPreviewPage.vue'),
  })
  routes.push({
    path: '/dev/admin/evaluations',
    name: 'admin-evaluation-preview',
    component: () => import('@/pages/admin/AdminEvaluationPreviewPage.vue'),
  })
  routes.push({
    path: '/dev/ui',
    name: 'ui-preview',
    component: () => import('@/pages/preview/UiPreviewPage.vue'),
  })
}

// No meta on purpose: the guard leaves unknown paths alone instead of sending them to login.
routes.push({
  path: '/:pathMatch(.*)*',
  name: 'not-found',
  component: () => import('@/pages/error/NotFoundPage.vue'),
})
