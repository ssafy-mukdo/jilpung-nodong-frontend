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

interface RequestAuth {
  accessToken: string | null
  session: number
  tokenVersion: number
}

interface AuthRequestConfig extends InternalAxiosRequestConfig {
  authSession?: number
  authTokenVersion?: number
  authRetried?: boolean
}

// Only a refused cookie (401) or origin (403) ends the session; outages keep it for a later retry.
function isRefreshRejected(error: unknown) {
  return isAxiosError(error) && [401, 403].includes(error.response?.status ?? 0)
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
  const expirationListeners = new Set<() => void>()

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

  // Withdrawal already expired the refresh cookie on the server, so only local state is cleared.
  function endSession() {
    clearSession()
    initialized.value = true
  }

  // Chat watchers treat a new member object as another session, so only the property changes.
  function updateNickname(nickname: string) {
    if (member.value) member.value.nickname = nickname
  }

  function expireSession(currentSession: number) {
    if (currentSession !== session) return
    const wasAuthenticated = isAuthenticated.value
    clearSession()
    if (wasAuthenticated) expirationListeners.forEach((listener) => listener())
  }

  async function getRequestAuth(): Promise<RequestAuth> {
    const currentSession = session
    await refreshRequest
    assertCurrentSession(currentSession)
    return { accessToken, session, tokenVersion }
  }

  async function refreshRequestAuth(previous: RequestAuth): Promise<RequestAuth> {
    assertCurrentSession(previous.session)
    if (!previous.accessToken) throw new Error('인증이 필요합니다.')
    try {
      if (previous.tokenVersion === tokenVersion) await refresh()
      assertCurrentSession(previous.session)
      return await getRequestAuth()
    } catch (error) {
      if (isRefreshRejected(error)) expireSession(previous.session)
      throw error
    }
  }

  // Fetch receives only Response objects; bearer tokens stay inside this store.
  async function authenticatedFetch(path: string, init: RequestInit): Promise<Response> {
    const url = new URL(path, window.location.href)
    if (url.origin !== window.location.origin || !url.pathname.startsWith(`${API_BASE_URL}/`)) {
      throw new Error('인증 요청 주소가 올바르지 않습니다.')
    }
    let auth = await getRequestAuth()
    const send = () => {
      init.signal?.throwIfAborted()
      assertCurrentSession(auth.session)
      const headers = new Headers(init.headers)
      if (auth.accessToken) headers.set('Authorization', `Bearer ${auth.accessToken}`)
      else headers.delete('Authorization')
      return fetch(path, { ...init, credentials: 'same-origin', headers })
    }
    const response = await send()
    if (response.status !== 401 || !auth.accessToken) return response
    try {
      auth = await refreshRequestAuth(auth)
    } catch {
      return response
    }
    init.signal?.throwIfAborted()
    await response.body?.cancel()
    const retried = await send()
    if (retried.status === 401 && auth.tokenVersion === tokenVersion && !refreshRequest) {
      expireSession(auth.session)
    }
    return retried
  }

  function installInterceptors(onExpired: () => void) {
    expirationListeners.add(onExpired)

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
      } catch (failure) {
        if (isRefreshRejected(failure)) expireSession(requestSession)
        throw error
      }

      config.authRetried = true
      return apiClient(config)
    })

    return () => {
      expirationListeners.delete(onExpired)
      apiClient.interceptors.request.eject(requestId)
      apiClient.interceptors.response.eject(responseId)
    }
  }

  return {
    member,
    initialized,
    isAuthenticated,
    initialize,
    login,
    logout,
    endSession,
    updateNickname,
    installInterceptors,
    authenticatedFetch,
  }
})

export function installAuthInterceptors(pinia: Pinia, onExpired: () => void) {
  return useAuthStore(pinia).installInterceptors(onExpired)
}
