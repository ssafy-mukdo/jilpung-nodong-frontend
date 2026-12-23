import type { Page } from '@playwright/test'
import {
  details,
  emptySummary,
  failedRow,
  faqRow,
  llmRow,
  llmRowCursor,
  measured,
  mockMetrics,
  mockSession,
  onePage,
  runningRow,
  summary,
  twoCallRow,
  undeterminedRow,
  unjudgedRow,
  unmeasuredEmbeddingRow,
  unreportedRow,
  unroutedRow,
} from './adminMetricsFixtures'
import { expect, test } from './fixtures'

const now = new Date('2026-12-21T03:00:00Z')

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(now)
})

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

test('상담 사이드바의 계정 메뉴는 이름을 가진 아이콘으로 가로로 나열된다', async ({ page }) => {
  await mockSession(page)
  await page.goto('/chat')
  const sidebar = page.getByRole('complementary', { name: '내 상담' })
  const member = sidebar.getByRole('link', { name: '회원정보 관리', exact: true })
  const metrics = sidebar.getByRole('link', { name: '관리자 통계', exact: true })
  for (const [link, name] of [
    [member, '회원정보 관리'],
    [metrics, '관리자 통계'],
  ] as const) {
    await expect(link).toHaveText('')
    await expect(link).toHaveAttribute('title', name)
    await expect(link.locator('svg')).toBeVisible()
  }
  const [memberBox, metricsBox] = [await member.boundingBox(), await metrics.boundingBox()]
  expect(metricsBox!.y).toBe(memberBox!.y)
  expect(metricsBox!.x).toBeGreaterThanOrEqual(memberBox!.x + memberBox!.width)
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

test('제목 줄과 조회 기간 패널 사이에 여백을 둔다', async ({ page }) => {
  await mockSession(page)
  await page.goto('/admin')
  const header = (await page.locator('.admin-header').boundingBox())!
  const period = (await page.locator('.admin-period').boundingBox())!
  expect(period.y - (header.y + header.height)).toBeGreaterThanOrEqual(20)
})

test('선택 상자는 화살표를 직접 그리고 글자와 겹치지 않게 자리를 둔다', async ({ page }) => {
  await mockSession(page)
  const expectArrow = async (selector: string) => {
    const select = page.locator(selector)
    await expect(select).toHaveCSS('appearance', 'none')
    await expect(select).toHaveCSS('padding-right', '40px')
    await expect(select).not.toHaveCSS('background-image', 'none')
  }
  await page.goto('/admin')
  await expectArrow('#admin-status')
  await expectArrow('#admin-type')
})

test('요청은 시각으로 구분하고 요청 ID는 펼친 상세에서만 보여준다', async ({ page }) => {
  await mockSession(page)
  await page.goto('/admin')
  await expect(page.getByRole('columnheader', { name: '요청 시각', exact: true })).toBeVisible()
  await expect(page.locator('.admin-table tbody th').first()).toHaveText('12. 21. 11:59:00')
  await expect(page.getByText(llmRow.requestId)).toHaveCount(0)
  const first = details(page).first()
  await expect(first).toHaveAttribute('aria-label', '요청 12. 21. 11:59:00 상세 보기')
  await first.click()
  await expect(field(page, '.admin-detail', /^요청 ID/)).toHaveText(llmRow.requestId)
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

test('요청 내역은 요약과 떨어진 패널이고 표가 안쪽 폭을 채운다', async ({ page }) => {
  await mockSession(page)
  await page.goto('/admin')
  await expect(details(page)).toHaveCount(3)
  const panel = page.locator('.admin-requests')
  await expect(panel).toHaveCSS('border-top-width', '1px')
  await expect(panel).toHaveCSS('border-top-style', 'solid')
  await expect(panel).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  const box = (await panel.boundingBox())!
  const table = (await page.locator('.admin-table-scroll').boundingBox())!
  expect(table.x - box.x).toBeCloseTo(1, 1)
  expect(box.x + box.width - (table.x + table.width)).toBeCloseTo(1, 1)
  const summary = (await page.locator('.admin-summary').boundingBox())!
  expect(box.y - (summary.y + summary.height)).toBeGreaterThanOrEqual(40)
})

test('더 보기는 표에 붙은 마지막 줄이고 화살표가 펼침 아이콘과 같은 선에 있다', async ({
  page,
}) => {
  await mockSession(page)
  await page.goto('/admin')
  await expect(details(page)).toHaveCount(3)
  const footer = page.locator('.admin-requests__footer')
  const more = page.getByRole('button', { name: '더 보기' })
  await expect(more.locator('svg')).toBeVisible()
  await expect(footer).toHaveCSS('background-color', 'rgb(227, 237, 244)')
  const table = (await page.locator('.admin-table-scroll').boundingBox())!
  const box = (await footer.boundingBox())!
  expect(Math.abs(box.y - (table.y + table.height))).toBeLessThanOrEqual(1)
  expect(Math.abs(box.width - table.width)).toBeLessThanOrEqual(1)
  const rightEdge = async (target: typeof footer) => {
    const { x, width } = (await target.boundingBox())!
    return x + width
  }
  const expandIcon = details(page).first().locator('svg')
  const line = await rightEdge(expandIcon)
  expect(Math.abs((await rightEdge(more.locator('svg'))) - line)).toBeLessThanOrEqual(1)
  await more.click()
  const last = page.getByText('마지막 요청입니다.')
  await expect(last).toBeVisible()
  expect(Math.abs((await rightEdge(last)) - (await rightEdge(expandIcon)))).toBeLessThanOrEqual(1)
})

test('더 펼친 목록은 접어서 첫 페이지와 목록 맨 위로 돌아간다', async ({ page }) => {
  const requests = await mockSession(page)
  await page.setViewportSize({ width: 1360, height: 500 })
  await page.goto('/admin')
  const more = page.getByRole('button', { name: '더 보기', exact: true })
  const collapse = page.getByRole('button', { name: '접기', exact: true })
  await expect(details(page)).toHaveCount(3)
  await expect(collapse).toHaveCount(0)

  // 마지막까지 펼쳐 더 보기가 사라지면 초점은 접기가 아니라 새로 붙은 첫 행으로 간다.
  await more.press('Enter')
  await expect(details(page)).toHaveCount(5)
  await expect(more).toHaveCount(0)
  await expect(details(page).nth(3)).toBeFocused()

  await collapse.click()
  await expect(details(page)).toHaveCount(3)
  await expect(page.getByText('3건 표시', { exact: true })).toBeVisible()
  await expect(collapse).toHaveCount(0)
  const heading = page.getByRole('heading', { name: '요청 내역', exact: true })
  await expect(heading).toBeFocused()
  await expect(heading).toBeInViewport()

  await more.click()
  await expect(details(page)).toHaveCount(5)
  // 좁은 화면에서도 건수, 접기, 끝 문구가 한 줄에 들어간다.
  await page.setViewportSize({ width: 320, height: 640 })
  await expect(page.locator('.admin-requests__footer')).toHaveCSS('height', '56px')
  await expectNoOverflow(page)
  expect(requests).toEqual([])
})

test('목록을 접으면 사라지는 행의 상세만 닫는다', async ({ page }) => {
  const requests = await mockSession(page)
  await page.goto('/admin')
  const more = page.getByRole('button', { name: '더 보기', exact: true })
  await expect(details(page)).toHaveCount(3)
  await more.click()
  await expect(details(page)).toHaveCount(5)
  await details(page).nth(0).click()
  await details(page).nth(3).click()
  await expect(details(page).nth(3)).toHaveAttribute('aria-expanded', 'true')

  await page.getByRole('button', { name: '접기', exact: true }).click()
  await expect(details(page)).toHaveCount(3)
  await more.click()
  await expect(details(page)).toHaveCount(5)
  // 접은 뒤에도 보이던 첫 페이지의 상세는 그대로 둔다.
  await expect(details(page).nth(0)).toHaveAttribute('aria-expanded', 'true')
  await expect(details(page).nth(3)).toHaveAttribute('aria-expanded', 'false')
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
  // FAQ 응답 비중과 평균 응답 지연 두 곳이다.
  await expect(page.getByText('산출 불가', { exact: true })).toHaveCount(2)
  await expect(page.getByRole('button', { name: '더 보기', exact: true })).toHaveCount(0)
  await expect(page.locator('main')).not.toContainText(/NaN|Infinity/)
  await page.goto('/dev/admin?scenario=null')
  await expect(details(page)).toHaveCount(20)
  // 첫 행은 진행 중이라 끝난 요청인 둘째 행을 펼친다.
  await details(page).nth(1).click()
  for (const term of [/^입력 토큰$/, /^출력 토큰$/, /^모델 호출 내역$/])
    await expect(field(page, '.admin-detail', term)).toHaveText('미집계')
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

test('표가 화면보다 넓어도 상세 버튼과 펼친 상세는 옆으로 밀지 않고 보인다', async ({ page }) => {
  await mockSession(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/admin')
  const table = page.getByRole('region', { name: /요청 내역 표/ })
  const detail = page.locator('.admin-detail')
  // 스크롤 위치가 소수로 끝나므로 픽셀 단위로 비교한다.
  const sides = async (item: typeof table) => {
    const box = (await item.boundingBox())!
    return { left: Math.round(box.x), right: Math.round(box.x + box.width) }
  }

  await expect(details(page)).toHaveCount(3)
  const view = await sides(table)
  expect(await table.evaluate((item) => item.scrollWidth - item.clientWidth)).toBeGreaterThan(0)
  for (const button of await details(page).all())
    expect((await sides(button)).right).toBeLessThanOrEqual(view.right)

  await details(page).first().click()
  const inside = { left: view.left + 16, right: view.right - 16 }
  expect(await sides(detail)).toEqual(inside)
  await table.evaluate((item) => item.scrollTo(item.scrollWidth, 0))
  expect(await sides(detail)).toEqual(inside)
})

test('로딩 상태를 알리고 완료 후 요청을 표시한다', async ({ page }) => {
  await page.goto('/dev/admin?scenario=loading')
  const summary = page.getByRole('region', { name: '기간 요약', exact: true })
  await expect(summary).toHaveAttribute('aria-busy', 'true')
  await expect(page.getByText('요약을 불러오는 중입니다.', { exact: true })).toHaveCount(1)
  await expect(summary).toHaveAttribute('aria-busy', 'false')
  await expect(details(page)).toHaveCount(20)
})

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

test('값이 없는 지표는 자리별 문구로, 0은 0으로 표시한다', async ({ page }) => {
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
  await expect(field(page, '.admin-usage', /^입력 토큰$/)).toHaveText('미집계')
  await expect(field(page, '.admin-usage', /^출력 토큰$/)).toHaveText('미집계')
  await expect(field(page, '.admin-usage', /^임베딩 토큰$/)).toHaveText('0')
  await expect(field(page, '.admin-usage', /평균 응답 지연/)).toHaveText('산출 불가')
  const cells = page.locator('.admin-table tbody tr').first().getByRole('cell')
  await expect(cells.nth(1)).toHaveText('진행 중')
  await expect(cells.nth(2)).toHaveText('진행 중')
  await details(page).first().click()
  for (const [term, text] of [
    [/^FAQ 유사도$/, '진행 중'],
    [/^Decision Model 판정$/, '진행 중'],
    [/^LLM 호출$/, '0'],
    [/^입력 토큰$/, '진행 중'],
    [/^출력 토큰$/, '진행 중'],
    [/^임베딩 토큰$/, '진행 중'],
    [/^오류 코드$/, '없음'],
    [/^모델 호출 내역$/, '진행 중'],
  ] as const)
    await expect(field(page, '.admin-detail', term)).toHaveText(text)
  await expect(page.locator('main')).not.toContainText(/N\/A|미측정|NaN|Infinity/)
})

test('끝난 요청에 값이 없으면 진행 중이 아닌 문구로 표시한다', async ({ page }) => {
  await mockSession(page)
  await mockMetrics(page, (kind) => ({
    data: kind === 'summary' ? summary : { ...onePage, content: [unroutedRow] },
  }))
  await page.goto('/admin')
  const cells = page.locator('.admin-table tbody tr').first().getByRole('cell')
  await expect(cells.nth(1)).toHaveText('없음')
  await expect(cells.nth(2)).toHaveText('350 ms')
  await details(page).first().click()
  for (const [term, text] of [
    [/^FAQ 유사도$/, '검색 안 함'],
    [/^Decision Model 판정$/, '판정 안 함'],
    [/^입력 토큰$/, '호출 없음'],
    [/^출력 토큰$/, '호출 없음'],
    [/^임베딩 토큰$/, '검색 안 함'],
    [/^모델 호출 내역$/, '호출 없음'],
  ] as const)
    await expect(field(page, '.admin-detail', term)).toHaveText(text)
})

test('끝난 요청의 빈 값은 검색과 모델 호출 여부에 맞는 문구로 표시한다', async ({ page }) => {
  await mockSession(page)
  const content = [undeterminedRow, unjudgedRow, unmeasuredEmbeddingRow, unreportedRow]
  await mockMetrics(page, (kind) => ({
    data: kind === 'summary' ? summary : { ...onePage, content },
  }))
  await page.goto('/admin')
  const cases = [
    [undeterminedRow, [[/^FAQ 유사도$/, '값 없음']]],
    [
      unjudgedRow,
      [
        [/^FAQ 유사도$/, '값 없음'],
        [/^Decision Model 판정$/, '판정 결과 없음'],
      ],
    ],
    [unmeasuredEmbeddingRow, [[/^임베딩 토큰$/, '미집계']]],
    [
      unreportedRow,
      [
        [/^입력 토큰$/, '미집계'],
        [/^출력 토큰$/, '미집계'],
        [/^모델 호출 내역$/, '미집계'],
      ],
    ],
  ] as const
  // 시각이 같은 행이 있어 버튼은 행 순서로 고른다.
  for (const [index, [row, expected]] of cases.entries()) {
    await details(page).nth(index).click()
    for (const [term, text] of expected)
      await expect(field(page, `#request-${row.requestId} .admin-detail`, term)).toHaveText(text)
  }
})

test('모델 호출 내역은 호출 순서를 붙이고 값이 없으면 호출 없음이나 진행 중으로 표시한다', async ({
  page,
}) => {
  await mockSession(page)
  await page.goto('/admin')
  await page.getByRole('button', { name: '더 보기', exact: true }).click()
  await expect(details(page)).toHaveCount(5)
  // 화면에 나열되는 순서다. 버튼 이름은 시각이라 행 순서로 고른다.
  const rows = [llmRow, faqRow, runningRow, failedRow, twoCallRow]
  const modelUsage = async (row: { requestId: string }) => {
    await details(page)
      .nth(rows.findIndex((item) => item.requestId === row.requestId))
      .click()
    return field(page, `#request-${row.requestId} .admin-detail`, /^모델 호출 내역$/)
  }
  const calls = async (row: { requestId: string }) =>
    (await modelUsage(row)).locator('.admin-model-call')
  await expect(await calls(llmRow)).toHaveText([
    /^1차 호출\s*gpt-4\.1-mini\s*입력 480 \/ 출력 120$/,
  ])
  await expect(await calls(twoCallRow)).toHaveText([
    /^1차 호출\s*gpt-4\.1-mini\s*입력 300 \/ 출력 40$/,
    /^2차 호출\s*gpt-4\.1-mini\s*입력 660 \/ 출력 160$/,
  ])
  await expect(await calls(failedRow)).toHaveText([
    /^1차 호출\s*모델명 미상\s*입력 미집계 \/ 출력 미집계$/,
  ])
  await expect(await modelUsage(faqRow)).toHaveText('호출 없음')
  for (const term of [/^입력 토큰$/, /^출력 토큰$/])
    await expect(field(page, `#request-${faqRow.requestId} .admin-detail`, term)).toHaveText(
      '호출 없음',
    )
  await expect(await modelUsage(runningRow)).toHaveText('진행 중')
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
  await expect(page.locator('.admin-response__heading strong')).toHaveText('산출 불가')
  await expect(field(page, '.admin-usage', /평균 응답 지연/)).toHaveText('산출 불가')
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
