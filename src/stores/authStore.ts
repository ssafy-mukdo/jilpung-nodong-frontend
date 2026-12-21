import { CanceledError, isAxiosError } from 'axios'
import type { InternalAxiosRequestConfig } from 'axios'
import { defineStore } from 'pinia'
import type { Pinia } from 'pinia'
import { computed, ref } from 'vue'
import * as authApi from '@/api/authApi'
import { apiClient } from '@/api/client'
import { getCurrentMember } from '@/api/memberApi'
import { API_BASE_URL } from '@/constants/api'
import type { LoginRequest } from '@/types/auth'
import type { MemberResponse } from '@/types/member'

interface AuthRequestConfig extends InternalAxiosRequestConfig {
  authSession?: number
  authTokenVersion?: number
  authRetried?: boolean
}

export const useAuthStore = defineStore('auth', () => {
  const member = ref<MemberResponse | null>(null)
  const initialized = ref(false)
  const isAuthenticated = computed(() => member.value !== null)

  let accessToken: string | null = null
  let session = 0
  let tokenVersion = 0
  let initialization: Promise<void> | undefined
  let refreshRequest: Promise<void> | undefined
  let cookieRequests = Promise.resolve()

  function clearSession() {
    session += 1
    accessToken = null
    member.value = null
    refreshRequest = undefined
    return session
  }

  // Cookie changes must finish before a subsequent login, refresh, or logout uses the cookie.
  function queueCookieRequest<T>(request: () => Promise<T>): Promise<T> {
    const pending = cookieRequests.then(request)
    cookieRequests = pending.then(
      () => undefined,
      () => undefined,
    )
    return pending
  }

  function assertCurrentSession(expected: number) {
    if (expected !== session) {
      throw new CanceledError('인증 세션이 변경되었습니다.')
    }
  }

  function refresh() {
    if (!refreshRequest) {
      const currentSession = session
      const pending = queueCookieRequest(async () => {
        assertCurrentSession(currentSession)
        const tokens = await authApi.refresh()
        assertCurrentSession(currentSession)
        accessToken = tokens.accessToken
        tokenVersion += 1
      }).finally(() => {
        if (refreshRequest === pending) {
          refreshRequest = undefined
        }
      })
      refreshRequest = pending
    }
    return refreshRequest
  }

  async function loadMember(currentSession: number) {
    assertCurrentSession(currentSession)
    const profile = await getCurrentMember()
    assertCurrentSession(currentSession)
    member.value = profile
  }

  async function initialize() {
    if (initialized.value) return
    if (!initialization) {
      const currentSession = session
      initialization = (async () => {
        try {
          await refresh()
          await loadMember(currentSession)
        } catch {
          if (currentSession === session) clearSession()
        } finally {
          initialized.value = true
        }
      })()
    }
    await initialization
  }

  async function login(credentials: LoginRequest) {
    const currentSession = clearSession()
    initialized.value = true
    try {
      const tokens = await queueCookieRequest(() => {
        assertCurrentSession(currentSession)
        return authApi.login(credentials)
      })
      assertCurrentSession(currentSession)
      accessToken = tokens.accessToken
      tokenVersion += 1
      await loadMember(currentSession)
    } catch (error) {
      if (currentSession === session) clearSession()
      throw error
    }
  }

  async function logout() {
    clearSession()
    initialized.value = true
    await queueCookieRequest(authApi.logout)
  }

  function installInterceptors(onExpired: () => void) {
    function expireSession(currentSession: number) {
      if (currentSession !== session) return
      const wasAuthenticated = isAuthenticated.value
      clearSession()
      if (wasAuthenticated) onExpired()
    }

    const requestId = apiClient.interceptors.request.use(async (config: AuthRequestConfig) => {
      const url = new URL(apiClient.getUri(config), window.location.href)
      const path = url.pathname.replace(/\/+$/, '')
      const sameOrigin = url.origin === window.location.origin
      const apiPath = path.startsWith(`${API_BASE_URL}/`)
      const authPath = path === `${API_BASE_URL}/auth` || path.startsWith(`${API_BASE_URL}/auth/`)
      const signup = config.method === 'post' && path === `${API_BASE_URL}/members`

      if (!sameOrigin) {
        config.withCredentials = false
        config.headers.delete('X-Requested-With')
      }
      if (!sameOrigin || !apiPath || authPath || signup) {
        config.headers.delete('Authorization')
        return config
      }

      const currentSession = config.authSession ?? session
      await refreshRequest
      assertCurrentSession(currentSession)
      config.authSession = currentSession
      if (accessToken) {
        config.authTokenVersion = tokenVersion
        config.headers.set('Authorization', `Bearer ${accessToken}`)
      }
      return config
    })

    const responseId = apiClient.interceptors.response.use(undefined, async (error: unknown) => {
      if (!isAxiosError(error) || error.response?.status !== 401) throw error

      const config: AuthRequestConfig | undefined = error.config
      const requestSession = config?.authSession
      if (!config || requestSession !== session || config.authTokenVersion === undefined)
        throw error

      if (config.authRetried) {
        if (config.authTokenVersion === tokenVersion && !refreshRequest) {
          expireSession(requestSession)
        }
        throw error
      }

      try {
        // A late 401 may refer to a token already replaced by another request.
        if (config.authTokenVersion === tokenVersion) await refresh()
        assertCurrentSession(requestSession)
      } catch {
        expireSession(requestSession)
        throw error
      }

      config.authRetried = true
      return apiClient(config)
    })

    return () => {
      apiClient.interceptors.request.eject(requestId)
      apiClient.interceptors.response.eject(responseId)
    }
  }

  return { member, initialized, isAuthenticated, initialize, login, logout, installInterceptors }
})

export function installAuthInterceptors(pinia: Pinia, onExpired: () => void) {
  return useAuthStore(pinia).installInterceptors(onExpired)
}
