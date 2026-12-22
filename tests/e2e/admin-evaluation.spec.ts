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
  longDetail,
  longHistoryPage,
  longRoomsPage,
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
    [DETAIL]: reply(faqDetail),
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

const roomSelect = (page: Page) => page.getByRole('combobox', { name: '상담방', exact: true })
const questionBox = (page: Page) => page.getByRole('textbox', { name: '질문', exact: true })
const runButton = (page: Page) => page.getByRole('button', { name: '비교 실행', exact: true })
const card = (page: Page, name: string) => page.getByRole('article', { name, exact: true })
const comparisonSummary = (page: Page) =>
  page.getByRole('region', { name: '비교 요약', exact: true })
const historyTable = (page: Page) => page.getByRole('table', { name: '내 비교 이력', exact: true })
const historyButtons = (page: Page) => historyTable(page).getByRole('button')
const value = (scope: Locator, term: string) =>
  scope
    .locator('dt', { hasText: new RegExp(`^${term.replace(/[()]/g, '\\$&')}$`) })
    .locator('xpath=following-sibling::dd')

async function open(page: Page) {
  await page.goto('/admin/evaluations')
  await expect(page.getByRole('heading', { level: 1, name: '답변 비교' })).toBeVisible()
}

async function run(page: Page, content = question) {
  await roomSelect(page).selectOption(String(room.roomId))
  await questionBox(page).fill(content)
  await runButton(page).click()
}

test('FAQ 채택 결과를 두 카드와 요약으로 보여주고 비교 요청을 한 번만 보낸다', async ({ page }) => {
  const api = await mockApi(page)
  await open(page)
  await expect(historyButtons(page)).toHaveCount(2)
  await run(page, `  ${question}  \n`)

  const baseline = card(page, BASELINE)
  const optimized = card(page, OPTIMIZED)
  await expect(baseline.getByText(faqDetail.baseline.answer)).toBeVisible()
  await expect(optimized.getByText(faqDetail.optimized.answer)).toBeVisible()
  await expect(value(baseline, '응답 경로')).toHaveText('LLM')
  await expect(value(baseline, '응답 시간')).toHaveText('8,000 ms')
  await expect(value(baseline, '생성 LLM 호출 수')).toHaveText('2')
  await expect(value(baseline, '생성 LLM 토큰')).toHaveText('2,000')
  await expect(value(baseline, '입력 토큰')).toHaveText('1,800')
  await expect(value(baseline, '출력 토큰')).toHaveText('200')
  await expect(baseline.getByRole('heading', { name: 'FAQ 지표' })).toHaveCount(0)
  await expect(baseline.getByText(faqDetail.baseline.sources[0]!.title)).toBeVisible()
  await expect(baseline.getByText(/문서번호|답변일/)).toHaveCount(0)
  await expect(value(optimized, '응답 경로')).toHaveText('FAQ')
  await expect(value(optimized, '생성 LLM 토큰')).toHaveText('0')
  await expect(value(optimized, '검색 1위 유사도')).toHaveText('0.8645')
  await expect(value(optimized, '선택 FAQ')).toHaveText('#19')
  await expect(value(optimized, '판정')).toHaveText('채택')
  await expect(value(optimized, '판정 점수')).toHaveText('0.9500')
  await expect(value(optimized, 'FAQ 판정 호출 수')).toHaveText('1')
  await expect(value(optimized, 'FAQ 판정 토큰')).toHaveText('620')
  await expect(value(optimized, 'FAQ 검색 임베딩 토큰')).toHaveText('24')
  await expect(value(comparisonSummary(page), '생성 LLM 호출')).toHaveText('2회 감소')
  await expect(value(comparisonSummary(page), '생성 LLM 토큰 (참고)')).toHaveText('100% 감소')
  await expect(value(comparisonSummary(page), '응답 시간')).toHaveText('85% 단축')
  await expect(comparisonSummary(page)).toContainText(
    '생성 LLM이 보고한 토큰을 기준으로 계산한 참고값입니다.',
  )
  const result = page.getByRole('region', { name: '비교 결과', exact: true })
  await expect(result.getByText(question, { exact: true })).toBeVisible()
  await expect(result.getByText('12. 22. 12:00:00', { exact: true })).toBeVisible()
  await expect(page.getByText('이력에서 불러온 결과')).toHaveCount(0)

  const left = (await baseline.boundingBox())!
  const right = (await optimized.boundingBox())!
  expect(right.y).toBe(left.y)
  expect(right.x).toBeGreaterThan(left.x + left.width)

  await expect.poll(() => api.of(LIST).length).toBe(2)
  expect(api.of(LIST)[1]!.query).toEqual({ size: '20' })
  expect(api.of(COMPARE).map((call) => call.body)).toEqual([
    { roomId: room.roomId, content: question },
  ])
  expect(api.unexpected).toEqual([])
})

test('실행 중에는 입력과 버튼이 잠기고 로딩 표시가 하나만 보인다', async ({ page }) => {
  let pending: Route | undefined
  await mockApi(page, {
    handlers: {
      [ROOMS]: reply({ ...roomsPage, totalElements: 22, totalPages: 2 }),
      [LIST]: reply(firstHistoryPage),
      [COMPARE]: (route) => {
        pending = route
      },
    },
  })
  await open(page)
  await historyButtons(page).first().click()
  await expect(card(page, BASELINE)).toBeVisible()
  await run(page)
  await expect.poll(() => pending).toBeDefined()

  // 상시 status는 비어 있으므로 글이 있는 것만 센다.
  const status = page.getByRole('status').filter({ hasText: /\S/ })
  await expect(status).toHaveCount(1)
  await expect(status).toContainText('최대 2분 30초')
  await expect(status.locator('xpath=ancestor-or-self::*[@aria-busy="true"]')).toHaveCount(0)
  await expect(page.getByRole('article')).toHaveCount(0)
  await expect(roomSelect(page)).toBeDisabled()
  await expect(questionBox(page)).toBeDisabled()
  await expect(runButton(page)).toBeDisabled()
  const controls = [
    page.getByRole('button', { name: '상담방 더 보기', exact: true }),
    page.getByRole('button', { name: '더 보기', exact: true }),
    page.getByRole('button', { name: '새로고침', exact: true }),
    historyButtons(page).first(),
    historyButtons(page).last(),
  ]
  for (const control of controls) await expect(control).toBeDisabled()

  await pending!.fulfill({ json: success(faqDetail) })
  await expect(card(page, BASELINE)).toBeVisible()
  await expect(status).toHaveCount(0)
  await expect(roomSelect(page)).toBeEnabled()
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
  await expect(page.getByText('일부 실패', { exact: true }).first()).toBeVisible()
  await expect(comparisonSummary(page).locator('dd')).toHaveText(['—', '—', '—'])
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
    await expect(value(failed, '생성 LLM 토큰')).toHaveText('—')
    await expect(failed.getByText('출처가 없습니다.')).toBeVisible()
  }
  await expect(comparisonSummary(page).locator('dd')).toHaveText(['—', '—', '—'])
})

test('측정하지 못한 토큰은 —, 실제 0은 0으로 구분해 보여준다', async ({ page }) => {
  await mockApi(page, { handlers: { [COMPARE]: reply(unmeasuredDetail) } })
  await open(page)
  await run(page)
  const optimized = card(page, OPTIMIZED)
  await expect(value(optimized, '생성 LLM 호출 수')).toHaveText('0')
  await expect(value(optimized, '입력 토큰')).toHaveText('0')
  await expect(value(optimized, '출력 토큰')).toHaveText('—')
  await expect(value(optimized, '생성 LLM 토큰')).toHaveText('—')
  await expect(value(optimized, 'FAQ 판정 토큰')).toHaveText('—')
  await expect(value(optimized, 'FAQ 검색 임베딩 토큰')).toHaveText('0')
  const baseline = card(page, BASELINE)
  await expect(value(baseline, '입력 토큰')).toHaveText('—')
  await expect(value(baseline, '출력 토큰')).toHaveText('200')
  await expect(value(baseline, '생성 LLM 토큰')).toHaveText('—')
  await expect(value(comparisonSummary(page), '생성 LLM 토큰 (참고)')).toHaveText('—')
})

test('음수 비교 수치는 증가로 보여준다', async ({ page }) => {
  await mockApi(page, { handlers: { [COMPARE]: reply(increasedDetail) } })
  await open(page)
  await run(page)
  await expect(comparisonSummary(page).locator('dd')).toHaveText([
    '1회 증가',
    '25% 증가',
    '40% 증가',
  ])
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
  await expect(historyButtons(page)).toHaveText([
    question,
    olderRow.content,
    secondHistoryPage.content[0]!.content,
  ])
  await expect(page.getByRole('button', { name: '더 보기', exact: true })).toHaveCount(0)
  expect(api.of(LIST).map((call) => call.query)).toEqual([
    { size: '20' },
    { size: '20', cursor: firstHistoryPage.nextCursor },
  ])
})

test('이력 행을 선택하면 저장된 상세만 조회하고 비교는 실행하지 않는다', async ({ page }) => {
  const api = await mockApi(page)
  await open(page)
  const row = historyButtons(page).first()
  await row.click()
  await expect(card(page, OPTIMIZED).getByText(faqDetail.optimized.answer)).toBeVisible()
  await expect(page.getByText('이력에서 불러온 결과')).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: '비교 결과' })).toBeFocused()
  await expect(row).toHaveAttribute('aria-current', 'true')
  await page.getByRole('button', { name: '닫기', exact: true }).click()
  await expect(page.getByRole('article')).toHaveCount(0)
  await expect(row).not.toHaveAttribute('aria-current')
  expect(api.of(DETAIL)).toHaveLength(1)
  expect(api.of(COMPARE)).toHaveLength(0)
  expect(api.unexpected).toEqual([])
})

async function openSpecHistory(page: Page) {
  await mockApi(page, {
    handlers: {
      [LIST]: reply(specHistoryPage),
      [detailKey(a01Detail.evaluationId)]: reply(a01Detail),
      [detailKey(c01Detail.evaluationId)]: reply(c01Detail),
    },
  })
  await open(page)
  await expect(
    historyTable(page).getByRole('columnheader', { name: '개선 방식 응답 경로', exact: true }),
  ).toBeVisible()
}

test('A01 이력 상세는 FAQ 채택과 감소, 단축 수치를 보여준다', async ({ page }) => {
  await openSpecHistory(page)
  await historyTable(page).getByRole('button', { name: a01Detail.content, exact: true }).click()
  await expect(comparisonSummary(page).locator('dd')).toHaveText([
    '2회 감소',
    '100% 감소',
    '71.09% 단축',
  ])
  await expect(value(card(page, BASELINE), '응답 경로')).toHaveText('LLM')
  const optimized = card(page, OPTIMIZED)
  await expect(value(optimized, '응답 경로')).toHaveText('FAQ')
  await expect(value(optimized, '판정')).toHaveText('채택')
  await expect(value(optimized, '검색 1위 유사도')).toHaveText('0.8645')
  await expect(value(optimized, '판정 점수')).toHaveText('0.9469')
  await expect(value(optimized, 'FAQ 판정 토큰')).toHaveText('480')
  await expect(value(optimized, 'FAQ 검색 임베딩 토큰')).toHaveText('38')
})

test('C01 이력 상세는 후보 없는 탈락과 늘어난 응답 시간을 보여준다', async ({ page }) => {
  await openSpecHistory(page)
  await historyTable(page).getByRole('button', { name: c01Detail.content, exact: true }).click()
  await expect(comparisonSummary(page).locator('dd')).toHaveText([
    '0회',
    '7.14% 감소',
    '13.79% 증가',
  ])
  const optimized = card(page, OPTIMIZED)
  await expect(value(optimized, '응답 경로')).toHaveText('LLM')
  await expect(value(optimized, '판정')).toHaveText('탈락')
  for (const term of ['검색 1위 유사도', '선택 FAQ', '판정 점수', 'FAQ 판정 토큰']) {
    await expect(value(optimized, term)).toHaveText('—')
  }
  await expect(value(optimized, 'FAQ 판정 호출 수')).toHaveText('0')
  await expect(value(optimized, 'FAQ 검색 임베딩 토큰')).toHaveText('38')
  await expect(
    optimized.getByText('문서번호 근로기준정책과-202, 답변일 2024-05-14', { exact: true }),
  ).toBeVisible()
})

test('이력 상세를 받는 동안 초점을 옮기면 그대로 둔다', async ({ page }) => {
  let pending: Route | undefined
  await mockApi(page, {
    handlers: {
      [DETAIL]: (route) => {
        pending = route
      },
    },
  })
  await open(page)
  await historyButtons(page).first().click()
  await expect.poll(() => pending).toBeDefined()
  await questionBox(page).focus()
  await pending!.fulfill({ json: success(faqDetail) })
  await expect(card(page, BASELINE)).toBeVisible()
  await expect(questionBox(page)).toBeFocused()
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
  await expect(page.getByText('상담방을 다시 선택해 주세요.')).toBeVisible()
  await expect(page.getByText('must not be null')).toHaveCount(0)
  await expect(page.getByText('입력값을 확인해 주세요. 질문 길이와')).toBeVisible()
  await expect(questionBox(page)).toHaveAttribute('aria-invalid', 'true')
  await expect(questionBox(page)).toHaveAccessibleDescription(/서버가 거절한 질문입니다/)
  await expect(roomSelect(page)).toHaveAttribute('aria-invalid', 'true')
  await expect(roomSelect(page)).toHaveAccessibleDescription(/상담방을 다시 선택해 주세요/)
  expect(api.of(COMPARE)).toHaveLength(1)
})

test('2,000자를 넘기면 오류를 보이고 실행할 수 없다', async ({ page }) => {
  const api = await mockApi(page)
  await open(page)
  await roomSelect(page).selectOption(String(room.roomId))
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

test('비교 실행이 CHAT_ROOM_FORBIDDEN이면 화면에 남아 상담방 목록을 새로 받는다', async ({
  page,
}) => {
  const api = await mockApi(page, { handlers: { [COMPARE]: answer(403, roomForbidden) } })
  await open(page)
  await run(page)
  await expect(page.getByRole('alert')).toHaveText(
    '본인 상담방만 사용할 수 있습니다. 상담방 목록을 다시 불러옵니다.',
  )
  await expect.poll(() => api.of(ROOMS).length).toBe(2)
  await expect(page).toHaveURL(/\/admin\/evaluations$/)
  await expect(roomSelect(page).locator('option:checked')).toHaveText('상담방을 선택해 주세요.')
  expect(api.of(COMPARE)).toHaveLength(1)
})

test('이력 상세가 EVALUATION_NOT_FOUND면 상세를 닫고 목록을 새로 받는다', async ({ page }) => {
  const api = await mockApi(page, {
    handlers: { [detailKey(olderRow.evaluationId)]: answer(404, evaluationNotFound) },
  })
  await open(page)
  await historyButtons(page).first().click()
  await expect(card(page, BASELINE)).toBeVisible()
  await historyButtons(page).last().click()
  await expect(page.getByRole('alert')).toHaveText(
    '이력을 찾을 수 없습니다. 이력 목록을 다시 불러옵니다.',
  )
  await expect(page.getByRole('article')).toHaveCount(0)
  await expect.poll(() => api.of(LIST).length).toBe(2)
})

test('비교 실행의 404에 errorCode가 없으면 선택을 남기고 배포 상태를 안내한다', async ({
  page,
}) => {
  const api = await mockApi(page, {
    handlers: { [COMPARE]: (route) => route.fulfill({ status: 404, body: '' }) },
  })
  await open(page)
  await run(page)
  await expect(page.getByRole('alert')).toHaveText(
    '답변 비교 API를 찾을 수 없습니다. 서버 배포 상태를 확인해 주세요.',
  )
  await expect(roomSelect(page)).toHaveValue(String(room.roomId))
  await expect(runButton(page)).toBeEnabled()
  expect(api.of(ROOMS)).toHaveLength(1)
})

test('비교 실행이 CHAT_ROOM_NOT_FOUND면 선택을 비우고 상담방 목록을 새로 받는다', async ({
  page,
}) => {
  const api = await mockApi(page, { handlers: { [COMPARE]: answer(404, roomNotFound) } })
  await open(page)
  await run(page)
  await expect(page.getByRole('alert')).toHaveText(
    '상담방을 찾을 수 없습니다. 상담방 목록을 다시 불러옵니다.',
  )
  await expect.poll(() => api.of(ROOMS).length).toBe(2)
  await expect(roomSelect(page).locator('option:checked')).toHaveText('상담방을 선택해 주세요.')
  await expect(runButton(page)).toBeDisabled()
})

test('비교 404 뒤 상담방 목록 재조회가 실패하면 다시 불러올 수 있다', async ({ page }) => {
  const remaining = roomsPage.content[1]!
  let roomRequests = 0
  const api = await mockApi(page, {
    handlers: {
      [COMPARE]: answer(404, roomNotFound),
      [ROOMS]: (route) => {
        roomRequests += 1
        if (roomRequests === 1) return reply(roomsPage)(route)
        if (roomRequests === 2) return refuse(500)(route)
        return reply({ ...roomsPage, content: [remaining], totalElements: 1 })(route)
      },
    },
  })
  await open(page)
  await run(page)
  const failure = page.getByText('상담방 목록을 불러오지 못했습니다. 다시 시도해 주세요.')
  await expect(failure).toBeVisible()
  await expect(roomSelect(page).locator('option')).toHaveCount(3)
  await page.getByRole('button', { name: '상담방 다시 불러오기', exact: true }).click()
  await expect(roomSelect(page).locator('option')).toHaveText([
    '상담방을 선택해 주세요.',
    remaining.title,
  ])
  await expect(roomSelect(page)).toBeFocused()
  await expect(failure).toHaveCount(0)
  expect(api.of(ROOMS)).toHaveLength(3)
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
      [ROOMS]: reply(longRoomsPage),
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
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true)
  await page.screenshot({
    path: testInfo.outputPath('admin-evaluation-mobile.png'),
    fullPage: true,
    animations: 'disabled',
  })
})

test('키보드만으로 상담방 선택, 질문 입력, 실행, 이력 선택을 한다', async ({ page }) => {
  const api = await mockApi(page)
  await open(page)
  await expect(historyButtons(page)).toHaveCount(2)
  await expect(roomSelect(page).locator('option')).toHaveCount(3)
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

  await tabTo(roomSelect(page))
  await page.keyboard.press('A')
  await expect(roomSelect(page)).toHaveValue(String(room.roomId))
  await tabTo(questionBox(page))
  await page.keyboard.type(question)
  await tabTo(runButton(page))
  await page.keyboard.press('Enter')
  await expect(card(page, BASELINE)).toBeVisible()
  await tabTo(historyButtons(page).first())
  await page.keyboard.press('Enter')
  await expect(page.getByText('이력에서 불러온 결과')).toBeVisible()
  expect(api.of(COMPARE)).toHaveLength(1)
  expect(api.of(DETAIL)).toHaveLength(1)
})

const resultTitle = (page: Page) => page.getByRole('heading', { level: 2, name: '비교 결과' })

test('비교를 실행하면 기다리는 동안과 끝난 뒤에 초점이 결과 제목에 있다', async ({ page }) => {
  let pending: Route | undefined
  await mockApi(page, {
    handlers: {
      [COMPARE]: (route) => {
        pending = route
      },
    },
  })
  await open(page)
  await roomSelect(page).selectOption(String(room.roomId))
  await questionBox(page).fill(question)

  await runButton(page).press('Enter')
  await expect(resultTitle(page)).toBeFocused()
  await expect.poll(() => pending).toBeDefined()
  await pending!.fulfill({ json: success(faqDetail) })
  await expect(card(page, BASELINE)).toBeVisible()
  await expect(resultTitle(page)).toBeFocused()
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

test('이력에서 불러온 결과를 닫으면 초점을 결과 제목으로 옮긴다', async ({ page }) => {
  await mockApi(page)
  await open(page)
  await historyButtons(page).first().click()
  await expect(card(page, BASELINE)).toBeVisible()

  await page.getByRole('button', { name: '닫기', exact: true }).press('Enter')
  await expect(page.getByRole('article')).toHaveCount(0)
  await expect(resultTitle(page)).toBeFocused()
})

test('개발 미리보기는 백엔드 호출 없이 시나리오 결과를 보여준다', async ({ page }) => {
  const requests: string[] = []
  await page.route('**/api/v1/**', async (route) => {
    requests.push(route.request().url())
    await route.abort()
  })
  await page.goto('/dev/admin/evaluations?scenario=partial')
  await expect(page.getByText('모의 데이터', { exact: true })).toBeVisible()
  await roomSelect(page).selectOption({ index: 1 })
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
