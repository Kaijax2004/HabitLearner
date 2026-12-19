import { ref, reactive } from 'vue'
import { useWorkbenchSound } from '@/composables/useWorkbenchSound.js'
import { rollbackWorkspaceEvent } from '@/api/workspace.js'

// 全局Toast状态管理
const toasts = ref([])
let toastId = 0

// Toast方法
export const useToast = () => {
  const addToast = (options) => {
    const id = ++toastId
    const toast = reactive({
      id,
      type: options.type || 'info',
      message: options.message,
      description: options.description || '',
      duration: options.duration || 4000,
      closable: options.closable !== false,
      visible: true,
      ...options
    })
    
    toasts.value.push(toast)
    
    // 自动关闭
    if (toast.duration > 0) {
      setTimeout(() => {
        removeToast(id)
      }, toast.duration)
    }
    
    return {
      id,
      close: () => removeToast(id)
    }
  }
  
  const removeToast = (id) => {
    const index = toasts.value.findIndex(toast => toast.id === id)
    if (index > -1) {
      toasts.value[index].visible = false
      // 延迟移除，等待动画完成
      setTimeout(() => {
        toasts.value.splice(index, 1)
      }, 300)
    }
  }
  
  const success = (message, options = {}) => {
    return addToast({
      type: 'success',
      message,
      ...options
    })
  }
  
  // AI 落库成功提示带一键撤销（8 秒窗口，竞品同款 undo toast 模式）。
  // result 为 assistant/action 返回体；不可撤销时退化为普通 success。
  const successWithUndo = (message, result, onUndone) => {
    if (!result?.undoable || !result?.eventId) return success(message)
    return success(message, {
      duration: 8000,
      actionLabel: '撤销',
      action: async () => {
        try {
          const r = await rollbackWorkspaceEvent(result.eventId)
          if (!r?.success) throw new Error(r?.error || '撤销失败')
          success('已撤销这次落库')
          if (onUndone) await onUndone()
        } catch (e) {
          error('撤销失败', { description: e?.message || '请稍后重试' })
        }
      }
    })
  }

  const error = (message, options = {}) => {
    if (options.sound !== false) {
      const { playWorkbenchSound } = useWorkbenchSound()
      void playWorkbenchSound('error')
    }

    return addToast({
      type: 'error',
      message,
      ...options
    })
  }
  
  const warning = (message, options = {}) => {
    return addToast({
      type: 'warning',
      message,
      ...options
    })
  }
  
  const info = (message, options = {}) => {
    return addToast({
      type: 'info',
      message,
      ...options
    })
  }
  
  const show = (message, type = 'info', options = {}) => {
    return addToast({
      type,
      message,
      ...options
    })
  }
  
  const clear = () => {
    toasts.value.forEach(toast => {
      toast.visible = false
    })
    setTimeout(() => {
      toasts.value = []
    }, 300)
  }
  
  return {
    toasts,
    success,
    successWithUndo,
    error,
    warning,
    info,
    show,
    clear,
    removeToast
  }
}

// 全局Toast实例
export const toast = {
  success: (message, options = {}) => {
    const { success } = useToast()
    return success(message, options)
  },
  error: (message, options = {}) => {
    const { error } = useToast()
    return error(message, options)
  },
  warning: (message, options = {}) => {
    const { warning } = useToast()
    return warning(message, options)
  },
  info: (message, options = {}) => {
    const { info } = useToast()
    return info(message, options)
  },
  show: (message, type = 'info', options = {}) => {
    const { show } = useToast()
    return show(message, type, options)
  },
  clear: () => {
    const { clear } = useToast()
    return clear()
  }
}
