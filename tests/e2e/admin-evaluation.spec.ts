import type { Locator, Page, Route } from '@playwright/test'
import {
  a01Detail,
  c01Detail,
  emptyHistoryPage,
  errorResponses,
  evaluationNotFound,
  failedDetail,
  faqDetail,
  firstHistoryPage,
  historyPage,
  increasedDetail,
  largeCostDetail,
  longDetail,
  longHistoryPage,
  noCostDetail,
  olderRow,
  partialDetail,
  question,
  room,
  roomForbidden,
  roomNotFound,
  roomsPage,
  secondHistoryPage,
  specHistoryPage,
  unmeasuredDetail,
  unpricedDetail,
} from './adminEvaluationFixtures'
import { requestsPage, summary } from './adminMetricsFixtures'
import { expect, test } from './fixtures'

const success = (data: unknown) => ({ success: true, message: 'success', data })
const reply = (data: unknown) => (route: Route) => route.fulfill({ json: success(data) })
const answer = (status: number, json: unknown) => (route: Route) => route.fulfill({ status, json })
const refuse = (status: keyof typeof errorResponses) => answer(status, errorResponses[status])

const ROOMS = 'GET /api/v1/chat-rooms'
const LIST = 'GET /api/v1/admin/evaluations'
const COMPARE = 'POST /api/v1/admin/evaluations/compare'
const detailKey = (evaluationId: string) => `${LIST}/${evaluationId}`
const DETAIL = detailKey(faqDetail.evaluationId)
// 일부 실패 행은 비용을 미리 조회하지 않아 상세 요청이 행을 열 때만 나간다.
const PARTIAL_DETAIL = detailKey(olderRow.evaluationId)
const olderDetail = { ...partialDetail, evaluationId: olderRow.evaluationId }

const BASELINE = '기준 방식 (Baseline)'
const OPTIMIZED = '개선 방식 (Optimized)'

type Handler = (route: Route, url: URL) => unknown

async function mockApi(
  page: Page,
  { role = 'ADMIN', handlers = {} as Record<string, Handler> } = {},
) {
  const calls: { key: string; query: Record<string, string>; body: unknown }[] = []
  const unexpected: string[] = []
  const defaults: Record<string, Handler> = {
    [ROOMS]: reply(roomsPage),
    [LIST]: reply(historyPage),
    [COMPARE]: reply(faqDetail),
    // 성공한 이력 행은 화면이 비용을 채우려고 상세를 조회한다.
    [DETAIL]: reply(faqDetail),
    [detailKey(a01Detail.evaluationId)]: reply(a01Detail),
    [detailKey(c01Detail.evaluationId)]: reply(c01Detail),
  }
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const key = `${request.method()} ${url.pathname}`
    if (key === 'POST /api/v1/auth/refresh') {
      await route.fulfill({
        json: success({ accessToken: 'admin-test-access', tokenType: 'Bearer', expiresIn: 1800 }),
      })
      return
    }
    expect(request.headers()['authorization']).toBe('Bearer admin-test-access')
    if (key === 'GET /api/v1/members/me') {
      await route.fulfill({
        json: success({
          memberId: 1,
          email: 'admin@example.test',
          nickname: '운영 관리자',
          memberRole: role,
        }),
      })
      return
    }
    calls.push({ key, query: Object.fromEntries(url.searchParams), body: request.postDataJSON() })
    const handler = handlers[key] ?? defaults[key]
    if (handler) {
      await handler(route, url)
    } else {
      unexpected.push(key)
      await route.abort()
    }
  })
  return { unexpected, of: (key: string) => calls.filter((call) => call.key === key) }
}

const questionBox = (page: Page) => page.getByRole('textbox', { name: '질문', exact: true })
const runButton = (page: Page) => page.getByRole('button', { name: '비교 실행', exact: true })
const card = (page: Page, name: string) => page.getByRole('article', { name, exact: true })
const comparisonSummary = (page: Page) =>
  page.getByRole('region', { name: '비교 요약', exact: true })
const historyTable = (page: Page) => page.getByRole('table', { name: '내 비교 이력', exact: true })
const historyButtons = (page: Page) => historyTable(page).getByRole('button')
const costBadges = (page: Page) => historyTable(page).locator('.admin-status')
const sourcesToggle = (scope: Locator) => scope.locator('summary')
const sourceList = (scope: Locator) => scope.locator('.eval-sources')
const sourcesBlock = (scope: Locator) => scope.locator('.eval-card__sources')
const value = (scope: Locator, term: string) =>
  scope
    .locator('dt', { hasText: new RegExp(`^${term.replace(/[()]/g, '\\$&')}$`) })
    .locator('xpath=following-sibling::dd')
// 비용 요약의 글 줄이다. 비교하면 금액과 비율, 환산 기준 순서이고
// 비교하지 못하면 비교 불가, 안내, 양쪽 총합 순서다.
const costSummary = (page: Page) => value(comparisonSummary(page), '비용').locator('p')
// 비교 값 한 줄이다. 화면에 보이는 쌍, 읽어 주는 문구, 비율 순서다.
const change = (page: Page, term: string) =>
  value(comparisonSummary(page), term).locator(
    '[aria-hidden="true"], .admin-sr-only, .eval-summary__badge',
  )
const costFigure = (page: Page) => costSummary(page).first()
const changeBadge = (page: Page, term: string) =>
  value(comparisonSummary(page), term).locator('.eval-summary__badge')
const colors = (locator: Locator) =>
  locator.evaluate((element) => {
    const { color, backgroundColor } = getComputedStyle(element)
    return { color, backgroundColor }
  })
// 카드의 모델 한 행이다. 이름, 금액, 토큰 순서의 글 줄을 준다.
const costRow = (scope: Locator, role: string) =>
  scope.getByRole('listitem').filter({ hasText: role }).locator('p')
const costTotal = (scope: Locator) => scope.locator('.eval-cost__total')
const resultPanel = (page: Page) => page.getByRole('dialog', { name: '비교 결과', exact: true })
const resultTitle = (page: Page) => page.getByRole('heading', { level: 2, name: '비교 결과' })
const closeButton = (page: Page) =>
  resultPanel(page).getByRole('button', { name: '닫기', exact: true })
const historyHeading = (page: Page) =>
  page.getByRole('heading', { level: 2, name: '내 비교 이력', exact: true })
// 실행 버튼 옆의 안내다. 읽어 주는 status는 폼 밖에 따로 있다.
const runNotice = (page: Page) => page.locator('form').getByText(/최대 2분 30초/)

async function open(page: Page) {
  await page.goto('/admin/evaluations')
  await expect(page.getByRole('heading', { level: 1, name: '답변 비교' })).toBeVisible()
}

async function run(page: Page, content = question) {
  await questionBox(page).fill(content)
  await runButton(page).click()
}

test('FAQ 채택 결과를 두 카드와 요약으로 보여주고 비교 요청을 한 번만 보낸다', async ({ page }) => {
  const api = await mockApi(page)
  await open(page)
  await expect(historyButtons(page)).toHaveCount(2)
  await expect(page.getByRole('combobox')).toHaveCount(0)
  expect(api.of(ROOMS)).toHaveLength(0)
  await run(page, `  ${question}  \n`)

  const baseline = card(page, BASELINE)
  const optimized = card(page, OPTIMIZED)
  await expect(baseline.getByText(faqDetail.baseline.answer)).toBeVisible()
  await expect(optimized.getByText(faqDetail.optimized.answer)).toBeVisible()
  await expect(value(baseline, '응답 경로')).toHaveText('LLM')
  await expect(value(baseline, '응답 시간')).toHaveText('8,000 ms')
  await expect(value(baseline, '생성 LLM 호출 수')).toHaveText('2')
  await expect(baseline.getByText('1,000건당 비용', { exact: true })).toBeVisible()
  await expect(costTotal(baseline)).toHaveText('$0.39')
  await expect(costRow(baseline, '답변 생성')).toHaveText([
    '답변 생성 gpt-4.1-mini',
    '$0.39',
    '입력 1,800, 출력 200 토큰',
  ])
  await expect(baseline.locator('dt', { hasText: '토큰' })).toHaveCount(0)
  await expect(baseline.getByRole('heading', { name: 'FAQ 지표' })).toHaveCount(0)
  const sourceTitle = baseline.getByText(faqDetail.baseline.sources[0]!.title)
  await expect(sourceTitle).toBeHidden()
  await sourcesToggle(baseline).click()
  await expect(sourceTitle).toBeVisible()
  await expect(baseline.getByText(/문서번호|답변일/)).toHaveCount(0)
  await expect(value(optimized, '응답 경로')).toHaveText('FAQ')
  await expect(costTotal(optimized)).toHaveText('$0.02')
  await expect(costRow(optimized, '답변 생성')).toHaveCount(0)
  await expect(costRow(optimized, 'FAQ 판정')).toHaveText([
    'FAQ 판정 gemini-decision-1',
    '$0.02',
    '620 토큰',
  ])
  await expect(costRow(optimized, 'FAQ 검색 임베딩')).toHaveText([
    'FAQ 검색 임베딩 text-embedding-3-small',
    '$0.01 미만',
    '입력 24, 출력 0 토큰',
  ])
  await expect(optimized.locator('dt', { hasText: '토큰' })).toHaveCount(0)
  await expect(value(optimized, '검색 1위 유사도')).toHaveText('0.8645')
  await expect(value(optimized, '선택 FAQ')).toHaveText('#19')
  await expect(value(optimized, '판정')).toHaveText('채택')
  await expect(value(optimized, '판정 점수')).toHaveText('0.9500')
  await expect(value(optimized, 'FAQ 판정 호출 수')).toHaveText('1')
  await expect(comparisonSummary(page).locator('dt')).toHaveText(['비용', '응답 시간'])
  await expect(change(page, '비용')).toHaveText([
    '$0.39 → $0.02',
    '$0.39에서 $0.02로',
    '94.6% 절감',
  ])
  await expect(costSummary(page)).toHaveCount(2)
  await expect(costSummary(page).nth(1)).toHaveText('1,000건당 기준, $0.37 절감')
  // 이력 표와 같은 색 배지라 옆의 금액과 구분된다.
  expect(await colors(changeBadge(page, '비용'))).toEqual(await colors(costBadges(page).first()))
  await expect(change(page, '응답 시간')).toHaveText([
    '8,000 ms → 1,200 ms',
    '8,000 ms에서 1,200 ms로',
    '85% 단축',
  ])
  await expect(comparisonSummary(page)).not.toContainText('생성 LLM 호출')
  await expect(
    comparisonSummary(page).getByText(
      '금액은 이번 실행 1건의 비용을 1,000건으로 환산한 값입니다.',
      { exact: true },
    ),
  ).toBeVisible()
  await expect(page.getByText(/1,000건으로 환산한 값/)).toHaveCount(1)
  await expect(comparisonSummary(page)).toContainText(
    '비용은 모델의 공식 정가와 측정된 토큰으로 계산한 추정값이며 실제 청구 금액과 다를 수 있습니다.',
  )
  await expect(comparisonSummary(page)).toContainText(
    '모델명과 단가는 조회 시점의 설정을 따르므로 지난 이력은 실행 당시와 다를 수 있습니다.',
  )
  const result = resultPanel(page)
  await expect(result.getByText(question, { exact: true })).toBeVisible()
  await expect(result.getByText('12. 22. 12:00:00', { exact: true })).toBeVisible()
  await expect(page.getByText('이력에서 불러온 결과')).toHaveCount(0)

  const left = (await baseline.boundingBox())!
  const right = (await optimized.boundingBox())!
  expect(right.y).toBe(left.y)
  expect(right.x).toBeGreaterThan(left.x + left.width)

  await expect.poll(() => api.of(LIST).length).toBe(2)
  expect(api.of(LIST)[1]!.query).toEqual({ size: '20' })
  expect(api.of(ROOMS).map((call) => call.query)).toEqual([{ page: '0', size: '1' }])
  expect(api.of(COMPARE).map((call) => call.body)).toEqual([
    { roomId: room.roomId, content: question },
  ])
  expect(api.unexpected).toEqual([])
})

test('실행 중에는 입력과 버튼이 잠기고 로딩 표시가 하나만 보인다', async ({ page }) => {
  let pending: Route | undefined
  await mockApi(page, {
    handlers: {
      [LIST]: reply(firstHistoryPage),
      [COMPARE]: (route) => {
        pending = route
      },
    },
  })
  await open(page)
  await historyButtons(page).first().click()
  await expect(card(page, BASELINE)).toBeVisible()
  await closeButton(page).click()
  await expect(resultPanel(page)).toBeHidden()
  await run(page)
  await expect.poll(() => pending).toBeDefined()

  // 상시 status는 비어 있으므로 글이 있는 것만 센다.
  const status = page.getByRole('status').filter({ hasText: /\S/ })
  await expect(status).toHaveCount(1)
  await expect(status).toContainText('최대 2분 30초')
  await expect(status.locator('xpath=ancestor-or-self::*[@aria-busy="true"]')).toHaveCount(0)
  await expect(runNotice(page)).toBeVisible()
  const buttonBox = (await runButton(page).boundingBox())!
  expect((await runNotice(page).boundingBox())!.x).toBeGreaterThan(buttonBox.x + buttonBox.width)
  await expect(resultPanel(page)).toBeHidden()
  await expect(page.getByRole('article')).toHaveCount(0)
  await expect(questionBox(page)).toBeDisabled()
  await expect(runButton(page)).toBeDisabled()
  const controls = [
    page.getByRole('button', { name: '더 보기', exact: true }),
    page.getByRole('button', { name: '새로고침', exact: true }),
    historyButtons(page).first(),
    historyButtons(page).last(),
  ]
  for (const control of controls) await expect(control).toBeDisabled()

  await pending!.fulfill({ json: success(faqDetail) })
  await expect(resultPanel(page)).toBeVisible()
  await expect(card(page, BASELINE)).toBeVisible()
  await expect(status).toHaveCount(0)
  await expect(runNotice(page)).toHaveCount(0)
  await expect(questionBox(page)).toBeEnabled()
  await expect(runButton(page)).toBeEnabled()
  for (const control of controls) await expect(control).toBeEnabled()
})

test('PARTIAL이면 성공한 답변을 남기고 실패한 카드에 오류 코드를 보여준다', async ({ page }) => {
  await mockApi(page, { handlers: { [COMPARE]: reply(partialDetail) } })
  await open(page)
  await run(page)
  await expect(card(page, BASELINE).getByText(faqDetail.baseline.answer)).toBeVisible()
  const optimized = card(page, OPTIMIZED)
  await expect(optimized.getByText('이 방식은 답변을 만들지 못했습니다.')).toBeVisible()
  await expect(value(optimized, '실패 사유')).toHaveText('AI 응답을 받지 못했습니다')
  await expect(value(optimized, '오류 코드')).toHaveText('AI_UNAVAILABLE')
  await expect(value(optimized, '응답 경로')).toHaveText('—')
  await expect(resultPanel(page).getByText('일부 실패', { exact: true }).first()).toBeVisible()
  await expect(costSummary(page)).toHaveText([
    '비교 불가',
    '1,000건당 금액: 기준 방식 $0.39, 개선 방식 —',
  ])
  // 실패한 쪽에도 걸린 시간은 있지만 서버가 비율을 주지 않으면 비교하지 않는다.
  await expect(value(comparisonSummary(page), '응답 시간')).toHaveText('비교 불가')
  await expect(comparisonSummary(page).locator('dl')).not.toContainText(/→|%/)
  // 비교하지 못해도 양쪽 총합이 보이면 환산 기준을 알린다.
  await expect(page.getByText(/1,000건으로 환산한 값/)).toHaveCount(1)
  await expect(costTotal(card(page, BASELINE))).toHaveText('$0.39')
  await expect(optimized.getByText('비용 정보 없음', { exact: true })).toBeVisible()
  await expect(optimized.getByText(/생성 LLM 토큰/)).toHaveCount(0)
})

test('FAILED면 두 카드 모두 실패 안내를 보여준다', async ({ page }) => {
  await mockApi(page, { handlers: { [COMPARE]: reply(failedDetail) } })
  await open(page)
  await run(page)
  for (const [name, code] of [
    [BASELINE, 'AI_UNAVAILABLE'],
    [OPTIMIZED, 'TOOL_UNAVAILABLE'],
  ] as const) {
    const failed = card(page, name)
    await expect(failed.getByText('이 방식은 답변을 만들지 못했습니다.')).toBeVisible()
    await expect(value(failed, '오류 코드')).toHaveText(code)
    await expect(failed.getByText('비용 정보 없음', { exact: true })).toBeVisible()
    await expect(failed.getByText(/생성 LLM 토큰/)).toHaveCount(0)
    await expect(failed.getByText('출처가 없습니다.')).toBeVisible()
  }
  await expect(costSummary(page)).toHaveText(['비용 정보 없음'])
  await expect(value(comparisonSummary(page), '응답 시간')).toHaveText('비교 불가')
  await expect(comparisonSummary(page).locator('dl')).not.toContainText(/→|%/)
})

test('측정하지 못한 토큰과 실제 0을 구분해 보여준다', async ({ page }) => {
  await mockApi(page, { handlers: { [COMPARE]: reply(unmeasuredDetail) } })
  await open(page)
  await run(page)
  const optimized = card(page, OPTIMIZED)
  await expect(value(optimized, '생성 LLM 호출 수')).toHaveText('0')
  await expect(costTotal(optimized)).toHaveText('$0')
  await expect(costRow(optimized, 'FAQ 판정')).toHaveText([
    'FAQ 판정 gemini-decision-1',
    '비용 미산정',
    '토큰 미측정',
  ])
  await expect(costRow(optimized, 'FAQ 검색 임베딩')).toHaveText([
    'FAQ 검색 임베딩 text-embedding-3-small',
    '$0',
    '입력 0, 출력 0 토큰',
  ])
  const baseline = card(page, BASELINE)
  await expect(costTotal(baseline)).toHaveText('—')
  await expect(costRow(baseline, '답변 생성')).toHaveText([
    '답변 생성 gpt-4.1-mini',
    '비용 미산정',
    '출력 200 토큰',
  ])
  await expect(costSummary(page)).toHaveText([
    '비교 불가',
    '비용을 계산하지 못한 모델이 있어 절감액을 비교하지 않습니다.',
    '1,000건당 금액: 기준 방식 —, 개선 방식 $0 (일부만 반영)',
  ])
  await expect(
    baseline.getByText('비용을 계산하지 못한 모델이 있어 총합을 구하지 못했습니다.'),
  ).toBeVisible()
  await expect(
    optimized.getByText('비용을 계산하지 못한 모델이 있어 총합은 일부만 반영한 값입니다.'),
  ).toBeVisible()
})

test('음수 비교 수치는 비용은 손해, 응답 시간은 증가로 보여준다', async ({ page }) => {
  await mockApi(page, { handlers: { [COMPARE]: reply(increasedDetail) } })
  await open(page)
  await run(page)
  await expect(change(page, '비용')).toHaveText(['$0.39 → $0.41', '$0.39에서 $0.41로', '5.4% 손해'])
  await expect(costSummary(page).nth(1)).toHaveText('1,000건당 기준, $0.02 손해')
  const loss = await colors(changeBadge(page, '비용'))
  expect(loss).toEqual(await colors(costBadges(page).first()))
  const amount = await colors(costFigure(page).locator('[aria-hidden="true"]'))
  expect(amount.color).not.toBe(loss.color)
  // 응답 시간은 손익이 아니므로 모양만 같고 색은 중립이다.
  const neutral = await colors(changeBadge(page, '응답 시간'))
  expect(neutral.backgroundColor).not.toBe('rgba(0, 0, 0, 0)')
  expect(neutral.backgroundColor).not.toBe(loss.backgroundColor)
  await expect(value(comparisonSummary(page), '비용').locator('.eval-summary__totals')).toHaveCount(
    0,
  )
  await expect(change(page, '응답 시간')).toHaveText([
    '8,000 ms → 11,200 ms',
    '8,000 ms에서 11,200 ms로',
    '40% 증가',
  ])
  await expect(comparisonSummary(page)).not.toContainText('생성 LLM 호출')
  const optimized = card(page, OPTIMIZED)
  await expect(costTotal(optimized)).toHaveText('$0.41')
  await expect(optimized.locator('.eval-cost__name')).toHaveText([
    '답변 생성 gpt-4.1-mini',
    'FAQ 판정 gemini-decision-1',
    'FAQ 검색 임베딩 text-embedding-3-small',
  ])
})

test('절감액과 비율이 0이면 변동 없음으로 보여준다', async ({ page }) => {
  const optimized = { ...faqDetail.optimized, latencyMs: 8000, cost: faqDetail.baseline.cost }
  const comparison = {
    ...faqDetail.comparison,
    costSavedUsd: 0,
    costReductionPct: 0,
    latencyReductionPct: 0,
  }
  await mockApi(page, {
    handlers: { [COMPARE]: reply({ ...faqDetail, optimized, comparison }) },
  })
  await open(page)
  await run(page)
  await expect(change(page, '비용')).toHaveText(['$0.39 → $0.39', '$0.39에서 $0.39로', '변동 없음'])
  await expect(costSummary(page).nth(1)).toHaveText('1,000건당 기준')
  expect(await colors(changeBadge(page, '비용'))).toEqual(
    await colors(changeBadge(page, '응답 시간')),
  )
  await expect(change(page, '응답 시간')).toHaveText([
    '8,000 ms → 8,000 ms',
    '8,000 ms에서 8,000 ms로',
    '변동 없음',
  ])
})

test('1,000건 금액이 0.01달러 미만이면 미만으로 읽어 준다', async ({ page }) => {
  const optimized = {
    ...faqDetail.optimized,
    cost: { ...faqDetail.optimized.cost, totalCostUsd: 0.000002 },
  }
  const comparison = {
    ...faqDetail.comparison,
    costSavedUsd: 0.000389,
    costReductionPct: 99.48849104859335,
  }
  await mockApi(page, {
    handlers: { [COMPARE]: reply({ ...faqDetail, optimized, comparison }) },
  })
  await open(page)
  await run(page)
  await expect(change(page, '비용')).toHaveText([
    '$0.39 → $0.01 미만',
    '$0.39에서 $0.01 미만으로',
    '99.5% 절감',
  ])
  await expect(costSummary(page).nth(1)).toHaveText('1,000건당 기준, $0.39 절감')
})

for (const key of ['costSavedUsd', 'costReductionPct'] as const) {
  test(`절감액과 절감률 가운데 ${key}만 없어도 비교 불가로 보여준다`, async ({ page }) => {
    const comparison = { ...increasedDetail.comparison, [key]: null }
    await mockApi(page, { handlers: { [COMPARE]: reply({ ...increasedDetail, comparison }) } })
    await open(page)
    await run(page)
    await expect(costSummary(page)).toHaveText([
      '비교 불가',
      '1,000건당 금액: 기준 방식 $0.39, 개선 방식 $0.41',
    ])
    await expect(value(comparisonSummary(page), '비용')).not.toContainText(/→|%/)
  })
}

test('한쪽 총비용만 없으면 비교 값이 와도 비교 불가로 보여준다', async ({ page }) => {
  // 서버 규칙을 어긴 응답이다. 금액 없이 절감률만 보이지 않아야 한다.
  const optimized = {
    ...increasedDetail.optimized,
    cost: { ...increasedDetail.optimized.cost, totalCostUsd: null },
  }
  await mockApi(page, {
    handlers: { [COMPARE]: reply({ ...increasedDetail, optimized }) },
  })
  await open(page)
  await run(page)
  await expect(costSummary(page)).toHaveText([
    '비교 불가',
    '1,000건당 금액: 기준 방식 $0.39, 개선 방식 —',
  ])
  await expect(value(comparisonSummary(page), '비용')).not.toContainText(/→|%/)
})

test('한쪽 응답 시간이 없으면 비율이 와도 응답 시간은 비교 불가로 보여준다', async ({ page }) => {
  const optimized = { ...faqDetail.optimized, latencyMs: null }
  await mockApi(page, { handlers: { [COMPARE]: reply({ ...faqDetail, optimized }) } })
  await open(page)
  await run(page)
  await expect(value(comparisonSummary(page), '응답 시간')).toHaveText('비교 불가')
})

test('반올림하면 0이 되는 응답 시간 비율은 0.1% 미만으로 보여준다', async ({ page }) => {
  const optimized = { ...c01Detail.optimized, latencyMs: 10165 }
  const comparison = { ...c01Detail.comparison, latencyReductionPct: 0.03 }
  await mockApi(page, {
    handlers: { [COMPARE]: reply({ ...c01Detail, optimized, comparison }) },
  })
  await open(page)
  await run(page)
  await expect(change(page, '응답 시간')).toHaveText([
    '10,168 ms → 10,165 ms',
    '10,168 ms에서 10,165 ms로',
    '0.1% 미만 단축',
  ])
})

test('비용을 계산하지 못한 모델이 있으면 비교 불가와 모델별 내역을 보여준다', async ({ page }) => {
  await mockApi(page, { handlers: { [COMPARE]: reply(unpricedDetail) } })
  await open(page)
  await run(page)
  await expect(costSummary(page)).toHaveText([
    '비교 불가',
    '비용을 계산하지 못한 모델이 있어 절감액을 비교하지 않습니다.',
    '1,000건당 금액: 기준 방식 $0.39, 개선 방식 $0.01 미만 (일부만 반영)',
  ])
  await expect(value(comparisonSummary(page), '비용')).not.toContainText(/→|\d (절감|손해|증가)|%/)
  const baseline = card(page, BASELINE)
  await expect(costTotal(baseline)).toHaveText('$0.39')
  await expect(costRow(baseline, '답변 생성')).toHaveText([
    '답변 생성 gpt-4.1-mini',
    '$0.39',
    '입력 1,800, 출력 200 토큰',
  ])
  const optimized = card(page, OPTIMIZED)
  await expect(costTotal(optimized)).toHaveText('$0.01 미만')
  await expect(costRow(optimized, 'FAQ 판정')).toHaveText([
    'FAQ 판정 gemini-decision-1',
    '비용 미산정',
    '620 토큰',
  ])
  await expect(costRow(optimized, 'FAQ 검색 임베딩')).toHaveText([
    'FAQ 검색 임베딩 text-embedding-3-small',
    '$0.01 미만',
    '입력 24, 출력 0 토큰',
  ])
  const notice = '비용을 계산하지 못한 모델이 있어 총합은 일부만 반영한 값입니다.'
  await expect(optimized.getByText(notice)).toBeVisible()
  await expect(baseline.getByText(notice)).toHaveCount(0)
})

test('계산하지 못한 모델이 있으면 비교 값이 와도 비교 불가로 보여준다', async ({ page }) => {
  // 서버 규칙을 어긴 응답이다. 그대로 보이면 절감률이 부풀려진다.
  const comparison = {
    ...unpricedDetail.comparison,
    costSavedUsd: 0.000389,
    costReductionPct: 99.48849104859335,
  }
  await mockApi(page, { handlers: { [COMPARE]: reply({ ...unpricedDetail, comparison }) } })
  await open(page)
  await run(page)
  await expect(costSummary(page)).toHaveText([
    '비교 불가',
    '비용을 계산하지 못한 모델이 있어 절감액을 비교하지 않습니다.',
    '1,000건당 금액: 기준 방식 $0.39, 개선 방식 $0.01 미만 (일부만 반영)',
  ])
  await expect(value(comparisonSummary(page), '비용')).not.toContainText(/→|%/)
})

test('comparison이 없는 응답도 비교 불가로 보여주고 두 카드를 유지한다', async ({ page }) => {
  await mockApi(page, { handlers: { [COMPARE]: reply({ ...faqDetail, comparison: undefined }) } })
  await open(page)
  await run(page)
  await expect(costSummary(page)).toHaveText([
    '비교 불가',
    '1,000건당 금액: 기준 방식 $0.39, 개선 방식 $0.02',
  ])
  await expect(comparisonSummary(page).locator('dt')).toHaveText(['비용', '응답 시간'])
  await expect(value(comparisonSummary(page), '응답 시간')).toHaveText('비교 불가')
  await expect(comparisonSummary(page).locator('dl')).not.toContainText(/→|%/)
  await expect(costTotal(card(page, BASELINE))).toHaveText('$0.39')
  await expect(costTotal(card(page, OPTIMIZED))).toHaveText('$0.02')
})

test('모델 행이 없는 쪽에는 모델별 내역이 없다고 안내한다', async ({ page }) => {
  const optimized = { ...faqDetail.optimized, cost: { ...faqDetail.optimized.cost, models: [] } }
  await mockApi(page, { handlers: { [COMPARE]: reply({ ...faqDetail, optimized }) } })
  await open(page)
  await run(page)
  const notice = '모델별 내역이 없습니다.'
  await expect(card(page, OPTIMIZED).getByText(notice)).toBeVisible()
  await expect(card(page, BASELINE).getByText(notice)).toHaveCount(0)
})

test('cost 키가 없는 응답은 비용 정보 없음으로 보여주고 생성 LLM 토큰을 남긴다', async ({
  page,
}) => {
  const api = await mockApi(page, { handlers: { [COMPARE]: reply(noCostDetail) } })
  await open(page)
  await run(page)
  await expect(costSummary(page)).toHaveText(['비용 정보 없음'])
  await expect(page.getByText(/1,000건으로 환산한 값/)).toHaveCount(0)
  await expect(change(page, '응답 시간')).toHaveText([
    '8,000 ms → 1,200 ms',
    '8,000 ms에서 1,200 ms로',
    '85% 단축',
  ])
  await expect(comparisonSummary(page)).not.toContainText('생성 LLM 호출')
  for (const [name, tokens] of [
    [BASELINE, '생성 LLM 토큰 2,000 (입력 1,800, 출력 200)'],
    [OPTIMIZED, '생성 LLM 토큰 0 (입력 0, 출력 0)'],
  ] as const) {
    const result = card(page, name)
    await expect(result.getByText('비용 정보 없음', { exact: true })).toBeVisible()
    await expect(result.getByText(tokens, { exact: true })).toBeVisible()
    await expect(costTotal(result)).toHaveCount(0)
  }
  expect(api.of(COMPARE)).toHaveLength(1)
  expect(api.unexpected).toEqual([])
})

test('이력 더 보기는 받은 커서를 그대로 보내고 행을 이어 붙인다', async ({ page }) => {
  const api = await mockApi(page, {
    handlers: {
      [LIST]: (route, url) =>
        reply(url.searchParams.has('cursor') ? secondHistoryPage : firstHistoryPage)(route),
    },
  })
  await open(page)
  await expect(historyButtons(page)).toHaveCount(2)
  await page.getByRole('button', { name: '더 보기', exact: true }).click()
  // 넓은 화면에서는 버튼에 질문만 보인다.
  await expect(historyButtons(page)).toHaveText(
    [question, olderRow.content, secondHistoryPage.content[0]!.content],
    { useInnerText: true },
  )
  await expect(page.getByRole('button', { name: '더 보기', exact: true })).toHaveCount(0)
  expect(api.of(LIST).map((call) => call.query)).toEqual([
    { size: '20' },
    { size: '20', cursor: firstHistoryPage.nextCursor },
  ])
})

test('비용을 받아 둔 이력 행은 다시 조회하지 않고 열며 비교는 실행하지 않는다', async ({
  page,
}) => {
  const api = await mockApi(page)
  await open(page)
  await expect(costBadges(page).first()).toHaveText('94.6% 절감')
  expect(api.of(DETAIL)).toHaveLength(1)
  const row = historyButtons(page).first()
  await row.click()
  await expect(resultPanel(page)).toBeVisible()
  await expect(card(page, OPTIMIZED).getByText(faqDetail.optimized.answer)).toBeVisible()
  await expect(resultTitle(page)).toBeFocused()
  await expect(row).toHaveAttribute('aria-current', 'true')
  await closeButton(page).click()
  await expect(resultPanel(page)).toBeHidden()
  await expect(page.getByRole('article')).toHaveCount(0)
  await expect(row).not.toHaveAttribute('aria-current')
  expect(api.of(DETAIL)).toHaveLength(1)
  expect(api.of(COMPARE)).toHaveLength(0)
  expect(api.unexpected).toEqual([])
})

// 비용 결과가 서로 다른 성공 행이다. 첫 값이 질문이자 행 이름이다.
const costCases = [
  ['절감 질문', faqDetail, '94.6% 절감'],
  ['손해 질문', increasedDetail, '5.4% 손해'],
  [
    '변동 없음 질문',
    {
      ...faqDetail,
      comparison: { ...faqDetail.comparison, costSavedUsd: 0, costReductionPct: 0 },
    },
    '변동 없음',
  ],
  ['비교 불가 질문', unpricedDetail, '비교 불가'],
  ['확인 실패 질문', null, '확인 실패'],
] as const

test('이력 표는 비용 결과를 색과 문구로 구분하고 새로고침하면 다시 조회한다', async ({ page }) => {
  const failedRow = secondHistoryPage.content[0]!
  const rows = costCases.map(([content], index) => ({
    ...historyPage.content[0]!,
    evaluationId: `00000000-0000-4000-8000-00000000000${index}`,
    content,
  }))
  const details = Object.fromEntries(
    costCases.map(([, detail], index) => [
      detailKey(rows[index]!.evaluationId),
      detail ? reply({ ...detail, evaluationId: rows[index]!.evaluationId }) : refuse(500),
    ]),
  )
  const content = [...rows, olderRow, failedRow]
  const api = await mockApi(page, {
    handlers: { [LIST]: reply({ ...historyPage, content }), ...details },
  })
  await open(page)
  await expect(historyTable(page).getByRole('columnheader')).toHaveText([
    '실행 시각 (KST)',
    '비용 결과',
    '질문',
    '개선 방식 응답 경로',
  ])
  const badge = (name: string) =>
    historyTable(page)
      .getByRole('row')
      .filter({ has: page.getByRole('rowheader', { name, exact: true }) })
      .locator('.admin-status')
  for (const [name, , label] of costCases) await expect(badge(name)).toHaveText(label)
  await expect(badge(olderRow.content)).toHaveText('일부 실패')
  await expect(badge(failedRow.content)).toHaveText('실행 실패')
  // 행마다 바뀌는 값이라 읽어 주는 영역에 두지 않는다.
  await expect(
    historyTable(page).locator(
      'xpath=ancestor-or-self::*[@aria-live or @role="status" or @role="alert"]',
    ),
  ).toHaveCount(0)

  // 초록은 절감, 빨강은 손해에만 쓴다.
  const color = (name: string) =>
    badge(name).evaluate((element) => getComputedStyle(element).backgroundColor)
  const neutral = await color('변동 없음 질문')
  for (const name of ['비교 불가 질문', '확인 실패 질문', olderRow.content, failedRow.content]) {
    expect(await color(name)).toBe(neutral)
  }
  expect(await color('손해 질문')).toBe('rgb(247, 232, 232)')
  expect(new Set([neutral, await color('절감 질문'), await color('손해 질문')]).size).toBe(3)
  for (const [index] of costCases.entries()) {
    expect(api.of(detailKey(rows[index]!.evaluationId))).toHaveLength(1)
  }

  await page.getByRole('button', { name: '새로고침', exact: true }).click()
  for (const row of rows) {
    await expect.poll(() => api.of(detailKey(row.evaluationId)).length).toBe(2)
  }
  // 일부 실패와 실행 실패 행은 조회하지 않는다.
  expect(api.unexpected).toEqual([])
  expect(api.of(PARTIAL_DETAIL)).toHaveLength(0)
})

test('비용을 조회하는 중인 행을 열면 같은 응답을 기다리고 열 폭은 그대로다', async ({ page }) => {
  let pending: Route | undefined
  const api = await mockApi(page, {
    handlers: {
      [DETAIL]: (route) => {
        pending = route
      },
    },
  })
  await open(page)
  const badge = costBadges(page).first()
  await expect(badge).toHaveText('확인 중')
  const column = historyTable(page).getByRole('columnheader', { name: '비용 결과', exact: true })
  const widthOf = async (target: Locator) => (await target.boundingBox())!.width
  // 글꼴이 늦게 도착하면 다른 열이 바뀌어 비용 열 폭도 달라진다.
  await page.evaluate(() => document.fonts.ready)
  const before = [await widthOf(badge), await widthOf(column)]

  await historyButtons(page).first().click()
  await expect(resultPanel(page).getByRole('status')).toHaveText('저장된 결과를 불러오는 중입니다.')
  await pending!.fulfill({ json: success(faqDetail) })
  await expect(card(page, BASELINE)).toBeVisible()
  await expect(badge).toHaveText('94.6% 절감')
  expect([await widthOf(badge), await widthOf(column)]).toEqual(before)
  expect(api.of(DETAIL)).toHaveLength(1)
})

test('비용 조회가 403이면 권한 안내로 이동한다', async ({ page }) => {
  await mockApi(page, {
    handlers: {
      [LIST]: reply(specHistoryPage),
      [detailKey(a01Detail.evaluationId)]: refuse(403),
      [detailKey(c01Detail.evaluationId)]: refuse(403),
    },
  })
  await page.goto('/admin/evaluations')
  await expect(page).toHaveURL(/\/403$/)
})

for (const width of [900, 375]) {
  test(`${width}px 폭에서 이력 표는 가로로 밀지 않아도 비용 결과와 질문이 보인다`, async ({
    page,
  }) => {
    // 가장 긴 문구와 긴 질문으로 본다.
    const comparison = {
      ...increasedDetail.comparison,
      costSavedUsd: -1e-9,
      costReductionPct: -0.03,
    }
    await page.setViewportSize({ width, height: 812 })
    await mockApi(page, {
      handlers: {
        [LIST]: reply(longHistoryPage),
        [DETAIL]: reply({ ...increasedDetail, comparison }),
      },
    })
    await open(page)
    const badge = costBadges(page)
    await expect(badge).toHaveText('0.1% 미만 손해')
    await page.evaluate(() => document.fonts.ready)
    const { overflow, left, right } = await page
      .locator('.admin-table-scroll')
      .evaluate((element) => {
        const left = element.getBoundingClientRect().left + element.clientLeft
        return {
          overflow: element.scrollWidth - element.clientWidth,
          left,
          right: left + element.clientWidth,
        }
      })
    expect(overflow).toBe(0)
    const badgeBox = (await badge.boundingBox())!
    expect(badgeBox.x).toBeGreaterThanOrEqual(left)
    // 패널을 여는 버튼이라 읽고 누를 만큼 넓어야 한다.
    const button = (await historyButtons(page).boundingBox())!
    expect(button.x).toBeGreaterThan(badgeBox.x + badgeBox.width)
    expect(button.width).toBeGreaterThanOrEqual(160)
    expect(button.x + button.width).toBeLessThanOrEqual(right)
    // 배지는 질문의 첫 줄과 나란하다.
    const text = historyTable(page).getByText(longHistoryPage.content[0]!.content)
    const firstLine = await text.evaluate((element) => {
      const range = document.createRange()
      range.selectNodeContents(element.firstChild!)
      const line = range.getClientRects()[0]!
      return line.top + line.height / 2
    })
    expect(Math.abs(badgeBox.y + badgeBox.height / 2 - firstLine)).toBeLessThanOrEqual(4)
    // 열이 줄어도 같은 질문을 구분할 시각과 응답 경로는 남고, 그 줄을 눌러도 열린다.
    await expect(historyTable(page).getByRole('columnheader')).toHaveText(['비용 결과', '질문'])
    await expect(historyButtons(page)).toContainText(/ KST, 응답 경로 FAQ$/)
    const route = historyTable(page).getByText('응답 경로 FAQ', { exact: true })
    expect(await route.evaluate((element) => element.getClientRects().length)).toBe(1)
    await route.click()
    await expect(page.getByRole('dialog')).toBeVisible()
  })
}

async function openSpecHistory(page: Page) {
  await mockApi(page, { handlers: { [LIST]: reply(specHistoryPage) } })
  await open(page)
  await expect(
    historyTable(page).getByRole('columnheader', { name: '개선 방식 응답 경로', exact: true }),
  ).toBeVisible()
  await expect(costBadges(page)).toHaveText(['3.8% 절감', '94.5% 절감'])
}

test('A01 이력 상세는 FAQ 채택과 감소, 단축 수치를 보여준다', async ({ page }) => {
  await openSpecHistory(page)
  await historyTable(page).getByRole('button', { name: a01Detail.content, exact: true }).click()
  await expect(change(page, '비용')).toHaveText([
    '$0.88 → $0.05',
    '$0.88에서 $0.05로',
    '94.5% 절감',
  ])
  await expect(costSummary(page).nth(1)).toHaveText('1,000건당 기준, $0.83 절감')
  await expect(change(page, '응답 시간')).toHaveText([
    '4,923 ms → 1,423 ms',
    '4,923 ms에서 1,423 ms로',
    '71.1% 단축',
  ])
  await expect(value(card(page, BASELINE), '응답 경로')).toHaveText('LLM')
  const optimized = card(page, OPTIMIZED)
  await expect(value(optimized, '응답 경로')).toHaveText('FAQ')
  await expect(value(optimized, '판정')).toHaveText('채택')
  await expect(value(optimized, '검색 1위 유사도')).toHaveText('0.8645')
  await expect(value(optimized, '판정 점수')).toHaveText('0.9469')
  await expect(costRow(optimized, 'FAQ 판정')).toHaveText([
    'FAQ 판정 gemini-decision-1',
    '$0.05',
    '480 토큰',
  ])
  await expect(costRow(optimized, 'FAQ 검색 임베딩')).toHaveText([
    'FAQ 검색 임베딩 text-embedding-3-small',
    '$0.01 미만',
    '입력 38, 출력 0 토큰',
  ])
})

test('C01 이력 상세는 후보 없는 탈락과 늘어난 응답 시간을 보여준다', async ({ page }) => {
  await openSpecHistory(page)
  await historyTable(page).getByRole('button', { name: c01Detail.content, exact: true }).click()
  await expect(change(page, '비용')).toHaveText(['$2.09 → $2.01', '$2.09에서 $2.01로', '3.8% 절감'])
  await expect(costSummary(page).nth(1)).toHaveText('1,000건당 기준, $0.08 절감')
  await expect(change(page, '응답 시간')).toHaveText([
    '10,168 ms → 11,570 ms',
    '10,168 ms에서 11,570 ms로',
    '13.8% 증가',
  ])
  const optimized = card(page, OPTIMIZED)
  await expect(value(optimized, '응답 경로')).toHaveText('LLM')
  await expect(value(optimized, '판정')).toHaveText('탈락')
  for (const term of ['검색 1위 유사도', '선택 FAQ', '판정 점수']) {
    await expect(value(optimized, term)).toHaveText('—')
  }
  await expect(value(optimized, 'FAQ 판정 호출 수')).toHaveText('0')
  await expect(costRow(optimized, 'FAQ 판정')).toHaveCount(0)
  await expect(costRow(optimized, '답변 생성')).toHaveText([
    '답변 생성 gpt-4.1-mini',
    '$2.01',
    '입력 3,805, 출력 303 토큰',
  ])
  await expect(costRow(optimized, 'FAQ 검색 임베딩')).toHaveText([
    'FAQ 검색 임베딩 text-embedding-3-small',
    '$0.01 미만',
    '입력 38, 출력 0 토큰',
  ])
  await sourcesToggle(optimized).click()
  await expect(
    optimized.getByText('문서번호 근로기준정책과-202, 답변일 2024-05-14', { exact: true }),
  ).toBeVisible()
})

test('출처는 카드 맨 아래에 접혀 있고 카드마다 키보드로 따로 펼친다', async ({ page }) => {
  await mockApi(page)
  await open(page)
  await historyButtons(page).first().click()
  const baseline = card(page, BASELINE)
  const optimized = card(page, OPTIMIZED)
  for (const scope of [baseline, optimized]) {
    await expect(sourcesToggle(scope)).toHaveText('출처 1건')
    await expect(sourceList(scope)).toBeHidden()
    // 접힌 동안에는 읽어 주지도 않는다.
    await expect(sourceList(scope).getByRole('listitem')).toHaveCount(0)
    expect((await sourcesToggle(scope).boundingBox())!.height).toBeGreaterThanOrEqual(44)
    // 내용이 짧은 카드에서도 카드 바닥에 붙는다.
    const outer = (await scope.boundingBox())!
    const inner = (await scope.locator('details').boundingBox())!
    expect(outer.y + outer.height - (inner.y + inner.height)).toBeLessThanOrEqual(26)
  }

  await sourcesToggle(baseline).focus()
  await page.keyboard.press('Tab')
  await expect(sourcesToggle(optimized)).toBeFocused()

  await sourcesToggle(baseline).focus()
  await page.keyboard.press('Enter')
  await expect(sourceList(baseline).getByRole('listitem')).toHaveCount(1)
  await expect(sourceList(optimized)).toBeHidden()
  await page.keyboard.press('Space')
  await expect(sourceList(baseline)).toBeHidden()

  await sourcesToggle(optimized).focus()
  await page.keyboard.press('Space')
  await expect(sourceList(optimized)).toBeVisible()
  await expect(sourceList(baseline)).toBeHidden()
})

test('다른 이력을 열면 출처는 다시 접힌다', async ({ page }) => {
  await openSpecHistory(page)
  await historyButtons(page).first().click()
  await sourcesToggle(card(page, OPTIMIZED)).click()
  await expect(sourceList(card(page, OPTIMIZED))).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(resultPanel(page)).toBeHidden()

  await historyButtons(page).last().click()
  await expect(resultPanel(page)).toContainText(a01Detail.content)
  await expect(sourceList(card(page, OPTIMIZED))).toBeHidden()
})

// 칠해진 배경이 없으면 뒤에 보이는 조상의 색이다.
const paintedColor = (target: Locator) =>
  target.evaluate((element) => {
    let node: Element | null = element
    while (node && getComputedStyle(node).backgroundColor === 'rgba(0, 0, 0, 0)') {
      node = node.parentElement
    }
    return node ? getComputedStyle(node).backgroundColor : ''
  })
const longAnswer = Array(20).fill(faqDetail.baseline.answer).join('\n')

for (const [name, detail] of [
  ['답변 길이가 달라도', { ...faqDetail, baseline: { ...faqDetail.baseline, answer: longAnswer } }],
  [
    '한쪽이 실패해도',
    { ...partialDetail, baseline: { ...faqDetail.baseline, answer: longAnswer } },
  ],
] as const) {
  test(`${name} 두 카드의 수치 영역은 다른 배경으로 같은 높이에서 시작한다`, async ({ page }) => {
    await mockApi(page, { handlers: { [DETAIL]: reply(detail) } })
    await open(page)
    await historyButtons(page).first().click()
    const starts: number[][] = []
    for (const side of [BASELINE, OPTIMIZED]) {
      const scope = card(page, side)
      await expect(scope.locator(':scope > *')).toHaveCount(4)
      const figures = scope.locator('.eval-card__figures')
      expect(await paintedColor(figures)).not.toBe(
        await paintedColor(scope.locator('.eval-card__reply')),
      )
      // 카드 테두리 안쪽 끝까지 칠하고 위아래에 선을 둔다.
      await expect(figures).toHaveCSS('border-block-start-width', '1px')
      await expect(figures).toHaveCSS('border-block-end-width', '1px')
      // 패널이 밀려 들어오는 중의 좌표에는 부동소수 오차가 있다.
      const outer = (await scope.boundingBox())!.width
      expect((await figures.boundingBox())!.width).toBeCloseTo(outer - 2, 1)
      starts.push([(await figures.boundingBox())!.y, (await sourcesBlock(scope).boundingBox())!.y])
    }
    expect(starts[0]).toEqual(starts[1])
  })
}

for (const [width, columns] of [
  [720, 2],
  [700, 1],
] as const) {
  test(`${width}px 폭의 패널에서 두 카드는 ${columns}열이다`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 })
    await mockApi(page)
    await open(page)
    await historyButtons(page).first().click()
    const baseline = (await card(page, BASELINE).boundingBox())!
    const optimized = (await card(page, OPTIMIZED).boundingBox())!
    if (columns === 2) expect(optimized.y).toBe(baseline.y)
    else expect(optimized.y).toBeGreaterThan(baseline.y + baseline.height)
  })
}

test('이력 상세를 받는 동안 닫으면 늦은 응답이 패널을 다시 열지 않는다', async ({ page }) => {
  let pending: Route | undefined
  await mockApi(page, {
    handlers: {
      [PARTIAL_DETAIL]: (route) => {
        pending = route
      },
    },
  })
  await open(page)
  const row = historyButtons(page).last()
  await row.click()
  await expect.poll(() => pending).toBeDefined()
  const panel = resultPanel(page)
  const status = panel.getByRole('status')
  await expect(status).toHaveText('저장된 결과를 불러오는 중입니다.')
  await expect(status.locator('xpath=ancestor-or-self::*[@aria-busy="true"]')).toHaveCount(0)
  await expect(panel.locator('[aria-busy="true"]')).toHaveCount(1)
  await expect(resultTitle(page)).toBeFocused()

  const canceled = page.waitForEvent('requestfailed', (request) =>
    request.url().endsWith(olderRow.evaluationId),
  )
  await closeButton(page).click()
  await canceled
  // 취소된 요청이라 응답을 넣지 못할 수 있다.
  await pending!.fulfill({ json: success(olderDetail) }).catch(() => {})
  await expect(panel).toBeHidden()
  await expect(page.getByRole('article')).toHaveCount(0)
  await expect(row).not.toHaveAttribute('aria-current')
  await expect(row).toBeFocused()
})

test('이력 상세 조회가 실패하면 패널에서 같은 이력을 다시 연다', async ({ page }) => {
  let attempts = 0
  const api = await mockApi(page, {
    handlers: {
      [PARTIAL_DETAIL]: (route) =>
        ++attempts === 1 ? refuse(500)(route) : reply(olderDetail)(route),
    },
  })
  await open(page)
  const row = historyButtons(page).last()
  await row.click()
  const panel = resultPanel(page)
  await expect(panel.getByRole('alert')).toContainText(
    '저장된 결과를 불러오지 못했습니다. 다시 시도해 주세요.',
  )
  await expect(row).toHaveAttribute('aria-current', 'true')
  await panel.getByRole('button', { name: '다시 시도', exact: true }).click()
  await expect(card(page, BASELINE)).toBeVisible()
  await expect(resultTitle(page)).toBeFocused()
  await expect(panel.getByRole('alert')).toHaveCount(0)
  await closeButton(page).click()
  await expect(row).toBeFocused()
  expect(api.of(PARTIAL_DETAIL)).toHaveLength(2)
})

test('이력 상세 조회가 403이면 패널 없이 권한 안내로 이동한다', async ({ page }) => {
  await mockApi(page, { handlers: { [PARTIAL_DETAIL]: refuse(403) } })
  await open(page)
  await historyButtons(page).last().click()
  await expect(page).toHaveURL(/\/403$/)
  await expect(page.locator('dialog')).toHaveCount(0)
})

test('이력 더 보기가 실패해도 새로고침으로 첫 페이지를 다시 받는다', async ({ page }) => {
  const api = await mockApi(page, {
    handlers: {
      [LIST]: (route, url) =>
        url.searchParams.has('cursor') ? refuse(500)(route) : reply(firstHistoryPage)(route),
    },
  })
  await open(page)
  await page.getByRole('button', { name: '더 보기', exact: true }).click()
  await expect(page.getByRole('button', { name: '다시 시도', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '새로고침', exact: true }).click()
  await expect.poll(() => api.of(LIST).length).toBe(3)
  expect(api.of(LIST)[2]!.query).toEqual({ size: '20' })
})

test('이력이 없으면 안내를 보여준다', async ({ page }) => {
  await mockApi(page, { handlers: { [LIST]: reply(emptyHistoryPage) } })
  await open(page)
  await expect(page.getByText('아직 비교 이력이 없습니다.')).toBeVisible()
  await expect(historyTable(page)).toHaveCount(0)
})

test('400이면 서버의 필드 오류를 해당 입력에 연결해 보여준다', async ({ page }) => {
  const api = await mockApi(page, { handlers: { [COMPARE]: refuse(400) } })
  await open(page)
  await run(page)
  await expect(page.getByText('서버가 거절한 질문입니다.')).toBeVisible()
  // 고를 입력이 없는 roomId 오류 문구는 그대로 보여주지 않는다.
  await expect(page.getByText('must not be null')).toHaveCount(0)
  await expect(
    page.getByText('입력값을 확인해 주세요. 질문 길이를 확인해 주세요.', { exact: true }),
  ).toBeVisible()
  await expect(questionBox(page)).toHaveAttribute('aria-invalid', 'true')
  await expect(questionBox(page)).toHaveAccessibleDescription(/서버가 거절한 질문입니다/)
  expect(api.of(COMPARE)).toHaveLength(1)
})

test('2,000자를 넘기면 오류를 보이고 실행할 수 없다', async ({ page }) => {
  const api = await mockApi(page)
  await open(page)
  await questionBox(page).fill('가'.repeat(2001))
  await expect(page.getByText('2,001 / 2,000')).toBeVisible()
  await expect(page.getByRole('alert')).toHaveText('질문은 2,000자 이내로 입력해 주세요.')
  await expect(questionBox(page)).toHaveAttribute('aria-invalid', 'true')
  await expect(runButton(page)).toBeDisabled()
  expect(api.of(COMPARE)).toHaveLength(0)
})

test('이력 조회가 403이면 권한 안내로 이동한다', async ({ page }) => {
  await mockApi(page, { handlers: { [LIST]: refuse(403) } })
  await page.goto('/admin/evaluations')
  await expect(page).toHaveURL(/\/403$/)
})

test('비교 실행이 FORBIDDEN이면 권한 안내로 이동한다', async ({ page }) => {
  await mockApi(page, { handlers: { [COMPARE]: refuse(403) } })
  await open(page)
  await run(page)
  await expect(page).toHaveURL(/\/403$/)
})

for (const [status, body] of [
  [403, roomForbidden],
  [404, roomNotFound],
] as const) {
  test(`비교 실행이 ${body.errorCode}면 화면에 남아 다시 실행을 안내한다`, async ({ page }) => {
    const api = await mockApi(page, { handlers: { [COMPARE]: answer(status, body) } })
    await open(page)
    await run(page)
    await expect(page.getByRole('alert')).toHaveText(
      '비교를 시작하지 못했습니다. 다시 실행해 주세요.',
    )
    await expect(page).toHaveURL(/\/admin\/evaluations$/)
    await expect(runButton(page)).toBeFocused()
    expect(api.of(ROOMS)).toHaveLength(1)
    expect(api.of(COMPARE)).toHaveLength(1)
  })
}

test('이력 상세가 EVALUATION_NOT_FOUND면 패널에 안내만 보이고 목록을 새로 받는다', async ({
  page,
}) => {
  let listRequests = 0
  const api = await mockApi(page, {
    handlers: {
      [LIST]: (route) =>
        reply(
          ++listRequests === 1
            ? historyPage
            : { ...historyPage, content: [historyPage.content[0]] },
        )(route),
      [detailKey(olderRow.evaluationId)]: answer(404, evaluationNotFound),
    },
  })
  await open(page)
  await historyButtons(page).first().click()
  await expect(card(page, BASELINE)).toBeVisible()
  await closeButton(page).click()
  await historyButtons(page).last().click()
  const panel = resultPanel(page)
  await expect(panel.getByRole('alert')).toHaveText(
    '이력을 찾을 수 없습니다. 이력 목록을 다시 불러옵니다.',
  )
  await expect(panel.getByRole('button', { name: '다시 시도', exact: true })).toHaveCount(0)
  await expect(page.getByRole('article')).toHaveCount(0)
  await expect.poll(() => api.of(LIST).length).toBe(2)
  // 누른 행이 목록에서 사라졌으므로 이력 제목으로 돌아간다.
  await expect(historyButtons(page)).toHaveCount(1)
  await closeButton(page).click()
  await expect(historyHeading(page)).toBeFocused()
})

test('비교 실행의 404에 errorCode가 없으면 배포 상태를 안내한다', async ({ page }) => {
  const api = await mockApi(page, {
    handlers: { [COMPARE]: (route) => route.fulfill({ status: 404, body: '' }) },
  })
  await open(page)
  await run(page)
  await expect(page.getByRole('alert')).toHaveText(
    '답변 비교 API를 찾을 수 없습니다. 서버 배포 상태를 확인해 주세요.',
  )
  await expect(runButton(page)).toBeEnabled()
  expect(api.of(ROOMS)).toHaveLength(1)
})

test('상담이 없으면 비교를 보내지 않고 상담 화면 링크를 안내한다', async ({ page }) => {
  const api = await mockApi(page, {
    handlers: {
      [ROOMS]: reply({ ...roomsPage, content: [], totalElements: 0, totalPages: 0 }),
    },
  })
  await open(page)
  await run(page)
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('비교하려면 상담이 하나 이상 필요합니다.')
  await expect(alert.getByRole('link', { name: '상담 화면으로 이동' })).toHaveAttribute(
    'href',
    '/chat',
  )
  await expect(runButton(page)).toBeFocused()
  await expect(resultPanel(page)).toBeHidden()
  expect(api.of(COMPARE)).toHaveLength(0)
  expect(api.unexpected).toEqual([])
})

test('상담방 조회가 실패하면 비교를 보내지 않고 다시 실행하면 보낸다', async ({ page }) => {
  let roomRequests = 0
  const api = await mockApi(page, {
    handlers: {
      [ROOMS]: (route) => (++roomRequests === 1 ? refuse(500)(route) : reply(roomsPage)(route)),
    },
  })
  await open(page)
  await run(page)
  await expect(page.getByRole('alert')).toHaveText(
    '비교를 시작하지 못했습니다. 다시 실행해 주세요.',
  )
  await expect(runButton(page)).toBeFocused()
  expect(api.of(COMPARE)).toHaveLength(0)
  await runButton(page).press('Enter')
  await expect(card(page, BASELINE)).toBeVisible()
  expect(api.of(ROOMS)).toHaveLength(2)
  expect(api.of(COMPARE)).toHaveLength(1)
})

test('비교 실행이 401이면 토큰을 재발급한 뒤 한 번만 다시 보낸다', async ({ page }) => {
  let compareRequests = 0
  const api = await mockApi(page, {
    handlers: {
      [COMPARE]: (route) => {
        compareRequests += 1
        if (compareRequests === 1) {
          return route.fulfill({ status: 401, json: { success: false, errorCode: 'UNAUTHORIZED' } })
        }
        return reply(faqDetail)(route)
      },
    },
  })
  await open(page)
  const sent: string[] = []
  page.on('request', (request) => {
    const key = `${request.method()} ${new URL(request.url()).pathname}`
    if (key === COMPARE || key === 'POST /api/v1/auth/refresh') sent.push(key)
  })
  await run(page)
  await expect(card(page, OPTIMIZED).getByText(faqDetail.optimized.answer)).toBeVisible()
  await expect.poll(() => api.of(LIST).length).toBe(2)
  expect(sent).toEqual([COMPARE, 'POST /api/v1/auth/refresh', COMPARE])
  const body = { roomId: room.roomId, content: question }
  expect(api.of(COMPARE).map((call) => call.body)).toEqual([body, body])
})

test('500이면 저장 여부를 단정하지 않고 이력 확인을 안내한다', async ({ page }) => {
  const api = await mockApi(page, { handlers: { [COMPARE]: refuse(500) } })
  await open(page)
  await run(page)
  await expect(page.getByRole('alert')).toHaveText(
    '비교 결과를 확인하지 못했습니다. 저장됐는지 알 수 없으니 내 비교 이력을 새로고침해 확인해 주세요.',
  )
  await page.getByRole('button', { name: '새로고침', exact: true }).click()
  await expect.poll(() => api.of(LIST).length).toBe(2)
  expect(api.of(COMPARE)).toHaveLength(1)
})

test('비교 중 연결이 끊기면 안내하고 다시 보내지 않는다', async ({ page }) => {
  const api = await mockApi(page, { handlers: { [COMPARE]: (route) => route.abort() } })
  await open(page)
  await run(page)
  await expect(page.getByRole('alert')).toHaveText(
    '서버에 연결하지 못했습니다. 비교가 저장됐는지 알 수 없으니 내 비교 이력을 새로고침해 확인해 주세요.',
  )
  await expect(runButton(page)).toBeEnabled()
  expect(api.of(COMPARE)).toHaveLength(1)
})

test('관리자가 아니면 권한 안내로 가고 관리자 API를 부르지 않는다', async ({ page }) => {
  const api = await mockApi(page, { role: 'USER' })
  await page.goto('/admin/evaluations')
  await expect(page).toHaveURL(/\/403$/)
  expect(api.of(LIST)).toHaveLength(0)
  expect(api.of(ROOMS)).toHaveLength(0)
})

test('통계 화면 사이드바의 답변 비교 링크로 이동한다', async ({ page }) => {
  const api = await mockApi(page, {
    handlers: {
      'GET /api/v1/admin/metrics/summary': reply(summary),
      'GET /api/v1/admin/metrics/requests': (route, url) =>
        reply(requestsPage(Object.fromEntries(url.searchParams)))(route),
    },
  })
  await page.goto('/admin')
  await page.getByRole('link', { name: '답변 비교', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/evaluations$/)
  await expect(page.getByRole('heading', { level: 1, name: '답변 비교' })).toBeFocused()
  await expect(page.getByRole('link', { name: '답변 비교', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await page.getByRole('link', { name: '관리자 통계', exact: true }).click()
  await expect(page).toHaveURL(/\/admin$/)
  expect(api.unexpected).toEqual([])
})

test('375px 폭에서 긴 내용이 있어도 가로로 넘치지 않는다', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await mockApi(page, {
    handlers: {
      [LIST]: reply(longHistoryPage),
      [COMPARE]: reply(longDetail),
    },
  })
  await open(page)
  await run(page)
  const baseline = (await card(page, BASELINE).boundingBox())!
  const optimized = (await card(page, OPTIMIZED).boundingBox())!
  expect(optimized.y).toBeGreaterThan(baseline.y + baseline.height)
  await expect(historyButtons(page)).toHaveCount(1)
  const longModel = longDetail.optimized.cost.models[0] as { model: string }
  await expect(card(page, OPTIMIZED).locator('.eval-cost__name')).toHaveText([
    `FAQ 판정 ${longModel.model}`,
    'FAQ 검색 임베딩 text-embedding-3-small',
  ])
  await expect(costSummary(page).first()).toBeVisible()
  for (const name of [BASELINE, OPTIMIZED]) {
    await sourcesToggle(card(page, name)).click()
    await expect(sourceList(card(page, name))).toBeVisible()
  }
  expect(
    await comparisonSummary(page).evaluate((element) => element.scrollWidth <= element.clientWidth),
  ).toBe(true)
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true)
  expect(
    await card(page, OPTIMIZED).evaluate((element) => element.scrollWidth <= element.clientWidth),
  ).toBe(true)
  await page.screenshot({
    path: testInfo.outputPath('admin-evaluation-mobile.png'),
    fullPage: true,
    animations: 'disabled',
  })
})

test('키보드만으로 질문 입력, 실행, 이력 선택을 한다', async ({ page }) => {
  const api = await mockApi(page)
  await open(page)
  await expect(historyButtons(page)).toHaveCount(2)
  const focusedOutline = () =>
    page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle)
  async function tabTo(target: Locator) {
    for (let step = 0; step < 30; step += 1) {
      if (await target.evaluate((element) => element === document.activeElement)) break
      await page.keyboard.press('Tab')
    }
    await expect(target).toBeFocused()
    expect(await focusedOutline()).toBe('solid')
  }

  await tabTo(questionBox(page))
  await page.keyboard.type(question)
  await tabTo(runButton(page))
  await page.keyboard.press('Enter')
  await expect(card(page, BASELINE)).toBeVisible()
  await expect(resultTitle(page)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(resultPanel(page)).toBeHidden()
  await expect(runButton(page)).toBeFocused()
  await tabTo(historyButtons(page).first())
  await page.keyboard.press('Enter')
  await expect(resultTitle(page)).toBeFocused()
  await expect(card(page, BASELINE)).toBeVisible()
  expect(api.of(COMPARE)).toHaveLength(1)
  expect(api.of(DETAIL)).toHaveLength(1)
})

test('비교를 실행하면 기다리는 동안은 폼 안내에, 끝나면 패널 제목에 초점이 있다', async ({
  page,
}) => {
  let pending: Route | undefined
  await mockApi(page, {
    handlers: {
      [COMPARE]: (route) => {
        pending = route
      },
    },
  })
  await open(page)
  await questionBox(page).fill(question)

  await runButton(page).press('Enter')
  await expect(runNotice(page)).toBeFocused()
  await expect.poll(() => pending).toBeDefined()
  await pending!.fulfill({ json: success(faqDetail) })
  await expect(card(page, BASELINE)).toBeVisible()
  await expect(resultTitle(page)).toBeFocused()

  await closeButton(page).press('Enter')
  await expect(runButton(page)).toBeFocused()
})

test('비교가 실패로 끝나면 초점을 실행 버튼으로 돌려준다', async ({ page }) => {
  let pending: Route | undefined
  await mockApi(page, {
    handlers: {
      [COMPARE]: (route) => {
        pending = route
      },
    },
  })
  await open(page)
  await questionBox(page).fill(question)

  await runButton(page).press('Enter')
  await expect(runNotice(page)).toBeFocused()
  await expect.poll(() => pending).toBeDefined()
  await refuse(500)(pending!)
  await expect(runButton(page)).toBeFocused()
  await expect(resultPanel(page)).toBeHidden()
})

test('이력 다시 시도 뒤에는 초점을 내 비교 이력 제목으로 옮긴다', async ({ page }) => {
  let pending: Route | undefined
  let attempts = 0
  await mockApi(page, {
    handlers: {
      [LIST]: (route) => {
        if (++attempts === 1) return refuse(500)(route)
        pending = route
      },
    },
  })
  await open(page)
  const heading = page.getByRole('heading', { level: 2, name: '내 비교 이력', exact: true })

  await page.getByRole('button', { name: '다시 시도', exact: true }).press('Enter')
  await expect(heading).toBeFocused()
  await expect.poll(() => pending).toBeDefined()
  await pending!.fulfill({ json: success(historyPage) })
  await expect(historyButtons(page)).toHaveCount(2)
  await expect(heading).toBeFocused()
})

test('이력 더 보기로 마지막 쪽을 받으면 새 첫 행으로 초점을 옮긴다', async ({ page }) => {
  await mockApi(page, {
    handlers: {
      [LIST]: (route, url) =>
        reply(url.searchParams.has('cursor') ? secondHistoryPage : firstHistoryPage)(route),
    },
  })
  await open(page)
  await page.getByRole('button', { name: '더 보기', exact: true }).press('Enter')
  await expect(historyButtons(page)).toHaveCount(3)
  await expect(historyButtons(page).nth(2)).toBeFocused()
})

test('결과 패널을 닫으면 초점을 누른 이력 버튼으로 돌려준다', async ({ page }) => {
  await mockApi(page)
  await open(page)
  const row = historyButtons(page).first()
  await row.click()
  await expect(card(page, BASELINE)).toBeVisible()

  await closeButton(page).press('Enter')
  await expect(page.getByRole('article')).toHaveCount(0)
  await expect(row).toBeFocused()
})

test('결과 패널은 Esc와 배경 클릭으로 닫고 안쪽 클릭에는 열려 있다', async ({ page }) => {
  await mockApi(page)
  await open(page)
  await expect(page.locator('main h2')).toHaveText(['새 비교', '내 비교 이력'])
  const row = historyButtons(page).first()
  const panel = resultPanel(page)
  const body = panel.locator('.eval-result__body')
  await row.click()
  await expect(card(page, BASELINE)).toBeVisible()
  // 슬라이드가 끝나면 오른쪽 끝에 붙은 전체 높이 패널이다.
  await expect.poll(() => panel.boundingBox()).toEqual({ x: 440, y: 0, width: 920, height: 860 })

  const asked = panel.getByText(question, { exact: true })
  await resultTitle(page).click()
  await asked.click()
  // 안에서 끌기 시작해 배경에서 놓은 것은 배경 클릭이 아니다.
  const text = (await asked.boundingBox())!
  await page.mouse.move(text.x + 5, text.y + 5)
  await page.mouse.down()
  await page.mouse.move(100, text.y + 5)
  await page.mouse.up()
  await expect(panel).toBeVisible()

  await body.evaluate((element) => element.scrollTo(0, element.scrollHeight))
  expect(await body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  await expect(closeButton(page)).toBeInViewport()

  await page.mouse.click(100, 400)
  await expect(panel).toBeHidden()
  await expect(row).not.toHaveAttribute('aria-current')
  await expect(row).toBeFocused()

  await row.click()
  await expect(card(page, BASELINE)).toBeVisible()
  expect(await body.evaluate((element) => element.scrollTop)).toBe(0)
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  await expect(row).toBeFocused()

  // cancel 없이 닫혀도 선택 표시와 초점을 맞추고 다시 열 수 있다.
  await row.click()
  await expect(panel).toBeVisible()
  await panel.evaluate((element) => (element as HTMLDialogElement).close())
  await expect(row).not.toHaveAttribute('aria-current')
  await expect(row).toBeFocused()
  await row.click()
  await expect(panel).toBeVisible()
})

test('375px 폭에서 결과 패널은 화면을 채우고 가로로 넘치지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await mockApi(page, {
    handlers: { [LIST]: reply(longHistoryPage), [DETAIL]: reply(longDetail) },
  })
  await open(page)
  await historyButtons(page).first().click()
  await expect(card(page, BASELINE)).toBeVisible()
  const panel = resultPanel(page)
  await expect.poll(() => panel.boundingBox()).toEqual({ x: 0, y: 0, width: 375, height: 812 })
  for (const name of [BASELINE, OPTIMIZED]) {
    await sourcesToggle(card(page, name)).click()
    await expect(sourceList(card(page, name))).toBeVisible()
  }
  for (const area of [panel, panel.locator('.eval-result__body')]) {
    expect(await area.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
  }
  await expect(closeButton(page)).toBeInViewport()
})

test('결과 패널은 밀려 나오고, 동작 줄이기를 켜면 전환이 없다', async ({ page }) => {
  await mockApi(page)
  await open(page)
  await historyButtons(page).first().click()
  const panel = resultPanel(page)
  await expect(panel).toBeVisible()
  const transition = () =>
    panel.evaluate((element) => ({
      panel: getComputedStyle(element).transitionProperty,
      behavior: getComputedStyle(element).transitionBehavior,
      backdrop: getComputedStyle(element, '::backdrop').transitionProperty,
    }))
  // display와 overlay를 늦춰야 닫힐 때도 밀려 나간다.
  expect(await transition()).toEqual({
    panel: 'translate, display, overlay',
    behavior: 'normal, allow-discrete, allow-discrete',
    backdrop: 'opacity, display, overlay',
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  expect(await transition()).toMatchObject({ panel: 'none', backdrop: 'none' })
})

test('개발 미리보기는 백엔드 호출 없이 시나리오 결과를 보여준다', async ({ page }) => {
  const requests: string[] = []
  await page.route('**/api/v1/**', async (route) => {
    requests.push(route.request().url())
    await route.abort()
  })
  await page.goto('/dev/admin/evaluations?scenario=partial')
  await expect(page.getByText('모의 데이터', { exact: true })).toBeVisible()
  await questionBox(page).fill(question)
  await runButton(page).click()
  await expect(value(card(page, OPTIMIZED), '오류 코드')).toBeVisible()
  await expect(card(page, BASELINE).getByText('[목업]').first()).toBeVisible()
  await expect(page.getByRole('link', { name: '관리자 통계', exact: true })).toHaveAttribute(
    'href',
    '/dev/admin',
  )
  expect(requests).toEqual([])
})

test('개발 미리보기는 비용 시나리오를 구분해 보여준다', async ({ page }) => {
  for (const [scenario, expected] of [
    ['nocost', '비용 정보 없음'],
    ['costup', '$0.39 → $0.41'],
    ['unpriced', '비교 불가'],
  ] as const) {
    await page.goto(`/dev/admin/evaluations?scenario=${scenario}`)
    await questionBox(page).fill(question)
    await runButton(page).click()
    await expect(value(comparisonSummary(page), '비용')).toContainText(expected)
  }
})

test('375px 폭에서 금액이 커도 비교 요약이 넘치지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await mockApi(page, { handlers: { [COMPARE]: reply(largeCostDetail) } })
  await open(page)
  await run(page)
  await expect(costSummary(page).first()).toContainText('$1,234.50 → $987.65')
  await expect(costSummary(page).first()).toContainText('20% 절감')
  expect(
    await comparisonSummary(page).evaluate((element) => element.scrollWidth <= element.clientWidth),
  ).toBe(true)
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true)
})
