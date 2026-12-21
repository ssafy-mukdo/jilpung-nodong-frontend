import { test, expect } from '@playwright/test'
test('기본 화면과 동작 줄이기 설정', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '질풍노도' })).toBeVisible()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(page.locator('html')).toHaveCSS('--motion-normal', '0ms')
})
