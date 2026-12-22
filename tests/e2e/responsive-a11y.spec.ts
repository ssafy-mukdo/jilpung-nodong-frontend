import type { Page } from '@playwright/test'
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
