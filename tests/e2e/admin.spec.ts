import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-21T03:00:00Z'))
})

async function mockSession(page: Page, role: 'ADMIN' | 'USER' = 'ADMIN') {
  const unexpectedRequests: string[] = []
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const key = `${request.method()} ${path}`
    const success = (data: unknown) => ({ success: true, message: 'success', data })
    if (key === 'POST /api/v1/auth/refresh') {
      await route.fulfill({
        json: success({ accessToken: 'admin-test-access', tokenType: 'Bearer', expiresIn: 1800 }),
      })
    } else if (key === 'GET /api/v1/members/me') {
      expect(request.headers()['authorization']).toBe('Bearer admin-test-access')
      await route.fulfill({
        json: success({
          memberId: 1,
          email: 'admin@example.test',
          nickname: '운영 관리자',
          memberRole: role,
        }),
      })
    } else if (key === 'GET /api/v1/chat-rooms') {
      await route.fulfill({
        json: success({ content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 }),
      })
    } else {
      unexpectedRequests.push(key)
      await route.abort()
    }
  })
  return unexpectedRequests
}

const details = (page: Page) => page.getByRole('button', { name: /^요청 .+ 상세 보기$/ })

async function expectNoOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
}

test('관리자 미리보기는 인증과 지표 API 없이 표시된다', async ({ page }) => {
  const requests: string[] = []
  await page.route('**/api/v1/**', async (route) => {
    requests.push(route.request().url())
    await route.abort()
  })
  await page.goto('/dev/admin')
  await expect(page.getByRole('heading', { name: '관리자 통계', exact: true })).toBeVisible()
  await expect(details(page)).toHaveCount(20)
  expect(requests).toEqual([])
})

test('비회원은 로그인으로 이동하고 일반 회원은 메뉴가 숨겨지고 직접 접근 시 403을 본다', async ({
  page,
}) => {
  await page.goto('/admin')
  await expect(page).toHaveURL(/\/login$/)
  const requests = await mockSession(page, 'USER')
  await page.goto('/chat')
  await expect(page.getByRole('link', { name: '관리자 통계' })).toHaveCount(0)
  await page.goto('/admin')
  await expect(page).toHaveURL(/\/403$/)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/권한|접근/)
  expect(requests).toEqual([])
})

test('관리자가 메뉴로 진입하고 요청 상세를 키보드로 펼친다', async ({ page }, testInfo) => {
  const requests = await mockSession(page)
  await page.goto('/chat')
  await page.getByRole('link', { name: '관리자 통계' }).click()
  await expect(page).toHaveURL(/\/admin$/)
  await expect(details(page)).toHaveCount(20)
  const first = details(page).first()
  await first.focus()
  await page.keyboard.press('Enter')
  await expect(first).toHaveAttribute('aria-expanded', 'true')
  await expectNoOverflow(page)
  await page.evaluate(() => scrollTo(0, 0))
  await page.screenshot({
    path: testInfo.outputPath('admin-desktop.png'),
    fullPage: true,
    animations: 'disabled',
  })
  await page.keyboard.press('Enter')
  await expect(first).toHaveAttribute('aria-expanded', 'false')
  expect(requests).toEqual([])
})

test('더보기 뒤 상태와 응답 유형을 바꾸면 목록과 커서를 초기화한다', async ({ page }) => {
  const requests = await mockSession(page)
  await page.goto('/admin')
  await expect(details(page)).toHaveCount(20)
  const summary = page.getByRole('region', { name: '기간 요약', exact: true })
  const summaryText = await summary.innerText()
  const firstLabel = await details(page).first().getAttribute('aria-label')
  await page.getByRole('button', { name: '더 보기', exact: true }).click()
  await expect(details(page)).toHaveCount(40)
  await page.getByRole('combobox', { name: '상태', exact: true }).selectOption('SUCCESS')
  await expect(details(page)).toHaveCount(20)
  await page.getByRole('button', { name: '더 보기', exact: true }).click()
  await expect.poll(() => details(page).count()).toBeGreaterThan(20)
  await page.getByRole('combobox', { name: '응답 유형', exact: true }).selectOption('FAQ')
  await expect.poll(() => details(page).count()).toBeGreaterThan(0)
  await expect.poll(() => details(page).count()).toBeLessThan(20)
  await expect(summary).toHaveText(summaryText, { useInnerText: true })
  await expect(
    page
      .getByRole('table')
      .getByRole('row')
      .filter({ has: details(page) })
      .first(),
  ).toContainText(/성공[\s\S]*FAQ/)
  await expect(page.getByRole('button', { name: '더 보기', exact: true })).toHaveCount(0)
  await page.getByRole('combobox', { name: '상태', exact: true }).selectOption('')
  await page.getByRole('combobox', { name: '응답 유형', exact: true }).selectOption('')
  await expect(details(page)).toHaveCount(20)
  await expect(details(page).first()).toHaveAttribute('aria-label', firstLabel!)
  expect(requests).toEqual([])
})

test('기간 오류를 표시하고 기간 변경 후 목록을 처음부터 조회한다', async ({ page }) => {
  const requests = await mockSession(page)
  await page.goto('/admin')
  await expect(details(page)).toHaveCount(20)
  const from = page.getByLabel('시작일', { exact: true })
  const to = page.getByLabel('종료일', { exact: true })
  const original = await from.inputValue()
  await page.getByRole('button', { name: '더 보기', exact: true }).click()
  await expect(details(page)).toHaveCount(40)
  await from.fill('2099-01-01')
  await expect(page.getByText(/시작일은 종료일보다 늦을 수 없습니다/)).toBeVisible()
  await expect(details(page)).toHaveCount(0)
  await from.fill(original)
  await expect(details(page)).toHaveCount(20)
  const today = await to.inputValue()
  await from.fill(today)
  await expect.poll(() => details(page).count()).toBeGreaterThan(0)
  await expect.poll(() => details(page).count()).toBeLessThan(20)
  expect(requests).toEqual([])
})

test('요약과 목록 오류를 재시도해 복구한다', async ({ page }) => {
  await page.goto('/dev/admin?scenario=error')
  await expect(page.getByRole('alert').filter({ hasText: '요약 지표' })).toBeVisible()
  await expect(page.getByRole('alert').filter({ hasText: '요청 목록' })).toBeVisible()
  await page
    .getByRole('button', { name: /다시 시도/ })
    .first()
    .click()
  await expect(details(page)).toHaveCount(20)
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('빈 기간과 미측정 값은 NaN이나 임의의 0 없이 표시한다', async ({ page }) => {
  await page.goto('/dev/admin?scenario=empty')
  await expect(page.getByText(/요청.*없|없.*요청/).first()).toBeVisible()
  await expect(details(page)).toHaveCount(0)
  await expect(page.getByText('산출 불가', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '더 보기', exact: true })).toHaveCount(0)
  await expect(page.locator('main')).not.toContainText(/NaN|Infinity/)
  await page.goto('/dev/admin?scenario=null')
  await expect(details(page)).toHaveCount(20)
  await details(page).first().click()
  await expect(page.getByText('미측정', { exact: true }).first()).toBeVisible()
  await expect(page.locator('main')).not.toContainText(/NaN|Infinity/)
})

test('모바일에서 메뉴로 진입하고 상세와 필터를 가로 넘침 없이 사용한다', async ({
  page,
}, testInfo) => {
  const requests = await mockSession(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/chat')
  await page.getByRole('button', { name: '상담 목록', exact: true }).click()
  await page.getByRole('link', { name: '관리자 통계' }).click()
  await expect(details(page)).toHaveCount(20)
  await details(page).first().click()
  await expect(details(page).first()).toHaveAttribute('aria-expanded', 'true')
  await page.evaluate(() => scrollTo(0, 0))
  await page.screenshot({
    path: testInfo.outputPath('admin-mobile.png'),
    fullPage: true,
    animations: 'disabled',
  })
  await expectNoOverflow(page)
  await page.setViewportSize({ width: 360, height: 800 })
  await page.getByRole('combobox', { name: '상태', exact: true }).selectOption('FAILED')
  await expect.poll(() => details(page).count()).toBeGreaterThan(0)
  await expect.poll(() => details(page).count()).toBeLessThan(20)
  await expectNoOverflow(page)
  expect(requests).toEqual([])
})

test('로딩 상태를 알리고 완료 후 요청을 표시한다', async ({ page }) => {
  await page.goto('/dev/admin?scenario=loading')
  const summary = page.getByRole('region', { name: '기간 요약', exact: true })
  await expect(summary).toHaveAttribute('aria-busy', 'true')
  await expect(page.getByText('요약을 불러오는 중입니다.', { exact: true })).toHaveCount(1)
  await expect(summary).toHaveAttribute('aria-busy', 'false')
  await expect(details(page)).toHaveCount(20)
})
