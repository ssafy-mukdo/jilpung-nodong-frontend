import { test as base } from '@playwright/test'

export { expect } from '@playwright/test'

export const test = base.extend({
  page: async ({ page }, use) => {
    await page.route('**/api/v1/auth/refresh', (route) =>
      route.fulfill({
        status: 401,
        json: { success: false, errorCode: 'INVALID_REFRESH_TOKEN' },
      }),
    )
    await use(page)
  },
})
