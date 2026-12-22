import { expect, it } from 'vitest'
import { routes } from './routes'

it('개발용 회원정보 미리보기 경로는 등록하지 않는다', () => {
  const paths = routes.map(({ path }) => path)

  expect(paths).not.toContain('/dev/member')
  expect(paths).toEqual(expect.arrayContaining(['/member', '/dev/ui', '/dev/admin']))
})
