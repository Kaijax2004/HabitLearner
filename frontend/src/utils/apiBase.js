// API 基址:构建注入优先;未注入时正式域名走 api 子域(静态站无 /api 反代,相对路径会 405),本地/自部署走相对 /api
export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL
  || (typeof window !== 'undefined' && /(^|\.)habitlearner\.cn$/i.test(window.location.hostname)
    ? 'https://api.habitlearner.cn/api'
    : '/api')
