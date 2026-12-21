import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'

async function fillSignup(page: Page) {
  await page.getByLabel('이메일').fill('sample@example.com')
  await page.getByLabel('닉네임').fill('  민서  ')
  await page.getByLabel('비밀번호', { exact: true }).fill('sample password ')
  await page.getByLabel('비밀번호 확인').fill('sample password ')
}

test('홈에서 가입하고 확인용 비밀번호를 제외한 요청 한 건만 전송한다', async ({ page }) => {
  let requests = 0
  let respond!: () => void
  const waitForServer = new Promise<void>((resolve) => {
    respond = resolve
  })
  await page.route('**/api/v1/members', async (route) => {
    requests++
    const req = route.request()
    expect(req.method()).toBe('POST')
    expect(req.postDataJSON()).toEqual({
      email: 'sample@example.com',
      nickname: '민서',
      password: 'sample password ',
    })
    await waitForServer
    await route.fulfill({
      status: 201,
      json: {
        success: true,
        message: 'success',
        data: { memberId: 1, email: 'sample@example.com', nickname: '민서', memberRole: 'USER' },
      },
    })
  })
  await page.goto('/')
  await page.getByRole('link', { name: '회원가입' }).click()
  await fillSignup(page)
  const submit = page.getByRole('button', { name: '가입하기' })
  await submit.click()
  await expect(submit).toHaveAttribute('aria-busy', 'true')
  await expect(page.getByLabel('이메일')).not.toBeEditable()
  await page.locator('form').evaluate((form) => (form as HTMLFormElement).requestSubmit())
  respond()
  await expect(page).toHaveURL(/\/login$/)
  await expect(page.getByRole('status').filter({ hasText: /회원가입.*완료/ })).toBeVisible()
  expect(requests).toBe(1)
})

test('모바일에서 입력 오류와 이메일 중복을 표시하고 입력을 보존한다', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  let requests = 0
  await page.route('**/api/v1/members', async (route) => {
    requests++
    await route.fulfill({
      status: 409,
      json: {
        success: false,
        errorCode: 'EMAIL_DUPLICATED',
        message: '이미 가입된 이메일입니다',
        errors: null,
      },
    })
  })
  await page.goto('/signup')
  const email = page.getByLabel('이메일')
  const submit = page.getByRole('button', { name: '가입하기' })
  await submit.click()
  await expect(email).toBeFocused()
  await expect(email).toHaveAttribute('aria-invalid', 'true')
  expect(requests).toBe(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  await fillSignup(page)
  await submit.click()
  await expect(page.getByRole('alert')).toContainText('이미 가입')
  await expect(email).toBeFocused()
  await expect(page.getByLabel('비밀번호 확인')).toHaveValue('sample password ')
  await email.fill('other@example.com')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.getByRole('link', { name: '로그인' }).click()
  await expect(page.getByRole('heading', { name: '로그인' })).toBeVisible()
})
