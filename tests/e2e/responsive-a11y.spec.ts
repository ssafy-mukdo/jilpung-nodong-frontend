import type { Page } from '@playwright/test'
import {
  details,
  errorResponses,
  faqRow,
  llmRow,
  mockMetrics,
  mockSession,
  runningRow,
  summary,
} from './adminMetricsFixtures'
import { expect, test } from './fixtures'

const success = (data: unknown) => ({ success: true, message: 'success', data })
const desktop = { width: 1360, height: 860 }
const mobile = { width: 375, height: 812 }

// Unbroken strings are the worst case for line wrapping.
const longTitle = 'UnpaidSeveranceAndWeeklyHolidayAllowance'.repeat(3).slice(0, 100)
const longUrl = `https://www.law.go.kr/${'lsInfoPdocument'.repeat(20)}`
const longNickname = 'W'.repeat(20)

const room = (roomId: number, title: string) => ({
  roomId,
  title,
  createdAt: '2026-12-20T04:00:00Z',
  updatedAt: '2026-12-20T04:00:00Z',
})
const message = (messageId: number, assistant = false) => ({
  messageId,
  roomId: 1,
  replyToMessageId: assistant ? messageId - 1 : null,
  messageRole: assistant ? 'ASSISTANT' : 'USER',
  content: `관련 주소를 확인해 주세요. ${longUrl}`,
  sources: assistant
    ? [{ type: 'LAW', id: 1, title: longUrl, docNo: longUrl, answeredAt: null }]
    : [],
  createdAt: '2026-12-20T04:00:00Z',
})
const event = (name: string, data: unknown) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`

async function mockChat(page: Page, held: { rooms?: Promise<void>; answer?: Promise<void> } = {}) {
  const rooms = [room(1, longTitle), room(2, '연차 사용 문의')]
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
        nickname: longNickname,
        memberRole: 'USER',
      }),
    }),
  )
  await page.route(/\/api\/v1\/chat-rooms(?:[/?]|$)/, async (route) => {
    const request = route.request()
    const method = request.method()
    const path = new URL(request.url()).pathname
    if (path.endsWith('/messages')) {
      const roomId = Number(path.split('/').at(-2))
      if (method === 'POST') {
        await held.answer
        await route.fulfill({
          contentType: 'text/event-stream',
          body:
            event('meta', { requestId: 'a11y-1', roomId, userMessageId: 11 }) +
            event('delta', { text: '근로계약서를 먼저 확인해 주세요.' }) +
            event('done', { assistantMessageId: 12, responseType: 'RAG', sources: [] }),
        })
        return
      }
      const content = roomId === 1 ? [message(2, true), message(1)] : []
      await route.fulfill({ json: success({ content, hasNext: false, nextCursor: null }) })
      return
    }
    if (path.endsWith('/chat-rooms')) {
      await held.rooms
      await route.fulfill({
        json: success({
          content: rooms,
          page: 0,
          size: 20,
          totalElements: rooms.length,
          totalPages: 1,
        }),
      })
      return
    }
    const selected = rooms.find((entry) => entry.roomId === Number(path.split('/').at(-1)))!
    if (method === 'PATCH') selected.title = request.postDataJSON().title
    await route.fulfill({ json: success(selected) })
  })
}

async function expectNoHorizontalScroll(page: Page, selector = 'html') {
  await expect
    .poll(() =>
      page.locator(selector).evaluate((element) => element.scrollWidth - element.clientWidth),
    )
    .toBeLessThanOrEqual(0)
}

for (const viewport of [desktop, mobile]) {
  const size = `${viewport.width}x${viewport.height}`

  test(`${size}에서 로그인 전 화면과 404 화면에 가로 스크롤이 없다`, async ({ page }) => {
    await page.setViewportSize(viewport)
    for (const path of ['/', '/signup', '/login', '/403', `/${'missing'.repeat(40)}`]) {
      await page.goto(path)
      await expect(page.getByRole('main')).toBeVisible()
      await expectNoHorizontalScroll(page)
    }
  })

  test(`${size}에서 긴 서버 오류 문구가 가로 스크롤을 만들지 않는다`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await page.route('**/api/v1/members', (route) =>
      route.fulfill({
        status: 400,
        json: { success: false, errorCode: 'VALIDATION_ERROR', errors: { nickname: longUrl } },
      }),
    )
    await page.route('**/api/v1/auth/login', (route) =>
      route.fulfill({
        status: 400,
        json: { success: false, errorCode: 'VALIDATION_ERROR', errors: { email: longUrl } },
      }),
    )

    await page.goto('/signup')
    await page.getByLabel('이메일').fill('sample@example.com')
    await page.getByLabel('닉네임').fill('민서')
    await page.getByLabel('비밀번호', { exact: true }).fill('sample password')
    await page.getByLabel('비밀번호 확인').fill('sample password')
    await page.getByRole('button', { name: '가입하기' }).click()
    await expect(page.getByText(longUrl)).toBeVisible()
    await expectNoHorizontalScroll(page)

    await page.goto('/login')
    await page.getByLabel('이메일').fill('sample@example.com')
    await page.getByLabel('비밀번호').fill('sample password')
    await page.getByRole('button', { name: '로그인' }).click()
    await expect(page.getByText(longUrl)).toBeVisible()
    await expectNoHorizontalScroll(page)
  })

  test(`${size}에서 긴 제목, 닉네임, 출처가 상담 화면을 넓히지 않는다`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await mockChat(page)
    await page.goto('/chat/1')

    await expect(page.getByRole('heading', { level: 1, name: longTitle })).toBeVisible()
    await page.getByRole('button', { name: '참고 출처' }).click()
    await expect(page.getByText(longUrl, { exact: true }).first()).toBeVisible()
    await expectNoHorizontalScroll(page)
    await expectNoHorizontalScroll(page, '.conversation__history')

    for (const name of ['제목 변경', '상담 삭제']) {
      await page.getByRole('button', { name }).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await expectNoHorizontalScroll(page)
      await expectNoHorizontalScroll(page, 'dialog[open]')
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toBeHidden()
    }

    if (viewport === mobile) await page.getByRole('button', { name: '상담 목록' }).click()
    await expect(page.getByRole('link', { name: longTitle })).toBeVisible()
    await expectNoHorizontalScroll(page)
    await expectNoHorizontalScroll(page, '.chat-sidebar__history')
  })

  test(`${size}에서 모달을 닫으면 연 버튼으로 초점이 돌아온다`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await mockChat(page)
    await page.goto('/chat/2')
    const dialog = page.getByRole('dialog')

    for (const name of ['제목 변경', '상담 삭제']) {
      const opener = page.getByRole('button', { name })
      for (const close of ['Escape', '취소', '닫기']) {
        await opener.focus()
        await page.keyboard.press('Enter')
        await expect(dialog).toBeVisible()
        if (close === 'Escape') await page.keyboard.press('Escape')
        else await dialog.getByRole('button', { name: close }).click()
        await expect(dialog).toBeHidden()
        await expect(opener).toBeFocused()
      }
    }

    const rename = page.getByRole('button', { name: '제목 변경' })
    await rename.click()
    await dialog.getByRole('textbox').fill('연차 수당 문의')
    await dialog.getByRole('button', { name: '저장' }).click()
    await expect(dialog).toBeHidden()
    await expect(rename).toBeFocused()
  })
}

test('좁은 화면에서 상담 목록과 대화를 하나씩 보여 주고 선택한 방의 초안을 유지한다', async ({
  page,
}) => {
  await page.setViewportSize(mobile)
  await mockChat(page)
  await page.goto('/chat')
  const list = page.getByRole('complementary', { name: '내 상담' })
  const conversation = page.getByRole('main')
  const input = page.getByRole('textbox', { name: '상담할 내용' })

  await page.getByRole('button', { name: '상담 목록' }).click()
  await expect(list).toBeVisible()
  await expect(conversation).toBeHidden()
  await expect(list.getByRole('heading', { name: '내 상담' })).toBeFocused()

  await page.getByRole('link', { name: '연차 사용 문의' }).click()
  await expect(conversation).toBeVisible()
  await expect(list).toBeHidden()
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await input.fill('남겨 둔 초안')

  await page.getByRole('button', { name: '상담 목록' }).click()
  await expect(conversation).toBeHidden()
  await expect(page.getByRole('button', { name: '선택한 상담으로 돌아가기' })).toBeFocused()

  await page.getByRole('link', { name: '연차 사용 문의' }).click()
  await expect(list).toBeHidden()
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await expect(input).toHaveValue('남겨 둔 초안')
})

test('좁은 화면의 목록에서 새 상담을 고르면 대화 영역 제목으로 초점을 옮긴다', async ({ page }) => {
  await page.setViewportSize(mobile)
  await mockChat(page)
  await page.goto('/chat')
  const heading = page.getByRole('heading', { level: 1, name: '새 상담' })
  const input = page.getByRole('textbox', { name: '상담할 내용' })
  const create = page.getByRole('button', { name: '새 상담', exact: true })

  await input.fill('새 상담 초안')
  await page.getByRole('button', { name: '상담 목록' }).click()
  await create.click()
  await expect(heading).toBeFocused()
  await expect(input).toHaveValue('새 상담 초안')

  await page.getByRole('button', { name: '상담 목록' }).click()
  await page.getByRole('link', { name: '연차 사용 문의' }).click()
  await page.getByRole('button', { name: '상담 목록' }).click()
  await create.click()
  await expect(page).toHaveURL(/\/chat$/)
  await expect(heading).toBeFocused()
})

test('답변을 받는 동안과 목록을 불러오는 동안 aria-busy를 알리고 끝나면 해제한다', async ({
  page,
}) => {
  let loadRooms!: () => void
  let answer!: () => void
  await mockChat(page, {
    rooms: new Promise<void>((resolve) => (loadRooms = resolve)),
    answer: new Promise<void>((resolve) => (answer = resolve)),
  })
  await page.goto('/chat/2')
  const list = page.getByRole('navigation', { name: '상담 목록' })
  const history = page.getByRole('region', { name: '대화 내역' })

  await expect(list).toHaveAttribute('aria-busy', 'true')
  loadRooms()
  await expect(list).toHaveAttribute('aria-busy', 'false')

  await expect(history).toHaveAttribute('aria-busy', 'false')
  await page.getByRole('textbox', { name: '상담할 내용' }).fill('연차는 언제 생기나요?')
  await page.keyboard.press('Enter')
  await expect(history).toHaveAttribute('aria-busy', 'true')
  answer()
  await expect(page.getByText('근로계약서를 먼저 확인해 주세요.')).toBeVisible()
  await expect(history).toHaveAttribute('aria-busy', 'false')
})

test('존재하지 않는 경로는 로그인으로 보내지 않고 404 화면을 보여 준다', async ({ page }) => {
  await page.goto('/nothing/here')
  await expect(page.getByRole('heading', { name: '페이지를 찾을 수 없습니다' })).toBeVisible()
  await expect(page).toHaveURL(/\/nothing\/here$/)
  await page.getByRole('link', { name: '홈으로 돌아가기' }).click()
  await expect(page).toHaveURL(/:\d+\/$/)
})

test('모션 줄이기 설정에서는 전환, 애니메이션, 부드러운 스크롤을 끝낸다', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const motion = await page.evaluate(() => {
    const probe = document.createElement('div')
    probe.style.cssText =
      'transition: opacity 1s 1s; animation: probe 1s 1s infinite; scroll-behavior: smooth'
    document.body.append(probe)
    const style = getComputedStyle(probe)
    return {
      transition: parseFloat(style.transitionDuration),
      transitionDelay: parseFloat(style.transitionDelay),
      animation: parseFloat(style.animationDuration),
      animationDelay: parseFloat(style.animationDelay),
      iterations: style.animationIterationCount,
      scroll: style.scrollBehavior,
    }
  })
  expect(motion.transition).toBeLessThan(0.001)
  expect(motion.transitionDelay).toBe(0)
  expect(motion.animation).toBeLessThan(0.001)
  expect(motion.animationDelay).toBe(0)
  expect(motion.iterations).toBe('1')
  expect(motion.scroll).toBe('auto')
})

// Unbroken values from the server are the worst case for the admin table and its detail row.
const longRow = {
  ...llmRow,
  requestId: 'a1b2c3d4'.repeat(20),
  status: 'FAILED',
  errorCode: 'UPSTREAM_MODEL_TIMEOUT_'.repeat(8),
  inputTokens: 987654321,
  outputTokens: 987654321,
  latencyMs: 987654321,
  modelUsage: {
    calls: [
      { model: 'experimentalmodel'.repeat(10), inputTokens: 987654321, outputTokens: 987654321 },
    ],
  },
}
const bigSummary = Object.fromEntries(Object.keys(summary).map((key) => [key, 987654321]))
const page1 = { content: [llmRow], hasNext: true, nextCursor: 'second' }
const lastPage = (content: object[]) => ({ content, hasNext: false, nextCursor: null })
const busyAncestors = 'xpath=ancestor-or-self::*[@aria-busy]'

test.describe('관리자 화면', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-21T03:00:00Z'))
  })

  for (const viewport of [desktop, mobile]) {
    const size = `${viewport.width}x${viewport.height}`

    test(`${size}에서 긴 값, 펼친 상세, 빈 목록, 오류에도 가로 스크롤이 없다`, async ({ page }) => {
      await page.setViewportSize(viewport)
      await mockSession(page)
      await mockMetrics(page, (kind, url, count) => {
        if (kind === 'summary') return count === 1 ? { data: bigSummary } : { status: 500 }
        const status = url.searchParams.get('status')
        if (status === 'FAILED') return { status: 500 }
        return { data: lastPage(status === 'CANCELLED' ? [] : [longRow]) }
      })
      await page.goto('/admin')
      await expect(details(page)).toHaveCount(1)
      await expectNoHorizontalScroll(page)

      await details(page).click()
      await expect(page.getByText(longRow.errorCode)).toBeVisible()
      await expectNoHorizontalScroll(page)
      // The summary cards hide overflow, so a clipped figure would not widen the document.
      const clipped = await page
        .locator('.admin-summary dd')
        .evaluateAll((values) => values.filter((v) => v.scrollWidth > v.clientWidth).length)
      expect(clipped).toBe(0)

      const status = page.getByRole('combobox', { name: '상태', exact: true })
      await status.selectOption('CANCELLED')
      await expect(page.getByRole('heading', { name: '해당하는 요청이 없습니다' })).toBeVisible()
      await expectNoHorizontalScroll(page)
      await status.selectOption('FAILED')
      await expect(page.getByRole('alert').filter({ hasText: '요청 목록' })).toBeVisible()
      await page.getByRole('button', { name: '새로고침' }).click()
      await expect(page.getByRole('alert').filter({ hasText: '요약 지표' })).toBeVisible()
      await expectNoHorizontalScroll(page)
    })

    test(`${size}에서 관리자 화면의 탭 순서는 보이는 순서와 같다`, async ({ page }) => {
      await page.setViewportSize(viewport)
      await mockSession(page)
      await page.goto('/admin')
      await expect(details(page)).toHaveCount(3)
      await expect(page.getByRole('heading', { level: 1 })).toBeFocused()

      const order: string[] = []
      for (let step = 0; step < 40 && order.at(-1) !== '더 보기'; step++) {
        await page.keyboard.press('Tab')
        const name = await page.evaluate(() => {
          const element = document.activeElement as HTMLInputElement
          return (
            element.getAttribute('aria-label') ??
            element.labels?.[0]?.firstChild?.textContent?.trim() ??
            element.textContent!.trim()
          )
        })
        // A date input takes several tab stops, one per field.
        if (name !== order.at(-1)) order.push(name)
      }
      expect(order).toEqual([
        '새로고침',
        '시작일',
        '종료일',
        '상태',
        '응답 유형',
        '요청 내역 표, 가로로 스크롤할 수 있습니다',
        ...[llmRow, faqRow, runningRow].map((row) => `요청 ${row.requestId} 상세 보기`),
        '더 보기',
      ])
    })
  }

  test('불러오는 동안 aria-busy를 알리고 로딩 안내는 그 바깥에 둔다', async ({ page }) => {
    let respond!: () => void
    const held = new Promise<void>((resolve) => (respond = resolve))
    await mockSession(page)
    await page.route('**/api/v1/admin/metrics/**', async (route) => {
      const isSummary = new URL(route.request().url()).pathname.endsWith('/summary')
      await held
      await route.fulfill({ json: success(isSummary ? summary : lastPage([llmRow])) })
    })
    await page.goto('/admin')
    const summaryRegion = page.getByRole('region', { name: '기간 요약', exact: true })
    const list = page
      .getByRole('region', { name: '요청 내역', exact: true })
      .locator('div[aria-busy]')

    await expect(summaryRegion).toHaveAttribute('aria-busy', 'true')
    await expect(list).toHaveAttribute('aria-busy', 'true')
    for (const text of ['요약을 불러오는 중입니다.', '요청 목록을 불러오는 중입니다.']) {
      const status = page.getByRole('status').filter({ hasText: text })
      await expect(status).toHaveCount(1)
      await expect(status.locator(busyAncestors)).toHaveCount(0)
    }
    respond()
    await expect(details(page)).toHaveCount(1)
    await expect(summaryRegion).toHaveAttribute('aria-busy', 'false')
    await expect(list).toHaveAttribute('aria-busy', 'false')
  })

  test('요청 목록의 빈 결과와 오류 안내는 aria-busy 컨테이너 바깥에 있다', async ({ page }) => {
    await mockSession(page)
    await page.route('**/api/v1/admin/metrics/requests?*', (route) =>
      new URL(route.request().url()).searchParams.get('status')
        ? route.fulfill({ status: 500, json: errorResponses[500] })
        : route.fulfill({ json: success(lastPage([])) }),
    )
    await page.goto('/admin')
    const empty = page.getByRole('status').filter({ hasText: '해당하는 요청이 없습니다' })
    await expect(empty).toBeVisible()
    await expect(empty.locator(busyAncestors)).toHaveCount(0)

    await page.getByRole('combobox', { name: '상태', exact: true }).selectOption('FAILED')
    const alert = page.getByRole('alert').filter({ hasText: '요청 목록' })
    await expect(alert).toBeVisible()
    await expect(alert.locator(busyAncestors)).toHaveCount(0)
  })

  test('행 펼치기 버튼은 펼친 상세 행만 aria-controls로 가리킨다', async ({ page }) => {
    await mockSession(page)
    await page.goto('/admin')
    const toggle = details(page).first()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(toggle).not.toHaveAttribute('aria-controls')
    await toggle.press('Enter')
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await expect(toggle).toHaveAttribute('aria-controls', `request-${llmRow.requestId}`)
    await expect(page.locator(`#request-${llmRow.requestId}`)).toBeVisible()
  })

  test('더 보기는 버튼이 남으면 초점을 유지하고 마지막 쪽에서는 새 첫 행으로 옮긴다', async ({
    page,
  }) => {
    await mockSession(page)
    await mockMetrics(page, (kind, url) => {
      if (kind === 'summary') return { data: summary }
      const cursor = url.searchParams.get('cursor')
      if (!cursor) return { data: page1 }
      if (cursor === 'second') return { data: { ...page1, content: [faqRow], nextCursor: 'third' } }
      return { data: lastPage([runningRow]) }
    })
    await page.goto('/admin')
    const more = page.getByRole('button', { name: '더 보기', exact: true })

    await more.press('Enter')
    await expect(details(page)).toHaveCount(2)
    await expect(more).toBeFocused()
    await more.press('Enter')
    await expect(details(page)).toHaveCount(3)
    await expect(details(page).nth(2)).toBeFocused()
  })

  test('더 보기로 새 행 없이 끝나면 요청 표로 초점을 옮긴다', async ({ page }) => {
    await mockSession(page)
    await mockMetrics(page, (kind, url) => {
      if (kind === 'summary') return { data: summary }
      return { data: url.searchParams.has('cursor') ? lastPage([]) : page1 }
    })
    await page.goto('/admin')
    await page.getByRole('button', { name: '더 보기', exact: true }).press('Enter')
    await expect(page.getByText('마지막 요청입니다.')).toBeVisible()
    await expect(page.getByRole('region', { name: /^요청 내역 표/ })).toBeFocused()
  })

  test('더 보기가 실패하면 다시 시도 버튼으로, 다시 시도하면 새 첫 행으로 초점을 옮긴다', async ({
    page,
  }) => {
    let respond!: () => void
    const held = new Promise<void>((resolve) => (respond = resolve))
    let attempts = 0
    await mockSession(page)
    await page.route('**/api/v1/admin/metrics/requests?*', async (route) => {
      if (!new URL(route.request().url()).searchParams.has('cursor'))
        return route.fulfill({ json: success(page1) })
      if (++attempts === 1) return route.abort('failed')
      await held
      await route.fulfill({ json: success(lastPage([faqRow])) })
    })
    await page.goto('/admin')
    const more = page.getByRole('button', { name: '더 보기', exact: true })
    const retry = page.getByRole('button', { name: '목록 다시 시도', exact: true })

    await more.press('Enter')
    await expect(retry).toBeFocused()
    await retry.press('Enter')
    await expect(more).toBeFocused()
    respond()
    await expect(details(page)).toHaveCount(2)
    await expect(details(page).nth(1)).toBeFocused()
  })

  test('좁은 화면의 요청 표는 자체 영역 안에서 키보드로 가로 스크롤한다', async ({ page }) => {
    await page.setViewportSize(mobile)
    await mockSession(page)
    await page.goto('/admin')
    await expect(details(page)).toHaveCount(3)
    const table = page.getByRole('region', { name: /^요청 내역 표/ })
    expect(await table.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeGreaterThan(0)

    await page.getByRole('combobox', { name: '응답 유형', exact: true }).focus()
    await page.keyboard.press('Tab')
    await expect(table).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => table.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
    await expectNoHorizontalScroll(page)
  })
})
