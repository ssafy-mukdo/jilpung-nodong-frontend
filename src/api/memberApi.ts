import type { ApiResponse } from '@/types/api'
import type { CreateMemberRequest, MemberResponse } from '@/types/member'
import { apiClient } from './client'

export async function createMember(
  { email, nickname, password }: CreateMemberRequest,
  signal?: AbortSignal,
): Promise<MemberResponse> {
  const response = await apiClient.post<ApiResponse<MemberResponse>>(
    '/members',
    { email, nickname, password },
    { signal, timeout: 15000 },
  )
  if (response.status !== 201 || !response.data?.success || !response.data.data?.memberId) {
    throw new Error('회원가입 결과를 확인할 수 없습니다.')
  }
  return response.data.data
}
