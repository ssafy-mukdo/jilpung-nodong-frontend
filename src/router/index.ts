import type { Pinia } from 'pinia'
import { createRouter, createWebHistory } from 'vue-router'
import type { RouterHistory } from 'vue-router'
import { useAuthStore } from '@/stores/authStore'
import { routes } from './routes'

export function createAppRouter(
  pinia: Pinia,
  history: RouterHistory = createWebHistory(import.meta.env.BASE_URL),
) {
  const router = createRouter({ history, routes })

  router.beforeEach(async (to) => {
    if (!to.meta.requiresAuth && !to.meta.guestOnly) return

    const auth = useAuthStore(pinia)
    if (!auth.initialized) await auth.initialize()

    if (to.meta.requiresAuth && !auth.isAuthenticated) return { name: 'login', replace: true }
    if (to.meta.requiresAdmin && auth.member?.memberRole !== 'ADMIN')
      return { name: 'forbidden', replace: true }
    if (to.meta.guestOnly && auth.isAuthenticated) return { name: 'chat', replace: true }
  })

  return router
}
