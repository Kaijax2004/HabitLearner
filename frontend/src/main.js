import { createApp } from 'vue'
import { createPinia } from 'pinia'
import router from './router'
import App from './App.vue'
import { useThemeStore } from './stores/theme'
import { showAPIConnectionStatus } from './utils/apiTest'
import './styles/main.css'
import './styles/enhanced-ui.css'
import './styles/custom-pickers.css'
import { installCustomPickers } from './utils/customPickers'

const app = createApp(App)
const pinia = createPinia()

app.use(pinia)
app.use(router)

// 初始化主题
const themeStore = useThemeStore()
themeStore.initTheme()

// 测试API连接（仅在开发环境）
if (import.meta.env.DEV) {
  showAPIConnectionStatus()
}

installCustomPickers()
app.mount('#app')

// PWA：注册 Service Worker（离线壳 + 通知），失败不影响主流程
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {})
  })
}
