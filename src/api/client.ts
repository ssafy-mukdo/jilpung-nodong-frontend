import axios from 'axios'
import { API_BASE_URL } from '@/constants/api'

export const API_REQUEST_TIMEOUT_MS = 15000

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  headers: { 'X-Requested-With': 'XMLHttpRequest' },
})
