import type { Page } from '@playwright/test'
import { mockSession } from './adminMetricsFixtures'
import { expect, test } from './fixtures'

test.use({ viewport: { width: 1360, height: 860 } })

const handle = (page: Page) => page.getByRole('separator', { name: '상담 목록 너비 조절' })
const sidebar = (page: Page) => page.getByRole('complementary', { name: '내 상담' })

async function expectSidebarWidth(page: Page, width: number) {
  await expect.poll(async () => (await sidebar(page).boundingBox())?.width).toBe(width)
  await expect.poll(async () => (await page.getByRole('main').boundingBox())?.x).toBe(width)
}

// 핸들 가운데를 잡아 가로로만 끈다.
async function dragHandle(page: Page, toX: (from: number) => number, y = 430) {
  await expect(handle(page)).toBeVisible()
  const box = (await handle(page).boundingBox())!
  const from = box.x + box.width / 2
  await page.mouse.move(from, y)
  await page.mouse.down()
  await page.mouse.move(toX(from), y, { steps: 5 })
  await page.mouse.up()
}

test('핸들을 끌면 사이드바 폭이 바뀌고 새로고침과 화면 이동 뒤에도 유지된다', async ({ page }) => {
  const unexpected = await mockSession(page)
  await page.goto('/chat')
  await expectSidebarWidth(page, 336)

  // 대화 헤더 높이에서 잡아 헤더 배경이 핸들을 가리지 않는지 함께 확인한다.
  await dragHandle(page, (from) => from + 80, 40)
  await expectSidebarWidth(page, 416)

  await page.reload()
  await expectSidebarWidth(page, 416)

  await page.getByRole('link', { name: '회원정보 관리' }).click()
  await expect(page).toHaveURL(/\/member$/)
  await page.getByRole('link', { name: '상담으로 돌아가기' }).click()
  await expect(page).toHaveURL(/\/chat$/)
  await expectSidebarWidth(page, 416)
  expect(unexpected).toEqual([])
})

test('끝까지 끌면 280px과 480px에서 멈추고 280px에서도 계정 영역이 넘치지 않는다', async ({
  page,
}) => {
  const nickname = 'W'.repeat(20)
  await mockSession(page, 'ADMIN')
  await page.route('**/api/v1/members/me', (route) =>
    route.fulfill({
      json: {
        success: true,
        message: 'success',
        data: { memberId: 1, email: 'admin@example.test', nickname, memberRole: 'ADMIN' },
      },
    }),
  )
  await page.goto('/chat')
  await expect(sidebar(page).getByText(nickname)).toBeVisible()

  await dragHandle(page, () => 1300)
  await expectSidebarWidth(page, 480)
  await dragHandle(page, () => 0)
  await expectSidebarWidth(page, 280)

  for (const selector of ['.chat-sidebar', 'html']) {
    const overflow = await page
      .locator(selector)
      .evaluate((element) => element.scrollWidth - element.clientWidth)
    expect(overflow, selector).toBeLessThanOrEqual(0)
  }
  // 버튼의 투명한 여백은 빼고, 보이는 아이콘이 계정 영역 안에서 끝나는지 본다.
  const account = (await page.locator('.chat-sidebar__account').boundingBox())!
  const lastIcon = (await page.locator('.chat-sidebar__logout svg').boundingBox())!
  expect(lastIcon.x + lastIcon.width).toBeLessThanOrEqual(account.x + account.width)

  const boxes = await Promise.all(
    [
      sidebar(page).getByRole('link', { name: '회원정보 관리', exact: true }),
      sidebar(page).getByRole('link', { name: '관리자 통계', exact: true }),
      sidebar(page).getByRole('button', { name: '로그아웃' }),
    ].map(async (control) => (await control.boundingBox())!),
  )
  for (const [index, a] of boxes.entries()) {
    for (const b of boxes.slice(index + 1)) {
      const overlaps =
        a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
      expect(overlaps, JSON.stringify([a, b])).toBe(false)
    }
  }
})

test('계정 영역은 닉네임, 메뉴, 로그아웃을 낮은 한 줄에 담는다', async ({ page }) => {
  await mockSession(page)
  await page.goto('/chat')
  const account = page.locator('.chat-sidebar__account')
  const logout = account.getByRole('button', { name: '로그아웃', exact: true })
  await expect(logout).toHaveAttribute('title', '로그아웃')

  const centers = await Promise.all(
    [
      account.locator('.chat-sidebar__nickname'),
      account.getByRole('link', { name: '회원정보 관리', exact: true }),
      account.getByRole('link', { name: '관리자 통계', exact: true }),
      logout,
    ].map(async (item) => {
      const box = (await item.boundingBox())!
      return box.y + box.height / 2
    }),
  )
  expect(Math.max(...centers) - Math.min(...centers)).toBeLessThanOrEqual(1)
  expect((await account.boundingBox())!.height).toBeLessThanOrEqual(45)
})

test('입력창은 바닥에서 떠 있고 안내 문구가 그 아래 계정 영역과 같은 높이에 온다', async ({
  page,
}) => {
  await mockSession(page)
  await page.goto('/chat')
  const account = page.locator('.chat-sidebar__account')
  const bar = page.locator('.conversation__input')
  const notice = page.locator('.conversation__notice')
  const input = page.getByRole('textbox', { name: '상담할 내용' })
  const send = page.getByRole('button', { name: '질문 전송' })
  const box = async (item: typeof bar) => (await item.boundingBox())!

  await expect(input).toBeVisible()
  expect(await box(account)).toMatchObject({ y: 815, height: 45 })
  expect(await box(notice)).toMatchObject({ y: 815, height: 45 })
  // 대화 내용과 같은 폭으로, 안내 문구 바로 위에 놓인다.
  expect(await box(bar)).toEqual({ x: 336 + 90, y: 769, width: 844, height: 46 })

  // 창이 좁으면 계정 영역과 같은 26px 여백을 둔다.
  await page.setViewportSize({ width: 1125, height: 860 })
  expect((await box(account.locator('.chat-sidebar__avatar'))).x).toBe(26)
  expect(await box(bar)).toMatchObject({ x: 336 + 26, width: 789 - 26 * 2 })

  // 늘어날 때는 위로 자라고 아래 여백과 전송 버튼은 그대로다.
  const bottom = async (item: typeof bar) => (await box(item)).y + (await box(item)).height
  await input.fill('첫 줄\n둘째 줄\n셋째 줄')
  await expect.poll(async () => (await box(bar)).height).toBe(46 + 24 * 2)
  await input.fill('줄\n'.repeat(30))
  await expect.poll(async () => (await box(bar)).height).toBe(162)
  expect(await bottom(bar)).toBe(815)
  expect(await bottom(send)).toBe(814)
  // 이어 쓰면 아래 여백까지 스크롤되어 커서가 있는 마지막 줄이 흐려지지 않는다.
  await input.press('ControlOrMeta+End')
  await input.press('End')
  await page.keyboard.type('끝')
  expect(
    await input.evaluate((item) => item.scrollHeight - item.scrollTop - item.clientHeight),
  ).toBe(0)
  await input.fill('')
  await expect.poll(async () => (await box(bar)).height).toBe(46)
})

test('휴대폰 폭에서도 입력창은 한 줄이고 한도에 가까울 때만 글자 수를 보여준다', async ({
  page,
}) => {
  await mockSession(page)
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/chat')
  const bar = page.locator('.conversation__input')
  const input = page.getByRole('textbox', { name: '상담할 내용' })
  const count = page.getByText('/ 2,000')
  const width = async () => (await count.boundingBox())!.width

  await expect(input).toBeVisible()
  await expect(input).toHaveAccessibleDescription(/0 \/ 2,000/)
  expect(await bar.boundingBox()).toMatchObject({ x: 16, width: 288, height: 46 })
  // 문구가 두 줄이 되어도 입력창과 화면 바닥 사이에 여백을 두고 들어간다.
  const text = await page.locator('.conversation__notice').evaluate((element) => {
    const range = document.createRange()
    range.selectNodeContents(element)
    const { top, bottom } = range.getBoundingClientRect()
    return { top, bottom }
  })
  const barBottom = (await bar.boundingBox())!.y + 46
  expect(text.top - barBottom).toBeGreaterThanOrEqual(8)
  expect(640 - text.bottom).toBeGreaterThanOrEqual(8)
  expect(await width()).toBeLessThanOrEqual(1)
  expect((await input.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  const send = (await page.getByRole('button', { name: '질문 전송' }).boundingBox())!
  expect([send.width, send.height]).toEqual([44, 44])

  await input.fill('가'.repeat(1800))
  await expect.poll(width).toBeGreaterThan(40)
  // 글자 수는 입력 글 아래 줄로 내려가 입력 폭을 줄이지 않는다.
  expect((await input.boundingBox())!.width).toBeGreaterThanOrEqual(250)
  expect((await count.boundingBox())!.y).toBeGreaterThan(
    (await input.boundingBox())!.y + (await input.boundingBox())!.height - 1,
  )
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('사이드바 상단은 로고를 대화 제목과 같은 높이에 두고 새 상담 버튼을 가볍게 보여준다', async ({
  page,
}) => {
  await mockSession(page)
  await page.goto('/chat')
  const create = sidebar(page).getByRole('button', { name: '새 상담', exact: true })
  expect((await create.boundingBox())!.height).toBe(40)
  await expect(create).toHaveCSS('font-weight', '600')

  const [logo, title] = await Promise.all(
    [page.locator('.chat-sidebar__brand'), page.locator('.chat__header h1')].map(async (item) => {
      const box = (await item.boundingBox())!
      return box.y + box.height / 2
    }),
  )
  expect(Math.abs(logo! - title!)).toBeLessThanOrEqual(1)

  // 좁은 화면에서는 손가락으로 누르기 쉬운 높이를 지킨다.
  await page.setViewportSize({ width: 375, height: 812 })
  await page.getByRole('button', { name: '상담 목록' }).click()
  expect((await create.boundingBox())!.height).toBeGreaterThanOrEqual(44)
})

test('상담 검색 바는 파란 외곽선 없이 부드럽게 펼쳐지고 접힌다', async ({ page }) => {
  await mockSession(page)
  await page.goto('/chat')
  const panel = page.locator('#chat-room-search')
  const input = page.getByRole('searchbox', { name: '상담 제목 검색' })
  const transitions = () =>
    panel.evaluate((element) => (element as HTMLElement).dataset.ran?.split(',') ?? [])
  await panel.evaluate((element) => {
    element.addEventListener('transitionrun', (event) => {
      if (event.target !== element) return
      const { dataset } = element as HTMLElement
      const { propertyName } = event as TransitionEvent
      dataset.ran = [dataset.ran, propertyName].filter(Boolean).join(',')
    })
  })

  await page.getByRole('button', { name: '상담 검색', exact: true }).click()
  await expect(panel).toHaveText('')
  await expect(input).not.toHaveAttribute('aria-describedby')
  await expect(input).toBeFocused()
  await expect(input).toHaveCSS('outline-color', 'rgba(0, 0, 0, 0)')
  await expect.poll(transitions).toEqual(['grid-template-rows', 'opacity'])
  await expect.poll(async () => (await panel.boundingBox())!.height).toBe(44)

  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  expect(await transitions()).toHaveLength(4)
  await expect(page.getByRole('button', { name: '상담 검색', exact: true })).toBeFocused()

  // 동작 줄이기 설정에서도 바로 펼쳐져 쓸 수 있어야 한다.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.getByRole('button', { name: '상담 검색', exact: true }).click()
  await expect(input).toBeFocused()
  await expect(panel).toHaveCSS('opacity', '1')
})

test('키보드 화살표로 16px씩 조절하고 현재 값을 알린다', async ({ page }) => {
  await mockSession(page)
  await page.goto('/chat')
  const resizer = handle(page)
  await expect(resizer).toHaveAttribute('aria-orientation', 'vertical')
  await expect(resizer).toHaveAttribute('aria-valuemin', '280')
  await expect(resizer).toHaveAttribute('aria-valuemax', '480')
  await expect(resizer).toHaveAttribute('aria-valuenow', '336')

  await resizer.focus()
  await page.keyboard.press('ArrowRight')
  await expect(resizer).toHaveAttribute('aria-valuenow', '352')
  await expectSidebarWidth(page, 352)

  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await expect(resizer).toHaveAttribute('aria-valuenow', '320')
  await expectSidebarWidth(page, 320)
})

test('좁은 화면에서는 저장한 폭이 있어도 핸들이 없고 목록이 화면 전체를 쓴다', async ({ page }) => {
  await mockSession(page)
  await page.addInitScript(() => localStorage.setItem('chat-sidebar-width', '480'))
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/chat')
  await page.getByRole('button', { name: '상담 목록' }).click()

  await expect(sidebar(page)).toBeVisible()
  await expect(page.locator('.chat__resizer')).toBeAttached()
  await expect(page.locator('.chat__resizer')).toBeHidden()
  await expect.poll(async () => (await sidebar(page).boundingBox())?.width).toBe(375)
})
