import { createApp } from 'vue'
import { createPinia } from 'pinia'
import '@fontsource-variable/noto-sans-kr'
import './styles/main.scss'
import App from './App.vue'
import { createAppRouter } from './router'
import { installAuthInterceptors } from '@/stores/authStore'

const pinia = createPinia()
const router = createAppRouter(pinia)

installAuthInterceptors(pinia, () => {
  void router.replace({ name: 'login', state: { sessionExpired: true } })
})

createApp(App).use(pinia).use(router).mount('#app')
