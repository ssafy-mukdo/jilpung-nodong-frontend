import { createServer, type ServerResponse } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'

const question = '퇴사한 지 2주가 지났는데 퇴직금을 받지 못했어요. 어떻게 요청하나요?'
const partial = '먼저 근로계약서와 급여명세서를 준비해 주세요. '
const remainder =
  '퇴직금은 원칙적으로 퇴직일부터 14일 이내에 지급해야 합니다.\n회사에 지급 예정일을 서면으로 문의해 보세요.'
const sources = [
  { type: 'LAW', id: 1, title: '근로자퇴직급여 보장법 제9조', docNo: null, answeredAt: null },
]
const success = (data: unknown) => ({ success: true, message: 'success', data })
const room = (roomId: number) => ({
  roomId,
  title: roomId === 2 ? '연차 사용 문의' : '퇴직금 지급 문의',
  createdAt: '2026-12-20T04:00:00Z',
  updatedAt: '2026-12-20T04:00:00Z',
})
const message = (roomId: number, assistant = false) => ({
  messageId: assistant ? 12 : 11,
  roomId,
  replyToMessageId: assistant ? 11 : null,
  messageRole: assistant ? 'ASSISTANT' : 'USER',
  content: assistant ? partial + remainder : question,
  sources: assistant ? sources : [],
  createdAt: '2026-12-20T04:00:00Z',
})
const event = (name: string, data: unknown) =>
  `event: ${name}\r\ndata: ${JSON.stringify(data)}\r\n\r\n`

// A real HTTP response is necessary: route.fulfill buffers its body and cannot prove
// that the UI renders before EOF or that TextDecoder joins split Korean UTF-8 bytes.
async function mockStream(
  page: Page,
  mode: 'done' | 'error' | 'disconnect' | 'tool' = 'done',
  longHistory = false,
) {
  const requests: string[] = []
  let response: ServerResponse | undefined
  let release: (() => void) | undefined
  let postedRoom = 1
  let saved = false
  let created = false
  let failCreate = false
  let failRecovery = false
  let generatedTitle: string | undefined
  let titleChecks = 0
  // The server names a new room in the background, so the list and the first
  // lookup after the answer can still carry the default title.
  const stored = (id: number) =>
    id === 100 && generatedTitle
      ? { ...room(id), title: titleChecks > 1 ? generatedTitle : '새 상담' }
      : room(id)
  const server = createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept')
    if (req.method === 'OPTIONS') {
      res.writeHead(204).end()
      return
    }
    response = res
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
    })
    res.flushHeaders()
    const bytes = Buffer.from(
      event('meta', { requestId: 'e2e-stream-1', roomId: postedRoom, userMessageId: 11 }) +
        event('delta', { text: partial }),
    )
    const split = bytes.indexOf(Buffer.from('먼')) + 1
    res.write(bytes.subarray(0, split))
    await delay(60)
    if (res.destroyed) return
    res.write(bytes.subarray(split))
    await new Promise<void>((resolve) => {
      release = resolve
      res.once('close', resolve)
    })
    if (res.destroyed) return
    if (mode === 'tool') {
      res.end(
        event('error', {
          errorCode: 'TOOL_UNAVAILABLE',
          message: '상담 자료를 조회하지 못해 답변하지 못했습니다.',
          actions: ['CONNECT_COUNSELOR', 'ASK_BOARD'],
        }),
      )
      return
    }
    if (mode !== 'done') failRecovery = true
    if (mode === 'disconnect') {
      res.destroy()
      return
    }
    if (mode === 'error') {
      res.end(event('error', { errorCode: 'AI_UNAVAILABLE', message: '답변 생성에 실패했습니다.' }))
      return
    }
    saved = true
    res.end(
      event('delta', { text: remainder }) +
        event('done', { assistantMessageId: 12, responseType: 'RAG', sources }),
    )
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('SSE mock server failed')
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname
    requests.push(`${req.method()} ${path}`)
    if (path.endsWith('/auth/refresh'))
      return route.fulfill({
        json: success({ accessToken: 'test-access', tokenType: 'Bearer', expiresIn: 1800 }),
      })
    if (path.endsWith('/members/me'))
      return route.fulfill({
        json: success({
          memberId: 1,
          email: 'member@example.com',
          nickname: '민서',
          memberRole: 'USER',
        }),
      })
    expect(req.headers().authorization).toBe('Bearer test-access')
    if (path.endsWith('/messages') && req.method() === 'POST') {
      expect(req.postDataJSON()).toEqual({ content: question })
      expect(req.headers().accept).toContain('text/event-stream')
      postedRoom = Number(path.split('/').at(-2))
      return route.continue({ url: `http://127.0.0.1:${address.port}/stream` })
    }
    if (path.endsWith('/messages')) {
      if (failRecovery) {
        failRecovery = false
        return route.fulfill({ status: 500, json: { success: false, message: '기록 조회 실패' } })
      }
      const id = Number(path.split('/').at(-2))
      const content =
        id === postedRoom && response
          ? saved
            ? [message(id, true), message(id)]
            : [message(id)]
          : []
      const older =
        longHistory && id === 1
          ? Array.from({ length: 12 }, (_, index) => ({
              ...message(id, index % 2 === 0),
              messageId: 100 + index,
              content: (index % 2 ? question : partial + remainder).repeat(3),
              createdAt: '2026-12-19T04:00:00Z',
            }))
          : []
      return route.fulfill({
        json: success({ content: [...content, ...older], hasNext: false, nextCursor: null }),
      })
    }
    if (path.endsWith('/chat-rooms') && req.method() === 'POST') {
      expect(req.postData()).toBeNull()
      if (failCreate) {
        failCreate = false
        return route.fulfill({ status: 500, json: { success: false, message: '상담방 생성 실패' } })
      }
      created = true
      return route.fulfill({ status: 201, json: success(stored(100)) })
    }
    if (path.endsWith('/chat-rooms'))
      return route.fulfill({
        json: success({
          content: [
            room(1),
            room(2),
            ...(created ? [{ ...room(100), ...(generatedTitle ? { title: '새 상담' } : {}) }] : []),
          ],
          page: 0,
          size: 20,
          totalElements: created ? 3 : 2,
          totalPages: 1,
        }),
      })
    const id = Number(path.split('/').at(-1))
    if (id === 100 && saved) titleChecks += 1
    return route.fulfill({ json: success(stored(id)) })
  })
  return {
    requests,
    failCreate: () => {
      failCreate = true
    },
    titleAfterAnswer: (title: string) => {
      generatedTitle = title
    },
    finish: () => release?.(),
    close: async () => {
      release?.()
      response?.destroy()
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}
const posts = (requests: string[]) =>
  requests.filter((request) => request.startsWith('POST ') && request.includes('/chat-rooms'))

async function submit(page: Page) {
  await page.getByRole('textbox', { name: '상담할 내용' }).fill(question)
  await page.getByRole('button', { name: '질문 전송' }).click()
  await expect(page.getByRole('article', { name: '질풍노동 답변' })).toContainText(partial.trim())
}

test('실제 분할 UTF-8 SSE를 점진 표시하고 중복 전송을 막으며 완료 기록과 출처를 유지한다', async ({
  page,
}) => {
  const mock = await mockStream(page)
  try {
    await page.goto('/chat/1')
    await submit(page)
    await expect(page.getByText(remainder, { exact: false })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '질문 전송' })).toBeDisabled()
    await page.getByRole('textbox', { name: '상담할 내용' }).press('Enter')
    expect(posts(mock.requests)).toHaveLength(1)
    mock.finish()
    const assistant = page.getByRole('article', { name: '질풍노동 답변' })
    await expect(assistant).toContainText(remainder)
    await expect(page.getByRole('article', { name: '내 질문' })).toHaveCount(1)
    await expect(assistant).toHaveCount(1)
    await page.getByRole('button', { name: '참고 출처 1건' }).click()
    await expect(page.getByText(sources[0]!.title)).toBeVisible()
    await page.screenshot({ path: '../wireframes/t08-chat-desktop.png' })
    await page.setViewportSize({ width: 390, height: 844 })
    const history = page.getByRole('region', { name: '대화 내역' })
    await history.evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    await expect(page.getByRole('textbox', { name: '상담할 내용' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({ path: '../wireframes/t08-chat-mobile.png' })
    await page.reload()
    await expect(assistant).toContainText(partial + remainder)
    await expect(assistant).toHaveCount(1)
    await expect(page.getByRole('article', { name: '내 질문' })).toHaveCount(1)
    await expect(page.getByRole('button', { name: '참고 출처 1건' })).toBeVisible()
    expect(posts(mock.requests)).toHaveLength(1)
  } finally {
    await mock.close()
  }
})

for (const mode of ['error', 'disconnect'] as const) {
  test(`${mode}: 불확실한 응답은 자동 재전송하지 않고 기록 확인과 질문 복원만 수행한다`, async ({
    page,
  }) => {
    const mock = await mockStream(page, mode)
    try {
      await page.goto('/chat/1')
      await submit(page)
      mock.finish()
      await expect(
        page.getByRole('alert').filter({ hasText: '저장 여부를 확인하지 못했습니다' }),
      ).toBeVisible()
      expect(posts(mock.requests)).toHaveLength(1)
      await page.getByRole('button', { name: '대화 내역 다시 확인' }).click()
      await expect(page.getByRole('article', { name: '내 질문' })).toHaveCount(1)
      expect(posts(mock.requests)).toHaveLength(1)
      await page.getByRole('button', { name: '이전 질문 복원' }).click()
      await expect(page.getByRole('textbox', { name: '상담할 내용' })).toHaveValue(question)
      expect(posts(mock.requests)).toHaveLength(1)
    } finally {
      await mock.close()
    }
  })
}

test('보낸 질문을 입력창에서 비우고 잠갔다가 답변이 끝나면 바로 이어서 쓸 수 있다', async ({
  page,
}) => {
  const mock = await mockStream(page)
  try {
    await page.goto('/chat/1')
    const input = page.getByRole('textbox', { name: '상담할 내용' })
    const assistant = page.getByRole('article', { name: '질풍노동 답변' })
    await input.fill(question)
    await input.press('Enter')
    await expect(assistant).toContainText(partial.trim())
    await expect(page.getByRole('article', { name: '내 질문' })).toContainText(question)
    await expect(input).toHaveValue('')
    await expect(input).toBeDisabled()
    await expect(input).not.toBeEditable()
    mock.finish()
    await expect(assistant).toContainText(remainder)
    await expect(input).toBeEnabled()
    await expect(input).toBeFocused()
    await page.keyboard.type('이어서')
    await expect(input).toHaveValue('이어서')
  } finally {
    await mock.close()
  }
})

test('답변을 받는 동안 다른 곳으로 옮긴 초점은 입력창으로 되돌리지 않는다', async ({ page }) => {
  const mock = await mockStream(page)
  try {
    await page.goto('/chat/1')
    const input = page.getByRole('textbox', { name: '상담할 내용' })
    const history = page.getByRole('region', { name: '대화 내역' })
    const assistant = page.getByRole('article', { name: '질풍노동 답변' })
    await input.fill(question)
    await input.press('Enter')
    await expect(assistant).toContainText(partial.trim())
    await history.focus()
    mock.finish()
    await expect(assistant).toContainText(remainder)
    await expect(input).toBeEnabled()
    await expect(history).toBeFocused()
  } finally {
    await mock.close()
  }
})

test('새 상담의 첫 질문이 거절되면 만들어진 방의 입력창에 되돌린다', async ({ page }) => {
  const mock = await mockStream(page)
  try {
    await page.route('**/api/v1/chat-rooms/100/messages', (route) =>
      route.fulfill({
        status: 503,
        json: { success: false, errorCode: 'AI_UNAVAILABLE', message: '답변하지 못했습니다.' },
      }),
    )
    await page.goto('/chat')
    const input = page.getByRole('textbox', { name: '상담할 내용' })
    await input.fill(question)
    await page.getByRole('button', { name: '질문 전송' }).click()
    await expect(
      page.getByRole('alert').filter({ hasText: '지금은 답변 서버에 문제가 있어' }),
    ).toBeVisible()
    await expect(page).toHaveURL(/\/chat\/100$/)
    await expect(input).toHaveValue(question)
    await expect(page.getByRole('button', { name: '질문 전송' })).toBeEnabled()
  } finally {
    await mock.close()
  }
})

test('답변 서버 장애로 시작 전에 거절되면 서버 문제를 안내하고 입력을 유지한다', async ({
  page,
}) => {
  const mock = await mockStream(page)
  try {
    await page.route('**/api/v1/chat-rooms/1/messages', (route) =>
      route.fulfill({
        status: 503,
        json: {
          success: false,
          errorCode: 'AI_UNAVAILABLE',
          message: '답변을 완료하지 못했습니다.',
        },
      }),
    )
    await page.goto('/chat/1')
    const input = page.getByRole('textbox', { name: '상담할 내용' })
    await input.fill(question)
    await page.getByRole('button', { name: '질문 전송' }).click()
    await expect(page.getByRole('alert')).toHaveText(
      '지금은 답변 서버에 문제가 있어 질문을 보내지 못했습니다. 잠시 후 다시 시도해 주세요.',
    )
    await expect(input).toHaveValue(question)
    await expect(page.getByRole('article')).toHaveCount(0)
  } finally {
    await mock.close()
  }
})

test('상담 자료 조회 실패 안내는 기록 확인 뒤에도 링크 없이 남는다', async ({ page }) => {
  const mock = await mockStream(page, 'tool')
  try {
    await page.goto('/chat/1')
    await submit(page)
    mock.finish()
    // The partial answer disappears once the saved history has been reloaded.
    await expect(page.getByRole('article', { name: '질풍노동 답변' })).toHaveCount(0)
    await expect(page.getByRole('article', { name: '내 질문' })).toHaveCount(1)
    const guide = page
      .getByRole('alert')
      .filter({ hasText: '상담 자료를 조회하지 못해 답변하지 못했습니다.' })
    await expect(guide).toContainText('상담사 연결을 요청할 수 있습니다.')
    await expect(guide).toContainText('게시판에 질문을 남길 수 있습니다.')
    await expect(guide.locator('a, button')).toHaveCount(0)
    // The notice and the guidance are announced together as a single alert.
    await expect(page.getByRole('alert')).toHaveCount(1)
    await expect(guide).toContainText('질문은 접수됐지만 답변을 완료하지 못했습니다.')
    expect(posts(mock.requests)).toHaveLength(1)
  } finally {
    await mock.close()
  }
})

test('스트림 도중 방 전환 시 이전 답변을 새 방에 섞지 않는다', async ({ page }) => {
  const mock = await mockStream(page)
  try {
    await page.goto('/chat/1')
    await submit(page)
    await page.getByRole('link', { name: '연차 사용 문의' }).click()
    await expect(page).toHaveURL(/\/chat\/2$/)
    mock.finish()
    await expect(page.getByRole('article')).toHaveCount(0)
    await expect(page.getByRole('textbox', { name: '상담할 내용' })).toHaveValue('')
    expect(posts(mock.requests)).toHaveLength(1)
  } finally {
    await mock.close()
  }
})

test('새 상담은 모달 없이 입력하며 유효한 첫 질문에서만 방을 만들고 생성 실패를 재시도한다', async ({
  page,
}) => {
  const mock = await mockStream(page)
  try {
    await page.goto('/chat/1')
    await page.getByRole('button', { name: '새 상담', exact: true }).click()
    await expect(page).toHaveURL(/\/chat$/)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    const input = page.getByRole('textbox', { name: '상담할 내용' })
    const send = page.getByRole('button', { name: '질문 전송' })
    await expect(input).toBeVisible()
    await input.fill('   ')
    await expect(send).toBeDisabled()
    await expect(input).toHaveAttribute('maxlength', '2000')
    await input.fill('가'.repeat(2001))
    await expect(input).toHaveValue('가'.repeat(2000))
    expect(posts(mock.requests)).toHaveLength(0)
    mock.failCreate()
    await input.fill(question)
    await send.click()
    await expect(
      page.getByRole('alert').filter({ hasText: '일시적인 문제로 질문을 보내지 못했습니다' }),
    ).toBeVisible()
    await expect(page).toHaveURL(/\/chat$/)
    await expect(input).toHaveValue(question)
    expect(posts(mock.requests)).toEqual(['POST /api/v1/chat-rooms'])
    await send.click()
    await expect(page).toHaveURL(/\/chat\/100$/)
    await expect(page.getByRole('article', { name: '질풍노동 답변' })).toContainText(partial.trim())
    expect(posts(mock.requests)).toEqual([
      'POST /api/v1/chat-rooms',
      'POST /api/v1/chat-rooms',
      'POST /api/v1/chat-rooms/100/messages',
    ])
    mock.finish()
    await expect(page.getByRole('article', { name: '질풍노동 답변' })).toContainText(remainder)
    await expect(page.getByRole('article', { name: '내 질문' })).toHaveCount(1)
  } finally {
    await mock.close()
  }
})

test('모바일 스트림을 하단에서 따라가고 위로 스크롤하면 읽던 위치를 유지한다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const mock = await mockStream(page, 'done', true)
  try {
    await page.goto('/chat/1')
    await expect(page.getByRole('article')).toHaveCount(12)
    await page.evaluate(() => document.fonts.ready)
    await page.getByRole('textbox', { name: '상담할 내용' }).fill(question)
    await page.getByRole('button', { name: '질문 전송' }).click()
    await expect(page.getByRole('article', { name: '질풍노동 답변' }).last()).toContainText(
      partial.trim(),
    )
    const history = page.getByRole('region', { name: '대화 내역' })
    await expect
      .poll(() => history.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop))
      .toBeLessThan(3)
    await history.evaluate((el) => {
      el.scrollTop = 0
      el.dispatchEvent(new Event('scroll'))
    })
    mock.finish()
    await expect(page.getByRole('article', { name: '질풍노동 답변' }).last()).toContainText(
      remainder,
    )
    await expect.poll(() => history.evaluate((el) => el.scrollTop)).toBeLessThan(3)
    await expect(page.getByRole('textbox', { name: '상담할 내용' })).toBeVisible()
    expect(posts(mock.requests)).toHaveLength(1)
  } finally {
    await mock.close()
  }
})

test('Shift Enter와 한국어 조합 중 Enter는 전송하지 않고 일반 Enter만 전송한다', async ({
  page,
}) => {
  const mock = await mockStream(page)
  try {
    await page.goto('/chat/1')
    const input = page.getByRole('textbox', { name: '상담할 내용' })
    await input.fill(question)
    await input.press('End')
    await input.press('Shift+Enter')
    await expect(input).toHaveValue(question + '\n')
    await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true })
    expect(posts(mock.requests)).toHaveLength(0)
    await input.fill(question)
    await input.press('Enter')
    await expect(page.getByRole('article', { name: '질풍노동 답변' })).toContainText(partial.trim())
    expect(posts(mock.requests)).toHaveLength(1)
    mock.finish()
    await expect(page.getByRole('article', { name: '질풍노동 답변' })).toContainText(remainder)
  } finally {
    await mock.close()
  }
})

test('새 방의 첫 기록 조회가 실패해도 진행 중인 첫 답변을 표시한다', async ({ page }) => {
  const mock = await mockStream(page)
  try {
    let failed = false
    await page.route('**/api/v1/chat-rooms/100/messages?**', async (route) => {
      if (failed) return route.fallback()
      failed = true
      await route.fulfill({ status: 500, json: { success: false, message: '기록 조회 실패' } })
    })
    await page.goto('/chat')
    await page.getByRole('textbox', { name: '상담할 내용' }).fill(question)
    await page.getByRole('button', { name: '질문 전송' }).click()
    await expect(page).toHaveURL(/\/chat\/100$/)
    await expect
      .poll(() => posts(mock.requests))
      .toEqual(['POST /api/v1/chat-rooms', 'POST /api/v1/chat-rooms/100/messages'])
    const assistant = page.getByRole('article', { name: '질풍노동 답변' })
    await expect(assistant).toContainText(partial.trim())
    const retry = page.getByRole('button', { name: '다시 시도', exact: true })
    await expect(retry).toBeDisabled()
    mock.finish()
    await expect(assistant).toContainText(remainder)
    await retry.click()
    await expect(assistant).toHaveCount(1)
    await expect(assistant).toContainText(remainder)
    await expect(page.getByRole('article', { name: '내 질문' })).toHaveCount(1)
    expect(posts(mock.requests)).toHaveLength(2)
  } finally {
    await mock.close()
  }
})

test('새 방의 첫 답변보다 늦게 만들어진 자동 제목을 헤더와 목록에 반영한다', async ({ page }) => {
  const title = '퇴직금 지급 요청 방법'
  const mock = await mockStream(page)
  mock.titleAfterAnswer(title)
  try {
    await page.goto('/chat')
    await submit(page)
    await expect(page).toHaveURL(/\/chat\/100$/)
    await expect(page.getByRole('heading', { name: '새 상담', exact: true })).toBeVisible()
    mock.finish()
    await expect(page.getByRole('article', { name: '질풍노동 답변' })).toContainText(remainder)
    await expect(page.getByRole('heading', { name: title })).toBeVisible()
    await expect(
      page.getByRole('navigation', { name: '상담 목록' }).getByRole('link', { name: title }),
    ).toBeVisible()
  } finally {
    await mock.close()
  }
})

// Long enough for the loading state to be painted, as it is on a real network.
async function slowHistory(page: Page) {
  await page.route('**/api/v1/chat-rooms/1/messages*', async (route) => {
    if (route.request().method() === 'GET') await delay(200)
    await route.fallback()
  })
}

test('다른 상담에 다녀온 뒤 대화 내역을 다시 받아도 최신 위치에 머문다', async ({ page }) => {
  const mock = await mockStream(page, 'error', true)
  try {
    await slowHistory(page)
    await page.goto('/chat/1')
    await expect(page.getByRole('article')).toHaveCount(12)
    await page.getByRole('textbox', { name: '상담할 내용' }).fill(question)
    await page.getByRole('button', { name: '질문 전송' }).click()
    await expect(page.getByRole('article').last()).toContainText(partial.trim())
    mock.finish()
    await expect(
      page.getByRole('alert').filter({ hasText: '저장 여부를 확인하지 못했습니다' }),
    ).toBeVisible()

    await page.getByRole('link', { name: /연차 사용 문의/ }).click()
    await expect(page.getByRole('heading', { name: '아직 대화가 없습니다' })).toBeVisible()
    await page.getByRole('link', { name: /퇴직금 지급 문의/ }).click()
    await expect(page.getByRole('article')).toHaveCount(13)
    const history = page.getByRole('region', { name: '대화 내역' })
    const toBottom = () =>
      history.evaluate((el) => Math.round(el.scrollHeight - el.clientHeight - el.scrollTop))
    await expect.poll(toBottom).toBeLessThan(3)

    const recheck = page.getByRole('button', { name: '대화 내역 다시 확인' })
    const loadError = history.getByRole('alert')
    // The composer already reports a failed recheck; only a missing room adds a way out above.
    for (const status of [500, 404]) {
      await page.route(
        '**/api/v1/chat-rooms/1/messages*',
        (route) => route.fulfill({ status, json: { success: false, message: '실패' } }),
        { times: 1 },
      )
      const failed = page.waitForResponse((response) => response.status() === status)
      await recheck.click()
      await failed
      await expect(history).toHaveAttribute('aria-busy', 'false')
      await expect(loadError).toHaveCount(status === 404 ? 1 : 0)
      await expect(history.getByRole('link', { name: '상담 목록으로' })).toHaveCount(
        status === 404 ? 1 : 0,
      )
      await expect(page.getByRole('article')).toHaveCount(13)
      await expect.poll(toBottom).toBeLessThan(3)
    }

    await recheck.click()
    await expect(recheck).toHaveCount(0)
    await expect(page.getByRole('article')).toHaveCount(13)
    await expect.poll(toBottom).toBeLessThan(3)
  } finally {
    await mock.close()
  }
})

// The reload itself fails in 'error' mode and succeeds in 'tool' mode.
for (const mode of ['error', 'tool'] as const) {
  test(`${mode}: 답변 오류 뒤 대화 내역을 다시 받아도 위쪽을 읽던 위치를 유지한다`, async ({
    page,
  }) => {
    const mock = await mockStream(page, mode, true)
    try {
      await slowHistory(page)
      await page.goto('/chat/1')
      await expect(page.getByRole('article')).toHaveCount(12)
      await page.evaluate(() => document.fonts.ready)
      await page.getByRole('textbox', { name: '상담할 내용' }).fill(question)
      await page.getByRole('button', { name: '질문 전송' }).click()
      await expect(page.getByRole('article').last()).toContainText(partial.trim())
      const history = page.getByRole('region', { name: '대화 내역' })
      await history.evaluate((el) => {
        el.scrollTop = 500
        el.dispatchEvent(new Event('scroll'))
      })

      mock.finish()
      // The partial answer disappears once the saved history has been reloaded.
      if (mode === 'tool') await expect(page.getByRole('article')).toHaveCount(13)
      else await expect(page.getByRole('alert')).toContainText('저장 여부를 확인하지 못했습니다')
      await expect(history).toHaveAttribute('aria-busy', 'false')
      await expect.poll(() => history.evaluate((el) => Math.round(el.scrollTop))).toBe(500)
    } finally {
      await mock.close()
    }
  })
}
