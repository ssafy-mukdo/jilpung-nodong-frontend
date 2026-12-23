import type { Page } from '@playwright/test'
import { mockSession } from './adminMetricsFixtures'
import { expect, test } from './fixtures'

test.use({ viewport: { width: 1360, height: 860 } })

const handle = (page: Page) => page.getByRole('separator', { name: '관리자 메뉴 너비 조절' })
const sidebar = (page: Page) => page.getByRole('complementary', { name: '관리자 메뉴' })

async function expectSidebarWidth(page: Page, width: number) {
  await expect.poll(async () => (await sidebar(page).boundingBox())?.width).toBe(width)
  await expect.poll(async () => (await page.getByRole('main').boundingBox())?.x).toBe(width)
}

// 핸들 가운데를 잡아 가로로만 끈다.
async function dragHandle(page: Page, dx: number) {
  await expect(handle(page)).toBeVisible()
  const box = (await handle(page).boundingBox())!
  const from = box.x + box.width / 2
  await page.mouse.move(from, 430)
  await page.mouse.down()
  await page.mouse.move(from + dx, 430, { steps: 5 })
  await page.mouse.up()
}

test('핸들을 끌어 바꾼 폭이 새로고침과 답변 비교 화면에서도 유지된다', async ({ page }) => {
  await mockSession(page)
  await page.goto('/admin')
  await expectSidebarWidth(page, 240)

  await dragHandle(page, 60)
  await expectSidebarWidth(page, 300)

  await page.reload()
  await expectSidebarWidth(page, 300)

  await page.getByRole('link', { name: '답변 비교' }).click()
  await expect(page).toHaveURL('/admin/evaluations')
  await expectSidebarWidth(page, 300)
})

test('키보드 화살표로 16px씩 조절하고 200px과 360px 안에 머문다', async ({ page }) => {
  await mockSession(page)
  await page.goto('/admin')
  const resizer = handle(page)
  await expect(resizer).toHaveAttribute('aria-orientation', 'vertical')
  await expect(resizer).toHaveAttribute('aria-valuemin', '200')
  await expect(resizer).toHaveAttribute('aria-valuemax', '360')
  await expect(resizer).toHaveAttribute('aria-valuenow', '240')

  await resizer.focus()
  await page.keyboard.press('ArrowRight')
  await expect(resizer).toHaveAttribute('aria-valuenow', '256')
  await expectSidebarWidth(page, 256)
  await page.keyboard.press('ArrowLeft')
  await expectSidebarWidth(page, 240)

  await dragHandle(page, -200)
  await expectSidebarWidth(page, 200)
  await dragHandle(page, 400)
  await expectSidebarWidth(page, 360)
})

test('760px 이하에서는 저장한 폭이 있어도 핸들이 없고 사이드바가 화면 전체를 쓴다', async ({
  page,
}) => {
  await mockSession(page)
  await page.addInitScript(() => localStorage.setItem('admin-sidebar-width', '360'))
  await page.setViewportSize({ width: 760, height: 844 })
  await page.goto('/admin')

  await expect(sidebar(page)).toBeVisible()
  await expect(page.locator('.admin-sidebar__resizer')).toBeAttached()
  await expect(page.locator('.admin-sidebar__resizer')).toBeHidden()
  await expect.poll(async () => (await sidebar(page).boundingBox())?.width).toBe(760)
})

test('상담으로 돌아가기는 36px 한 줄이고 좁은 화면에서는 44px 이상이다', async ({ page }) => {
  await mockSession(page)
  await page.goto('/admin')
  const back = sidebar(page).getByRole('link', { name: '상담으로 돌아가기' })
  const height = async () => (await back.boundingBox())?.height
  await expect.poll(height).toBe(36)
  await expect(page.locator('.admin-sidebar__foot')).toHaveText('상담으로 돌아가기')

  await handle(page).focus()
  for (let step = 0; step < 3; step++) await page.keyboard.press('ArrowLeft')
  await expectSidebarWidth(page, 200)
  await expect.poll(height).toBe(36)
  await expect(back).toHaveCSS('white-space', 'nowrap')
  expect(await back.evaluate((link) => link.scrollWidth - link.clientWidth)).toBeLessThanOrEqual(0)

  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(height).toBeGreaterThanOrEqual(44)
})
