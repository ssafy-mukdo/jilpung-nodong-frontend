import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'

const email = 'sample@example.com'
const password = 'sample password '
const nickname = '민서'
const refreshCookie = 'Path=/api/v1/auth; HttpOnly; SameSite=Lax'

function tokenResponse(accessToken: string, refreshToken: string) {
  return {
    headers: { 'set-cookie': `refresh_token=${refreshToken}; ${refreshCookie}` },
    json: {
      success: true,
      message: 'success',
      data: { accessToken, tokenType: 'Bearer', expiresIn: 1800 },
    },
  }
}

async function fillLogin(page: Page) {
  await page.getByLabel('이메일').fill(email)
  await page.getByLabel('비밀번호', { exact: true }).fill(password)
}

test('비회원이 홈에서 로그인 화면으로 이동하고 보호 경로에서는 로그인으로 돌아온다', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '질풍노동' })).toBeVisible()
  await page.getByRole('link', { name: '로그인', exact: true }).click()
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByRole('heading', { name: '로그인', level: 1 })).toBeVisible()
  await expect(page.getByLabel('이메일')).toBeVisible()
  await expect(page.getByLabel('비밀번호', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '로그인', exact: true })).toBeVisible()
  await page.getByRole('link', { name: '회원가입' }).click()
  await expect(page).toHaveURL(/\/signup$/)

  await page.goto('/chat')
  await expect(page).toHaveURL(/\/login$/)
})

test('실패한 로그인을 알리고 응답 대기 중 중복 제출을 막는다', async ({ page }) => {
  let requests = 0
  let respond!: () => void
  const waitForServer = new Promise<void>((resolve) => {
    respond = resolve
  })
  await page.route('**/api/v1/auth/login', async (route) => {
    requests++
    expect(route.request().method()).toBe('POST')
    expect(route.request().postDataJSON()).toEqual({ email, password })
    await waitForServer
    await route.fulfill({
      status: 401,
      json: {
        success: false,
        errorCode: 'INVALID_CREDENTIALS',
        message: '이메일 또는 비밀번호가 올바르지 않습니다.',
        errors: null,
      },
    })
  })

  await page.goto('/login')
  await fillLogin(page)
  const submit = page.getByRole('button', { name: '로그인', exact: true })
  await submit.click()
  try {
    await expect(submit).toBeDisabled()
    await page.locator('form').evaluate((form) => (form as HTMLFormElement).requestSubmit())
  } finally {
    respond()
  }
  await expect(page.getByRole('alert')).toContainText(/이메일|비밀번호/)
  await expect(page).toHaveURL(/\/login$/)
  await expect(submit).toBeEnabled()
  expect(requests).toBe(1)
})

test('API 401 뒤 재발급이 500이면 로그인 화면으로 보내지 않고 다시 시도할 수 있다', async ({
  page,
}) => {
  let refreshes = 0
  await page.route('**/api/v1/auth/refresh', async (route) => {
    refreshes++
    if (refreshes === 2) {
      await route.fulfill({
        status: 500,
        json: { success: false, errorCode: 'INTERNAL_SERVER_ERROR' },
      })
      return
    }
    await route.fulfill(tokenResponse(`access-${refreshes}`, 'refresh'))
  })
  await page.route('**/api/v1/members/me', (route) =>
    route.fulfill({
      json: {
        success: true,
        message: 'success',
        data: { memberId: 1, email, nickname, memberRole: 'USER' },
      },
    }),
  )
  await page.route('**/api/v1/chat-rooms?*', async (route) => {
    // The first access token is treated as expired.
    if ((await route.request().headerValue('authorization')) === 'Bearer access-1') {
      await route.fulfill({ status: 401, json: { success: false, errorCode: 'UNAUTHORIZED' } })
      return
    }
    const room = {
      roomId: 1,
      title: '퇴직금 지급 문의',
      createdAt: '2026-12-20T04:00:00Z',
      updatedAt: '2026-12-20T04:00:00Z',
    }
    await route.fulfill({
      json: {
        success: true,
        message: 'success',
        data: { content: [room], page: 0, size: 20, totalElements: 1, totalPages: 1 },
      },
    })
  })

  await page.goto('/chat')
  await expect(
    page.getByRole('alert').filter({ hasText: '채팅방 목록을 불러오지 못했습니다' }),
  ).toBeVisible()
  expect(refreshes).toBe(2)
  await expect(page).toHaveURL(/\/chat$/)
  await expect(page.getByText(nickname)).toBeVisible()

  await page.getByRole('button', { name: '다시 시도' }).click()
  await expect(page.getByRole('link', { name: '퇴직금 지급 문의' })).toBeVisible()
  expect(refreshes).toBe(3)
  await expect(page).toHaveURL(/\/chat$/)
})

test('로그인 세션을 복원하고 로그아웃 이후에는 보호 경로를 차단한다', async ({ page }) => {
  await page.route('**/api/v1/chat-rooms?*', (route) =>
    route.fulfill({
      json: {
        success: true,
        message: 'success',
        data: { content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 },
      },
    }),
  )
  let refreshes = 0
  let logoutRequests = 0
  const memberTokens: (string | null)[] = []

  await page.route('**/api/v1/auth/login', async (route) => {
    expect(route.request().method()).toBe('POST')
    expect(route.request().postDataJSON()).toEqual({ email, password })
    await route.fulfill(tokenResponse('login-access', 'login-refresh'))
  })
  await page.route('**/api/v1/auth/refresh', async (route) => {
    expect(route.request().method()).toBe('POST')
    const cookie = await route.request().headerValue('cookie')
    if (!cookie?.includes('refresh_token=')) {
      await route.fulfill({
        status: 401,
        json: { success: false, errorCode: 'INVALID_REFRESH_TOKEN' },
      })
      return
    }
    refreshes++
    await route.fulfill(tokenResponse('renewed-access', 'renewed-refresh'))
  })
  await page.route('**/api/v1/members/me', async (route) => {
    expect(route.request().method()).toBe('GET')
    memberTokens.push(await route.request().headerValue('authorization'))
    await route.fulfill({
      json: {
        success: true,
        message: 'success',
        data: { memberId: 1, email, nickname, memberRole: 'USER' },
      },
    })
  })
  await page.route('**/api/v1/auth/logout', async (route) => {
    expect(route.request().method()).toBe('POST')
    expect(await route.request().headerValue('cookie')).toContain('refresh_token=')
    logoutRequests++
    await route.fulfill({
      status: 204,
      headers: { 'set-cookie': `refresh_token=; Max-Age=0; ${refreshCookie}` },
    })
  })

  await page.goto('/login')
  await fillLogin(page)
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page).toHaveURL(/\/chat$/)
  await expect(page.getByText(nickname)).toBeVisible()
  expect(memberTokens).toEqual(['Bearer login-access'])

  await page.reload()
  await expect(page).toHaveURL(/\/chat$/)
  await expect(page.getByText(nickname)).toBeVisible()
  expect(refreshes).toBe(1)
  expect(memberTokens).toEqual(['Bearer login-access', 'Bearer renewed-access'])

  for (const path of ['/login', '/signup', '/']) {
    await page.goto(path)
    await expect(page).toHaveURL(/\/chat$/)
    await expect(page.getByText(nickname)).toBeVisible()
  }

  await page.getByRole('button', { name: '로그아웃' }).click()
  await expect(page).toHaveURL(/\/login$/)
  expect(logoutRequests).toBe(1)
  await page.goto('/chat')
  await expect(page).toHaveURL(/\/login$/)
})
