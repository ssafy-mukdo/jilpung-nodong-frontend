import type { Locator, Page, Route } from '@playwright/test'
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

  test(`${size}에서 방이 없는 상담 화면과 목록에 가로 스크롤이 없다`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await mockChat(page)
    await page.goto('/chat')

    await expect(page.getByRole('heading', { level: 1, name: '새 상담' })).toBeVisible()
    await expectNoHorizontalScroll(page)
    await expectNoHorizontalScroll(page, '.conversation__history')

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
const sevenDigitSummary = Object.fromEntries(Object.keys(summary).map((key) => [key, 1234567]))
const page1 = { content: [llmRow], hasNext: true, nextCursor: 'second' }
const lastPage = (content: object[]) => ({ content, hasNext: false, nextCursor: null })
// 로딩 중에는 busy인 조상을 찾는다. 끝난 뒤에는 값이 false로 남으므로 속성이 있는 조상을 찾는다.
const busyAncestors = 'xpath=ancestor-or-self::*[@aria-busy="true"]'
const busyContainers = 'xpath=ancestor-or-self::*[@aria-busy]'

// 숫자가 두 줄로 나뉘거나 칸 밖으로 잘린 요약 값을 돌려준다.
const brokenFigures = (page: Page) =>
  page
    .locator('.admin-summary :is(dd, b)')
    .evaluateAll((values) =>
      values
        .filter(
          (value) =>
            value.getBoundingClientRect().height >
              parseFloat(getComputedStyle(value).lineHeight) + 1 ||
            value.scrollWidth > value.clientWidth,
        )
        .map((value) => value.textContent!.trim()),
    )

// 화면에 실제로 칠해진 색을 읽는다. 선을 어떤 속성으로 그렸는지는 따지지 않는다.
async function paintedPixels(page: Page, selector: string, margin: number) {
  const target = page.locator(selector)
  await target.scrollIntoViewIfNeeded()
  const box = (await target.boundingBox())!
  const png = await page.screenshot({
    clip: {
      x: Math.round(box.x),
      y: Math.round(box.y) - margin,
      width: Math.round(box.width),
      height: Math.round(box.height) + margin * 2,
    },
    scale: 'css',
  })
  return page.evaluate(async (source) => {
    const image = new Image()
    image.src = `data:image/png;base64,${source}`
    await image.decode()
    const context = new OffscreenCanvas(image.width, image.height).getContext('2d')!
    context.drawImage(image, 0, 0)
    const { data } = context.getImageData(0, 0, image.width, image.height)
    return Array.from({ length: image.height }, (_, y) =>
      Array.from({ length: image.width }, (_, x) => {
        const start = (y * image.width + x) * 4
        return [data[start]!, data[start + 1]!, data[start + 2]!]
      }),
    )
  }, png.toString('base64'))
}

function contrast(first: number[], second: number[]) {
  const [high, low] = [first, second]
    .map((color) => {
      const [r, g, b] = color.map((value) => {
        const s = value / 255
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
    })
    .sort((a, b) => b - a)
  return (high! + 0.05) / (low! + 0.05)
}

// 위쪽 여백 색을 페이지 배경으로 보고, 도형의 위아래 끝 색이 배경과 이루는 대비를 잰다.
function edgeContrasts(pixels: number[][][], x: number) {
  const column = pixels.map((row) => row[x]!)
  const page = column[0]!
  const painted = column.filter((color) => contrast(color, page) > 1.05)
  return [contrast(painted[0]!, page), contrast(painted.at(-1)!, page)]
}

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
      // 사이에 다른 요소가 더해져도 되도록 핵심 요소의 상대 순서만 본다.
      const key = [
        '새로고침',
        '시작일',
        '종료일',
        '상태',
        '응답 유형',
        '요청 내역 표, 가로로 스크롤할 수 있습니다',
        ...['12. 21. 11:59:00', '12. 20. 18:00:00', '12. 20. 17:00:00'].map(
          (time) => `요청 ${time} 상세 보기`,
        ),
        '더 보기',
      ]
      expect(order.filter((name) => key.includes(name))).toEqual(key)
    })

    test(`${size}에서 7자리 요약 숫자는 단위와 함께 한 줄에 보인다`, async ({ page }) => {
      await page.setViewportSize(viewport)
      await mockSession(page)
      await mockMetrics(page, (kind) => ({
        data: kind === 'summary' ? sevenDigitSummary : lastPage([llmRow]),
      }))
      await page.goto('/admin')
      await expect(page.locator('.admin-counts dd').first()).toHaveText('1,234,567건')
      await page.evaluate(() => document.fonts.ready)
      expect(await brokenFigures(page)).toEqual([])
      await expectNoHorizontalScroll(page, '.admin-counts')
      await expectNoHorizontalScroll(page)
    })
  }

  for (const stored of [null, 360]) {
    const suffix = stored ? ` (저장한 사이드바 폭 ${stored}px)` : ''
    test(`두 뷰포트 사이와 더 좁은 폭에서도 큰 요약 숫자가 나뉘거나 잘리지 않는다${suffix}`, async ({
      page,
    }) => {
      await mockSession(page)
      await mockMetrics(page, (kind) => ({
        data: kind === 'summary' ? bigSummary : lastPage([llmRow]),
      }))
      if (stored)
        await page.addInitScript(
          (width) => localStorage.setItem('admin-sidebar-width', String(width)),
          stored,
        )
      await page.goto('/admin')
      await expect(page.locator('.admin-counts dd').first()).toHaveText('987,654,321건')
      await page.evaluate(() => document.fonts.ready)

      for (const width of [320, 768, 1024, 1101, 1360]) {
        await page.setViewportSize({ width, height: 860 })
        // 760px 위에서는 저장한 폭이 창 너비의 30% 안으로 적용된 뒤에 잰다.
        if (stored && width > 760)
          await expect
            .poll(async () => (await page.locator('.admin-sidebar').boundingBox())?.width)
            .toBe(Math.min(stored, Math.floor(width * 0.3)))
        expect(await brokenFigures(page), `${width}px`).toEqual([])
        await expectNoHorizontalScroll(page, '.admin-counts')
        await expectNoHorizontalScroll(page)
      }
    })
  }

  test('요약 다시 시도 뒤에는 초점을 기간 요약 제목으로 옮긴다', async ({ page }) => {
    let respond!: () => void
    const held = new Promise<void>((resolve) => (respond = resolve))
    let attempts = 0
    await mockSession(page)
    await page.route('**/api/v1/admin/metrics/summary?*', async (route) => {
      if (++attempts === 1) return route.fulfill({ status: 500, json: errorResponses[500] })
      await held
      await route.fulfill({ json: success(summary) })
    })
    await page.goto('/admin')
    const heading = page.getByRole('heading', { name: '기간 요약', exact: true })

    await page.getByRole('button', { name: '요약 다시 시도', exact: true }).press('Enter')
    await expect(heading).toBeFocused()
    respond()
    await expect(page.locator('.admin-counts')).toBeVisible()
    await expect(heading).toBeFocused()
  })

  test('첫 조회의 목록 다시 시도 뒤에는 초점을 요청 내역 제목으로 옮긴다', async ({ page }) => {
    let respond!: () => void
    const held = new Promise<void>((resolve) => (respond = resolve))
    let attempts = 0
    await mockSession(page)
    await page.route('**/api/v1/admin/metrics/requests?*', async (route) => {
      if (++attempts === 1) return route.fulfill({ status: 500, json: errorResponses[500] })
      await held
      await route.fulfill({ json: success(lastPage([llmRow])) })
    })
    await page.goto('/admin')
    const heading = page.getByRole('heading', { name: '요청 내역', exact: true })

    await page.getByRole('button', { name: '목록 다시 시도', exact: true }).press('Enter')
    await expect(heading).toBeFocused()
    respond()
    await expect(details(page)).toHaveCount(1)
    await expect(heading).toBeFocused()
  })

  test('응답 비율 막대와 범례는 배경, 인접 구간과 3:1 이상으로 구분된다', async ({ page }) => {
    await mockSession(page)
    await page.goto('/admin')
    await expect(page.getByRole('img', { name: /^FAQ 응답 비중 33.3%/ })).toBeVisible()

    const bar = await paintedPixels(page, '.admin-response__bar', 4)
    const width = bar[0]!.length
    const [faqX, llmX] = [Math.round(width / 6), Math.round((width * 2) / 3)]
    const middle = bar[Math.floor(bar.length / 2)]!
    const [faq, llm] = [middle[faqX]!, middle[llmX]!]
    const boundary = Math.max(
      ...middle
        .slice(faqX, llmX)
        .map((color) => Math.min(contrast(color, faq), contrast(color, llm))),
    )
    expect(boundary).toBeGreaterThanOrEqual(3)
    for (const ratio of [...edgeContrasts(bar, faqX), ...edgeContrasts(bar, llmX)])
      expect(ratio).toBeGreaterThanOrEqual(3)

    const swatch = await paintedPixels(page, 'i.admin-response__faq', 3)
    for (const ratio of edgeContrasts(swatch, Math.floor(swatch[0]!.length / 2)))
      expect(ratio).toBeGreaterThanOrEqual(3)
  })

  for (const [name, faqResponses, llmResponses] of [
    ['0%', 0, 2],
    ['100%', 2, 0],
  ] as const) {
    test(`FAQ 비중이 ${name}이면 막대에 구간 구분선이 남지 않는다`, async ({ page }) => {
      await mockSession(page)
      await mockMetrics(page, (kind) => ({
        data: kind === 'summary' ? { ...summary, faqResponses, llmResponses } : lastPage([llmRow]),
      }))
      await page.goto('/admin')
      await expect(page.getByRole('img', { name: /^FAQ 응답 비중/ })).toBeVisible()

      const bar = await paintedPixels(page, '.admin-response__bar', 4)
      const middle = bar[Math.floor(bar.length / 2)]!
      // 구분선 폭이 2px이므로 반올림 오차용 1px만 빼고 본다.
      expect(new Set(middle.slice(1, -1).map(String)).size).toBe(1)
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
    await expect(empty.locator(busyContainers)).toHaveCount(0)

    await page.getByRole('combobox', { name: '상태', exact: true }).selectOption('FAILED')
    const alert = page.getByRole('alert').filter({ hasText: '요청 목록' })
    await expect(alert).toBeVisible()
    await expect(alert.locator(busyContainers)).toHaveCount(0)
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

  test('더 보기 응답 전에 초점을 버리면 응답 뒤에 초점과 스크롤을 옮기지 않는다', async ({
    page,
  }) => {
    const loading = gate()
    await page.setViewportSize({ width: desktop.width, height: 500 })
    await mockSession(page)
    await page.route('**/api/v1/admin/metrics/requests?*', async (route) => {
      if (!new URL(route.request().url()).searchParams.has('cursor'))
        return route.fulfill({ json: success(page1) })
      await loading.opened
      await route.fulfill({ json: success(lastPage([faqRow])) })
    })
    await page.goto('/admin')
    await page.getByRole('button', { name: '더 보기', exact: true }).press('Enter')
    // 버튼이 화면 아래에 있어야 맨 위에 남는지 확인하는 의미가 있다.
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
    await page.evaluate(() => {
      ;(document.activeElement as HTMLElement).blur()
      window.scrollTo({ top: 0, behavior: 'instant' })
    })
    loading.open()

    await expect(details(page)).toHaveCount(2)
    await expect(page.getByText('마지막 요청입니다.')).toBeVisible()
    await expect(page.locator('body')).toBeFocused()
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
  })

  test('초점이 없는 채로 누른 다시 시도는 초점을 제목으로 옮기지 않는다', async ({ page }) => {
    let attempts = 0
    await mockSession(page)
    await page.route('**/api/v1/admin/metrics/summary?*', (route) =>
      ++attempts === 1
        ? route.fulfill({ status: 500, json: errorResponses[500] })
        : route.fulfill({ json: success(summary) }),
    )
    await page.goto('/admin')
    const retry = page.getByRole('button', { name: '요약 다시 시도', exact: true })
    await expect(retry).toBeVisible()
    await page.evaluate(() => (document.activeElement as HTMLElement).blur())
    // dispatchEvent는 click()과 달리 버튼에 초점을 주지 않는다.
    await retry.dispatchEvent('click')

    await expect(page.locator('.admin-counts')).toBeVisible()
    await expect(page.locator('body')).toBeFocused()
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

const narrow = { width: 320, height: 812 }
const longEmail = `${'a'.repeat(64)}@example.test`
const rejected = (errorCode: string, detail: object) => ({
  status: 400,
  json: { success: false, errorCode, ...detail },
})
const wrongPassword = (message: string) => rejected('PASSWORD_MISMATCH', { message })
const invalidNickname = (nickname: string) => rejected('VALIDATION_ERROR', { errors: { nickname } })
const serverError = { status: 500, json: errorResponses[500] }

async function mockMember(page: Page) {
  await page.route('**/api/v1/auth/refresh', (route) =>
    route.fulfill({
      json: success({ accessToken: 'test-access', tokenType: 'Bearer', expiresIn: 1800 }),
    }),
  )
  await page.route('**/api/v1/members/me', (route) => {
    const request = route.request()
    if (request.method() === 'DELETE') return route.fulfill({ status: 204 })
    const changes = request.method() === 'PATCH' ? request.postDataJSON() : {}
    const member = { memberId: 1, email: longEmail, nickname: longNickname, memberRole: 'USER' }
    return route.fulfill({ json: success({ ...member, ...changes }) })
  })
}

// 지정한 메서드의 요청만 가로챈다. GET의 첫 번째는 세션 복원이고 두 번째부터가 화면의 조회다.
function onMember(
  page: Page,
  method: 'GET' | 'PATCH' | 'DELETE',
  respond: (route: Route, attempt: number) => Promise<void>,
) {
  let attempts = 0
  return page.route('**/api/v1/members/me', (route) =>
    route.request().method() === method ? respond(route, ++attempts) : route.fallback(),
  )
}

function gate() {
  let open!: () => void
  const opened = new Promise<void>((resolve) => (open = resolve))
  return { open, opened }
}

const memberFields = (page: Page) => ({
  heading: page.getByRole('heading', { level: 1, name: '회원정보 관리' }),
  email: page.getByLabel('이메일', { exact: true }),
  nickname: page.getByLabel('닉네임', { exact: true }),
  save: page.getByRole('button', { name: '닉네임 저장' }),
  opener: page.getByRole('button', { name: '회원 탈퇴', exact: true }),
  retry: page.getByRole('button', { name: '다시 시도', exact: true }),
  dialog: page.getByRole('dialog', { name: '회원 탈퇴 확인' }),
  password: page.getByRole('dialog').getByLabel('비밀번호', { exact: true }),
  confirm: page.getByRole('dialog').getByRole('button', { name: '탈퇴 확인' }),
})

// 계산된 글자색, 테두리색과 요소 뒤에 처음 칠해진 배경색을 읽는다.
const computedColors = (target: Locator) =>
  target.evaluate((element) => {
    const rgb = (value: string) => value.match(/[\d.]+/g)!.map(Number)
    let painted = element
    while (painted.parentElement && rgb(getComputedStyle(painted).backgroundColor)[3] === 0)
      painted = painted.parentElement
    const style = getComputedStyle(element)
    return {
      text: rgb(style.color),
      border: rgb(style.borderTopColor),
      background: rgb(getComputedStyle(painted).backgroundColor),
    }
  })

test.describe('회원정보 화면', () => {
  test.beforeEach(async ({ page }) => {
    await mockMember(page)
  })

  for (const viewport of [desktop, mobile, narrow]) {
    const size = `${viewport.width}x${viewport.height}`

    test(`${size}에서 긴 값, 로딩, 오류, 탈퇴 창과 완료 안내에 가로 스크롤이 없다`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport)
      const loading = gate()
      await onMember(page, 'GET', async (route, attempt) => {
        if (attempt !== 2) return route.fallback()
        await loading.opened
        await route.fulfill(serverError)
      })
      await onMember(page, 'PATCH', (route, attempt) =>
        route.fulfill(attempt === 1 ? invalidNickname(longUrl) : serverError),
      )
      await onMember(page, 'DELETE', (route, attempt) => {
        if (attempt === 1) return route.fulfill(wrongPassword(longUrl))
        return attempt === 2 ? route.abort('failed') : route.fallback()
      })
      const { email, nickname, save, opener, retry, dialog, password, confirm } = memberFields(page)

      await page.goto('/member')
      await expect(page.locator('.member-page__loading')).toBeVisible()
      await expectNoHorizontalScroll(page)
      loading.open()
      await expect(retry).toBeVisible()
      await expectNoHorizontalScroll(page)

      await retry.click()
      await expect(email).toHaveValue(longEmail)
      await expect(nickname).toHaveValue(longNickname)
      await expectNoHorizontalScroll(page)
      await save.click()
      await expect(page.getByText(longUrl)).toBeVisible()
      await expectNoHorizontalScroll(page)
      await save.click()
      await expect(page.getByRole('alert')).toContainText('닉네임을 저장하지 못했습니다.')
      await expectNoHorizontalScroll(page)

      await opener.click()
      await expect(dialog).toBeVisible()
      await expectNoHorizontalScroll(page)
      await expectNoHorizontalScroll(page, 'dialog[open]')
      for (const message of [longUrl, '탈퇴 결과를 확인하지 못했습니다.']) {
        await password.fill('password123')
        await confirm.click()
        await expect(dialog.getByRole('alert')).toContainText(message)
        await expectNoHorizontalScroll(page)
        await expectNoHorizontalScroll(page, 'dialog[open]')
      }

      await password.fill('password123')
      await confirm.click()
      await expect(page).toHaveURL(/\/login$/)
      await expect(
        page.getByRole('status').filter({ hasText: '회원 탈퇴가 완료되었습니다.' }),
      ).toBeVisible()
      await expectNoHorizontalScroll(page)
    })
  }

  for (const viewport of [desktop, mobile]) {
    const size = `${viewport.width}x${viewport.height}`

    test(`${size}에서 회원정보 화면의 탭 순서는 보이는 순서와 같다`, async ({ page }) => {
      await page.setViewportSize(viewport)
      const { heading, email, nickname, save, opener } = memberFields(page)
      const back = page.getByRole('link', { name: '상담으로 돌아가기' })
      await page.goto('/member')
      await expect(nickname).toBeVisible()
      await expect(heading).toBeFocused()
      await page.keyboard.press('Shift+Tab')
      await expect(back).toBeFocused()

      const tops = [(await back.boundingBox())!.y]
      for (const target of [email, nickname, save, opener]) {
        await page.keyboard.press('Tab')
        await expect(target).toBeFocused()
        tops.push((await target.boundingBox())!.y)
      }
      expect(tops).toEqual([...tops].sort((a, b) => a - b))
    })
  }

  test('닉네임 저장 중과 저장 뒤에도 초점이 남고 서버 검증 실패는 입력란으로 옮긴다', async ({
    page,
  }) => {
    const saving = gate()
    await onMember(page, 'PATCH', async (route, attempt) => {
      if (attempt === 1) await saving.opened
      if (attempt <= 2) return route.fallback()
      await route.fulfill(attempt === 3 ? invalidNickname('이미 사용 중입니다.') : serverError)
    })
    const { nickname, save } = memberFields(page)
    const saved = page.getByRole('status').filter({ hasText: '닉네임을 변경했습니다.' })
    await page.goto('/member')

    await nickname.fill('바다바람')
    await save.press('Enter')
    await expect(save).toHaveAttribute('aria-busy', 'true')
    await expect(save).toBeFocused()
    saving.open()
    await expect(saved).toBeVisible()
    await expect(save).not.toHaveAttribute('aria-busy')
    await expect(save).toBeFocused()

    await nickname.fill('새벽바람')
    await nickname.press('Enter')
    await expect(saved).toBeVisible()
    await expect(nickname).toBeFocused()

    await save.press('Enter')
    await expect(nickname).toBeFocused()
    await expect(nickname).toHaveAttribute('aria-invalid', 'true')
    await expect(nickname).toHaveAttribute(
      'aria-describedby',
      'member-nickname-hint member-nickname-error',
    )
    await expect(nickname).toHaveAccessibleDescription(/이미 사용 중입니다/)

    await save.press('Enter')
    await expect(page.getByRole('alert')).toContainText('닉네임을 저장하지 못했습니다.')
    await expect(save).toBeFocused()
    await expect(nickname).not.toHaveAttribute('aria-invalid')
  })

  test('탈퇴 창은 초점을 안에 두고 비밀번호 오류는 입력란으로, 닫으면 연 버튼으로 옮긴다', async ({
    page,
  }) => {
    const withdrawing = gate()
    await onMember(page, 'DELETE', async (route, attempt) => {
      if (attempt > 1) return route.fulfill(serverError)
      await withdrawing.opened
      await route.fulfill(wrongPassword('비밀번호가 일치하지 않습니다'))
    })
    const { opener, dialog, password, confirm } = memberFields(page)
    await page.goto('/member')

    for (const close of ['Escape', '취소', '닫기']) {
      await opener.press('Enter')
      await expect(dialog.locator(':focus')).toHaveCount(1)
      if (close === 'Escape') await page.keyboard.press('Escape')
      else await dialog.getByRole('button', { name: close }).click()
      await expect(dialog).toBeHidden()
      await expect(opener).toBeFocused()
    }

    await opener.press('Enter')
    await confirm.press('Enter')
    await expect(password).toBeFocused()
    await expect(password).toHaveAttribute('aria-invalid', 'true')
    await expect(password).toHaveAttribute('aria-describedby', 'member-withdrawal-password-error')

    await password.fill('password123')
    await confirm.press('Enter')
    await expect(confirm).toHaveAttribute('aria-busy', 'true')
    await expect(confirm).toBeFocused()
    withdrawing.open()
    await expect(password).toBeFocused()
    await expect(password).toHaveAttribute('aria-invalid', 'true')
    await expect(confirm).not.toHaveAttribute('aria-busy')

    await password.fill('password123')
    await confirm.press('Enter')
    await expect(dialog.getByRole('alert')).toContainText('회원 탈퇴를 완료하지 못했습니다.')
    await expect(confirm).toBeFocused()
  })

  test('회원정보 다시 시도 뒤에는 초점을 화면 제목에 둔다', async ({ page }) => {
    const reloading = gate()
    await onMember(page, 'GET', async (route, attempt) => {
      if (attempt === 2) return route.fulfill(serverError)
      if (attempt === 3) await reloading.opened
      await route.fallback()
    })
    const { heading, nickname, retry } = memberFields(page)
    await page.goto('/member')

    await retry.press('Enter')
    await expect(heading).toBeFocused()
    reloading.open()
    await expect(nickname).toBeVisible()
    await expect(heading).toBeFocused()
  })

  test('불러오는 동안만 aria-busy를 알리고 알림 영역은 그 바깥에 둔다', async ({ page }) => {
    const loading = gate()
    await onMember(page, 'GET', async (route, attempt) => {
      if (attempt !== 2) return route.fallback()
      await loading.opened
      await route.fulfill(serverError)
    })
    await onMember(page, 'PATCH', (route, attempt) =>
      route.fulfill(attempt === 1 ? invalidNickname('이미 사용 중입니다.') : serverError),
    )
    const { save, retry } = memberFields(page)
    const busy = page.locator('main [aria-busy="true"]')
    const liveInBusy = page.locator('[aria-busy="true"] :is([role="status"], [role="alert"])')
    const liveInContainer = page.locator('[aria-busy] :is([role="status"], [role="alert"])')
    const alert = page.getByRole('alert')
    await page.goto('/member')

    await expect(busy).toHaveCount(1)
    await expect(
      page.getByRole('status').filter({ hasText: '회원정보를 불러오는 중입니다.' }),
    ).toHaveCount(1)
    await expect(liveInBusy).toHaveCount(0)
    loading.open()
    await expect(alert).toContainText('회원정보를 불러오지 못했습니다.')
    await expect(busy).toHaveCount(0)
    await expect(liveInContainer).toHaveCount(0)

    await retry.click()
    await save.click()
    await expect(alert).toContainText('이미 사용 중입니다.')
    await expect(liveInContainer).toHaveCount(0)
    await save.click()
    await expect(alert).toContainText('닉네임을 저장하지 못했습니다.')
    await expect(liveInContainer).toHaveCount(0)
  })

  test('글자는 4.5:1, 입력란과 탈퇴 버튼의 경계는 3:1 이상으로 구분된다', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await onMember(page, 'GET', (route, attempt) =>
      attempt === 2 ? route.fulfill(serverError) : route.fallback(),
    )
    await onMember(page, 'PATCH', (route, attempt) => {
      if (attempt === 1) return route.fallback()
      return route.fulfill(attempt === 2 ? invalidNickname('이미 사용 중입니다.') : serverError)
    })
    await onMember(page, 'DELETE', (route) =>
      route.fulfill(wrongPassword('비밀번호가 일치하지 않습니다')),
    )
    const { email, save, opener, retry, dialog, password, confirm } = memberFields(page)

    async function expectReadable(...targets: Locator[]) {
      for (const target of targets) {
        const { text, background } = await computedColors(target)
        expect.soft(contrast(text, background), String(target)).toBeGreaterThanOrEqual(4.5)
      }
    }
    // 바깥쪽 경계는 칠해진 픽셀로, 입력란 안쪽 경계는 계산된 색으로 잰다.
    async function expectOutlined(selector: string) {
      const pixels = await paintedPixels(page, selector, 3)
      for (const ratio of edgeContrasts(pixels, Math.floor(pixels[0]!.length / 2)))
        expect.soft(ratio, `${selector} 바깥쪽`).toBeGreaterThanOrEqual(3)
      const { border, background } = await computedColors(page.locator(selector))
      if (selector.includes('input'))
        expect.soft(contrast(border, background), `${selector} 안쪽`).toBeGreaterThanOrEqual(3)
    }

    await page.goto('/member')
    await expectReadable(page.getByRole('alert'), retry)
    await retry.click()
    await expect(email).toBeVisible()
    await expectOutlined('input[type="email"]')
    await expectOutlined('input#member-nickname')
    await expectOutlined('.member-page__withdrawal')
    await expectReadable(
      page.getByRole('link', { name: '상담으로 돌아가기' }),
      email,
      page.getByText('앞뒤 공백을 제외하고'),
      page.getByText('탈퇴하면 계정과 상담 내역이'),
      opener,
    )
    await save.click()
    await expectReadable(page.getByText('닉네임을 변경했습니다.'))
    await save.click()
    await expectReadable(page.getByText('이미 사용 중입니다.'))
    await save.click()
    await expectReadable(page.getByText('닉네임을 저장하지 못했습니다.'))

    await opener.click()
    await expect(dialog).toBeVisible()
    await expectOutlined('input#member-withdrawal-password')
    await password.fill('password123')
    await confirm.click()
    await expectReadable(
      dialog.getByText('비밀번호를 입력하면'),
      dialog.getByRole('alert'),
      confirm,
    )
  })

  test('좁은 화면의 버튼, 입력란, 링크는 높이가 44px 이상이다', async ({ page }) => {
    await page.setViewportSize(mobile)
    const { nickname, opener, dialog } = memberFields(page)
    const heights = () =>
      page
        .locator('.member-page :is(a, button, input):visible')
        .evaluateAll((targets) => targets.map((target) => target.getBoundingClientRect().height))
    await page.goto('/member')
    await expect(nickname).toBeVisible()
    expect(Math.min(...(await heights()))).toBeGreaterThanOrEqual(44)

    await opener.click()
    await expect(dialog).toBeVisible()
    expect(Math.min(...(await heights()))).toBeGreaterThanOrEqual(44)
  })
})

test.describe('상담 화면의 안내와 초점', () => {
  const failed = { status: 500, json: errorResponses[500] }
  const messagesUrl = (roomId: number) => new RegExp(`/api/v1/chat-rooms/${roomId}/messages`)
  const roomsUrl = /\/api\/v1\/chat-rooms\?/
  const history = (page: Page) => page.getByRole('region', { name: '대화 내역' })
  const input = (page: Page) => page.getByRole('textbox', { name: '상담할 내용' })
  const answerText = '근로계약서를 먼저 확인해 주세요.'
  const question = '연차는 언제 생기나요?'

  // 두 쪽짜리 상담 목록. 두 번째 쪽의 방은 가장 최근 것이라 목록 맨 위에 붙는다.
  // secondPage가 true를 돌려주면 응답을 직접 처리한 것으로 본다.
  async function mockRoomPages(page: Page, secondPage: (route: Route) => Promise<boolean>) {
    const first = [room(1, longTitle), room(2, '연차 사용 문의')]
    const second = [{ ...room(3, '해고 예고 문의'), updatedAt: '2026-12-21T04:00:00Z' }]
    await page.route(roomsUrl, async (route) => {
      const index = Number(new URL(route.request().url()).searchParams.get('page'))
      if (index && (await secondPage(route))) return
      await route.fulfill({
        json: success({
          content: index ? second : first,
          page: index,
          size: 20,
          totalElements: 3,
          totalPages: 2,
        }),
      })
    })
  }

  test('전송 직후의 답변 대기 안내는 aria-busy 바깥의 status에서 한 번만 알린다', async ({
    page,
  }) => {
    const answer = gate()
    await mockChat(page, { answer: answer.opened })
    await page.goto('/chat/2')
    await expect(history(page)).toHaveAttribute('aria-busy', 'false')
    // 문구가 생기기 전부터 있던 status인지 확인하려고 표시해 둔다.
    await page
      .locator('.conversation > [role="status"]')
      .evaluateAll((regions) => regions.forEach((region) => (region.id = 'announcer')))
    await input(page).fill(question)
    await input(page).press('Enter')

    const waiting = page.getByRole('status').filter({ hasText: '답변을 준비하고 있습니다.' })
    await expect(waiting).toHaveCount(1)
    await expect(waiting.locator(busyAncestors)).toHaveCount(0)
    await expect(waiting).toHaveAttribute('id', 'announcer')

    answer.open()
    await expect(page.getByText(answerText)).toBeVisible()
    await expect(page.locator('#announcer')).toHaveText('')
  })

  test('대화 내역을 불러오는 동안의 안내는 aria-busy 바깥의 status에 있다', async ({ page }) => {
    const loading = gate()
    await mockChat(page)
    await page.route(messagesUrl(2), async (route) => {
      await loading.opened
      await route.fallback()
    })
    await page.goto('/chat/2')
    await expect(history(page)).toHaveAttribute('aria-busy', 'true')

    const status = page.getByRole('status').filter({ hasText: '대화 내역을 불러오는 중입니다.' })
    await expect(status).toHaveCount(1)
    await expect(status.locator(busyAncestors)).toHaveCount(0)
    loading.open()
    await expect(history(page)).toHaveAttribute('aria-busy', 'false')
    await expect(status).toHaveCount(0)
  })

  test('키보드로 전송 버튼을 누르면 입력란에 초점을 둔다', async ({ page }) => {
    const answer = gate()
    await mockChat(page, { answer: answer.opened })
    await page.goto('/chat/2')
    await input(page).fill(question)
    await page.getByRole('button', { name: '질문 전송' }).press('Enter')

    await expect(input(page)).toBeFocused()
    answer.open()
    await expect(page.getByText(answerText)).toBeVisible()
    await expect(input(page)).toBeFocused()
  })

  test('마우스나 터치로 전송하면 소프트 키보드가 다시 뜨지 않게 입력란에 초점을 주지 않는다', async ({
    page,
  }) => {
    await page.setViewportSize(mobile)
    await mockChat(page)
    await page.goto('/chat/2')
    await input(page).fill(question)
    await page.getByRole('button', { name: '질문 전송' }).click()

    await expect(page.getByText(answerText)).toBeVisible()
    await expect(input(page)).not.toBeFocused()
  })

  test('마지막 이전 메시지를 불러오면 대화 내역에 초점을 둔다', async ({ page }) => {
    await mockChat(page)
    await page.route(messagesUrl(1), (route) => {
      const older = new URL(route.request().url()).searchParams.has('cursor')
      return route.fulfill({
        json: success(
          older
            ? lastPage([message(1)])
            : { content: [message(3)], hasNext: true, nextCursor: 'older' },
        ),
      })
    })
    await page.goto('/chat/1')
    await page.getByRole('button', { name: '이전 메시지 불러오기' }).press('Enter')

    await expect(page.getByRole('article')).toHaveCount(2)
    await expect(history(page)).toBeFocused()
  })

  test('대화 내역 다시 시도를 누르면 대화 내역에 초점을 둔다', async ({ page }) => {
    let attempts = 0
    await mockChat(page)
    await page.route(messagesUrl(1), (route) =>
      ++attempts === 1 ? route.fulfill(failed) : route.fallback(),
    )
    await page.goto('/chat/1')
    await page.getByRole('button', { name: '다시 시도', exact: true }).press('Enter')

    await expect(page.getByRole('article')).toHaveCount(2)
    await expect(history(page)).toBeFocused()
  })

  test('상담방 다시 시도를 누르면 대화 영역 제목에 초점을 둔다', async ({ page }) => {
    let attempts = 0
    await mockChat(page)
    await page.route(/\/api\/v1\/chat-rooms\/2$/, (route) =>
      ++attempts === 1 ? route.fulfill(failed) : route.fallback(),
    )
    await page.goto('/chat/2')
    await page.getByRole('button', { name: '다시 시도', exact: true }).press('Enter')

    await expect(page.getByRole('heading', { level: 1, name: '연차 사용 문의' })).toBeFocused()
  })

  test('상담 목록 다시 시도를 누르면 목록 제목에 초점을 둔다', async ({ page }) => {
    let attempts = 0
    await mockChat(page)
    await page.route(roomsUrl, (route) =>
      ++attempts === 1 ? route.fulfill(failed) : route.fallback(),
    )
    await page.goto('/chat')
    await page.getByRole('button', { name: '다시 시도', exact: true }).press('Enter')

    await expect(page.getByRole('link', { name: '연차 사용 문의' })).toBeVisible()
    await expect(page.getByRole('heading', { name: '내 상담' })).toBeFocused()
  })

  test('목록 더 보기가 실패하면 다시 시도로, 마지막 쪽에서는 새로 붙은 첫 상담으로 초점을 옮긴다', async ({
    page,
  }) => {
    await mockChat(page)
    let attempts = 0
    await mockRoomPages(page, async (route) => {
      if (++attempts > 1) return false
      await route.abort('failed')
      return true
    })
    await page.goto('/chat')
    const retry = page.getByRole('button', { name: '다시 시도', exact: true })

    await page.getByRole('button', { name: '더 보기', exact: true }).press('Enter')
    await expect(retry).toBeFocused()
    await retry.press('Enter')
    await expect(page.getByRole('link', { name: '해고 예고 문의' })).toBeFocused()
  })

  test('목록 더 보기 응답 전에 초점을 버리면 응답 뒤에 초점을 옮기지 않는다', async ({ page }) => {
    const more = gate()
    await mockChat(page)
    await mockRoomPages(page, async () => {
      await more.opened
      return false
    })
    await page.goto('/chat')
    await page.getByRole('button', { name: '더 보기', exact: true }).press('Enter')
    await page.evaluate(() => (document.activeElement as HTMLElement).blur())
    more.open()

    await expect(page.getByRole('link', { name: '해고 예고 문의' })).toBeVisible()
    await expect(page.getByRole('button', { name: '더 보기', exact: true })).toHaveCount(0)
    await expect(page.locator('body')).toBeFocused()
  })

  test('대화 복구 버튼을 키보드로 누르면 입력란에 초점을 둔다', async ({ page }) => {
    let reads = 0
    await mockChat(page)
    // 전송이 끊기고 이어지는 내역 확인도 실패해야 복구 버튼이 남는다.
    await page.route(messagesUrl(2), (route) => {
      if (route.request().method() === 'POST') return route.abort('failed')
      return ++reads === 2 ? route.fulfill(failed) : route.fallback()
    })
    await page.goto('/chat/2')
    await input(page).fill(question)
    await input(page).press('Enter')

    await page.getByRole('button', { name: '대화 내역 다시 확인' }).press('Enter')
    await expect(input(page)).toBeFocused()
    await page.getByRole('button', { name: '이전 질문 복원' }).press('Enter')
    await expect(input(page)).toHaveValue(question)
    await expect(input(page)).toBeFocused()
  })

  test('좁은 화면의 새 상담에서 첫 질문을 보내 방이 생겨도 입력란의 초점을 유지한다', async ({
    page,
  }) => {
    await page.setViewportSize(mobile)
    await mockChat(page)
    await page.route(/\/api\/v1\/chat-rooms(\/100)?$/, (route) =>
      route.fulfill({
        status: route.request().method() === 'POST' ? 201 : 200,
        json: success(room(100, '새 상담')),
      }),
    )
    await page.goto('/chat')
    await input(page).fill(question)
    await input(page).press('Enter')

    await expect(page).toHaveURL(/\/chat\/100$/)
    await expect(page.getByText(answerText)).toBeVisible()
    await expect(input(page)).toBeFocused()
  })

  test('좁은 화면에서 방이 생기기 전에 목록을 열었으면 생긴 뒤 화면 제목에 초점을 둔다', async ({
    page,
  }) => {
    const created = gate()
    await page.setViewportSize(mobile)
    await mockChat(page)
    await page.route(/\/api\/v1\/chat-rooms(\/100)?$/, async (route) => {
      const creating = route.request().method() === 'POST'
      if (creating) await created.opened
      await route.fulfill({ status: creating ? 201 : 200, json: success(room(100, '새 상담')) })
    })
    await page.goto('/chat')
    await input(page).fill(question)
    await input(page).press('Enter')

    const list = page.getByRole('complementary', { name: '내 상담' })
    await page.getByRole('button', { name: '상담 목록' }).click()
    await expect(list.getByRole('heading', { name: '내 상담' })).toBeFocused()
    created.open()

    await expect(page).toHaveURL(/\/chat\/100$/)
    await expect(list).toBeHidden()
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  })
})
