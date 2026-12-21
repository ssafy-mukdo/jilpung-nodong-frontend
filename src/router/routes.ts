import type { RouteRecordRaw } from 'vue-router'
import HomePage from '@/pages/home/HomePage.vue'

export const routes: RouteRecordRaw[] = [
  { path: '/', name: 'home', component: HomePage },
  { path: '/signup', name: 'signup', component: () => import('@/pages/signup/SignupPage.vue') },
  { path: '/login', name: 'login', component: () => import('@/pages/login/LoginPage.vue') },
]

if (import.meta.env.DEV) {
  routes.push({
    path: '/dev/ui',
    name: 'ui-preview',
    component: () => import('@/pages/preview/UiPreviewPage.vue'),
  })
}
