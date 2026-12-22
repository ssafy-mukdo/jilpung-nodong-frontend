import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'

const demoEmail = 'member@example.test'
const originalNickname = '하늘바람'
const demoPassword = 'Demo1234!'

function success<T>(data: T) {
  return { success: true, message: 'success', data }
}

async function mockSession(page: Page) {
  const unexpectedRequests: string[] = []

  await page.route('**/api/v1/**', async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const key = `${request.method()} ${path}`

    switch (key) {
      case 'POST /api/v1/auth/refresh':
        await route.fulfill({
          json: success({ accessToken: 'test-access', tokenType: 'Bearer', expiresIn: 1800 }),
        })
        break
      case 'GET /api/v1/members/me':
        expect(request.headers()['authorization']).toBe('Bearer test-access')
        await route.fulfill({
          json: success({
            memberId: 1,
            email: 'authenticated@example.test',
            nickname: '로그인 사용자',
            memberRole: 'USER',
          }),
        })
        break
      case 'GET /api/v1/chat-rooms':
        await route.fulfill({
          json: success({ content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 }),
        })
        break
      default:
        unexpectedRequests.push(key)
        await route.abort()
    }
  })

  return unexpectedRequests
}

test('비회원이 회원정보 관리 경로를 열면 로그인 화면으로 이동한다', async ({ page }) => {
  await page.goto('/member')
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByRole('heading', { name: '로그인', level: 1 })).toBeVisible()
})

test('개발 미리보기에서는 인증 API 없이 데모에 진입한다', async ({ page }) => {
  const requests: string[] = []
  await page.route('**/api/v1/**', async (route) => {
    requests.push(route.request().url())
    await route.abort()
  })
  await page.goto('/dev/member')
  await expect(page.getByLabel('닉네임', { exact: true })).toHaveValue(originalNickname)
  expect(requests).toEqual([])
})

test('채팅에서 회원정보를 열고 유효한 닉네임을 저장한다', async ({ page }, testInfo) => {
  const unexpectedRequests = await mockSession(page)
  await page.goto('/chat')
  await page.getByRole('link', { name: '회원정보 관리' }).click()
  await expect(page).toHaveURL(/\/member$/)
  await expect(page.getByRole('heading', { name: '회원정보 관리', level: 1 })).toBeVisible()
  const nickname = page.getByLabel('닉네임', { exact: true })
  const save = page.getByRole('button', { name: '닉네임 저장' })
  await expect(nickname).toHaveValue(originalNickname)
  const email = page.getByLabel('이메일', { exact: true })
  await expect(email).toHaveValue(demoEmail)
  await expect(email).not.toBeEditable()
  await page.screenshot({
    path: testInfo.outputPath('member-desktop.png'),
    animations: 'disabled',
  })

  await nickname.fill('가')
  await save.click()
  await expect(nickname).toHaveAttribute('aria-invalid', 'true')
  await expect(nickname).toBeFocused()

  await nickname.fill('  바다바람  ')
  await save.click()
  await expect(page.getByText(/닉네임을 변경했습니다/)).toBeVisible()
  await expect(nickname).toHaveValue('바다바람')

  await page.reload()
  await expect(nickname).toHaveValue(originalNickname)
  expect(unexpectedRequests).toEqual([])
})

test('비밀번호가 일치하지 않으면 오류를 표시하고 완료 후 입력을 지운다', async ({ page }) => {
  const unexpectedRequests = await mockSession(page)
  await page.goto('/member')

  const current = page.getByLabel('현재 비밀번호', { exact: true })
  const next = page.getByLabel('새 비밀번호', { exact: true })
  const confirmation = page.getByLabel('새 비밀번호 확인', { exact: true })
  const change = page.getByRole('button', { name: '비밀번호 변경', exact: true })

  await current.fill(demoPassword)
  await next.fill('Test1234!')
  await confirmation.fill('Next1234!')
  await change.click()
  await expect(confirmation).toHaveAttribute('aria-invalid', 'true')
  await expect(confirmation).toBeFocused()
  await expect(page.getByText(/비밀번호 변경을 완료했습니다/)).toHaveCount(0)

  await confirmation.fill('Test1234!')
  await change.click()
  await expect(page.getByText(/비밀번호 변경을 완료했습니다/)).toBeVisible()
  await expect(current).toBeEmpty()
  await expect(next).toBeEmpty()
  await expect(confirmation).toBeEmpty()
  expect(unexpectedRequests).toEqual([])
})

test('모의 조회 오류에서 다시 시도하면 회원정보를 열 수 있다', async ({ page }) => {
  const unexpectedRequests = await mockSession(page)
  await page.goto('/member?mockError=load')

  await expect(page.getByRole('alert')).toContainText('예시 회원정보를 불러오지 못했습니다')
  await page.getByRole('button', { name: '다시 시도', exact: true }).click()
  await expect(page).toHaveURL(/\/member\?mockError=load$/)
  await expect(page.getByLabel('닉네임', { exact: true })).toHaveValue(originalNickname)
  await expect(page.getByLabel('이메일', { exact: true })).toHaveValue(demoEmail)
  expect(unexpectedRequests).toEqual([])
})

test('모바일 탈퇴 모달의 키보드 닫기, 입력 오류 및 성공을 확인한다', async ({ page }, testInfo) => {
  const unexpectedRequests = await mockSession(page)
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
  await expect(dialog.locator(':focus')).toHaveCount(1)
  await page.screenshot({
    path: testInfo.outputPath('withdrawal-mobile.png'),
    animations: 'disabled',
  })
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(open).toBeFocused()

  await open.click()
  const password = dialog.getByLabel('데모 비밀번호', { exact: true })
  const confirm = dialog.getByRole('button', { name: '탈퇴 확인', exact: true })
  await password.fill('wrong-password')
  await confirm.click()
  await expect(password).toHaveAttribute('aria-invalid', 'true')
  await expect(password).toBeFocused()
  await expect(dialog).toBeVisible()

  await password.fill(demoPassword)
  await confirm.click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('heading', { name: '회원 탈퇴 체험 완료' })).toBeFocused()
  await expect(page).toHaveURL(/\/member$/)
  await page.getByRole('link', { name: '상담으로 돌아가기' }).click()
  await expect(page).toHaveURL(/\/chat$/)
  expect(unexpectedRequests).toEqual([])
})
