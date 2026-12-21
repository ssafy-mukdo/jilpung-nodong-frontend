import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'

function success<T>(data: T) {
  return { success: true, message: 'success', data }
}

function room(roomId: number, title: string) {
  return {
    roomId,
    title,
    createdAt: '2026-12-20T04:00:00Z',
    updatedAt: '2026-12-20T04:00:00Z',
  }
}

async function mockRooms(page: Page, initialRooms: ReturnType<typeof room>[]) {
  const rooms = [...initialRooms]
  const requests: string[] = []
  const failedMethods = new Set<string>()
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
  await page.route(/\/api\/v1\/chat-rooms(?:[/?]|$)/, async (route) => {
    const request = route.request()
    const method = request.method()
    const url = new URL(request.url())
    const isCollection = url.pathname.endsWith('/chat-rooms')
    const roomId = Number(url.pathname.split('/').at(-1))
    const selected = rooms.find((entry) => entry.roomId === roomId)
    expect(request.headers()['authorization']).toBe('Bearer test-access')
    requests.push(`${method} ${url.pathname}${url.search}`)

    if (method === 'GET' && url.pathname.endsWith('/messages')) {
      expect(url.searchParams.get('size')).toBe('20')
      await route.fulfill({ json: success({ content: [], hasNext: false, nextCursor: null }) })
    } else if (failedMethods.delete(method)) {
      await route.fulfill({
        status: 500,
        json: { success: false, message: '요청을 처리할 수 없습니다.' },
      })
    } else if (method === 'GET' && isCollection) {
      const pageNumber = Number(url.searchParams.get('page') ?? 0)
      const size = Number(url.searchParams.get('size') ?? 20)
      await route.fulfill({
        json: success({
          content: rooms.slice(pageNumber * size, (pageNumber + 1) * size),
          page: pageNumber,
          size,
          totalElements: rooms.length,
          totalPages: Math.ceil(rooms.length / size),
        }),
      })
    } else if (method === 'POST' && isCollection) {
      const created = room(100, '새 상담')
      expect(request.postData()).toBeNull()
      rooms.unshift(created)
      await route.fulfill({ status: 201, json: success(created) })
    } else if (method === 'GET' && selected) {
      await route.fulfill({ json: success(selected) })
    } else if (method === 'PATCH' && selected) {
      const patch = request.postDataJSON()
      expect(patch).toEqual({ title: '퇴직금 지급 문의' })
      selected.title = patch.title
      await route.fulfill({ json: success(selected) })
    } else if (method === 'DELETE' && selected) {
      rooms.splice(rooms.indexOf(selected), 1)
      await route.fulfill({ status: 204 })
    } else {
      await route.fulfill({
        status: 404,
        json: { success: false, errorCode: 'CHAT_ROOM_NOT_FOUND' },
      })
    }
  })
  return { requests, failedMethods }
}

test('상담 생성 확인을 취소한 뒤 생성하고 제목을 변경하고 삭제한다', async ({ page }) => {
  const { requests } = await mockRooms(page, [room(1, '임금 명세서 문의')])
  await page.goto('/chat')
  await expect(page.getByRole('link', { name: '임금 명세서 문의' })).toBeVisible()

  const create = page.getByRole('button', { name: '새 상담', exact: true })
  await create.click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: '취소' }).click()
  expect(requests.some((request) => request.startsWith('POST'))).toBe(false)

  await create.click()
  await dialog.getByRole('button', { name: '만들기' }).click()
  await expect(page).toHaveURL(/\/chat\/100$/)

  await page.getByRole('button', { name: '제목 변경' }).click()
  await dialog.getByRole('textbox').fill('퇴직금 지급 문의')
  await dialog.getByRole('button', { name: '저장' }).click()
  await expect(page.getByRole('link', { name: '퇴직금 지급 문의' })).toBeVisible()

  await page.getByRole('button', { name: '상담 삭제' }).click()
  await dialog.getByRole('button', { name: '삭제', exact: true }).click()
  await expect(page).toHaveURL(/\/chat$/)
  await expect(page.getByRole('link', { name: '퇴직금 지급 문의' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: '임금 명세서 문의' })).toBeVisible()
})

test('모바일에서 불러온 목록을 검색하고 더 보기로 다음 페이지를 연다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const rooms = Array.from({ length: 20 }, (_, index) =>
    room(index + 1, `근로계약 상담 ${index + 1}`),
  )
  rooms.push(room(21, '연차 사용 문의'))
  await mockRooms(page, rooms)
  await page.goto('/chat')

  await page.getByRole('button', { name: '상담 검색' }).click()
  const search = page.getByRole('searchbox', { name: '상담 제목 검색' })
  await search.fill('연차')
  await expect(page.getByRole('link', { name: /근로계약 상담/ })).toHaveCount(0)
  await page.getByRole('button', { name: '더 보기' }).click()
  await page.getByRole('link', { name: '연차 사용 문의' }).click()
  await expect(page).toHaveURL(/\/chat\/21$/)
  await expect(page.getByRole('heading', { name: '연차 사용 문의' })).toBeVisible()
  await page.getByRole('button', { name: '상담 목록' }).click()
  await expect(page.getByRole('navigation', { name: '상담 목록' })).toBeVisible()
  await expect(page).toHaveURL(/\/chat\/21$/)
  await page.getByRole('button', { name: '선택한 상담으로 돌아가기' }).click()
  await expect(page.getByRole('heading', { name: '연차 사용 문의' })).toBeVisible()
})

test('목록 조회와 상담 생성 실패에서 재시도 후 상담을 계속할 수 있다', async ({ page }) => {
  const { failedMethods } = await mockRooms(page, [room(1, '급여 문의')])
  failedMethods.add('GET')
  await page.goto('/chat')
  await page.getByRole('button', { name: /다시 시도/ }).click()
  await expect(page.getByRole('link', { name: '급여 문의' })).toBeVisible()

  failedMethods.add('POST')
  await page.getByRole('button', { name: '새 상담', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: '만들기' }).click()
  await expect(dialog.getByRole('alert')).toBeVisible()
  await expect(page).toHaveURL(/\/chat$/)
  await dialog.getByRole('button', { name: '만들기' }).click()
  await expect(page).toHaveURL(/\/chat\/100$/)
})
