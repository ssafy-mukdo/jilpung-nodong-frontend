export interface CreateMemberRequest {
  email: string
  nickname: string
  password: string
}

export interface MemberResponse {
  memberId: number
  email: string
  nickname: string
  memberRole: 'USER' | 'ADMIN'
}

export interface UpdateMemberRequest {
  nickname: string
}

export interface DeleteMemberRequest {
  password: string
}
