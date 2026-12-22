import type { Page, Route } from '@playwright/test'
import { expect, test } from './fixtures'

const email = 'authenticated@example.test'
const originalNickname = '로그인 사용자'
const password = 'password123'
const roomTitle = '근로계약 상담'

function success<T>(data: T) {
  return { success: true, message: 'success', data }
}

function failure(errorCode: string, message: string) {
  return { success: false, errorCode, message, errors: null }
}

async function mockSession(page: Page) {
  const unexpectedRequests: string[] = []
  const requests: string[] = []
  const state = {
    nickname: originalNickname,
    withdrawn: false,
    expired: false,
    memberId: 1,
    profileRequests: 0,
    failedProfileRequest: 0,
    heldRoomRequest: undefined as Route | undefined,
    holdRooms: false,
  }

  await page.route('**/api/v1/**', async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const key = `${request.method()} ${path}`
    requests.push(key)
    const profile = () => ({
      memberId: state.memberId,
      email,
      nickname: state.nickname,
      memberRole: 'USER',
    })

    switch (key) {
      case 'POST /api/v1/auth/refresh':
        if (state.withdrawn || state.expired) {
          await route.fulfill({
            status: 401,
            json: failure('INVALID_REFRESH_TOKEN', '유효하지 않은 토큰입니다'),
          })
          break
        }
        await route.fulfill({
          json: success({ accessToken: 'test-access', tokenType: 'Bearer', expiresIn: 1800 }),
        })
        break
      case 'POST /api/v1/auth/login':
        state.withdrawn = false
        state.expired = false
        state.memberId = 2
        await route.fulfill({
          json: success({ accessToken: 'test-access', tokenType: 'Bearer', expiresIn: 1800 }),
        })
        break
      case 'POST /api/v1/auth/logout':
        await route.fulfill({ status: 204 })
        break
      case 'GET /api/v1/members/me':
        expect(request.headers()['authorization']).toBe('Bearer test-access')
        state.profileRequests += 1
        if (state.profileRequests === state.failedProfileRequest) {
          await route.fulfill({
            status: 500,
            json: failure('INTERNAL_ERROR', '서버 오류가 발생했습니다'),
          })
          break
        }
        await route.fulfill({ json: success(profile()) })
        break
      case 'PATCH /api/v1/members/me':
        expect(request.headers()['authorization']).toBe('Bearer test-access')
        if (state.expired) {
          await route.fulfill({
            status: 401,
            json: failure('UNAUTHORIZED', '인증이 필요합니다'),
          })
          break
        }
        state.nickname = (request.postDataJSON() as { nickname: string }).nickname
        await route.fulfill({ json: success(profile()) })
        break
      case 'DELETE /api/v1/members/me':
        expect(request.headers()['authorization']).toBe('Bearer test-access')
        if ((request.postDataJSON() as { password: string }).password !== password) {
          await route.fulfill({
            status: 400,
            json: failure('PASSWORD_MISMATCH', '비밀번호가 일치하지 않습니다'),
          })
          break
        }
        state.withdrawn = true
        await route.fulfill({ status: 204 })
        break
      case 'GET /api/v1/chat-rooms':
        if (state.holdRooms) {
          state.heldRoomRequest = route
          break
        }
        await route.fulfill({
          json: success({
            content: [
              {
                roomId: 7,
                title: roomTitle,
                createdAt: '2026-03-01T00:00:00Z',
                updatedAt: '2026-03-01T00:00:00Z',
              },
            ],
            page: 0,
            size: 20,
            totalElements: 1,
            totalPages: 1,
          }),
        })
        break
      default:
        unexpectedRequests.push(key)
        await route.abort()
    }
  })

  return { state, requests, unexpectedRequests }
}

async function withdrawFromDialog(page: Page) {
  await page.getByRole('button', { name: '회원 탈퇴', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '회원 탈퇴 확인' })
  await dialog.getByLabel('비밀번호', { exact: true }).fill(password)
  await dialog.getByRole('button', { name: '탈퇴 확인', exact: true }).click()
  await expect(page).toHaveURL(/\/login$/)
}

// Every step after this uses in-app navigation: a reload would drop the in-memory drafts.
async function leaveDraftAndOpenMember(page: Page, draft: string) {
  await page.goto('/chat')
  await page.getByLabel('상담할 내용').fill(draft)
  await page.getByRole('link', { name: '회원정보 관리' }).click()
  await expect(page.getByLabel('닉네임', { exact: true })).toHaveValue(originalNickname)
}

async function signInAsNextMember(page: Page) {
  await page.getByLabel('이메일').fill('next@example.test')
  await page.getByLabel('비밀번호', { exact: true }).fill(password)
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page).toHaveURL(/\/chat$/)
}

test('비회원이 회원정보 관리 경로를 열면 로그인 화면으로 이동한다', async ({ page }) => {
  await page.goto('/member')
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByRole('heading', { name: '로그인', level: 1 })).toBeVisible()
})

test('회원정보를 조회해 표시하고 비밀번호 변경 섹션은 없다', async ({ page }, testInfo) => {
  const { unexpectedRequests } = await mockSession(page)
  await page.goto('/member')

  await expect(page.getByLabel('닉네임', { exact: true })).toHaveValue(originalNickname)
  const emailInput = page.getByLabel('이메일', { exact: true })
  await expect(emailInput).toHaveValue(email)
  await expect(emailInput).not.toBeEditable()
  await expect(page.getByRole('heading', { name: '비밀번호 변경' })).toHaveCount(0)
  await expect(page.getByLabel('현재 비밀번호')).toHaveCount(0)
  await expect(page.getByText(/모의 화면|데모|Demo1234/)).toHaveCount(0)
  await page.screenshot({
    path: testInfo.outputPath('member-desktop.png'),
    animations: 'disabled',
  })
  expect(unexpectedRequests).toEqual([])
})

test('저장한 닉네임은 상담 화면에 반영되고 불러온 방 목록을 초기화하지 않는다', async ({
  page,
}) => {
  const { state, requests, unexpectedRequests } = await mockSession(page)
  await page.goto('/chat')
  await expect(page.getByRole('link', { name: roomTitle })).toBeVisible()
  await page.getByRole('link', { name: '회원정보 관리' }).click()
  await expect(page).toHaveURL(/\/member$/)

  const nickname = page.getByLabel('닉네임', { exact: true })
  const save = page.getByRole('button', { name: '닉네임 저장' })
  await expect(nickname).toHaveValue(originalNickname)
  await nickname.fill('가')
  await save.click()
  await expect(nickname).toHaveAttribute('aria-invalid', 'true')
  await expect(nickname).toBeFocused()
  expect(requests).not.toContain('PATCH /api/v1/members/me')

  await nickname.fill('  바다바람  ')
  await save.click()
  await expect(page.getByText('닉네임을 변경했습니다.')).toBeVisible()
  await expect(nickname).toHaveValue('바다바람')

  // Holding the refetch shows whether the rooms loaded before the save are still there.
  state.holdRooms = true
  await page.getByRole('link', { name: '상담으로 돌아가기' }).click()
  await expect(page).toHaveURL(/\/chat$/)
  await expect.poll(() => Boolean(state.heldRoomRequest)).toBe(true)
  await expect(page.getByRole('link', { name: roomTitle })).toBeVisible()
  await expect(page.getByText('바다바람', { exact: true })).toBeVisible()
  expect(unexpectedRequests).toEqual([])
})

test('회원정보 조회에 실패하면 다시 시도할 수 있다', async ({ page }) => {
  const { state, unexpectedRequests } = await mockSession(page)
  // The first profile request restores the session; the second one belongs to the page.
  state.failedProfileRequest = 2
  await page.goto('/member')

  await expect(page.getByRole('alert')).toContainText('회원정보를 불러오지 못했습니다')
  await page.getByRole('button', { name: '다시 시도', exact: true }).click()
  await expect(page.getByLabel('닉네임', { exact: true })).toHaveValue(originalNickname)
  await expect(page.getByLabel('이메일', { exact: true })).toHaveValue(email)
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(unexpectedRequests).toEqual([])
})

test('모바일 탈퇴 모달에서 비밀번호 불일치를 안내하고 탈퇴하면 로그아웃 상태가 된다', async ({
  page,
}, testInfo) => {
  const { requests, unexpectedRequests } = await mockSession(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/chat')
  await page.getByRole('button', { name: '상담 목록', exact: true }).click()
  await page.getByRole('link', { name: '회원정보 관리' }).click()
  await expect(page.getByRole('heading', { name: '회원정보 관리', level: 1 })).toBeFocused()
  await expect(page.getByLabel('닉네임', { exact: true })).toHaveValue(originalNickname)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  )
  await page.screenshot({
    path: testInfo.outputPath('member-mobile.png'),
    fullPage: true,
    animations: 'disabled',
  })

  const open = page.getByRole('button', { name: '회원 탈퇴', exact: true })
  const dialog = page.getByRole('dialog', { name: '회원 탈퇴 확인' })
  await open.focus()
  await page.keyboard.press('Enter')
  await expect(dialog).toBeVisible()
  await expect(dialog).toHaveAccessibleDescription(/되돌릴 수 없습니다/)
  await expect(dialog.locator(':focus')).toHaveCount(1)
  await page.screenshot({
    path: testInfo.outputPath('withdrawal-mobile.png'),
    animations: 'disabled',
  })
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(open).toBeFocused()

  await open.click()
  const passwordInput = dialog.getByLabel('비밀번호', { exact: true })
  const confirm = dialog.getByRole('button', { name: '탈퇴 확인', exact: true })
  let release = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/v1/members/me', async (route) => {
    if (route.request().method() === 'DELETE') await gate
    await route.fallback()
  })
  await passwordInput.fill('wrong-password')
  await confirm.click()
  await expect(dialog.getByRole('button', { name: '취소', exact: true })).toBeDisabled()
  await expect(passwordInput).not.toBeEditable()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveAttribute('open', '')
  await dialog.getByRole('button', { name: '닫기', exact: true }).click()
  await expect(dialog).toHaveAttribute('open', '')
  release()
  await expect(dialog.getByRole('alert')).toHaveText('비밀번호가 일치하지 않습니다')
  await expect(passwordInput).toHaveAttribute('aria-invalid', 'true')
  await expect(passwordInput).toHaveAttribute('aria-describedby', /-error/)
  await expect(passwordInput).toBeFocused()
  await expect(dialog).toBeVisible()

  await passwordInput.fill(password)
  await confirm.click()
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByRole('heading', { name: '로그인', level: 1 })).toBeVisible()
  await page.goto('/member')
  await expect(page).toHaveURL(/\/login$/)
  expect(requests).not.toContain('POST /api/v1/auth/logout')
  expect(unexpectedRequests).toEqual([])
})

test('탈퇴한 회원이 쓰던 상담 초안은 다음 계정의 입력창에 남지 않는다', async ({ page }) => {
  const { unexpectedRequests } = await mockSession(page)
  await leaveDraftAndOpenMember(page, '탈퇴 전에 쓰던 글')
  await withdrawFromDialog(page)

  await signInAsNextMember(page)
  await expect(page.getByLabel('상담할 내용')).toHaveValue('')
  expect(unexpectedRequests).toEqual([])
})

test('회원정보 화면에서 세션이 만료되면 상담 초안은 다음 계정에 남지 않는다', async ({ page }) => {
  const { state, unexpectedRequests } = await mockSession(page)
  await leaveDraftAndOpenMember(page, '만료 전에 쓰던 글')
  state.expired = true
  await page.getByRole('button', { name: '닉네임 저장' }).click()
  await expect(page.getByText('세션이 만료되었습니다. 다시 로그인해 주세요.')).toBeVisible()

  await signInAsNextMember(page)
  await expect(page.getByLabel('상담할 내용')).toHaveValue('')
  expect(unexpectedRequests).toEqual([])
})

test('탈퇴 완료 안내는 로그인 화면에만 표시하고 다시 로그인하면 남기지 않는다', async ({
  page,
}) => {
  const { unexpectedRequests } = await mockSession(page)
  await page.goto('/member')
  await withdrawFromDialog(page)
  const notice = page.getByRole('status').filter({ hasText: '회원 탈퇴가 완료되었습니다.' })
  await expect(notice).toBeVisible()

  await signInAsNextMember(page)
  await page.getByRole('button', { name: '로그아웃', exact: true }).click()
  await expect(page).toHaveURL(/\/login$/)
  await expect(notice).toHaveCount(0)
  expect(unexpectedRequests).toEqual([])
})

test('탈퇴 요청 중에 창이 브라우저에서 닫혀도 다시 열려 결과를 안내한다', async ({ page }) => {
  await mockSession(page)
  let release = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/v1/members/me', async (route) => {
    if (route.request().method() === 'DELETE') await gate
    await route.fallback()
  })
  await page.goto('/member')
  await page.getByRole('button', { name: '회원 탈퇴', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '회원 탈퇴 확인' })
  await dialog.getByLabel('비밀번호', { exact: true }).fill('wrong-password')
  await dialog.getByRole('button', { name: '탈퇴 확인', exact: true }).click()

  // With focus outside the dialog the page's Escape guard is skipped, and Chrome stops
  // letting the page cancel repeated close requests.
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  for (let press = 0; press < 3; press += 1) await page.keyboard.press('Escape')
  await expect(dialog).toHaveAttribute('open', '')
  release()
  await expect(dialog.getByRole('alert')).toHaveText('비밀번호가 일치하지 않습니다')
})
