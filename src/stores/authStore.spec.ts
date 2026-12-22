import { AxiosError } from 'axios'
import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios'
import { createPinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiClient } from '@/api/client'
import { deleteCurrentMember } from '@/api/memberApi'
import type { MemberResponse } from '@/types/member'
import { installAuthInterceptors, useAuthStore } from './authStore'

const credentials = { email: 'member@example.com', password: 'password123' }
const profile: MemberResponse = {
  memberId: 1,
  email: credentials.email,
  nickname: '회원',
  memberRole: 'USER',
}
const originalAdapter = apiClient.defaults.adapter

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((settle) => {
    resolve = settle
  })
  return { promise, resolve }
}

function response(config: InternalAxiosRequestConfig, status: number, data?: unknown) {
  return { config, status, statusText: '', headers: {}, data }
}

function success(config: InternalAxiosRequestConfig, data: unknown) {
  return response(config, 200, { success: true, message: 'success', data })
}

function tokenResponse(config: InternalAxiosRequestConfig, accessToken: string) {
  return success(config, { accessToken, tokenType: 'Bearer', expiresIn: 900 })
}

// The custom adapter skips validateStatus, so HTTP failures must be thrown as AxiosError.
function httpError(config: InternalAxiosRequestConfig, status: number, errorCode: string) {
  return new AxiosError(
    'Request failed',
    status < 500 ? AxiosError.ERR_BAD_REQUEST : AxiosError.ERR_BAD_RESPONSE,
    config,
    undefined,
    response(config, status, {
      success: false,
      errorCode,
      message: 'Request failed',
      errors: null,
    }),
  )
}

function unauthorized(config: InternalAxiosRequestConfig, errorCode: string) {
  return httpError(config, 401, errorCode)
}

const outages: [string, (config: InternalAxiosRequestConfig) => AxiosError][] = [
  ['500 응답', (config) => httpError(config, 500, 'INTERNAL_SERVER_ERROR')],
  ['네트워크 오류', (config) => new AxiosError('Network Error', AxiosError.ERR_NETWORK, config)],
  ['시간 초과', (config) => new AxiosError('timeout', AxiosError.ECONNABORTED, config)],
]

const rejections: [number, string][] = [
  [401, 'INVALID_REFRESH_TOKEN'],
  [403, 'FORBIDDEN'],
]

describe('인증 스토어와 API 요청', () => {
  let auth: ReturnType<typeof useAuthStore>
  let eject: () => void
  const onExpired = vi.fn()
  const adapter = vi.fn<AxiosAdapter>()

  beforeEach(() => {
    const pinia = createPinia()
    auth = useAuthStore(pinia)
    eject = installAuthInterceptors(pinia, onExpired)
    apiClient.defaults.adapter = adapter
    onExpired.mockReset()
    adapter.mockReset()
  })

  afterEach(() => {
    eject()
    apiClient.defaults.adapter = originalAdapter
    vi.restoreAllMocks()
  })

  async function signIn() {
    adapter.mockImplementationOnce(async (config) => tokenResponse(config, 'login-token'))
    adapter.mockImplementationOnce(async (config) => success(config, profile))
    await auth.login(credentials)
  }

  function requestPaths() {
    return adapter.mock.calls.map(([config]) => config.url)
  }

  it('로그인, 재발급, 회원 조회, 로그아웃에 각각 15초 요청 제한을 적용한다', async () => {
    adapter.mockImplementationOnce(async (config) => tokenResponse(config, 'restored-token'))
    adapter.mockImplementationOnce(async (config) => success(config, profile))
    await auth.initialize()
    await signIn()
    adapter.mockImplementationOnce(async (config) => response(config, 204))
    await auth.logout()

    expect(adapter.mock.calls.map(([config]) => [config.url, config.timeout])).toEqual([
      ['/auth/refresh', 15000],
      ['/members/me', 15000],
      ['/auth/login', 15000],
      ['/members/me', 15000],
      ['/auth/logout', 15000],
    ])
  })

  it('쿠키로 한 번만 재발급한 후 Bearer 헤더로 회원 정보를 복원한다', async () => {
    adapter.mockImplementation(async (config) => {
      if (config.url === '/auth/refresh') {
        expect(config.method).toBe('post')
        expect(config.data).toBeUndefined()
        expect(config.withCredentials).toBe(true)
        expect(config.headers.get('X-Requested-With')).toBe('XMLHttpRequest')
        expect(config.headers.has('Authorization')).toBe(false)
        return tokenResponse(config, 'restored-token')
      }
      expect(config.headers.get('Authorization')).toBe('Bearer restored-token')
      return success(config, profile)
    })

    await Promise.all([auth.initialize(), auth.initialize()])
    await auth.initialize()

    expect(requestPaths()).toEqual(['/auth/refresh', '/members/me'])
    expect(auth.initialized).toBe(true)
    expect(auth.isAuthenticated).toBe(true)
    expect(auth.member).toEqual(profile)
    expect(auth.$state).not.toHaveProperty('accessToken')
  })

  it('쿠키가 없는 경우 초기화를 마치고 비로그인 상태를 유지한다', async () => {
    adapter.mockImplementation(async (config) => {
      throw unauthorized(config, 'INVALID_REFRESH_TOKEN')
    })

    await auth.initialize()

    expect(requestPaths()).toEqual(['/auth/refresh'])
    expect(auth.initialized).toBe(true)
    expect(auth.member).toBeNull()
    expect(auth.isAuthenticated).toBe(false)
    expect(onExpired).not.toHaveBeenCalled()
  })

  it('로그인 실패 시 원본 Axios 오류를 전달하고 재발급하지 않는다', async () => {
    adapter.mockImplementation(async (config) => {
      expect(JSON.parse(config.data)).toEqual(credentials)
      throw unauthorized(config, 'INVALID_CREDENTIALS')
    })

    await expect(auth.login(credentials)).rejects.toMatchObject({
      isAxiosError: true,
      response: { data: { errorCode: 'INVALID_CREDENTIALS' } },
    })
    expect(requestPaths()).toEqual(['/auth/login'])
    expect(auth.member).toBeNull()
    expect(onExpired).not.toHaveBeenCalled()
  })

  it('로그아웃 후 뒤늦게 도착한 로그인 회원 정보로 세션을 복원하지 않는다', async () => {
    const profileRequest = deferred()
    adapter.mockImplementationOnce(async (config) => tokenResponse(config, 'login-token'))
    adapter.mockImplementationOnce(async (config) => {
      expect(config.headers.get('Authorization')).toBe('Bearer login-token')
      await profileRequest.promise
      return success(config, profile)
    })
    adapter.mockImplementationOnce(async (config) => response(config, 204))

    const login = expect(auth.login(credentials)).rejects.toMatchObject({ code: 'ERR_CANCELED' })
    await vi.waitFor(() => expect(requestPaths()).toContain('/members/me'))
    expect(auth.isAuthenticated).toBe(false)
    await auth.logout()
    profileRequest.resolve()
    await login

    expect(requestPaths()).toEqual(['/auth/login', '/members/me', '/auth/logout'])
    expect(auth.member).toBeNull()
    expect(onExpired).not.toHaveBeenCalled()
  })

  it('동시 401을 한 번만 재발급하고 재발급 중 들어온 요청은 새 토큰을 사용한다', async () => {
    await signIn()
    const refresh = deferred()
    const lateUnauthorized = deferred()
    const retryTokens: unknown[] = []

    adapter.mockImplementation(async (config) => {
      if (config.url === '/auth/refresh') {
        await refresh.promise
        return tokenResponse(config, 'rotated-token')
      }
      const bearer = config.headers.get('Authorization')
      if (bearer === 'Bearer login-token') {
        if (config.url === '/late') await lateUnauthorized.promise
        throw unauthorized(config, 'ACCESS_TOKEN_EXPIRED')
      }
      retryTokens.push(bearer)
      return success(config, profile)
    })

    const first = apiClient.get('/first')
    const second = apiClient.get('/second')
    const late = apiClient.get('/late')
    await vi.waitFor(() => expect(requestPaths()).toContain('/auth/refresh'))
    const queued = apiClient.get('/queued')
    expect(requestPaths()).not.toContain('/queued')

    refresh.resolve()
    await Promise.all([first, second, queued])
    lateUnauthorized.resolve()
    await late

    expect(requestPaths().filter((url) => url === '/auth/refresh')).toHaveLength(1)
    expect(requestPaths().filter((url) => url === '/queued')).toHaveLength(1)
    expect(retryTokens).toEqual(Array(4).fill('Bearer rotated-token'))
    expect(onExpired).not.toHaveBeenCalled()
  })

  it('재발급이 실패하면 동시 401 요청이 실패하고 세션 만료를 한 번만 알린다', async () => {
    await signIn()
    const refresh = deferred()
    adapter.mockImplementation(async (config) => {
      if (config.url === '/auth/refresh') {
        await refresh.promise
        throw unauthorized(config, 'INVALID_REFRESH_TOKEN')
      }
      throw unauthorized(config, 'ACCESS_TOKEN_EXPIRED')
    })

    const requests = Promise.allSettled([apiClient.get('/first'), apiClient.get('/second')])
    await vi.waitFor(() => expect(requestPaths()).toContain('/auth/refresh'))
    refresh.resolve()

    expect((await requests).map(({ status }) => status)).toEqual(['rejected', 'rejected'])
    expect(requestPaths().filter((url) => url === '/auth/refresh')).toHaveLength(1)
    expect(auth.member).toBeNull()
    expect(auth.isAuthenticated).toBe(false)
    expect(onExpired).toHaveBeenCalledOnce()
  })

  it.each(outages)(
    '재발급이 일시 장애(%s)로 실패해도 세션을 유지하고 다음 401에서 다시 재발급한다',
    async (_, outage) => {
      await signIn()
      let refreshes = 0
      adapter.mockImplementation(async (config) => {
        if (config.url === '/auth/refresh') {
          refreshes += 1
          if (refreshes === 1) throw outage(config)
          return tokenResponse(config, 'rotated-token')
        }
        if (config.headers.get('Authorization') === 'Bearer login-token')
          throw unauthorized(config, 'ACCESS_TOKEN_EXPIRED')
        return success(config, profile)
      })

      await expect(apiClient.get('/first')).rejects.toMatchObject({ status: 401 })
      expect(auth.member).toEqual(profile)
      expect(onExpired).not.toHaveBeenCalled()

      await expect(apiClient.get('/second')).resolves.toMatchObject({ status: 200 })
      expect(requestPaths().slice(2)).toEqual([
        '/first',
        '/auth/refresh',
        '/second',
        '/auth/refresh',
        '/second',
      ])
    },
  )

  it.each(rejections)(
    '재발급이 %i 응답으로 거절되면 세션을 만료한다',
    async (status, errorCode) => {
      await signIn()
      adapter.mockImplementation(async (config) => {
        if (config.url === '/auth/refresh') throw httpError(config, status, errorCode)
        throw unauthorized(config, 'ACCESS_TOKEN_EXPIRED')
      })

      await expect(apiClient.get('/protected')).rejects.toMatchObject({ status: 401 })

      expect(auth.member).toBeNull()
      expect(onExpired).toHaveBeenCalledOnce()
    },
  )

  it.each(outages)(
    'Fetch 중 재발급이 일시 장애(%s)로 실패해도 세션을 유지하고 다음 요청에서 다시 재발급한다',
    async (_, outage) => {
      await signIn()
      let refreshes = 0
      adapter.mockImplementation(async (config) => {
        refreshes += 1
        if (refreshes === 1) throw outage(config)
        return tokenResponse(config, 'rotated-token')
      })
      const fetchMock = vi
        .spyOn(globalThis, 'fetch')
        .mockImplementation(async (_, init) =>
          new Headers(init?.headers).get('Authorization') === 'Bearer login-token'
            ? new Response(null, { status: 401 })
            : new Response('ok'),
        )
      const post = () => auth.authenticatedFetch('/api/v1/messages', { method: 'POST' })

      expect((await post()).status).toBe(401)
      expect(fetchMock).toHaveBeenCalledOnce()
      expect(auth.member).toEqual(profile)
      expect(onExpired).not.toHaveBeenCalled()

      expect((await post()).status).toBe(200)
      expect(fetchMock).toHaveBeenCalledTimes(3)
      expect(refreshes).toBe(2)
    },
  )

  it.each(rejections)(
    'Fetch 중 재발급이 %i 응답으로 거절되면 세션을 만료한다',
    async (status, errorCode) => {
      await signIn()
      adapter.mockImplementation(async (config) => {
        throw httpError(config, status, errorCode)
      })
      const fetchMock = vi
        .spyOn(globalThis, 'fetch')
        .mockImplementation(async () => new Response(null, { status: 401 }))

      expect((await auth.authenticatedFetch('/api/v1/messages', { method: 'POST' })).status).toBe(
        401,
      )

      expect(fetchMock).toHaveBeenCalledOnce()
      expect(auth.member).toBeNull()
      expect(onExpired).toHaveBeenCalledOnce()
    },
  )

  it('재시도도 401이면 재발급을 반복하지 않고 세션을 초기화한다', async () => {
    await signIn()
    adapter.mockImplementation(async (config) => {
      if (config.url === '/auth/refresh') return tokenResponse(config, 'rotated-token')
      throw unauthorized(config, 'UNAUTHORIZED')
    })

    await expect(apiClient.get('/protected')).rejects.toMatchObject({ status: 401 })

    expect(requestPaths().slice(2)).toEqual(['/protected', '/auth/refresh', '/protected'])
    expect(auth.isAuthenticated).toBe(false)
    expect(onExpired).toHaveBeenCalledOnce()
  })

  it('재발급이 진행 중이어도 로컬 세션을 즉시 지우고 마지막 쿠키로 로그아웃한다', async () => {
    await signIn()
    const refresh = deferred()
    adapter.mockImplementation(async (config) => {
      if (config.url === '/auth/refresh') {
        await refresh.promise
        return tokenResponse(config, 'rotated-token')
      }
      if (config.url === '/auth/logout') {
        expect(config.headers.has('Authorization')).toBe(false)
        return response(config, 204)
      }
      throw unauthorized(config, 'ACCESS_TOKEN_EXPIRED')
    })

    const request = expect(apiClient.get('/protected')).rejects.toMatchObject({ status: 401 })
    await vi.waitFor(() => expect(requestPaths()).toContain('/auth/refresh'))
    const logout = auth.logout()

    expect(auth.isAuthenticated).toBe(false)
    expect(auth.member).toBeNull()
    expect(requestPaths()).not.toContain('/auth/logout')

    refresh.resolve()
    await Promise.all([request, logout])
    expect(requestPaths().slice(2)).toEqual(['/protected', '/auth/refresh', '/auth/logout'])
    expect(auth.isAuthenticated).toBe(false)
    expect(onExpired).not.toHaveBeenCalled()
  })

  it('닉네임을 수정해도 회원 객체를 교체하지 않는다', async () => {
    adapter.mockImplementationOnce(async (config) => tokenResponse(config, 'login-token'))
    adapter.mockImplementationOnce(async (config) => success(config, { ...profile }))
    await auth.login(credentials)
    const member = auth.member

    auth.updateNickname('새 닉네임')

    expect(auth.member).toBe(member)
    expect(auth.member).toEqual({ ...profile, nickname: '새 닉네임' })
    expect(requestPaths()).toEqual(['/auth/login', '/members/me'])
  })

  it('탈퇴 후에는 로그아웃 요청 없이 로컬 세션만 비운다', async () => {
    await signIn()
    adapter.mockImplementation(async (config) => {
      expect(config.headers.has('Authorization')).toBe(false)
      return response(config, 204)
    })

    auth.endSession()

    expect(auth.member).toBeNull()
    expect(auth.isAuthenticated).toBe(false)
    expect(auth.initialized).toBe(true)
    await auth.initialize()
    await apiClient.get('/after-withdrawal')
    expect(requestPaths().slice(2)).toEqual(['/after-withdrawal'])
    expect(onExpired).not.toHaveBeenCalled()
  })

  it('탈퇴 요청이 401이면 재발급한 토큰으로 본문을 유지해 다시 보낸다', async () => {
    await signIn()
    const withdrawals: unknown[][] = []
    const record = (config: InternalAxiosRequestConfig) =>
      withdrawals.push([config.method, config.data, config.headers.get('Authorization')])
    adapter
      .mockImplementationOnce(async (config) => {
        record(config)
        throw unauthorized(config, 'UNAUTHORIZED')
      })
      .mockImplementationOnce(async (config) => tokenResponse(config, 'refreshed-token'))
      .mockImplementationOnce(async (config) => {
        record(config)
        return response(config, 204)
      })

    await expect(deleteCurrentMember({ password: ' password123 ' })).resolves.toBeUndefined()

    const body = JSON.stringify({ password: ' password123 ' })
    expect(withdrawals).toEqual([
      ['delete', body, 'Bearer login-token'],
      ['delete', body, 'Bearer refreshed-token'],
    ])
    expect(requestPaths().slice(2)).toEqual(['/members/me', '/auth/refresh', '/members/me'])
    expect(onExpired).not.toHaveBeenCalled()
  })

  it('서버 로그아웃에 실패해도 로컬 세션을 지우고 오류를 전달한다', async () => {
    await signIn()
    const failure = new AxiosError('로그아웃 연결 실패')
    adapter.mockRejectedValueOnce(failure)

    await expect(auth.logout()).rejects.toBe(failure)

    expect(auth.member).toBeNull()
    expect(auth.isAuthenticated).toBe(false)
    expect(auth.initialized).toBe(true)
  })

  it('재발급이 시간 초과되어도 대기 중인 로그아웃을 완료한다', async () => {
    await signIn()
    const refresh = deferred()
    adapter.mockImplementation(async (config) => {
      if (config.url === '/auth/refresh') {
        await refresh.promise
        throw new AxiosError('재발급 시간 초과', AxiosError.ECONNABORTED, config)
      }
      if (config.url === '/auth/logout') return response(config, 204)
      throw unauthorized(config, 'ACCESS_TOKEN_EXPIRED')
    })

    const request = expect(apiClient.get('/protected')).rejects.toMatchObject({ status: 401 })
    await vi.waitFor(() => expect(requestPaths()).toContain('/auth/refresh'))
    const logout = auth.logout()
    refresh.resolve()
    await Promise.all([request, logout])

    expect(requestPaths().slice(2)).toEqual(['/protected', '/auth/refresh', '/auth/logout'])
    expect(auth.isAuthenticated).toBe(false)
  })

  it('회원가입과 다른 출처에는 Bearer 헤더를 보내지 않고 재발급하지 않는다', async () => {
    await signIn()
    adapter.mockImplementation(async (config) => {
      expect(config.headers.has('Authorization')).toBe(false)
      if (config.url?.startsWith('https://')) {
        expect(config.withCredentials).toBe(false)
        expect(config.headers.has('X-Requested-With')).toBe(false)
      }
      throw unauthorized(config, 'UNAUTHORIZED')
    })

    await expect(apiClient.post('/members')).rejects.toMatchObject({ status: 401 })
    await expect(apiClient.get('https://external.example/api/v1/members/me')).rejects.toMatchObject(
      {
        status: 401,
      },
    )

    expect(requestPaths().slice(2)).toEqual([
      '/members',
      'https://external.example/api/v1/members/me',
    ])
    expect(auth.isAuthenticated).toBe(true)
    expect(onExpired).not.toHaveBeenCalled()
  })
  it('Fetch와 Axios의 동시 401 및 늦은 401이 한 번의 토큰 재발급을 공유한다', async () => {
    await signIn()
    const refresh = deferred()
    const late = deferred()
    adapter.mockImplementation(async (config) => {
      if (config.url === '/auth/refresh') {
        await refresh.promise
        return tokenResponse(config, 'rotated-token')
      }
      if (config.headers.get('Authorization') === 'Bearer login-token')
        throw unauthorized(config, 'ACCESS_TOKEN_EXPIRED')
      return success(config, profile)
    })
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const headers = new Headers(init?.headers)
      expect(init?.credentials).toBe('same-origin')
      if (headers.get('Authorization') === 'Bearer login-token') {
        if (input === '/api/v1/late') await late.promise
        return new Response(null, { status: 401 })
      }
      expect(headers.get('Authorization')).toBe('Bearer rotated-token')
      return new Response('ok')
    })
    const fetchRequest = auth.authenticatedFetch('/api/v1/messages', {
      method: 'POST',
      body: '{"content":"질문"}',
    })
    const lateRequest = auth.authenticatedFetch('/api/v1/late', { method: 'POST' })
    const axiosRequest = apiClient.get('/protected')
    await vi.waitFor(() => expect(requestPaths()).toContain('/auth/refresh'))
    refresh.resolve()
    await Promise.all([fetchRequest, axiosRequest])
    late.resolve()
    await lateRequest
    expect(requestPaths().filter((url) => url === '/auth/refresh')).toHaveLength(1)
    expect(fetchMock).toHaveBeenCalledTimes(4)
    expect(auth.$state).not.toHaveProperty('accessToken')
  })

  it('Fetch 재시도도 401이면 세션을 만료하고 세 번째 POST를 하지 않는다', async () => {
    await signIn()
    adapter.mockImplementation(async (config) => tokenResponse(config, 'rotated-token'))
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(null, { status: 401 }))
    expect((await auth.authenticatedFetch('/api/v1/messages', { method: 'POST' })).status).toBe(401)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(requestPaths().filter((url) => url === '/auth/refresh')).toHaveLength(1)
    expect(auth.isAuthenticated).toBe(false)
    expect(onExpired).toHaveBeenCalledOnce()
  })

  it('Fetch 초기 401 뒤 재발급 실패 시 POST를 재전송하지 않는다', async () => {
    await signIn()
    adapter.mockImplementation(async (config) => {
      throw unauthorized(config, 'INVALID_REFRESH_TOKEN')
    })
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(null, { status: 401 }))
    expect((await auth.authenticatedFetch('/api/v1/messages', { method: 'POST' })).status).toBe(401)
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(onExpired).toHaveBeenCalledOnce()
  })

  it('Fetch가 재발급 대기 중 중단되면 재발급 완료 후 POST를 다시 보내지 않는다', async () => {
    await signIn()
    const refresh = deferred()
    adapter.mockImplementation(async (config) => {
      await refresh.promise
      return tokenResponse(config, 'rotated-token')
    })
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(null, { status: 401 }))
    const controller = new AbortController()
    const request = expect(
      auth.authenticatedFetch('/api/v1/messages', { method: 'POST', signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' })
    await vi.waitFor(() => expect(requestPaths()).toContain('/auth/refresh'))
    controller.abort()
    refresh.resolve()
    await request
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('Fetch 200/500 및 네트워크 오류를 자동 재시도하지 않고 외부 주소에 인증을 보내지 않는다', async () => {
    await signIn()
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response('event: meta\n', { headers: { 'Content-Type': 'text/event-stream' } }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 500 }))
      .mockRejectedValueOnce(new TypeError('network'))
    await auth.authenticatedFetch('/api/v1/messages', { method: 'POST' })
    await auth.authenticatedFetch('/api/v1/messages', { method: 'POST' })
    await expect(auth.authenticatedFetch('/api/v1/messages', { method: 'POST' })).rejects.toThrow(
      'network',
    )
    await expect(
      auth.authenticatedFetch('https://external.example/api/v1/messages', { method: 'POST' }),
    ).rejects.toThrow('주소')
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(requestPaths()).not.toContain('/auth/refresh')
  })
})
