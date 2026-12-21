export interface ApiResponse<T> {
  success: true
  message: string
  data: T
}

export interface ErrorResponse {
  success: false
  errorCode: string
  message: string
  errors: Record<string, string> | null
}
