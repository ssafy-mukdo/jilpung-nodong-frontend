import type { Page } from '@playwright/test'
import {
  emptySummary,
  errorResponses,
  faqRow,
  llmRow,
  llmRowCursor,
  requestsPage,
  runningRow,
  summary,
} from './adminMetricsFixtures'
import { expect, test } from './fixtures'

const now = new Date('2026-12-21T03:00:00Z')
const success = (data: unknown) => ({ success: true, message: 'success', data })

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(now)
})

async function mockSession(page: Page, role: 'ADMIN' | 'USER' = 'ADMIN') {
  const unexpectedRequests: string[] = []
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const query = Object.fromEntries(url.searchParams)
    const key = `${request.method()} ${url.pathname}`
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
    } else if (role === 'ADMIN' && key === 'GET /api/v1/admin/metrics/summary') {
      expect(request.headers()['authorization']).toBe('Bearer admin-test-access')
      await route.fulfill({ json: success(summary) })
    } else if (
      role === 'ADMIN' &&
      key === 'GET /api/v1/admin/metrics/requests' &&
      requestsPage(query)
    ) {
      expect(request.headers()['authorization']).toBe('Bearer admin-test-access')
      await route.fulfill({ json: success(requestsPage(query)) })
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
  await expect(page.getByText('모의 데이터', { exact: true })).toBeVisible()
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
  await expect(details(page)).toHaveCount(3)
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
  await expect(details(page)).toHaveCount(3)
  const summary = page.getByRole('region', { name: '기간 요약', exact: true })
  const summaryText = await summary.innerText()
  const firstLabel = await details(page).first().getAttribute('aria-label')
  await page.getByRole('button', { name: '더 보기', exact: true }).click()
  await expect(details(page)).toHaveCount(5)
  await page.getByRole('combobox', { name: '상태', exact: true }).selectOption('SUCCESS')
  await expect(details(page)).toHaveCount(2)
  await page.getByRole('button', { name: '더 보기', exact: true }).click()
  await expect(details(page)).toHaveCount(3)
  await page.getByRole('combobox', { name: '응답 유형', exact: true }).selectOption('FAQ')
  await expect(details(page)).toHaveCount(1)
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
  await expect(details(page)).toHaveCount(3)
  await expect(details(page).first()).toHaveAttribute('aria-label', firstLabel!)
  expect(requests).toEqual([])
})

test('기간 오류를 표시하고 기간 변경 후 목록을 처음부터 조회한다', async ({ page }) => {
  const requests = await mockSession(page)
  await page.goto('/admin')
  await expect(details(page)).toHaveCount(3)
  const from = page.getByLabel('시작일', { exact: true })
  const to = page.getByLabel('종료일', { exact: true })
  const original = await from.inputValue()
  await page.getByRole('button', { name: '더 보기', exact: true }).click()
  await expect(details(page)).toHaveCount(5)
  await from.fill('2099-01-01')
  await expect(page.getByText(/시작일은 종료일보다 늦을 수 없습니다/)).toBeVisible()
  await expect(details(page)).toHaveCount(0)
  await from.fill(original)
  await expect(details(page)).toHaveCount(3)
  const today = await to.inputValue()
  await from.fill(today)
  await expect(details(page)).toHaveCount(1)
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

test('빈 기간과 값이 없는 지표는 NaN이나 임의의 0 없이 표시한다', async ({ page }) => {
  await page.goto('/dev/admin?scenario=empty')
  await expect(page.getByText(/요청.*없|없.*요청/).first()).toBeVisible()
  await expect(details(page)).toHaveCount(0)
  await expect(page.getByText('산출 불가', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '더 보기', exact: true })).toHaveCount(0)
  await expect(page.locator('main')).not.toContainText(/NaN|Infinity/)
  await page.goto('/dev/admin?scenario=null')
  await expect(details(page)).toHaveCount(20)
  await details(page).first().click()
  await expect(page.getByText('N/A', { exact: true }).first()).toBeVisible()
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
  await expect(details(page)).toHaveCount(3)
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
  await expect(details(page)).toHaveCount(1)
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

const onePage = { content: [llmRow], hasNext: false, nextCursor: null }

type MetricsKind = 'summary' | 'requests'
type MetricsReply = { data: unknown } | { status: number } | 'network'

const measured = (kind: MetricsKind): MetricsReply => ({
  data: kind === 'summary' ? summary : onePage,
})

// mockSession 뒤에 등록해 지표 응답을 바꾸고, 받은 요청 주소를 순서대로 남긴다.
async function mockMetrics(
  page: Page,
  reply: (kind: MetricsKind, url: URL, count: number) => MetricsReply = measured,
) {
  const urls: Record<MetricsKind, URL[]> = { summary: [], requests: [] }
  await page.route('**/api/v1/admin/metrics/**', async (route) => {
    const url = new URL(route.request().url())
    const kind: MetricsKind = url.pathname.endsWith('/summary') ? 'summary' : 'requests'
    urls[kind].push(url)
    const result = reply(kind, url, urls[kind].length)
    if (result === 'network') await route.abort('failed')
    else if ('status' in result)
      await route.fulfill({ status: result.status, json: errorResponses[result.status] })
    else await route.fulfill({ json: success(result.data) })
  })
  return urls
}

const field = (page: Page, list: string, term: RegExp) =>
  page
    .locator(`${list} > div`)
    .filter({ has: page.locator('dt', { hasText: term }) })
    .locator('dd')

test('관리자 경로는 시나리오 쿼리를 무시하고 실제 API 응답을 표시한다', async ({ page }) => {
  await mockSession(page)
  const urls = await mockMetrics(page)
  await page.goto('/admin?scenario=error&mockError=empty')
  await expect(details(page)).toHaveCount(1)
  await expect(field(page, '.admin-counts', /^총 요청$/)).toHaveText('3건')
  await expect(field(page, '.admin-usage', /^입력 토큰$/)).toHaveText('1,234')
  await expect(field(page, '.admin-usage', /평균 응답 지연/)).toHaveText('1,500 ms')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByText('모의 데이터')).toHaveCount(0)
  expect(urls.summary).toHaveLength(1)
  expect(urls.requests).toHaveLength(1)
})

test('값이 없는 지표는 N/A로, 0은 0으로 표시한다', async ({ page }) => {
  await mockSession(page)
  await mockMetrics(page, (kind) => ({
    data:
      kind === 'summary'
        ? {
            ...summary,
            llmCallCount: 0,
            inputTokens: null,
            outputTokens: null,
            embeddingTokens: 0,
            averageLatencyMs: null,
          }
        : { ...onePage, content: [runningRow] },
  }))
  await page.goto('/admin')
  await expect(field(page, '.admin-usage', /^LLM 호출$/)).toHaveText('0')
  await expect(field(page, '.admin-usage', /^입력 토큰$/)).toHaveText('N/A')
  await expect(field(page, '.admin-usage', /^출력 토큰$/)).toHaveText('N/A')
  await expect(field(page, '.admin-usage', /^임베딩 토큰$/)).toHaveText('0')
  await expect(field(page, '.admin-usage', /평균 응답 지연/)).toHaveText('N/A')
  const cells = page.locator('.admin-table tbody tr').first().getByRole('cell')
  await expect(cells.nth(1)).toHaveText('N/A')
  await expect(cells.nth(2)).toHaveText('N/A')
  await details(page).first().click()
  for (const term of [
    /^FAQ 유사도$/,
    /^JEV 판정$/,
    /^입력 토큰$/,
    /^출력 토큰$/,
    /^오류 코드$/,
    /^모델별/,
  ])
    await expect(field(page, '.admin-detail', term)).toHaveText('N/A')
  await expect(field(page, '.admin-detail', /^LLM 호출$/)).toHaveText('0')
  await expect(page.locator('main')).not.toContainText(/미측정|NaN|Infinity/)
})

test('모델별 사용량은 값이 null이면 N/A, 호출이 없으면 호출 없음으로 표시한다', async ({
  page,
}) => {
  await mockSession(page)
  await page.goto('/admin')
  const modelUsage = async ({ requestId }: { requestId: string }) => {
    await page.getByRole('button', { name: `요청 ${requestId} 상세 보기` }).click()
    return field(page, `#request-${requestId} .admin-detail`, /^모델별/)
  }
  await expect(await modelUsage(llmRow)).toContainText(/gpt-4\.1-mini\s*입력 480/)
  await expect(await modelUsage(faqRow)).toHaveText('호출 없음')
  await expect(await modelUsage(runningRow)).toHaveText('N/A')
  await expect(page.getByText('N/A는 수집되지 않았거나 해당 없는 값입니다.')).toBeVisible()
})

test('요약 API가 403이면 권한 없음 화면으로 이동한다', async ({ page }) => {
  await mockSession(page)
  await mockMetrics(page, (kind) => (kind === 'summary' ? { status: 403 } : measured(kind)))
  await page.goto('/admin')
  await expect(page).toHaveURL(/\/403$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('접근 권한이 없습니다')
})

test('요청이 없는 기간은 빈 목록을 안내한다', async ({ page }) => {
  await mockSession(page)
  await mockMetrics(page, (kind) => ({
    data: kind === 'summary' ? emptySummary : { content: [], hasNext: false, nextCursor: null },
  }))
  await page.goto('/admin')
  await expect(page.getByRole('heading', { name: '해당하는 요청이 없습니다' })).toBeVisible()
  await expect(details(page)).toHaveCount(0)
  await expect(page.getByText('산출 불가', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '더 보기', exact: true })).toHaveCount(0)
})

test('요약 500과 목록 400 뒤에 다시 시도하면 복구한다', async ({ page }) => {
  await mockSession(page)
  const urls = await mockMetrics(page, (kind, _url, count) =>
    count === 1 ? { status: kind === 'summary' ? 500 : 400 } : measured(kind),
  )
  await page.goto('/admin')
  await expect(page.getByRole('alert').filter({ hasText: '요약 지표' })).toBeVisible()
  await expect(page.getByRole('alert').filter({ hasText: '요청 목록' })).toBeVisible()
  await page.getByRole('button', { name: '요약 다시 시도', exact: true }).click()
  await expect(details(page)).toHaveCount(1)
  await expect(field(page, '.admin-counts', /^총 요청$/)).toHaveText('3건')
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(urls.summary).toHaveLength(2)
  expect(urls.requests).toHaveLength(2)
})

test('더 보기는 nextCursor를 그대로 보내고 네트워크 실패 뒤 같은 커서로 다시 시도한다', async ({
  page,
}) => {
  const cursor = llmRowCursor
  await mockSession(page)
  const urls = await mockMetrics(page, (kind, url, count) => {
    if (kind === 'summary') return measured(kind)
    if (!url.searchParams.has('cursor'))
      return { data: { content: [llmRow], hasNext: true, nextCursor: cursor } }
    if (count === 2) return 'network'
    const next = { ...llmRow, requestId: '7d1f0000-0000-4000-8000-000000000002' }
    return { data: { content: [next], hasNext: false, nextCursor: null } }
  })
  await page.goto('/admin')
  await expect(details(page)).toHaveCount(1)
  await page.getByRole('button', { name: '더 보기', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: '추가 요청' })).toBeVisible()
  await expect(details(page)).toHaveCount(1)
  await page.getByRole('button', { name: '목록 다시 시도', exact: true }).click()
  await expect(details(page)).toHaveCount(2)
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(urls.requests.map((url) => url.searchParams.get('cursor'))).toEqual([null, cursor, cursor])
})

test('기간은 +09:00 오프셋으로 보내고 필터는 선택한 값만 보낸다', async ({ page }) => {
  await mockSession(page)
  const urls = await mockMetrics(page)
  await page.goto('/admin')
  await expect(details(page)).toHaveCount(1)
  const period = { from: '2026-12-15T00:00:00+09:00', to: '2026-12-22T00:00:00+09:00' }
  expect(Object.fromEntries(urls.summary[0]!.searchParams)).toEqual(period)
  expect(Object.fromEntries(urls.requests[0]!.searchParams)).toEqual({ ...period, size: '20' })
  expect(decodeURIComponent(urls.summary[0]!.search)).toBe(`?from=${period.from}&to=${period.to}`)
  expect(urls.summary[0]!.search).toContain('%2B09:00')

  const query = () => Object.fromEntries(urls.requests.at(-1)!.searchParams)
  const status = page.getByRole('combobox', { name: '상태', exact: true })
  const responseType = page.getByRole('combobox', { name: '응답 유형', exact: true })
  await status.selectOption('FAILED')
  await expect.poll(query).toEqual({ ...period, status: 'FAILED', size: '20' })
  await responseType.selectOption('LLM')
  await expect.poll(query).toEqual({ ...period, status: 'FAILED', responseType: 'LLM', size: '20' })
  await status.selectOption('')
  await expect.poll(query).toEqual({ ...period, responseType: 'LLM', size: '20' })
  expect(urls.summary).toHaveLength(1)

  await page.getByLabel('시작일', { exact: true }).fill('2026-12-01')
  await expect
    .poll(() => urls.summary.at(-1)!.searchParams.get('from'))
    .toBe('2026-12-01T00:00:00+09:00')
})
