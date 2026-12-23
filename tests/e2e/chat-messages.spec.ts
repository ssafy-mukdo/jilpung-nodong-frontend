import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'

const success = (data: unknown) => ({ success: true, message: 'success', data })
const question =
  '주 5일, 하루 8시간씩 1년 3개월 근무했습니다. 퇴사 후 2주가 지났는데 퇴직금을 받지 못했어요. 어떻게 요청하면 좋을까요?'
const answer =
  '먼저 근로계약서와 급여명세서, 퇴사일을 확인할 수 있는 자료를 준비해 주세요. 계속 근로 기간이 1년 이상이고 주 평균 근로시간이 15시간 이상이라면 퇴직급여 지급 대상에 해당할 수 있습니다.\n\n퇴직금은 특별한 사정으로 지급 기일을 합의한 경우를 제외하고 퇴직한 날부터 14일 이내에 지급해야 합니다. 회사에 지급 예정일을 서면으로 문의하고, 답변이 없으면 관할 고용노동관서에 상담을 요청할 수 있습니다.'
function message(messageId: number, content: string, assistant = false) {
  return {
    messageId,
    roomId: 1,
    replyToMessageId: assistant ? messageId - 1 : null,
    messageRole: assistant ? 'ASSISTANT' : 'USER',
    content,
    sources: assistant
      ? [
          {
            type: 'LAW',
            id: 1,
            title: '근로자퇴직급여 보장법 제9조',
            docNo: null,
            answeredAt: null,
          },
        ]
      : [],
    createdAt: `2026-12-20T04:${String(messageId % 60).padStart(2, '0')}:00Z`,
  }
}
async function mockChat(
  page: Page,
  options: { long?: boolean; status?: number; failOnce?: boolean } = {},
) {
  const queries: string[] = []
  let failed = false
  await page.route('**/api/v1/auth/refresh', (route) =>
    route.fulfill({
      json: success({ accessToken: 'test-access', tokenType: 'Bearer', expiresIn: 1800 }),
    }),
  )
  await page.route('**/api/v1/members/me', (route) =>
    route.fulfill({
      json: success({
        memberId: 1,
        email: 'member@example.com',
        nickname: '민서',
        memberRole: 'USER',
      }),
    }),
  )
  const rooms = [1, 2].map((roomId) => ({
    roomId,
    title: roomId === 1 ? '퇴직금 지급 시기 문의' : '연차 사용 문의',
    createdAt: '2026-12-20T04:00:00Z',
    updatedAt: '2026-12-20T04:00:00Z',
  }))
  await page.route(/\/api\/v1\/chat-rooms(?:[/?]|$)/, async (route) => {
    const url = new URL(route.request().url())
    expect(route.request().method()).toBe('GET')
    if (url.pathname.endsWith('/messages')) {
      expect(url.searchParams.get('size')).toBe('20')
      queries.push(url.search)
      if (options.status || (options.failOnce && !failed)) {
        failed = true
        await route.fulfill({
          status: options.status ?? 500,
          json: { success: false, message: '메시지를 불러오지 못했습니다.' },
        })
        return
      }
      const roomId = Number(url.pathname.split('/').at(-2))
      const older = url.searchParams.has('cursor')
      if (older) expect(url.searchParams.get('cursor')).toBe('opaque+/=cursor')
      const content =
        roomId === 2
          ? []
          : older
            ? [
                message(1, '이전 상담에서 준비한 서류입니다.'),
                message(2, '급여명세서를 함께 보관해 주세요.', true),
              ]
            : options.long
              ? Array.from({ length: 20 }, (_, i) =>
                  message(22 - i, i % 2 ? question : answer, i % 2 === 0),
                )
              : [message(4, answer, true), message(3, question)]
      await route.fulfill({
        json: success({
          content,
          hasNext: roomId === 1 && !!options.long && !older,
          nextCursor: roomId === 1 && options.long && !older ? 'opaque+/=cursor' : null,
        }),
      })
    } else if (url.pathname.endsWith('/chat-rooms')) {
      await route.fulfill({
        json: success({ content: rooms, page: 0, size: 20, totalElements: 2, totalPages: 1 }),
      })
    } else {
      await route.fulfill({
        json: success(rooms.find((room) => room.roomId === Number(url.pathname.split('/').at(-1)))),
      })
    }
  })
  return queries
}

// Assertions below target the accessible controls exposed by the conversation UI.
test('한국어 상담과 출처를 읽고 출처를 닫으면 초점이 돌아온다', async ({ page }) => {
  await mockChat(page)
  await page.goto('/chat/1')
  await expect(page.getByText(question, { exact: true })).toBeVisible()
  await expect(page.getByText(answer, { exact: true })).toBeVisible()
  const source = page.getByRole('button', { name: '참고 출처 1건' })
  await source.click()
  await expect(page.getByText('근로자퇴직급여 보장법 제9조')).toBeVisible()
  await source.click()
  await expect(source).toBeFocused()
  await expect(page.getByText('근로자퇴직급여 보장법 제9조')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '질문 전송' })).toBeDisabled()
  await page.screenshot({ path: '../wireframes/t07-chat-desktop.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByRole('textbox', { name: '상담할 내용' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole('region', { name: '대화 내역' }).evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  await page.screenshot({ path: '../wireframes/t07-chat-mobile.png' })
})

test('출처 종류를 한글로 보여주고 출처 없는 답변에는 근거가 없다고 안내한다', async ({ page }) => {
  await mockChat(page)
  const sources = [
    { type: 'FAQ', id: 1, title: '퇴직금 지급 기한', docNo: null, answeredAt: null },
    { type: 'RULING', id: 2, title: '퇴직금 지급 기일 합의', docNo: null, answeredAt: null },
  ]
  await page.route('**/api/v1/chat-rooms/1/messages?**', (route) =>
    route.fulfill({
      json: success({
        content: [
          { ...message(4, '일반적인 안내입니다.', true), sources: [] },
          message(3, question),
          { ...message(2, answer, true), sources },
          message(1, question),
        ],
        hasNext: false,
        nextCursor: null,
      }),
    }),
  )
  await page.goto('/chat/1')
  const answers = page.getByRole('article', { name: '질풍노동 답변' })
  const notice = '참고한 근거 자료가 없는 답변입니다.'
  await expect(answers).toHaveCount(2)
  await expect(answers.last()).toContainText(notice)
  await expect(page.getByText(notice)).toHaveCount(1)
  await answers.first().getByRole('button', { name: '참고 출처 2건' }).click()
  await expect(answers.first().getByText('상담 문답', { exact: true })).toBeVisible()
  await expect(answers.first().getByText('질의회시', { exact: true })).toBeVisible()
})

test('최신 대화에서 시작하고 이전 페이지 추가 후 읽던 메시지 위치를 보존한다', async ({ page }) => {
  const queries = await mockChat(page, { long: true })
  await page.goto('/chat/1')
  const history = page.getByRole('region', { name: '대화 내역' })
  await expect(history).toHaveAttribute('aria-busy', 'false')
  await expect(page.getByRole('article')).toHaveCount(20)
  await expect
    .poll(() =>
      history.evaluate((el) => Math.abs(el.scrollHeight - el.clientHeight - el.scrollTop)),
    )
    .toBeLessThan(3)
  await history.evaluate((el) => {
    el.scrollTop = 0
  })
  const anchor = page.getByRole('article').first()
  const before = await anchor.boundingBox()
  await page.getByRole('button', { name: '이전 메시지 불러오기' }).click()
  await expect(page.getByRole('article')).toHaveCount(22)
  const after = await anchor.boundingBox()
  // The original first article remains at its old visual position after prepending.
  const original = await page.getByRole('article').nth(2).boundingBox()
  expect(Math.abs((original?.y ?? 0) - (before?.y ?? 0))).toBeLessThan(4)
  expect(after).not.toBeNull()
  expect(queries).toHaveLength(2)
})

test('입력창이 커지면 맨 아래를 보던 대화만 마지막 메시지를 따라간다', async ({ page }) => {
  await mockChat(page, { long: true })
  await page.goto('/chat/1')
  const viewport = page.getByRole('region', { name: '대화 내역' })
  const input = page.getByRole('textbox', { name: '상담할 내용' })
  const position = () =>
    viewport.evaluate(({ scrollTop, scrollHeight, clientHeight }) => ({
      scrollTop,
      left: Math.round(scrollHeight - scrollTop - clientHeight),
    }))
  await expect(page.getByText(answer.slice(0, 20)).last()).toBeVisible()
  await expect.poll(async () => (await position()).left).toBe(0)
  await input.fill('줄\n'.repeat(9))
  await expect.poll(async () => (await input.boundingBox())!.height).toBe(160)
  await expect.poll(async () => (await position()).left).toBe(0)

  // 위쪽을 읽던 중이면 움직이지 않는다.
  await input.fill('')
  await viewport.evaluate(
    (element) =>
      new Promise((resolve) => {
        element.addEventListener('scroll', resolve, { once: true })
        element.scrollTop = 300
      }),
  )
  await input.fill('줄\n'.repeat(9))
  await expect.poll(async () => (await input.boundingBox())!.height).toBe(160)
  expect((await position()).scrollTop).toBe(300)
})

test('방을 전환해도 각 초안을 유지하며 빈 상담은 빈 상태를 보여준다', async ({ page }) => {
  await mockChat(page)
  await page.goto('/chat/1')
  const draft = page.getByRole('textbox', { name: '상담할 내용' })
  await draft.fill('퇴직금 계산에 필요한 자료가 궁금합니다.')
  await page.getByRole('link', { name: '연차 사용 문의' }).click()
  await expect(page.getByText('아직 대화가 없습니다')).toBeVisible()
  await expect(draft).toHaveValue('')
  await draft.fill('연차 신청은 언제 해야 하나요?')
  await page.getByRole('link', { name: '퇴직금 지급 시기 문의' }).click()
  await expect(draft).toHaveValue('퇴직금 계산에 필요한 자료가 궁금합니다.')
})

test('메시지 조회 실패를 재시도한다', async ({ page }) => {
  await mockChat(page, { failOnce: true })
  await page.goto('/chat/1')
  await expect(page.getByRole('alert')).toBeVisible()
  await page.getByRole('button', { name: '다시 시도', exact: true }).click()
  await expect(page.getByText(question, { exact: true })).toBeVisible()
})

for (const status of [403, 404]) {
  test(`${status} 메시지 접근 실패에서는 목록으로 돌아갈 수 있다`, async ({ page }) => {
    await mockChat(page, { status })
    await page.goto('/chat/1')
    await expect(page.getByRole('alert')).toBeVisible()
    await expect(page.getByRole('button', { name: '다시 시도', exact: true })).toHaveCount(0)
    await page.getByRole('link', { name: '상담 목록으로' }).click()
    await expect(page).toHaveURL(/\/chat$/)
  })
}

test('모바일의 긴 본문과 입력 초안이 화면 폭을 넘지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockChat(page, { long: true })
  await page.goto('/chat/1')
  await expect(page.getByRole('article')).toHaveCount(20)
  await page.getByRole('textbox', { name: '상담할 내용' }).fill('근로계약서확인'.repeat(100))
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expect(page.getByRole('button', { name: '질문 전송' })).toBeEnabled()
})

test('모바일 새 상담에서 연 방을 읽지 못하면 상담 목록으로 돌아간다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockChat(page, { status: 403 })
  await page.goto('/chat')
  await page.getByRole('button', { name: '상담 목록', exact: true }).click()
  await page.getByRole('link', { name: '퇴직금 지급 시기 문의' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.getByRole('link', { name: '상담 목록으로' }).click()
  await expect(page).toHaveURL(/\/chat$/)
  await expect(page.getByRole('navigation', { name: '상담 목록' })).toBeVisible()
})
