import type { AxiosAdapter } from 'axios'
import { afterEach, expect, it, vi } from 'vitest'
import type { MemberResponse } from '@/types/member'
import { apiClient } from './client'
import { deleteCurrentMember, getCurrentMember, updateCurrentMember } from './memberApi'

const originalAdapter = apiClient.defaults.adapter
const member: MemberResponse = {
  memberId: 1,
  email: 'member@example.com',
  nickname: '회원',
  memberRole: 'USER',
}

afterEach(() => {
  apiClient.defaults.adapter = originalAdapter
})

it('회원 조회, 닉네임 수정, 탈퇴 계약을 사용한다', async () => {
  const adapter = vi.fn<AxiosAdapter>(async (config) => {
    const status = config.method === 'delete' ? 204 : 200
    return {
      config,
      status,
      statusText: '',
      headers: {},
      data: status === 204 ? undefined : { success: true, data: member },
    }
  })
  apiClient.defaults.adapter = adapter
  const { signal } = new AbortController()

  await expect(getCurrentMember(signal)).resolves.toEqual(member)
  await expect(updateCurrentMember({ nickname: '새 닉네임' }, signal)).resolves.toEqual(member)
  await expect(deleteCurrentMember({ password: ' password123 ' })).resolves.toBeUndefined()

  expect(adapter.mock.calls.map(([config]) => [config.method, apiClient.getUri(config)])).toEqual([
    ['get', '/api/v1/members/me'],
    ['patch', '/api/v1/members/me'],
    ['delete', '/api/v1/members/me'],
  ])
  expect(adapter.mock.calls[0]?.[0].signal).toBe(signal)
  expect(adapter.mock.calls[1]?.[0].signal).toBe(signal)
  expect(adapter.mock.calls[1]?.[0].data).toBe(JSON.stringify({ nickname: '새 닉네임' }))
  expect(adapter.mock.calls[2]?.[0].data).toBe(JSON.stringify({ password: ' password123 ' }))
  expect(adapter.mock.calls.every(([config]) => config.timeout === 15000)).toBe(true)
})

it('성공 응답 형식이 아니면 조회와 수정, 탈퇴를 실패로 처리한다', async () => {
  apiClient.defaults.adapter = async (config) => ({
    config,
    status: 200,
    statusText: '',
    headers: {},
    data: {},
  })

  await expect(getCurrentMember()).rejects.toThrow('회원 정보를 확인할 수 없습니다.')
  await expect(updateCurrentMember({ nickname: '회원' })).rejects.toThrow(
    '회원 정보를 확인할 수 없습니다.',
  )
  await expect(deleteCurrentMember({ password: 'password123' })).rejects.toThrow(
    '회원 탈퇴 결과를 확인할 수 없습니다.',
  )
})
