<template>
  <div class="auth-page relative min-h-screen overflow-hidden text-zinc-950 dark:text-white">
    <div class="auth-ambient" aria-hidden="true"><AmbientOrbit /></div>

    <nav class="auth-nav relative z-10 border-b border-zinc-200/80 bg-white/75 backdrop-blur-xl dark:border-zinc-800/80 dark:bg-zinc-950/72">
      <div class="auth-nav-inner flex items-center justify-between px-5 sm:px-8">
        <div class="auth-nav-brand flex items-center gap-3">
          <div class="auth-logo-wrap">
            <span class="auth-logo-ring" aria-hidden="true"><i v-for="n in 12" :key="n" :style="{ '--i': n - 1 }" /></span>
            <div class="auth-nav-mark flex h-10 w-10 items-center justify-center overflow-hidden rounded-apple-lg bg-zinc-950 text-white dark:bg-zinc-950 dark:text-white">
              <Logo size="default" class="brand-logo brand-logo--nav" />
            </div>
          </div>
          <div>
            <p class="text-sm font-semibold tracking-label">习知</p>
            <p class="mt-0.5 text-meta font-medium uppercase tracking-label text-muted-foreground">HabitLearner</p>
          </div>
        </div>

        <div class="flex items-center gap-3">
          <RouterLink to="/welcome" class="text-sm font-medium text-muted-foreground transition hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white">先看看介绍</RouterLink>
        <button
          type="button"
          class="auth-theme-button flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-200 bg-white/90 text-zinc-600 transition hover:border-zinc-300 hover:text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900/80 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:text-white"
          :title="themeStore.isDarkMode ? '切换到浅色模式' : '切换到深色模式'"
          @click="themeStore.toggleTheme()"
        >
          <svg v-if="themeStore.isDarkMode" class="h-4.5 w-4.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M12 3v1m0 16v1m8-8h1M3 12h1m12.364 6.364.707.707M6.343 6.343l-.707-.707m12.728 0-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
          </svg>
          <svg v-else class="h-4.5 w-4.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M20.354 15.354A9 9 0 018.646 3.646 9.001 9.001 0 0012 21a9.001 9.001 0 008.354-5.646z" />
          </svg>
        </button>
        </div>
      </div>
    </nav>

    <main class="auth-layout relative z-10">
      <section class="auth-intro hidden lg:flex">
        <div class="auth-intro-content">
          <div class="auth-brand-header">
            <p class="auth-brand-kicker">超级 AI 个人工作台</p>
            <h1 class="auth-brand-headline">计划崩了，<br>也能被捞回来。</h1>
            <p class="auth-brand-manifesto">
              说一句目标，习知排好未来 7 天；哪天失控，一键把积压救成最小版，而不是让它烂在列表里。
            </p>
            <div v-if="goalContext" class="auth-goal-card">
              <p class="auth-goal-label">你的目标</p>
              <p class="auth-goal-text">{{ goalContext }}</p>
              <p class="auth-goal-note">注册后直接生成未来 7 天，先预览再落库。</p>
            </div>
          </div>

          <div class="auth-narrative-panel" aria-label="习知工作流">
            <div class="auth-feature-stack">
              <div
                v-for="feature in features"
                :key="feature.index"
                class="auth-feature-card"
              >
                <span class="auth-feature-index">{{ feature.index }}</span>
                <div class="min-w-0">
                  <h2 class="text-lg font-semibold tracking-tight text-zinc-950 dark:text-white">{{ feature.title }}</h2>
                  <p class="mt-1.5 text-base leading-7 text-zinc-600 dark:text-zinc-300">{{ feature.description }}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="auth-entry flex px-5 py-10 sm:px-10">
        <div class="auth-form-shell w-full">
          <div class="mb-9 lg:hidden">
            <div class="flex items-center gap-3">
              <div class="flex h-12 w-12 items-center justify-center overflow-hidden rounded-apple-xl bg-zinc-950 p-1 text-white dark:bg-zinc-950 dark:text-white">
                <Logo size="xl" class="brand-logo brand-logo--mobile" />
              </div>
              <div>
                <p class="text-lg font-semibold">习知</p>
                <p class="text-xs text-muted-foreground">HabitLearner</p>
              </div>
            </div>
          </div>

          <div v-if="goalContext" class="auth-goal-card auth-goal-card--mobile">
            <p class="auth-goal-label">你的目标</p>
            <p class="auth-goal-text">{{ goalContext }}</p>
            <p class="auth-goal-note">注册后直接生成未来 7 天，先预览再落库。</p>
          </div>

          <div v-if="authMode !== 'reset'" class="auth-mode-segment" role="tablist" aria-label="登录或注册">
            <span class="auth-mode-indicator" :class="{ register: authMode === 'register' }" aria-hidden="true"></span>
            <button
              type="button"
              role="tab"
              :aria-selected="authMode === 'login'"
              class="auth-mode-option"
              :class="{ active: authMode === 'login' }"
              @click="authMode !== 'login' && switchAuthMode('login')"
            >登录</button>
            <button
              type="button"
              role="tab"
              :aria-selected="authMode === 'register'"
              class="auth-mode-option"
              :class="{ active: authMode === 'register' }"
              @click="authMode !== 'register' && switchAuthMode('register')"
            >注册</button>
          </div>

          <div class="auth-entry-header mb-8">
            <p class="text-meta font-semibold uppercase tracking-label-lg text-muted-foreground">{{ authMeta.eyebrow }}</p>
            <h2 class="mt-3 text-[2rem] font-semibold tracking-tighter sm:text-[2.08rem]">{{ authMeta.title }}</h2>
            <p class="mt-3 text-base leading-6 text-zinc-600 dark:text-zinc-300">{{ authMeta.description }}</p>
          </div>

          <div v-if="formError" class="mb-6 border-l-2 border-red-400 bg-red-50/70 px-4 py-3 text-sm leading-6 text-red-700 dark:border-red-500 dark:bg-red-950/30 dark:text-red-300" role="alert">
            <p class="font-semibold">{{ formError.title }}</p>
            <p>{{ formError.message }}</p>
            <button
              v-if="formError.action"
              type="button"
              class="mt-1 font-semibold underline underline-offset-4"
              @click="formError.action.run()"
            >
              {{ formError.action.label }}
            </button>
          </div>

          <div v-if="authMode === 'login'" class="auth-login-panel mt-7">
            <div class="auth-method-tabs grid grid-cols-2 border-b border-zinc-200 dark:border-zinc-800">
              <span class="auth-method-indicator" :class="{ code: loginMethod === 'code' }" aria-hidden="true"></span>
              <button
                type="button"
                class="auth-method-tab border-b-2 px-2 pb-3 text-sm font-medium transition"
                :class="loginMethod === 'password'
                  ? 'border-zinc-950 text-zinc-950 dark:border-white dark:text-white'
                  : 'border-transparent text-muted-foreground hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white'"
                @click="loginMethod = 'password'"
              >
                密码登录
              </button>
              <button
                type="button"
                class="auth-method-tab border-b-2 px-2 pb-3 text-sm font-medium transition"
                :class="loginMethod === 'code'
                  ? 'border-zinc-950 text-zinc-950 dark:border-white dark:text-white'
                  : 'border-transparent text-muted-foreground hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white'"
                @click="loginMethod = 'code'"
              >
                验证码登录
              </button>
            </div>

            <form v-if="loginMethod === 'password'" class="auth-auth-form mt-7 space-y-5" @submit.prevent="handlePasswordLogin">
              <div>
                <label class="field-label">邮箱或用户名</label>
                <input
                  v-model.trim="loginForm.email"
                  type="text"
                  name="username"
                  required
                  autocomplete="username"
                  autocapitalize="none"
                  autocorrect="off"
                  spellcheck="false"
                  enterkeyhint="next"
                  class="auth-input"
                  placeholder="请输入邮箱或用户名"
                >
              </div>

              <div>
                <div class="mb-2 flex items-center justify-between gap-3">
                  <label class="field-label mb-0">密码</label>
                  <button
                    type="button"
                    class="text-sm font-medium text-muted-foreground transition hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white"
                    @click="switchAuthMode('reset')"
                  >
                    找回密码
                  </button>
                </div>
                <div class="relative">
                  <input
                    v-model="loginForm.password"
                    :type="showLoginPassword ? 'text' : 'password'"
                    required
                    autocomplete="current-password"
                    class="auth-input pr-16"
                    placeholder="请输入密码"
                  >
                  <button
                    type="button"
                    class="absolute inset-y-0 right-0 px-4 text-xs font-medium text-muted-foreground transition hover:text-zinc-700 dark:hover:text-zinc-200"
                    :aria-label="showLoginPassword ? '隐藏密码' : '显示密码'"
                    @click="showLoginPassword = !showLoginPassword"
                  >
                    {{ showLoginPassword ? '隐藏' : '显示' }}
                  </button>
                </div>
              </div>

              <button type="submit" class="primary-button w-full" :disabled="authStore.isLoading">
                {{ authStore.isLoading ? '登录中...' : '登录并进入工作区' }}
              </button>
            </form>

            <form v-else class="auth-auth-form mt-7 space-y-5" @submit.prevent="handleCodeLogin">
              <div>
                <label class="field-label">已注册邮箱</label>
                <input
                  v-model.trim="codeLoginForm.email"
                  type="email"
                  name="email"
                  required
                  autocomplete="email"
                  inputmode="email"
                  autocapitalize="none"
                  autocorrect="off"
                  spellcheck="false"
                  enterkeyhint="next"
                  class="auth-input"
                  placeholder="请输入已注册邮箱"
                >
                <p v-if="emailChangedHint.login" class="mt-2 text-xs text-amber-600 dark:text-amber-400">{{ emailChangedHint.login }}</p>
              </div>

              <div>
                <div class="mb-2 flex items-center justify-between gap-3">
                  <label class="field-label mb-0">邮箱验证码</label>
                  <button
                    type="button"
                    class="text-sm font-medium text-muted-foreground transition hover:text-zinc-950 disabled:cursor-not-allowed disabled:opacity-50 dark:text-zinc-400 dark:hover:text-white"
                    :disabled="isSendingLoginCode || loginCodeCountdown > 0 || !codeLoginForm.email.trim()"
                    @click="sendCode('login')"
                  >
                    {{ isSendingLoginCode ? '发送中...' : loginCodeCountdown > 0 ? `${loginCodeCountdown}s 后重发` : '发送验证码' }}
                  </button>
                </div>
                <input
                  v-model.trim="codeLoginForm.code"
                  type="text"
                  name="login-code"
                  inputmode="numeric"
                  maxlength="6"
                  autocomplete="one-time-code"
                  autocapitalize="none"
                  autocorrect="off"
                  spellcheck="false"
                  enterkeyhint="done"
                  required
                  class="auth-input"
                  placeholder="请输入 6 位验证码"
                >
              </div>

              <p class="border-l-2 border-zinc-300 pl-3 text-xs leading-5 text-muted-foreground dark:border-zinc-700 dark:text-zinc-400">
                验证码仅支持已注册邮箱登录，未收到时请检查垃圾邮件箱。
              </p>

              <button type="submit" class="primary-button w-full" :disabled="authStore.isLoading">
                {{ authStore.isLoading ? '登录中...' : '验证码登录' }}
              </button>
            </form>
          </div>

          <form v-else-if="authMode === 'register'" class="auth-auth-form mt-7 space-y-5" @submit.prevent="handleRegister">
            <div>
              <label class="field-label">用户名</label>
              <input
                v-model.trim="registerForm.name"
                type="text"
                name="username"
                required
                minlength="6"
                maxlength="20"
                autocomplete="username"
                autocapitalize="none"
                autocorrect="off"
                spellcheck="false"
                enterkeyhint="next"
                aria-describedby="register-username-hint"
                class="auth-input"
                :class="{ 'border-red-400 focus:ring-red-400 dark:border-red-500': usernameState === 'taken' || usernameState === 'invalid' }"
                placeholder="6-20 位字母或数字"
                @input="scheduleUsernameCheck"
                @blur="checkUsernameNow"
              >
              <p
                id="register-username-hint"
                class="mt-2 text-xs"
                :class="usernameState === 'available' ? 'text-emerald-600 dark:text-emerald-400' : (usernameState === 'taken' || usernameState === 'invalid') ? 'text-red-500' : 'text-muted-foreground'"
                role="status"
              >
                {{ usernameHint }}
              </p>
            </div>

            <div>
              <label class="field-label">邮箱地址</label>
              <input
                v-model.trim="registerForm.email"
                type="email"
                name="email"
                required
                autocomplete="email"
                inputmode="email"
                autocapitalize="none"
                autocorrect="off"
                spellcheck="false"
                enterkeyhint="next"
                class="auth-input"
                placeholder="请输入邮箱地址"
              >
              <p v-if="emailChangedHint.register" class="mt-2 text-xs text-amber-600 dark:text-amber-400">{{ emailChangedHint.register }}</p>
            </div>

            <div>
              <div class="mb-2 flex items-center justify-between gap-3">
                <label class="field-label mb-0">邮箱验证码</label>
                <button
                  type="button"
                  class="text-sm font-medium text-muted-foreground transition hover:text-zinc-950 disabled:cursor-not-allowed disabled:opacity-50 dark:text-zinc-400 dark:hover:text-white"
                  :disabled="isSendingRegisterCode || registerCodeCountdown > 0 || !registerForm.email.trim()"
                  @click="sendCode('register')"
                >
                  {{ isSendingRegisterCode ? '发送中...' : registerCodeCountdown > 0 ? `${registerCodeCountdown}s 后重发` : '发送验证码' }}
                </button>
              </div>
              <input
                v-model.trim="registerForm.verificationCode"
                type="text"
                name="register-code"
                inputmode="numeric"
                maxlength="6"
                autocomplete="one-time-code"
                autocapitalize="none"
                autocorrect="off"
                spellcheck="false"
                enterkeyhint="done"
                required
                class="auth-input"
                placeholder="请输入 6 位验证码"
              >
            </div>

            <div>
              <label class="field-label">密码</label>
              <div class="relative">
                <input
                  v-model="registerForm.password"
                  :type="showRegisterPassword ? 'text' : 'password'"
                  required
                  minlength="6"
                  autocomplete="new-password"
                  class="auth-input pr-16"
                  :class="{ 'border-red-400 focus:ring-red-400 dark:border-red-500': registerForm.password && !isRegisterPasswordValid }"
                  placeholder="至少 6 位密码"
                >
                <button
                  type="button"
                  class="absolute inset-y-0 right-0 px-4 text-xs font-medium text-muted-foreground transition hover:text-zinc-700 dark:hover:text-zinc-200"
                  :aria-label="showRegisterPassword ? '隐藏密码' : '显示密码'"
                  @click="showRegisterPassword = !showRegisterPassword"
                >
                  {{ showRegisterPassword ? '隐藏' : '显示' }}
                </button>
              </div>
              <p v-if="registerForm.password && !isRegisterPasswordValid" class="mt-2 text-xs text-red-500">密码至少需要 6 位。</p>
            </div>

            <div>
              <label class="field-label">确认密码</label>
              <div class="relative">
                <input
                  v-model="registerForm.confirmPassword"
                  :type="showRegisterConfirmPassword ? 'text' : 'password'"
                  required
                  autocomplete="new-password"
                  class="auth-input pr-16"
                  :class="{ 'border-red-400 focus:ring-red-400 dark:border-red-500': registerForm.confirmPassword && !isRegisterPasswordMatch }"
                  placeholder="请再次输入密码"
                >
                <button
                  type="button"
                  class="absolute inset-y-0 right-0 px-4 text-xs font-medium text-muted-foreground transition hover:text-zinc-700 dark:hover:text-zinc-200"
                  :aria-label="showRegisterConfirmPassword ? '隐藏密码' : '显示密码'"
                  @click="showRegisterConfirmPassword = !showRegisterConfirmPassword"
                >
                  {{ showRegisterConfirmPassword ? '隐藏' : '显示' }}
                </button>
              </div>
              <p v-if="registerForm.confirmPassword && !isRegisterPasswordMatch" class="mt-2 text-xs text-red-500">两次输入的密码不一致。</p>
            </div>

            <TermsConsent v-model:accepted="registerForm.agreeTerms" />

            <button type="submit" class="primary-button w-full" :disabled="authStore.isLoading">
              {{ authStore.isLoading ? '注册中...' : '创建账户并进入工作区' }}
            </button>
          </form>

          <form v-else class="auth-auth-form mt-7 space-y-5" @submit.prevent="handleResetPassword">
            <div>
              <label class="field-label">注册邮箱</label>
              <input
                v-model.trim="resetForm.email"
                type="email"
                name="email"
                required
                autocomplete="email"
                inputmode="email"
                autocapitalize="none"
                autocorrect="off"
                spellcheck="false"
                enterkeyhint="next"
                class="auth-input"
                placeholder="请输入注册邮箱"
              >
              <p v-if="emailChangedHint.reset" class="mt-2 text-xs text-amber-600 dark:text-amber-400">{{ emailChangedHint.reset }}</p>
            </div>

            <div>
              <div class="mb-2 flex items-center justify-between gap-3">
                <label class="field-label mb-0">邮箱验证码</label>
                <button
                  type="button"
                  class="text-sm font-medium text-muted-foreground transition hover:text-zinc-950 disabled:cursor-not-allowed disabled:opacity-50 dark:text-zinc-400 dark:hover:text-white"
                  :disabled="isSendingResetCode || resetCodeCountdown > 0 || !resetForm.email.trim()"
                  @click="sendCode('reset')"
                >
                  {{ isSendingResetCode ? '发送中...' : resetCodeCountdown > 0 ? `${resetCodeCountdown}s 后重发` : '发送验证码' }}
                </button>
              </div>
              <input
                v-model.trim="resetForm.code"
                type="text"
                name="reset-code"
                inputmode="numeric"
                maxlength="6"
                autocomplete="one-time-code"
                autocapitalize="none"
                autocorrect="off"
                spellcheck="false"
                enterkeyhint="done"
                required
                class="auth-input"
                placeholder="请输入 6 位验证码"
              >
            </div>

            <div>
              <label class="field-label">新密码</label>
              <div class="relative">
                <input
                  v-model="resetForm.newPassword"
                  :type="showResetPassword ? 'text' : 'password'"
                  required
                  minlength="6"
                  autocomplete="new-password"
                  class="auth-input pr-16"
                  :class="{ 'border-red-400 focus:ring-red-400 dark:border-red-500': resetForm.newPassword && !isResetPasswordValid }"
                  placeholder="至少 6 位密码"
                >
                <button
                  type="button"
                  class="absolute inset-y-0 right-0 px-4 text-xs font-medium text-muted-foreground transition hover:text-zinc-700 dark:hover:text-zinc-200"
                  :aria-label="showResetPassword ? '隐藏密码' : '显示密码'"
                  @click="showResetPassword = !showResetPassword"
                >
                  {{ showResetPassword ? '隐藏' : '显示' }}
                </button>
              </div>
            </div>

            <div>
              <label class="field-label">确认新密码</label>
              <div class="relative">
                <input
                  v-model="resetForm.confirmPassword"
                  :type="showResetConfirmPassword ? 'text' : 'password'"
                  required
                  autocomplete="new-password"
                  class="auth-input pr-16"
                  :class="{ 'border-red-400 focus:ring-red-400 dark:border-red-500': resetForm.confirmPassword && !isResetPasswordMatch }"
                  placeholder="请再次输入新密码"
                >
                <button
                  type="button"
                  class="absolute inset-y-0 right-0 px-4 text-xs font-medium text-muted-foreground transition hover:text-zinc-700 dark:hover:text-zinc-200"
                  :aria-label="showResetConfirmPassword ? '隐藏密码' : '显示密码'"
                  @click="showResetConfirmPassword = !showResetConfirmPassword"
                >
                  {{ showResetConfirmPassword ? '隐藏' : '显示' }}
                </button>
              </div>
              <p v-if="resetForm.confirmPassword && !isResetPasswordMatch" class="mt-2 text-xs text-red-500">两次输入的新密码不一致。</p>
            </div>

            <button type="submit" class="primary-button w-full" :disabled="isResettingPassword || !canSubmitReset">
              {{ isResettingPassword ? '设置中...' : '设置新密码' }}
            </button>

            <button
              type="button"
              class="secondary-button w-full"
              @click="switchAuthMode('login')"
            >
              返回登录
            </button>
          </form>

          <div v-if="authMode !== 'reset'" class="auth-social-section" aria-label="第三方快捷登录">
            <div class="auth-social-divider" aria-hidden="true">
              <span>{{ authMode === 'register' ? '或使用快捷登录注册（免邮箱）' : '或使用快捷登录' }}</span>
            </div>
            <div class="auth-social-grid">
              <button
                v-for="(provider, providerIndex) in socialProviders"
                :key="provider.key"
                type="button"
                class="auth-social-button" :style="{ '--i': providerIndex }"
                :data-provider="provider.key"
                :title="provider.label"
                :aria-label="provider.label"
                :aria-busy="socialPending === provider.key"
                :disabled="socialPending === provider.key"
                @click="startSocialLogin(provider.key)"
              >
                <img :src="provider.icon" :alt="`${provider.label}快捷登录图标`" class="auth-social-icon">
                <span class="auth-social-label">{{ socialPending === provider.key ? '打开中…' : provider.shortLabel }}</span>
              </button>
            </div>
            <p class="auth-social-note">首次快捷登录将创建新账号，需阅读并同意《用户协议》与《隐私政策》后才能完成注册；老用户直接登录不受影响。</p>
          </div>

          <div v-if="authMode !== 'reset'" class="auth-footer-switch mt-7 border-t border-zinc-200 pt-5 text-center text-sm text-muted-foreground dark:border-zinc-800 dark:text-zinc-400">
            <span v-if="authMode === 'login'">还没有账户？</span>
            <span v-else>已有账户？</span>
            <button
              type="button"
              class="ml-1 font-semibold text-zinc-950 transition hover:opacity-70 dark:text-white"
              @click="switchAuthMode(authMode === 'login' ? 'register' : 'login')"
            >
              {{ authMode === 'login' ? '立即注册' : '去登录' }}
            </button>
          </div>
        </div>
      </section>
      <div v-if="wxQr" class="wx-qr-overlay" @click.self="closeWxQr">
        <div class="wx-qr-card" role="dialog" aria-modal="true" aria-labelledby="wx-qr-title">
          <button
            ref="wxQrCloseRef"
            type="button"
            class="wx-qr-x"
            aria-label="关闭微信扫码登录"
            @click="closeWxQr"
          >
            <svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path stroke-linecap="round" stroke-width="1.8" d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
          <div class="wx-qr-head">
            <img src="/auth-providers/wechat.png" alt="微信扫码登录图标" class="wx-qr-head-icon">
            <h3 id="wx-qr-title">微信扫码登录</h3>
          </div>
          <div class="wx-qr-frame">
            <img
              v-if="wxQr.qrcode && !wxQrImgFailed"
              :key="wxQrImgKey"
              :src="wxQr.qrcode"
              alt="微信登录二维码"
              class="wx-qr-img"
              :class="{ 'is-loaded': wxQrImgLoaded }"
              @load="wxQrImgLoaded = true"
              @error="wxQrImgFailed = true"
            >
            <div v-if="!wxQr.qrcode || wxQrImgFailed" class="wx-qr-status wx-qr-status--error" role="alert">
              <p>二维码没加载出来</p>
              <button v-if="wxQr.qrcode" type="button" class="wx-qr-retry" @click="retryWxQrImg">重新加载</button>
              <p v-else class="wx-qr-status-sub">请改用下方按钮打开微信授权页</p>
            </div>
            <div v-else-if="!wxQrImgLoaded" class="wx-qr-status" role="status">
              <span class="wx-qr-spinner" aria-hidden="true"></span>
              <p>二维码加载中…</p>
            </div>
          </div>
          <p v-if="wxQrImgFailed || !wxQr.qrcode" class="wx-qr-hint">也可以直接打开微信授权页完成登录。</p>
          <p v-else class="wx-qr-hint">用微信扫一扫完成授权，完成后本页会自动继续；若停留在手机端，请回到本页刷新。</p>
          <a
            v-if="wxQr.url"
            :href="wxQr.url"
            class="wx-qr-link"
            :class="{ 'wx-qr-link--primary': wxQrImgFailed || !wxQr.qrcode }"
          >打开微信授权页</a>
          <button type="button" class="wx-qr-close" @click="closeWxQr">关闭</button>
        </div>
      </div>
    </main>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import * as authAPI from '@/api/auth.js'
import { useToast } from '@/composables/useToast'
import { useThemeStore } from '@/stores/theme'
import Logo from '@/components/Logo.vue'
import TermsConsent from '@/components/TermsConsent.vue'
import AmbientOrbit from '@/components/welcome/AmbientOrbit.vue'
import { markOnboardingComplete } from '@/api/index.js'

const authStore = useAuthStore()
const themeStore = useThemeStore()
const { success, error } = useToast()
const router = useRouter()
const route = useRoute()

const features = [
  {
    index: '01',
    title: '看见真实状态',
    description: '收集灵感、习惯、计划和内容进度，先判断今天真正发生了什么。'
  },
  {
    index: '02',
    title: '收束下一步行动',
    description: '把模糊想法整理成可以开始的计划块、专注会话或内容选题。'
  },
  {
    index: '03',
    title: '沉淀长期轨道',
    description: '完成之后回写复盘和证据，让每一天都能连接到更长的趋势。'
  }
]

const initialMode = ['login', 'register', 'reset'].includes(route.query.mode) ? route.query.mode : 'login'
const authMode = ref(initialMode)
const loginMethod = ref('password')

const showLoginPassword = ref(false)
const showRegisterPassword = ref(false)
const showRegisterConfirmPassword = ref(false)
const showResetPassword = ref(false)
const showResetConfirmPassword = ref(false)

const isSendingLoginCode = ref(false)
const isSendingRegisterCode = ref(false)
const isSendingResetCode = ref(false)
const isResettingPassword = ref(false)

const loginCodeCountdown = ref(0)
const registerCodeCountdown = ref(0)
const resetCodeCountdown = ref(0)

let loginCodeTimer = null
let registerCodeTimer = null
let resetCodeTimer = null

const loginForm = ref({
  email: '',
  password: ''
})

const codeLoginForm = ref({
  email: '',
  code: ''
})

const registerForm = ref({
  name: '',
  email: '',
  verificationCode: '',
  password: '',
  confirmPassword: '',
  agreeTerms: false
})

const resetForm = ref({
  email: '',
  code: '',
  newPassword: '',
  confirmPassword: ''
})

// 快捷登录只保留 QQ / 微信 / GitHub / 谷歌
const socialProviders = [
  { key: 'wx', label: '微信登录', shortLabel: '微信', icon: '/auth-providers/wechat.png' },
  { key: 'qq', label: 'QQ 登录', shortLabel: 'QQ', icon: '/auth-providers/qq.png' },
  { key: 'github', label: 'GitHub 登录', shortLabel: 'GitHub', icon: '/auth-providers/github.png' },
  { key: 'google', label: 'Google 登录', shortLabel: 'Google', icon: '/auth-providers/google.png' }
]
const socialPending = ref('') // 正在打开的快捷登录（防连点 + 按钮反馈）
const wxQr = ref(null) // { qrcode, url } 微信扫码弹窗
const wxQrImgFailed = ref(false)
const wxQrImgLoaded = ref(false)
const wxQrImgKey = ref(0) // 失败重试时换 key 重新挂载二维码图
const wxQrCloseRef = ref(null)

const closeWxQr = () => {
  wxQr.value = null
  wxQrImgFailed.value = false
  wxQrImgLoaded.value = false
}
const retryWxQrImg = () => {
  wxQrImgFailed.value = false
  wxQrImgLoaded.value = false
  wxQrImgKey.value += 1
}
const onWxQrKeydown = (event) => {
  if (event.key === 'Escape' && wxQr.value) closeWxQr()
}
// 弹窗打开时锁背景滚动并把焦点移入，关闭后恢复
watch(wxQr, (value) => {
  document.body.style.overflow = value ? 'hidden' : ''
  if (value) nextTick(() => wxQrCloseRef.value?.focus())
})

// 官网带入的目标（仅展示上下文，注册后生成逻辑不变）
const goalContext = computed(() => {
  const goal = typeof route.query.goal === 'string' ? route.query.goal.trim() : ''
  return goal ? goal.slice(0, 80) : ''
})

const authMeta = computed(() => {
  if (authMode.value === 'register') {
    return {
      eyebrow: '创建账户',
      title: '从第一条记录开始',
      description: '完成邮箱验证后即可创建你的习知账户，开始建立属于自己的节奏。'
    }
  }

  if (authMode.value === 'reset') {
    return {
      eyebrow: '找回账户',
      title: '设置新的登录密码',
      description: '验证注册邮箱后即可更新密码，不需要填写旧密码。'
    }
  }

  if (loginMethod.value === 'code') {
    return {
      eyebrow: '欢迎回来',
      title: '用验证码快速登录',
      description: '输入已注册邮箱，我们会向你的收件箱发送一次性登录验证码。'
    }
  }

  return {
    eyebrow: '欢迎回来',
    title: '继续你的日常节奏',
    description: '登录后回到习惯、计划和专注工作区，延续已经开始的记录。'
  }
})

const isRegisterPasswordValid = computed(() => registerForm.value.password.length >= 6)
const isRegisterPasswordMatch = computed(() => registerForm.value.password === registerForm.value.confirmPassword && registerForm.value.confirmPassword.length > 0)
const canSubmitRegister = computed(() => (
  usernameState.value !== 'taken'
  && usernameState.value !== 'invalid'
  && usernameState.value !== 'checking'
  && /^[a-zA-Z0-9]{6,20}$/.test(registerForm.value.name.trim())
  && registerForm.value.email.trim()
  && registerForm.value.verificationCode.trim().length === 6
  && isRegisterPasswordValid.value
  && isRegisterPasswordMatch.value
  && registerForm.value.agreeTerms
))

const isResetPasswordValid = computed(() => resetForm.value.newPassword.length >= 6)
const isResetPasswordMatch = computed(() => resetForm.value.newPassword === resetForm.value.confirmPassword && resetForm.value.confirmPassword.length > 0)
const canSubmitReset = computed(() => (
  resetForm.value.email.trim()
  && resetForm.value.code.trim().length === 6
  && isResetPasswordValid.value
  && isResetPasswordMatch.value
))

// ---- 登录 redirect 保留（只认站内路径，防开放重定向） ----
const safeRedirect = computed(() => {
  const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : ''
  return redirect.startsWith('/') && !redirect.startsWith('//') && !redirect.startsWith('/auth')
    ? redirect
    : ''
})
const postAuthTarget = (user, isRegister = false) => {
  if (user?.accountStatus === 'deletion_pending') return '/profile'
  if (safeRedirect.value) return safeRedirect.value
  // 新注册默认进新手问诊（可跳过）；登录默认回工作台
  return isRegister ? '/onboarding' : '/dashboard'
}

// ---- 内联错误说明（toast 之外，留在表单上并给下一步） ----
const formError = ref(null)
const setFormError = (title, explained) => {
  formError.value = { title, message: explained.message, action: explained.action || null }
  error(title, { description: explained.message })
}

// ---- 用户名可用性预检（防抖 + 竞态保护；预检失败不拦注册，服务端为准） ----
const usernameState = ref('idle') // idle | invalid | checking | available | taken | error
let usernameCheckTimer = null
let usernameCheckSeq = 0
const usernameHint = computed(() => {
  const name = registerForm.value.name.trim()
  if (!name) return '6-20 位字母或数字，注册后作为唯一用户名。'
  if (usernameState.value === 'invalid') return '用户名需为 6-20 位字母或数字（不支持中文和符号）。'
  if (usernameState.value === 'checking') return '正在检查这个用户名能不能用…'
  if (usernameState.value === 'available') return '这个用户名可以使用 ✓'
  if (usernameState.value === 'taken') return '这个用户名已被占用，换一个试试（加数字后缀通常能过）。'
  if (usernameState.value === 'error') return '暂时查不了可用性，可以先继续，提交时服务端会再确认。'
  return '6-20 位字母或数字。'
})
const checkUsernameNow = async () => {
  const name = registerForm.value.name.trim()
  const seq = ++usernameCheckSeq
  if (!name) { usernameState.value = 'idle'; return }
  if (!/^[a-zA-Z0-9]{6,20}$/.test(name)) { usernameState.value = 'invalid'; return }
  usernameState.value = 'checking'
  try {
    const response = await authAPI.checkUsername(name)
    if (seq !== usernameCheckSeq || registerForm.value.name.trim() !== name) return
    if (response?.success) {
      usernameState.value = response.data?.available ? 'available' : 'taken'
    } else {
      usernameState.value = 'error'
    }
  } catch {
    if (seq === usernameCheckSeq) usernameState.value = 'error'
  }
}
const scheduleUsernameCheck = () => {
  if (usernameCheckTimer) window.clearTimeout(usernameCheckTimer)
  const name = registerForm.value.name.trim()
  if (!name) { usernameState.value = 'idle'; return }
  if (!/^[a-zA-Z0-9]{6,20}$/.test(name)) { usernameState.value = 'invalid'; return }
  usernameState.value = 'checking'
  usernameCheckTimer = window.setTimeout(checkUsernameNow, 450)
}

// ---- 改邮箱重置验证码：验证码绑定发送时的邮箱，改了就作废并允许立即重发 ----
const sentCodeEmail = ref({ login: '', register: '', reset: '' })
const emailChangedHint = ref({ login: '', register: '', reset: '' })
const invalidateCodeOnEmailChange = (scene, email, clearCode) => {
  const sent = sentCodeEmail.value[scene]
  if (!sent || email.trim() === sent) return
  sentCodeEmail.value[scene] = ''
  clearCode()
  clearTimer(scene)
  if (scene === 'login') loginCodeCountdown.value = 0
  if (scene === 'register') registerCodeCountdown.value = 0
  if (scene === 'reset') resetCodeCountdown.value = 0
  emailChangedHint.value[scene] = '邮箱已修改，之前发送的验证码已作废，请重新发送验证码。'
}
watch(() => codeLoginForm.value.email, (email) => invalidateCodeOnEmailChange('login', email, () => { codeLoginForm.value.code = '' }))
watch(() => registerForm.value.email, (email) => invalidateCodeOnEmailChange('register', email, () => { registerForm.value.verificationCode = '' }))
watch(() => resetForm.value.email, (email) => invalidateCodeOnEmailChange('reset', email, () => { resetForm.value.code = '' }))

const clearTimer = (key) => {
  if (key === 'login' && loginCodeTimer) {
    window.clearInterval(loginCodeTimer)
    loginCodeTimer = null
  }

  if (key === 'register' && registerCodeTimer) {
    window.clearInterval(registerCodeTimer)
    registerCodeTimer = null
  }

  if (key === 'reset' && resetCodeTimer) {
    window.clearInterval(resetCodeTimer)
    resetCodeTimer = null
  }
}

const startCountdown = (key) => {
  const target = key === 'login' ? loginCodeCountdown : key === 'register' ? registerCodeCountdown : resetCodeCountdown
  target.value = 60
  clearTimer(key)

  const timer = window.setInterval(() => {
    target.value -= 1
    if (target.value <= 0) {
      target.value = 0
      clearTimer(key)
    }
  }, 1000)

  if (key === 'login') loginCodeTimer = timer
  if (key === 'register') registerCodeTimer = timer
  if (key === 'reset') resetCodeTimer = timer
}

const switchAuthMode = (mode) => {
  authMode.value = mode
  formError.value = null
  if (mode === 'login') {
    loginMethod.value = 'password'
  }
  if (route.query.mode !== mode) {
    router.replace({ path: '/auth', query: { ...route.query, mode } }).catch(() => {})
  }
}

// 已在 /auth 时点落地页/外链的 ?mode=register 也要生效
watch(() => route.query.mode, (mode) => {
  if (['login', 'register', 'reset'].includes(mode) && mode !== authMode.value) {
    authMode.value = mode
    formError.value = null
  }
})

// 错误说明：说清发生了什么 + 下一步做什么，而不是只甩一句后端报错
const explainError = (message = '', code) => {
  const text = String(message || '')
  const normalized = text.toLowerCase()

  if (code === 0 || normalized.includes('network') || text.includes('网络')) {
    return { message: '网络连接失败，请求没发出去。检查网络后重试，刚才填的内容都还在。' }
  }
  if (code === 404 || normalized.includes('unavailable') || text.includes('服务')) {
    return { message: '后端服务暂时不可用（不是你的问题）。稍等一会儿再试，内容不用重填。' }
  }
  if (text.includes('用户名') && (text.includes('占用') || text.includes('已存在') || text.includes('已被'))) {
    usernameState.value = 'taken'
    return { message: '这个用户名已被占用。换一个（加数字后缀通常能过），邮箱和验证码不用重填。' }
  }
  if (code === 409 || text.includes('已注册') || normalized.includes('already')) {
    return {
      message: '这个邮箱已经注册过了，不用重复注册。直接登录即可；忘了密码可以用验证码登录或找回密码。',
      action: { label: '去登录', run: () => switchAuthMode('login') }
    }
  }
  if (code === 429 || text.includes('频繁') || normalized.includes('too many')) {
    return { message: text || '操作太频繁被限流了。等倒计时结束或稍等一分钟再试，不要连续点。' }
  }
  if (text.includes('验证码') || normalized.includes('verification') || normalized.includes('code')) {
    return { message: '验证码不对或已过期。注意：验证码绑定发送时的邮箱，改过邮箱要重新发送；也检查一下垃圾邮件箱。' }
  }
  if (code === 401 || text.includes('密码错误') || normalized.includes('password') || normalized.includes('login')) {
    return {
      message: '账号或密码不对。先确认邮箱/用户名没填错、大小写和输入法；实在想不起来就用验证码登录或找回密码。',
      action: { label: '改用验证码登录', run: () => { switchAuthMode('login'); loginMethod.value = 'code' } }
    }
  }
  if (code === 422 || text.includes('格式') || normalized.includes('validation')) {
    return { message: text || '输入格式不对：用户名 6-20 位字母或数字，密码至少 6 位，邮箱要带 @。' }
  }
  return { message: text || '发生未知错误，请稍后重试；刚才填的内容都还在。' }
}

const getErrorMessage = (message = '', code) => explainError(message, code).message

const startSocialLogin = async (provider) => {
  if (socialPending.value) return
  socialPending.value = provider
  // 微信优先扫码形态：拿到 qrcode 弹窗展示，拿不到再跳转授权页
  if (provider === 'wx') {
    try {
      const target = await authAPI.getSocialLoginTarget('wx', safeRedirect.value || '/dashboard')
      if (target?.qrcode) {
        wxQrImgFailed.value = false
        wxQrImgLoaded.value = false
        wxQr.value = target
        socialPending.value = ''
        return
      }
      if (target?.url) { window.location.assign(target.url); return }
    } catch (_e) { /* 落到下方跳转兜底 */ }
  }
  const url = authAPI.getSocialLoginUrl(provider, safeRedirect.value || '/dashboard')
  if (!url) {
    socialPending.value = ''
    error('快捷登录不可用', { description: '暂不支持该登录方式。' })
    return
  }
  window.location.assign(url)
}

const sendCode = async (scene) => {
  const configMap = {
    login: {
      email: codeLoginForm.value.email.trim(),
      type: 'email_login',
      setLoading: (value) => { isSendingLoginCode.value = value }
    },
    register: {
      email: registerForm.value.email.trim(),
      type: 'email_verify',
      setLoading: (value) => { isSendingRegisterCode.value = value }
    },
    reset: {
      email: resetForm.value.email.trim(),
      type: 'password_reset',
      setLoading: (value) => { isSendingResetCode.value = value }
    }
  }

  const config = configMap[scene]
  if (!config?.email) {
    error('发送失败', { description: '请先输入邮箱地址。' })
    return
  }

  config.setLoading(true)
  try {
    const response = await authAPI.sendVerifyCode(config.email, config.type)
    if (!response.success) {
      throw new Error(response.error || response.message || '发送失败')
    }

    sentCodeEmail.value[scene] = config.email
    emailChangedHint.value[scene] = ''
    formError.value = null
    startCountdown(scene)
    success('验证码已发送', {
      description: `已发送到 ${config.email}，改邮箱后需重新发送。`
    })
  } catch (err) {
    setFormError('验证码发送失败', explainError(err.error || err.message, err.code))
  } finally {
    config.setLoading(false)
  }
}

const handlePasswordLogin = async () => {
  const result = await authStore.login(loginForm.value)

  if (result.success) {
    router.push(postAuthTarget(result.user))
    return
  }

  setFormError('登录失败', explainError(result.error, result.code))
}

const handleCodeLogin = async () => {
  const result = await authStore.loginWithCode({
    email: codeLoginForm.value.email.trim(),
    code: codeLoginForm.value.code.trim()
  })

  if (result.success) {
    router.push(postAuthTarget(result.user))
    return
  }

  setFormError('登录失败', explainError(result.error, result.code))
}

const handleRegister = async () => {
  if (!registerForm.value.agreeTerms) {
    setFormError('请先阅读并同意《用户协议》与《隐私政策》', { message: '点击协议名称可打开全文，阅读到底部后点“我已阅读并同意”即可勾选。' })
    return
  }

  if (usernameState.value === 'taken' || usernameState.value === 'invalid') {
    setFormError('注册失败', { message: usernameHint.value })
    return
  }

  if (!isRegisterPasswordValid.value) {
    setFormError('注册失败', { message: '密码至少需要 6 位。' })
    return
  }

  if (!isRegisterPasswordMatch.value) {
    setFormError('注册失败', { message: '两次输入的密码不一致，改确认密码那一栏即可。' })
    return
  }

  const result = await authStore.register({
    name: registerForm.value.name,
    email: registerForm.value.email.trim(),
    verificationCode: registerForm.value.verificationCode.trim(),
    password: registerForm.value.password,
    acceptedPrivacyPolicy: registerForm.value.agreeTerms
  })

  if (result.success) {
    // 新手问诊替代旧的开场动画，避免注册后双重引导叠加
    markOnboardingComplete()
    router.push(postAuthTarget(result.user, true))
    return
  }

  setFormError('注册失败', explainError(result.error, result.code))
}

const handleResetPassword = async () => {
  if (!canSubmitReset.value) {
    setFormError('设置失败', { message: '请完整填写邮箱、6 位验证码和至少 6 位的新密码（两次要一致）。' })
    return
  }

  isResettingPassword.value = true
  try {
    const response = await authAPI.resetPassword({
      email: resetForm.value.email.trim(),
      code: resetForm.value.code.trim(),
      newPassword: resetForm.value.newPassword,
      confirmPassword: resetForm.value.confirmPassword
    })

    if (!response.success) {
      throw new Error(response.error || response.message || '密码重置失败')
    }

    loginForm.value.email = resetForm.value.email.trim()
    resetForm.value = {
      email: '',
      code: '',
      newPassword: '',
      confirmPassword: ''
    }
    switchAuthMode('login')
    success('密码已重置', {
      description: '现在可以使用新密码登录。'
    })
  } catch (err) {
    setFormError('设置失败', explainError(err.error || err.message, err.code))
  } finally {
    isResettingPassword.value = false
  }
}

onMounted(() => {
  window.addEventListener('keydown', onWxQrKeydown)
  // 落地页带过来的目标先存好，注册后问诊自动预填
  const goal = typeof route.query.goal === 'string' ? route.query.goal.trim() : ''
  if (goal) {
    try { window.localStorage.setItem('habitlearner_onboarding_goal', goal.slice(0, 80)) } catch { /* ignore */ }
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onWxQrKeydown)
  document.body.style.overflow = ''
  if (usernameCheckTimer) window.clearTimeout(usernameCheckTimer)
  clearTimer('login')
  clearTimer('register')
  clearTimer('reset')
})
</script>

<style scoped>
.auth-page {
  isolation: isolate;
  background:
    radial-gradient(circle at top left, rgba(217, 205, 189, 0.3), transparent 26%),
    radial-gradient(circle at 50% -8%, rgba(255, 255, 255, 0.68), transparent 32%),
    radial-gradient(circle at bottom right, rgba(226, 216, 202, 0.22), transparent 28%),
    linear-gradient(135deg, var(--paper-soft) 0%, #e4e4e7 46%, var(--paper) 100%);
  font-family: "Avenir Next", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  color: var(--ink);
}

.dark .auth-page {
  background:
    radial-gradient(circle at top left, rgba(66, 66, 74, 0.18), transparent 24%),
    radial-gradient(circle at 50% -10%, rgba(255, 255, 255, 0.08), transparent 34%),
    radial-gradient(circle at bottom right, rgba(39, 39, 42, 0.16), transparent 28%),
    linear-gradient(160deg, #080808 0%, #111113 46%, #0a0a0b 100%);
  color: var(--paper-white);
}

.auth-page::before,
.auth-page::after {
  content: '';
  position: absolute;
  inset: -18% auto auto -12%;
  width: 52rem;
  height: 52rem;
  border-radius: 999px;
  pointer-events: none;
  z-index: 0;
  opacity: 0.55;
  filter: blur(42px);
}

.auth-page::before {
  background: radial-gradient(circle, rgba(255, 255, 255, 0.42) 0%, rgba(255, 250, 241, 0.2) 34%, rgba(255, 255, 255, 0) 72%);
  animation: authGlowFloat 18s ease-in-out infinite;
}

.auth-page::after {
  inset: auto -10% -22% auto;
  width: 34rem;
  height: 34rem;
  background: radial-gradient(circle, rgba(213, 195, 166, 0.22) 0%, rgba(213, 195, 166, 0.08) 34%, rgba(255, 255, 255, 0) 72%);
  opacity: 0.42;
  animation: authGlowFloatAlt 22s ease-in-out infinite;
}

.dark .auth-page::before {
  background: radial-gradient(circle, rgba(255, 255, 255, 0.08) 0%, rgba(115, 115, 122, 0.08) 34%, rgba(255, 255, 255, 0) 72%);
  opacity: 0.72;
}

.dark .auth-page::after {
  background: radial-gradient(circle, rgba(255, 255, 255, 0.06) 0%, rgba(63, 63, 70, 0.08) 34%, rgba(255, 255, 255, 0) 72%);
  opacity: 0.52;
}

.auth-nav {
  position: sticky;
  top: 0;
  border-color: rgba(24, 24, 27, 0.08);
  background:
    linear-gradient(180deg, rgba(255, 252, 248, 0.82), rgba(250, 246, 240, 0.64)),
    rgba(252, 249, 244, 0.68);
  box-shadow:
    0 12px 28px rgba(24, 24, 27, 0.045),
    inset 0 1px 0 rgba(255, 255, 255, 0.62);
  backdrop-filter: blur(24px);
  animation: authNavBreath 16s ease-in-out infinite;
}

.dark .auth-nav {
  border-color: rgba(255, 255, 255, 0.08);
  background:
    linear-gradient(180deg, rgba(22, 22, 24, 0.84), rgba(10, 10, 11, 0.68)),
    rgba(10, 10, 11, 0.7);
  box-shadow:
    0 16px 34px rgba(0, 0, 0, 0.22),
    inset 0 1px 0 rgba(255, 255, 255, 0.04);
  animation-name: authNavBreathDark;
}

.auth-nav-inner {
  width: 100%;
  height: 5rem;
  max-width: 1600px;
  margin: 0 auto;
}

.auth-nav-brand {
  gap: 0.9rem !important;
  padding: 0.48rem 0.78rem 0.48rem 0.5rem;
  border: 1px solid rgba(24, 24, 27, 0.06);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.32);
  box-shadow:
    0 10px 24px rgba(24, 24, 27, 0.035),
    inset 0 1px 0 rgba(255, 255, 255, 0.6);
  backdrop-filter: blur(10px);
  animation: authBadgeBreath 14s ease-in-out infinite;
}

.dark .auth-nav-brand {
  border-color: rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.035);
  box-shadow:
    0 10px 24px rgba(0, 0, 0, 0.16),
    inset 0 1px 0 rgba(255, 255, 255, 0.04);
  animation-name: authBadgeBreathDark;
}

.auth-nav-mark {
  position: relative;
  width: 2.7rem;
  height: 2.7rem;
  flex-shrink: 0;
  padding: 0.18rem;
  overflow: hidden;
  border-radius: 1rem !important;
  border: 1px solid rgba(24, 24, 27, 0.08);
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.22), rgba(255, 255, 255, 0.04)),
    linear-gradient(180deg, #1a1a1b 0%, #09090b 100%);
  box-shadow:
    0 12px 24px rgba(24, 24, 27, 0.12),
    inset 0 1px 0 rgba(255, 255, 255, 0.08);
}

.auth-nav-mark::after {
  content: '';
  position: absolute;
  inset: 0.18rem;
  border-radius: var(--radius-md);
  border: 1px solid rgba(255, 255, 255, 0.08);
  pointer-events: none;
}

.dark .auth-nav-mark {
  border-color: rgba(255, 255, 255, 0.08);
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.12), rgba(255, 255, 255, 0.02)),
    linear-gradient(180deg, #1a1a1b 0%, #09090b 100%);
  box-shadow:
    0 12px 24px rgba(0, 0, 0, 0.24),
    inset 0 1px 0 rgba(255, 255, 255, 0.08);
}

.dark .auth-nav-mark::after {
  border-color: rgba(255, 255, 255, 0.22);
}

.auth-nav-copy {
  display: flex;
  flex-direction: column;
  justify-content: center;
  min-width: 0;
  padding-right: 0.08rem;
}

.auth-nav-copy p:first-child {
  font-size: 0.9rem !important;
  line-height: 1;
  letter-spacing: 0.14em !important;
  color: rgba(24, 24, 27, 0.96);
}

.auth-nav-copy p:last-child {
  margin-top: 0.32rem !important;
  font-size: 0.64rem !important;
  line-height: 1;
  letter-spacing: 0.28em !important;
  color: rgba(82, 82, 91, 0.78) !important;
}

.dark .auth-nav-copy p:first-child {
  color: rgba(250, 250, 250, 0.96);
}

.dark .auth-nav-copy p:last-child {
  color: rgba(212, 212, 216, 0.76) !important;
}

.auth-theme-button {
  border-color: rgba(24, 24, 27, 0.09) !important;
  background: rgba(255, 255, 255, 0.72) !important;
  box-shadow:
    0 10px 20px rgba(24, 24, 27, 0.05),
    inset 0 1px 0 rgba(255, 255, 255, 0.72);
}

.auth-theme-button:hover {
  transform: translateY(-1px);
}

.dark .auth-theme-button {
  border-color: rgba(255, 255, 255, 0.08) !important;
  background: rgba(24, 24, 27, 0.7) !important;
  box-shadow:
    0 10px 20px rgba(0, 0, 0, 0.18),
    inset 0 1px 0 rgba(255, 255, 255, 0.04);
}

.auth-layout {
  display: grid;
  width: 100%;
  max-width: 1720px;
  min-height: calc(100vh - 5rem);
  margin: 0 auto;
  grid-template-columns: minmax(0, 1.2fr) minmax(420px, 0.76fr);
  column-gap: clamp(2.25rem, 4.5vw, 5.75rem);
  align-items: start;
}

.auth-intro {
  min-height: calc(100vh - 5rem);
  justify-content: flex-start;
  align-items: flex-start;
  padding: clamp(2.75rem, 5vw, 5rem) clamp(3.5rem, 7vw, 7rem) clamp(3rem, 6vw, 5rem);
}

.auth-intro-content {
  position: relative;
  width: min(100%, 50rem);
  margin: 0 auto;
  padding-top: clamp(0.35rem, 1vw, 0.8rem);
}

.auth-intro-content::before {
  content: '习知';
  position: absolute;
  top: clamp(7.5rem, 12vw, 10.5rem);
  right: clamp(-1.2rem, -2vw, -0.5rem);
  z-index: -1;
  writing-mode: vertical-rl;
  font-family: "Iowan Old Style", "Palatino Linotype", "Noto Serif SC", "Songti SC", serif;
  font-size: clamp(5.5rem, 10vw, 9rem);
  font-weight: 700;
  line-height: 0.78;
  letter-spacing: -0.16em;
  color: rgba(24, 24, 27, 0.035);
  user-select: none;
  pointer-events: none;
}

.dark .auth-intro-content::before {
  color: rgba(255, 255, 255, 0.045);
}

.auth-brand-header {
  display: grid;
  gap: 1.15rem;
  margin-bottom: 1.45rem;
}

.auth-brand-header--lockup {
  display: grid;
  gap: 0.95rem;
  max-width: 44rem;
}

.auth-brand-kicker {
  width: fit-content;
  margin: 0;
  border-bottom: 1px solid rgba(24, 24, 27, 0.18);
  padding-bottom: 0.45rem;
  font-size: 0.68rem;
  font-weight: 700;
  letter-spacing: 0.24em;
  text-transform: uppercase;
  color: rgba(63, 63, 70, 0.74);
}

.dark .auth-brand-kicker {
  border-bottom-color: rgba(255, 255, 255, 0.18);
  color: rgba(212, 212, 216, 0.72);
}

.auth-brand-lockup-frame {
  position: relative;
  width: min(100%, 37.5rem);
  padding: 0.55rem;
  overflow: hidden;
  border: 1px solid rgba(24, 24, 27, 0.08);
  border-radius: var(--radius-xl);
  background:
    linear-gradient(120deg, rgba(255, 255, 255, 0.62), rgba(255, 255, 255, 0.24)),
    radial-gradient(circle at 12% 18%, rgba(161, 161, 170, 0.18), transparent 42%);
  box-shadow:
    0 28px 60px rgba(24, 24, 27, 0.075),
    inset 0 1px 0 rgba(255, 255, 255, 0.72);
}

.auth-brand-lockup-frame::after {
  content: '';
  position: absolute;
  inset: 0.55rem;
  border-radius: var(--radius-xl);
  border: 1px solid rgba(255, 255, 255, 0.12);
  pointer-events: none;
}

.dark .auth-brand-lockup-frame {
  border-color: rgba(255, 255, 255, 0.08);
  background:
    linear-gradient(120deg, rgba(255, 255, 255, 0.08), rgba(255, 255, 255, 0.025)),
    radial-gradient(circle at 14% 18%, rgba(161, 161, 170, 0.1), transparent 42%),
    rgba(16, 16, 18, 0.62);
  box-shadow:
    0 24px 54px rgba(0, 0, 0, 0.26),
    inset 0 1px 0 rgba(255, 255, 255, 0.04);
}

.auth-brand-copyblock {
  display: grid;
  gap: 0.65rem;
  max-width: 36rem;
}

.auth-brand-copyblock::before {
  content: 'CURRENT TRUTH / NEXT STEP';
  width: fit-content;
  border-radius: 999px;
  border: 1px solid rgba(24, 24, 27, 0.08);
  background: rgba(255, 255, 255, 0.42);
  padding: 0.42rem 0.68rem;
  font-family: "JetBrains Mono", "SFMono-Regular", Consolas, monospace;
  font-size: 0.58rem;
  font-weight: 700;
  letter-spacing: 0.18em;
  color: rgba(82, 82, 91, 0.66);
}

.dark .auth-brand-copyblock::before {
  border-color: rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.045);
  color: rgba(212, 212, 216, 0.62);
}

.auth-brand-tagline {
  margin: 0;
  font-family: "Iowan Old Style", "Palatino Linotype", "Noto Serif SC", "Songti SC", serif;
  font-size: clamp(2.15rem, 4.25vw, 4rem);
  font-weight: 600;
  line-height: 0.98;
  letter-spacing: -0.07em;
  text-wrap: balance;
  color: rgba(24, 24, 27, 0.94);
}

.dark .auth-brand-tagline {
  color: rgba(250, 250, 250, 0.86);
}

.auth-brand-manifesto {
  max-width: 31.5rem;
  margin: 0;
  font-size: 0.98rem;
  line-height: 1.85;
  color: rgba(63, 63, 70, 0.8);
}

.dark .auth-brand-manifesto {
  color: rgba(228, 228, 231, 0.72);
}

.auth-brand-axis {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  width: min(100%, 31.5rem);
  margin-top: 0.15rem;
  border-top: 1px solid rgba(24, 24, 27, 0.1);
  border-bottom: 1px solid rgba(24, 24, 27, 0.1);
}

.auth-brand-axis span {
  display: grid;
  gap: 0.35rem;
  padding: 0.82rem 0.95rem 0.85rem 0;
}

.auth-brand-axis span + span {
  border-left: 1px solid rgba(24, 24, 27, 0.08);
  padding-left: 0.95rem;
}

.auth-brand-axis strong {
  font-family: "Iowan Old Style", "Palatino Linotype", "Noto Serif SC", "Songti SC", serif;
  font-size: 1.72rem;
  font-weight: 700;
  line-height: 1;
  letter-spacing: -0.08em;
  color: rgba(24, 24, 27, 0.92);
}

.auth-brand-axis small {
  font-size: 0.68rem;
  font-weight: 700;
  letter-spacing: 0.18em;
  color: rgba(82, 82, 91, 0.7);
}

.dark .auth-brand-axis {
  border-color: rgba(255, 255, 255, 0.1);
}

.dark .auth-brand-axis span + span {
  border-left-color: rgba(255, 255, 255, 0.09);
}

.dark .auth-brand-axis strong {
  color: rgba(250, 250, 250, 0.9);
}

.dark .auth-brand-axis small {
  color: rgba(212, 212, 216, 0.65);
}

.auth-form-shell h2,
.auth-feature-card h2 {
  font-family: "Iowan Old Style", "Palatino Linotype", "Noto Serif SC", "Songti SC", serif;
  font-weight: 600;
}

.auth-brand-mark {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 5.15rem;
  height: 5.15rem;
  padding: 0.45rem;
  overflow: hidden;
  border-radius: var(--radius-xl);
  border: 1px solid rgba(24, 24, 27, 0.08);
  background: rgba(255, 255, 255, 0.76);
  box-shadow:
    0 20px 45px rgba(24, 24, 27, 0.06),
    inset 0 1px 0 rgba(255, 255, 255, 0.78);
}

.dark .auth-brand-mark {
  border-color: rgba(255, 255, 255, 0.08);
  background: rgba(20, 20, 22, 0.86);
  box-shadow:
    0 20px 45px rgba(0, 0, 0, 0.28),
    inset 0 1px 0 rgba(255, 255, 255, 0.04);
}

.auth-feature-stack {
  display: grid;
  gap: 0;
}

.auth-feature-card {
  display: grid;
  grid-template-columns: 3.4rem minmax(0, 1fr);
  align-items: start;
  gap: 1rem;
  border-top: 1px solid rgba(24, 24, 27, 0.09);
  padding: 1rem 0 1rem;
  transition: transform var(--motion-base) var(--ease-out), opacity var(--motion-base) ease;
}

.auth-feature-card:last-child {
  border-bottom: 1px solid rgba(24, 24, 27, 0.09);
}

.auth-feature-card:hover {
  transform: translateX(0.22rem);
}

.dark .auth-feature-card {
  border-color: rgba(255, 255, 255, 0.1);
}

.auth-feature-card h2 {
  font-size: 1.18rem !important;
  letter-spacing: -0.03em !important;
}

.auth-feature-card p {
  font-size: 0.93rem !important;
  line-height: 1.85;
  color: rgba(63, 63, 70, 0.82);
}

.dark .auth-feature-card p {
  color: rgba(228, 228, 231, 0.76);
}

.auth-feature-index {
  font-family: "JetBrains Mono", "SFMono-Regular", Consolas, monospace;
  font-size: 0.68rem;
  font-weight: 700;
  letter-spacing: 0.18em;
  color: rgba(24, 24, 27, 0.48);
}

.dark .auth-feature-index {
  color: rgba(212, 212, 216, 0.52);
}

.auth-narrative-panel {
  display: grid;
  grid-template-columns: minmax(9rem, 11.25rem) minmax(0, 1fr);
  align-items: center;
  gap: clamp(1.2rem, 2.5vw, 2rem);
  width: min(100%, 44rem);
  margin-top: 1.95rem;
}

.auth-orbit-figure {
  position: relative;
  aspect-ratio: 1 / 1;
  border-radius: 50%;
  border: 1px solid rgba(24, 24, 27, 0.1);
  background:
    radial-gradient(circle at center, rgba(255, 255, 255, 0.34) 0 17%, transparent 18%),
    radial-gradient(circle at center, transparent 56%, rgba(24, 24, 27, 0.035) 57% 58%, transparent 59%);
}

.dark .auth-orbit-figure {
  border-color: rgba(255, 255, 255, 0.1);
  background:
    radial-gradient(circle at center, rgba(255, 255, 255, 0.055) 0 17%, transparent 18%),
    radial-gradient(circle at center, transparent 56%, rgba(255, 255, 255, 0.05) 57% 58%, transparent 59%);
}

.auth-orbit-figure__ring,
.auth-orbit-figure__path {
  position: absolute;
  inset: 1.2rem;
  border-radius: 999px;
  border: 2px solid rgba(24, 24, 27, 0.16);
  border-left-color: transparent;
  border-bottom-color: transparent;
  transform: rotate(28deg);
}

.auth-orbit-figure__path {
  inset: 2.45rem;
  border-width: 1px;
  border-color: rgba(161, 161, 170, 0.62);
  border-right-color: transparent;
  border-top-color: transparent;
  transform: rotate(-18deg);
}

.dark .auth-orbit-figure__ring {
  border-color: rgba(255, 255, 255, 0.16);
  border-left-color: transparent;
  border-bottom-color: transparent;
}

.dark .auth-orbit-figure__path {
  border-color: rgba(161, 161, 170, 0.5);
  border-right-color: transparent;
  border-top-color: transparent;
}

.auth-orbit-figure__core {
  position: absolute;
  inset: 50% auto auto 50%;
  width: 2.75rem;
  height: 2.75rem;
  transform: translate(-50%, -50%);
  border-radius: 50%;
  background:
    radial-gradient(circle at 34% 28%, rgba(255, 255, 255, 0.5), transparent 42%),
    #d4d4d8;
  box-shadow:
    0 0 0 0.72rem rgba(161, 161, 170, 0.12),
    0 18px 32px rgba(24, 24, 27, 0.12);
}

.auth-entry {
  min-height: calc(100vh - 5rem);
  align-items: flex-start;
  justify-content: center;
  padding-block: clamp(2.8rem, 5vw, 4rem);
  padding-inline: clamp(2rem, 5vw, 5.5rem);
}

.auth-form-shell {
  max-width: 33.5rem;
  margin: 0 auto;
  border: 1px solid rgba(24, 24, 27, 0.08);
  border-radius: 2rem;
  background: rgba(255, 255, 255, 0.66);
  padding: 2.5rem 2.3rem 2.2rem;
  box-shadow:
    0 34px 64px rgba(24, 24, 27, 0.08),
    inset 0 1px 0 rgba(255, 255, 255, 0.78);
}

.dark .auth-form-shell {
  border-color: rgba(255, 255, 255, 0.08);
  background: rgba(16, 16, 18, 0.78);
  box-shadow:
    0 32px 60px rgba(0, 0, 0, 0.28),
    inset 0 1px 0 rgba(255, 255, 255, 0.05);
}

.auth-form-shell::before {
  content: '';
  display: block;
  width: 4.25rem;
  height: 0.25rem;
  margin-bottom: 1.65rem;
  border-radius: 999px;
  background: linear-gradient(90deg, rgba(24, 24, 27, 0.18), rgba(161, 161, 170, 0.72));
}

.auth-form-shell h2 {
  letter-spacing: -0.05em !important;
}

.auth-entry-header {
  margin-bottom: 2.15rem !important;
}

.auth-form-shell > .mb-8 p:first-child {
  letter-spacing: 0.22em !important;
}

.auth-form-shell > .mb-8 h2 {
  margin-top: 0.9rem !important;
  line-height: 1.02;
}

.auth-form-shell > .mb-8 p:last-child {
  margin-top: 1rem !important;
  max-width: 24rem;
  line-height: 1.8;
}


.auth-login-panel {
  margin-top: 0 !important;
}

.auth-social-section {
  margin-top: 1.9rem;
}

.auth-social-divider {
  display: flex;
  align-items: center;
  gap: 0.9rem;
  color: rgb(113 113 122);
  font-size: 0.78rem;
  font-weight: 500;
  letter-spacing: 0.14em;
  white-space: nowrap;
}

.auth-social-divider::before,
.auth-social-divider::after {
  content: '';
  flex: 1;
  height: 1px;
  background: rgba(24, 24, 27, 0.1);
}

.dark .auth-social-divider {
  color: var(--workbench-text-muted);
}

.dark .auth-social-divider::before,
.dark .auth-social-divider::after {
  background: rgba(255, 255, 255, 0.12);
}

.auth-social-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.75rem;
  margin-top: 1.15rem;
}

.auth-social-button {
  display: flex;
  width: 100%;
  min-width: 0;
  min-height: 3rem;
  align-items: center;
  justify-content: center;
  gap: 0.55rem;
  padding: 0.7rem 0.5rem;
  border: 1px solid rgba(24, 24, 27, 0.12);
  border-radius: 1rem;
  background: rgba(255, 255, 255, 0.78);
  box-shadow:
    0 10px 22px rgba(24, 24, 27, 0.05),
    inset 0 1px 0 rgba(255, 255, 255, 0.75);
  color: rgb(39 39 42);
  font-size: 0.92rem;
  font-weight: 550;
  letter-spacing: 0.02em;
  white-space: nowrap;
  transition: transform var(--motion-fast) ease, border-color var(--motion-fast) ease, background var(--motion-fast) ease, box-shadow var(--motion-fast) ease, opacity var(--motion-fast) ease;
}

.auth-social-button:hover:not(:disabled) {
  transform: translateY(-1px);
  border-color: rgba(24, 24, 27, 0.28);
  background: rgba(255, 255, 255, 0.95);
  box-shadow:
    0 14px 26px rgba(24, 24, 27, 0.08),
    inset 0 1px 0 rgba(255, 255, 255, 0.8);
}

.auth-social-button:active:not(:disabled) {
  transform: translateY(0) scale(0.98);
}

.auth-social-button:focus-visible {
  outline: none;
  border-color: rgba(24, 24, 27, 0.4);
  box-shadow: 0 0 0 3px rgba(24, 24, 27, 0.12);
}

.auth-social-button:disabled {
  cursor: wait;
  opacity: 0.55;
}

.auth-social-icon {
  width: 1.25rem;
  height: 1.25rem;
  flex-shrink: 0;
  object-fit: contain;
}

/* 微信 / QQ 图标自带留白，放大一号与 GitHub / Google 视觉等大 */
.auth-social-button[data-provider="wx"] .auth-social-icon {
  width: 1.5rem;
  height: 1.5rem;
}

.auth-social-button[data-provider="qq"] .auth-social-icon {
  width: 1.45rem;
  height: 1.45rem;
}

.auth-social-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dark .auth-social-button {
  border-color: rgba(255, 255, 255, 0.12);
  background: rgba(24, 24, 27, 0.68);
  box-shadow:
    0 10px 22px rgba(0, 0, 0, 0.18),
    inset 0 1px 0 rgba(255, 255, 255, 0.05);
  color: rgb(244 244 245);
}

.dark .auth-social-button:hover:not(:disabled) {
  border-color: rgba(255, 255, 255, 0.26);
  background: rgba(39, 39, 42, 0.88);
}

.dark .auth-social-button:focus-visible {
  border-color: rgba(255, 255, 255, 0.45);
  box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.16);
}

.auth-method-tabs {
  padding: 0.28rem;
  border: 1px solid rgba(24, 24, 27, 0.08);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.48);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.68),
    0 10px 20px rgba(24, 24, 27, 0.035);
}

.dark .auth-method-tabs {
  border-color: rgba(255, 255, 255, 0.08);
  background: rgba(24, 24, 27, 0.58);
}

.auth-method-tab {
  min-height: 2.8rem;
  border: 1px solid transparent !important;
  border-radius: 999px;
  padding: 0.72rem 0.9rem !important;
  font-size: 0.88rem !important;
  letter-spacing: 0.02em;
}

.auth-method-tab.border-zinc-950,
.auth-method-tab.dark\:border-white {
  border-width: 1px !important;
  background: rgba(255, 255, 255, 0.8);
  box-shadow:
    0 8px 18px rgba(24, 24, 27, 0.08),
    inset 0 1px 0 rgba(255, 255, 255, 0.8);
}

.dark .auth-method-tab.border-zinc-950,
.dark .auth-method-tab.dark\:border-white {
  background: rgba(255, 255, 255, 0.1);
  box-shadow:
    0 8px 18px rgba(0, 0, 0, 0.18),
    inset 0 1px 0 rgba(255, 255, 255, 0.06);
}

.auth-form-shell form {
  margin-top: 2rem !important;
}

.auth-form-shell form.space-y-5 > * + * {
  margin-top: 1.5rem !important;
}

.auth-auth-form > .primary-button:last-child,
.auth-auth-form > .secondary-button:last-child,
.auth-auth-form > p + .primary-button {
  margin-top: 0.4rem;
}

.auth-form-shell .relative button.text-xs {
  font-size: 0.75rem !important;
  letter-spacing: 0.18em;
  text-transform: uppercase;
}

.auth-footer-switch {
  margin-top: 1.75rem !important;
  padding-top: 1.3rem !important;
  border-top-color: rgba(24, 24, 27, 0.08) !important;
}

.auth-footer-switch button {
  letter-spacing: 0.01em;
}

.auth-grid {
  background-image:
    linear-gradient(rgba(24, 24, 27, 0.03) 1px, transparent 1px),
    linear-gradient(90deg, rgba(24, 24, 27, 0.03) 1px, transparent 1px);
  background-size: 28px 28px;
  mask-image: radial-gradient(circle at top center, rgba(0, 0, 0, 0.98), transparent 88%);
  animation: authGridDrift 26s linear infinite;
}

.dark .auth-grid {
  background-image:
    linear-gradient(rgba(255, 255, 255, 0.05) 1px, transparent 1px),
    linear-gradient(90deg, rgba(255, 255, 255, 0.05) 1px, transparent 1px);
}

@keyframes authGlowFloat {
  0%, 100% {
    transform: translate3d(0, 0, 0) scale(1);
    opacity: 0.55;
  }
  50% {
    transform: translate3d(1.2rem, -0.9rem, 0) scale(1.04);
    opacity: 0.72;
  }
}

@keyframes authGlowFloatAlt {
  0%, 100% {
    transform: translate3d(0, 0, 0) scale(1);
    opacity: 0.42;
  }
  50% {
    transform: translate3d(-1rem, 0.8rem, 0) scale(1.06);
    opacity: 0.56;
  }
}

@keyframes authNavBreath {
  0%, 100% {
    box-shadow:
      0 12px 28px rgba(24, 24, 27, 0.045),
      inset 0 1px 0 rgba(255, 255, 255, 0.62);
  }
  50% {
    box-shadow:
      0 16px 34px rgba(24, 24, 27, 0.065),
      inset 0 1px 0 rgba(255, 255, 255, 0.72);
  }
}

@keyframes authBadgeBreath {
  0%, 100% {
    transform: translate3d(0, 0, 0);
    box-shadow:
      0 10px 24px rgba(24, 24, 27, 0.035),
      inset 0 1px 0 rgba(255, 255, 255, 0.6);
  }
  50% {
    transform: translate3d(0, -1px, 0);
    box-shadow:
      0 14px 30px rgba(24, 24, 27, 0.05),
      inset 0 1px 0 rgba(255, 255, 255, 0.72);
  }
}

@keyframes authNavBreathDark {
  0%, 100% {
    box-shadow:
      0 16px 34px rgba(0, 0, 0, 0.22),
      inset 0 1px 0 rgba(255, 255, 255, 0.04);
  }
  50% {
    box-shadow:
      0 20px 42px rgba(0, 0, 0, 0.3),
      inset 0 1px 0 rgba(255, 255, 255, 0.07);
  }
}

@keyframes authBadgeBreathDark {
  0%, 100% {
    transform: translate3d(0, 0, 0);
    box-shadow:
      0 10px 24px rgba(0, 0, 0, 0.16),
      inset 0 1px 0 rgba(255, 255, 255, 0.04);
  }
  50% {
    transform: translate3d(0, -1px, 0);
    box-shadow:
      0 14px 30px rgba(0, 0, 0, 0.24),
      inset 0 1px 0 rgba(255, 255, 255, 0.08);
  }
}

@keyframes authGridDrift {
  0% {
    transform: translate3d(0, 0, 0);
  }
  50% {
    transform: translate3d(0.5rem, -0.35rem, 0);
  }
  100% {
    transform: translate3d(0, 0, 0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .auth-page::before,
  .auth-page::after,
  .auth-nav,
  .auth-nav-brand,
  .auth-grid {
    animation: none !important;
  }
}

@media (max-width: 1023px) {
  .auth-layout {
    display: block;
    min-height: calc(100vh - 5rem);
  }

  .auth-entry {
    min-height: calc(100vh - 5rem);
    padding-block: 3rem;
  }

  .auth-intro {
    min-height: auto;
    padding-top: 3rem;
    padding-bottom: 1rem;
  }

  .auth-nav {
    position: relative;
  }

  .auth-form-shell {
    max-width: 34rem;
    padding: 2.1rem 1.55rem 1.9rem;
  }
}

@media (max-width: 639px) {
  .auth-entry {
    padding-inline: 1.25rem;
    padding-block: 2.2rem;
  }

  .auth-entry-header {
    margin-bottom: 1.7rem !important;
  }

  .auth-form-shell > .mb-8 h2 {
    font-size: 1.82rem !important;
  }

  .auth-form-shell form.space-y-5 > * + * {
    margin-top: 1.25rem !important;
  }
}

.field-label {
  display: block;
  margin-bottom: 0.62rem;
  font-size: 0.72rem;
  font-weight: 600;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: rgb(87 83 78);
}

.dark .field-label {
  color: rgba(228, 228, 231, 0.78);
}

.auth-input {
  width: 100%;
  border: 1px solid rgba(24, 24, 27, 0.12);
  border-radius: 1rem;
  background: rgba(255, 255, 255, 0.88);
  padding: 1rem 1.05rem;
  font-size: 0.95rem;
  color: rgb(24 24 27);
  outline: none;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.72);
  transition: border-color var(--motion-base) ease, box-shadow var(--motion-base) ease, background-color var(--motion-base) ease, transform var(--motion-base) ease;
}

.auth-input::placeholder {
  color: var(--workbench-text-muted);
}

.auth-input:focus {
  border-color: rgba(24, 24, 27, 0.4);
  box-shadow:
    0 0 0 3px rgba(24, 24, 27, 0.06),
    0 10px 22px rgba(24, 24, 27, 0.05);
  transform: translateY(-1px);
}

.dark .auth-input {
  border-color: rgba(255, 255, 255, 0.1);
  background: rgba(20, 20, 22, 0.82);
  color: white;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.04);
}

.dark .auth-input:focus {
  border-color: rgba(255, 255, 255, 0.46);
  box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.06);
}

.primary-button,
.secondary-button {
  min-height: 3.35rem;
  border-radius: 999px;
  padding: 0.88rem 1.28rem;
  font-size: 0.94rem;
  font-weight: 600;
  letter-spacing: 0.02em;
  transition: transform var(--motion-base) ease, background-color var(--motion-base) ease, border-color var(--motion-base) ease, box-shadow var(--motion-base) ease, opacity var(--motion-base) ease;
}

.primary-button {
  background: linear-gradient(180deg, #191919 0%, #09090b 100%);
  color: white;
  box-shadow: var(--shadow-3);
}

.primary-button:hover:not(:disabled) {
  transform: translateY(-1px);
  background: linear-gradient(180deg, #27272a 0%, #111113 100%);
  box-shadow: var(--shadow-3);
}

.primary-button:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}

.dark .primary-button {
  background: linear-gradient(180deg, var(--white) 0%, #e4e4e7 100%);
  color: rgb(24 24 27);
}

.dark .primary-button:hover:not(:disabled) {
  background: linear-gradient(180deg, var(--paper-white) 0%, #d4d4d8 100%);
}

.secondary-button {
  border: 1px solid rgba(24, 24, 27, 0.12);
  background: rgba(255, 255, 255, 0.46);
  color: rgb(63 63 70);
}

.secondary-button:hover {
  border-color: rgba(24, 24, 27, 0.2);
  background: rgba(255, 255, 255, 0.68);
  box-shadow: var(--shadow-3);
}

.dark .secondary-button {
  border-color: rgba(255, 255, 255, 0.1);
  background: rgba(24, 24, 27, 0.58);
  color: rgb(212 212 216);
}

.dark .secondary-button:hover {
  border-color: rgb(113 113 122);
  background: rgba(39, 39, 42, 0.7);
}

@media (max-width: 1023px) {
  .auth-form-shell {
    max-width: 34rem;
    padding: 2.1rem 1.55rem 1.85rem;
  }

}

.brand-logo--nav :deep(img),
.brand-logo--nav :deep(svg) {
  width: 100% !important;
  height: 100% !important;
  max-width: 100% !important;
  max-height: 100% !important;
  border-radius: var(--radius-md);
  object-fit: contain !important;
}

.brand-logo--mobile :deep(img),
.brand-logo--mobile :deep(svg) {
  width: 34px !important;
  height: 34px !important;
  max-width: 34px !important;
  max-height: 34px !important;
  border-radius: var(--radius-lg);
}

.brand-logo--hero :deep(img),
.brand-logo--hero :deep(svg) {
  width: 100% !important;
  height: 100% !important;
  max-width: 100% !important;
  max-height: 100% !important;
  border-radius: var(--radius-lg);
  object-fit: contain !important;
  box-shadow:
    0 8px 18px rgba(24, 24, 27, 0.12),
    inset 0 1px 0 rgba(255, 255, 255, 0.04);
}

.brand-logo--hero-lockup {
  justify-content: flex-start;
  width: 100%;
}

.brand-logo--hero-lockup :deep(img) {
  width: 100% !important;
  height: clamp(9.4rem, 14vw, 12.4rem) !important;
  max-height: none !important;
  border-radius: var(--radius-xl);
  object-fit: cover !important;
  object-position: left center;
  box-shadow:
    0 18px 40px rgba(24, 24, 27, 0.14),
    inset 0 1px 0 rgba(255, 255, 255, 0.04);
}
.wx-qr-overlay {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: grid;
  place-items: center;
  padding: 1rem;
  background: rgba(9, 9, 11, 0.5);
  backdrop-filter: blur(6px);
  animation: wxQrFade var(--motion-base) ease;
}

.wx-qr-card {
  position: relative;
  width: min(100%, 21.5rem);
  max-height: calc(100dvh - 2rem);
  overflow-y: auto;
  border: 1px solid rgba(24, 24, 27, 0.08);
  border-radius: 1.5rem;
  background: #ffffff;
  padding: 1.75rem 1.5rem 1.4rem;
  box-shadow: var(--shadow-3);
  color: rgb(24 24 27);
  text-align: center;
  animation: wxQrPop var(--motion-base) ease;
}

.dark .wx-qr-card {
  border-color: rgba(255, 255, 255, 0.1);
  background: #17171a;
  color: rgb(250 250 250);
}

.wx-qr-x {
  position: absolute;
  top: 0.65rem;
  right: 0.65rem;
  display: grid;
  width: 2.75rem;
  height: 2.75rem;
  place-items: center;
  border-radius: 999px;
  color: rgb(113 113 122);
  transition: background var(--motion-fast) ease, color var(--motion-fast) ease;
}

.wx-qr-x:hover {
  background: rgba(24, 24, 27, 0.06);
  color: rgb(24 24 27);
}

.dark .wx-qr-x:hover {
  background: rgba(255, 255, 255, 0.1);
  color: rgb(250 250 250);
}

.wx-qr-head {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
}

.wx-qr-head-icon {
  width: 1.6rem;
  height: 1.6rem;
  object-fit: contain;
}

.wx-qr-head h3 {
  font-size: 1.05rem;
  font-weight: 600;
  letter-spacing: 0.02em;
}

/* 二维码框固定正方形并保留白底静区，深色模式下也保证可扫 */
.wx-qr-frame {
  display: grid;
  width: min(15rem, 68vw);
  aspect-ratio: 1;
  margin: 1.25rem auto 0;
  place-items: center;
  border: 1px solid rgba(24, 24, 27, 0.08);
  border-radius: 1.25rem;
  background: var(--white);
  padding: 0.75rem;
  box-sizing: border-box;
}

.wx-qr-img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  opacity: 0;
  transition: opacity var(--motion-base) ease;
}

.wx-qr-img.is-loaded {
  opacity: 1;
}

.wx-qr-status {
  display: grid;
  justify-items: center;
  gap: 0.7rem;
  padding: 0 0.5rem;
  color: rgb(113 113 122);
  font-size: 0.88rem;
  line-height: 1.5;
}

.wx-qr-spinner {
  width: 1.6rem;
  height: 1.6rem;
  border: 2px solid rgba(7, 193, 96, 0.2);
  border-top-color: #07c160;
  border-radius: 999px;
  animation: wxQrSpin 800ms linear infinite;
}

.wx-qr-retry {
  min-height: 2.75rem;
  padding: 0.55rem 1.2rem;
  border: 1px solid rgba(24, 24, 27, 0.16);
  border-radius: 999px;
  color: rgb(24 24 27);
  font-size: 0.88rem;
  font-weight: 600;
  transition: border-color var(--motion-fast) ease, background var(--motion-fast) ease;
}

.wx-qr-retry:hover {
  border-color: rgba(24, 24, 27, 0.36);
  background: rgba(24, 24, 27, 0.04);
}

.wx-qr-status-sub {
  font-size: 0.8rem;
}

.wx-qr-hint {
  margin-top: 1rem;
  color: rgb(113 113 122);
  font-size: 0.85rem;
  line-height: 1.65;
}

.dark .wx-qr-hint {
  color: var(--workbench-text-muted);
}

.wx-qr-link {
  display: flex;
  min-height: 3rem;
  align-items: center;
  justify-content: center;
  margin-top: 1.15rem;
  border: 1px solid rgba(24, 24, 27, 0.16);
  border-radius: 999px;
  color: rgb(24 24 27);
  font-size: 0.92rem;
  font-weight: 600;
  transition: border-color var(--motion-fast) ease, background var(--motion-fast) ease, transform var(--motion-fast) ease;
}

.wx-qr-link:hover {
  border-color: rgba(24, 24, 27, 0.36);
  background: rgba(24, 24, 27, 0.04);
}

.dark .wx-qr-link {
  border-color: rgba(255, 255, 255, 0.18);
  color: rgb(250 250 250);
}

.dark .wx-qr-link:hover {
  border-color: rgba(255, 255, 255, 0.38);
  background: rgba(255, 255, 255, 0.06);
}

/* 二维码不可用时，授权页入口升为微信绿主按钮 */
.wx-qr-link--primary,
.dark .wx-qr-link--primary {
  border-color: transparent;
  background: #07c160;
  color: var(--white);
}

.wx-qr-link--primary:hover,
.dark .wx-qr-link--primary:hover {
  border-color: transparent;
  background: #06ad56;
}

.wx-qr-close {
  width: 100%;
  min-height: 2.75rem;
  margin-top: 0.55rem;
  border-radius: 999px;
  color: rgb(82 82 91);
  font-size: 0.92rem;
  font-weight: 550;
  transition: background var(--motion-fast) ease, color var(--motion-fast) ease;
}

.wx-qr-close:hover {
  background: rgba(24, 24, 27, 0.05);
  color: rgb(24 24 27);
}

.dark .wx-qr-close {
  color: rgb(212 212 216);
}

.dark .wx-qr-close:hover {
  background: rgba(255, 255, 255, 0.08);
  color: rgb(250 250 250);
}

.wx-qr-x:focus-visible,
.wx-qr-retry:focus-visible,
.wx-qr-link:focus-visible,
.wx-qr-close:focus-visible {
  outline: none;
  box-shadow: 0 0 0 3px rgba(7, 193, 96, 0.35);
}

@keyframes wxQrFade {
  from { opacity: 0; }
}

@keyframes wxQrPop {
  from {
    opacity: 0;
    transform: translateY(10px) scale(0.98);
  }
}

@keyframes wxQrSpin {
  to { transform: rotate(360deg); }
}

/* 移动端：快捷登录保持 2x2 等宽、热区不缩水，弹窗不贴边溢出 */
@media (max-width: 639px) {
  .auth-social-section {
    margin-top: 1.6rem;
  }

  .auth-social-grid {
    gap: 0.625rem;
    margin-top: 1rem;
  }

  .auth-social-button {
    min-height: 3rem;
    padding-inline: 0.35rem;
    font-size: 0.9rem;
  }

  .wx-qr-overlay {
    padding: 0.85rem;
  }

  .wx-qr-card {
    padding: 1.5rem 1.15rem 1.15rem;
    border-radius: 1.35rem;
  }
}

@media (prefers-reduced-motion: reduce) {
  .wx-qr-overlay,
  .wx-qr-card {
    animation: none;
  }

  .wx-qr-spinner {
    animation: 2s;
  }

  .auth-social-button {
    transition: none;
  }
}

/* ===== Sharkode 标杆改版（视觉层覆盖，auth 逻辑不变） ===== */
.auth-page {
  --a-bg: var(--paper-soft); --a-ink: var(--ink); --a-muted: var(--ink-soft);
  --a-line: rgba(24,24,27,.12); --a-accent: var(--accent-strong); --a-card: rgba(255,255,255,.9);
  background: var(--a-bg);
  color: var(--a-ink);
}
.dark .auth-page {
  --a-bg: #0c0c0e; --a-ink: var(--paper-white); --a-muted: #a1a1aa;
  --a-line: rgba(255,255,255,.14); --a-accent: var(--accent-on-dark); --a-card: rgba(255,255,255,.05);
  background: var(--a-bg);
  color: var(--a-ink);
}
.auth-page::before, .auth-page::after { display: none; }
.auth-ambient { position: absolute; inset: 0; pointer-events: none; opacity: .8; }
.auth-nav {
  border-bottom: 1px solid var(--a-line);
  background: color-mix(in srgb, var(--a-bg) 88%, transparent);
  box-shadow: none;
  backdrop-filter: blur(12px) saturate(1.25);
  -webkit-backdrop-filter: blur(12px) saturate(1.25);
  animation: none;
}
.dark .auth-nav { background: color-mix(in srgb, var(--a-bg) 88%, transparent); box-shadow: none; animation: none; }
.auth-nav-inner { height: 4.5rem; max-width: 1280px; }
.auth-nav-brand {
  padding: 0; border: 0; border-radius: 0; background: transparent;
  box-shadow: none; backdrop-filter: none; animation: none;
}
.dark .auth-nav-brand { border: 0; background: transparent; box-shadow: none; animation: none; }
.auth-theme-button { min-width: 44px; min-height: 44px; border-radius: 999px; box-shadow: none; }
.auth-theme-button:hover { transform: none; }
.auth-layout { max-width: 1280px; min-height: calc(100vh - 4.5rem); }
.auth-intro { min-height: calc(100vh - 4.5rem); padding: clamp(3rem,6vw,5.5rem) clamp(2.5rem,5vw,5rem); }
.auth-intro-content::before { display: none; }
.auth-brand-kicker {
  border-bottom: 0; padding-bottom: 0;
  font-size: 12px; letter-spacing: .22em; color: var(--a-muted);
}
.auth-brand-headline {
  margin: 0;
  font-family: "Noto Serif CJK SC", "Noto Serif SC", "Songti SC", serif;
  font-size: clamp(44px, 4.6vw, 68px);
  font-weight: 600; line-height: 1.12; letter-spacing: -.03em;
  color: var(--a-ink);
}
.auth-brand-manifesto { max-width: 30rem; font-size: 16px; line-height: 1.85; color: var(--a-muted); }
.auth-goal-card {
  max-width: 30rem;
  margin-top: 8px;
  padding: 18px 20px;
  border: 1px solid var(--a-line);
  border-radius: var(--radius-lg);
  background: var(--a-card);
  box-shadow: var(--shadow-3);
}
.auth-goal-label { margin: 0; font-size: 11px; font-weight: 700; letter-spacing: .18em; color: var(--a-accent); }
.auth-goal-text {
  margin: 8px 0 0;
  font-family: "Noto Serif CJK SC", "Noto Serif SC", "Songti SC", serif;
  font-size: 22px; line-height: 1.4; color: var(--a-ink); overflow-wrap: anywhere;
}
.auth-goal-note { margin: 8px 0 0; font-size: 13px; line-height: 1.7; color: var(--a-muted); }
.auth-goal-card--mobile { margin-bottom: 22px; }
@media (min-width: 1024px) { .auth-goal-card--mobile { display: none; } }
.auth-narrative-panel { display: block; margin-top: clamp(2.5rem,5vw,4rem); width: min(30rem, 100%); max-width: 30rem; }
.auth-feature-stack { display: grid; gap: 0; width: 100%; }
.auth-feature-card > div { flex: 1; min-width: 0; }
.auth-feature-card {
  display: flex; gap: 20px; align-items: baseline;
  padding: 20px 0; border: 0; border-top: 1px solid var(--a-line);
  border-radius: 0; background: transparent; box-shadow: none;
}
.auth-feature-index {
  font-family: "JetBrains Mono", Consolas, monospace;
  font-size: 12px; letter-spacing: .14em; color: var(--a-accent);
}
.auth-feature-card h2 {
  font-family: "Noto Serif CJK SC", "Noto Serif SC", "Songti SC", serif;
  font-size: 19px; font-weight: 600; letter-spacing: -.01em; color: var(--a-ink);
}
.auth-feature-card p { color: var(--a-muted); font-size: 14px; line-height: 1.8; }
.auth-entry { min-height: calc(100vh - 4.5rem); }
.auth-form-shell {
  max-width: 30rem;
  border: 1px solid var(--a-line);
  border-radius: var(--radius-xl);
  background: var(--a-card);
  padding: clamp(26px, 4vw, 38px);
  box-shadow: var(--shadow-3);
}
.auth-form-shell::before { display: none; }
.auth-entry-header h2 {
  font-family: "Noto Serif CJK SC", "Noto Serif SC", "Songti SC", serif;
  font-size: clamp(1.75rem, 3vw, 2rem); line-height: 1.25;
  font-weight: 600; letter-spacing: -.02em; color: var(--a-ink);
}
.auth-mode-segment, .auth-method-tabs {
  position: relative;
  display: grid; grid-template-columns: 1fr 1fr;
  padding: 4px;
  border: 1px solid var(--a-line);
  border-radius: 999px;
  background: color-mix(in srgb, var(--a-ink) 5%, transparent);
}
.auth-mode-segment { margin-bottom: 26px; }
.auth-mode-indicator, .auth-method-indicator {
  position: absolute; top: 4px; bottom: 4px; left: 4px;
  width: calc(50% - 4px);
  border-radius: 999px;
  background: var(--a-card);
  box-shadow: var(--shadow-2);
  transition: transform var(--motion-base) var(--ease-out);
  pointer-events: none;
}
.dark .auth-mode-indicator, .dark .auth-method-indicator { background: rgba(255,255,255,.14); }
.auth-mode-indicator.register, .auth-method-indicator.code { transform: translateX(100%); }
.auth-mode-option, .auth-method-tab {
  position: relative; z-index: 1;
  min-height: 44px; padding: 10px 8px;
  border: 0 !important; border-radius: 999px;
  background: transparent; cursor: pointer; font: inherit;
  font-size: 14px; font-weight: 600; color: var(--a-muted);
  transition: color var(--motion-fast) ease;
}
.auth-mode-option.active, .auth-method-tab.border-zinc-950, .auth-method-tab.dark\:border-white {
  color: var(--a-ink);
}
.auth-mode-option:focus-visible, .auth-method-tab:focus-visible {
  outline: 2px solid var(--a-accent); outline-offset: 2px;
}
.field-label { font-size: 12px; letter-spacing: .14em; color: var(--a-muted); }
.auth-input {
  min-height: 52px;
  border: 1px solid var(--a-line);
  border-radius: 999px;
  background: color-mix(in srgb, var(--a-card) 92%, transparent);
  padding: .85rem 1.25rem;
  font-size: 16px;
  color: var(--a-ink);
  box-shadow: none;
}
.auth-input::placeholder { color: #71717a; }
.dark .auth-input::placeholder { color: #8f8a80; }
.auth-input:focus {
  border-color: var(--a-accent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--a-accent) 35%, transparent);
  background: var(--a-card);
}
.primary-button {
  min-height: 52px; border-radius: 999px;
  background: var(--ink); color: var(--paper);
  font-size: 15px; font-weight: 700;
  box-shadow: var(--shadow-3);
}
.dark .primary-button { background: var(--paper); color: var(--ink); }
.primary-button:hover:not(:disabled) { transform: none; opacity: .9; background: var(--ink); box-shadow: var(--shadow-3); }
.dark .primary-button:hover:not(:disabled) { background: var(--paper); }
.primary-button:active:not(:disabled) { transform: scale(.99); }
.primary-button:disabled { opacity: .45; }
.secondary-button {
  min-height: 52px; border-radius: 999px;
  border: 1px solid var(--a-line); background: transparent; color: var(--a-ink);
  font-size: 15px; font-weight: 600;
}
.primary-button:focus-visible, .secondary-button:focus-visible {
  outline: 2px solid var(--a-accent); outline-offset: 2px;
}
.auth-social-section { margin-top: 26px; }
.auth-social-button {
  min-height: 52px; border-radius: 999px;
  border: 1px solid var(--a-line);
  background: color-mix(in srgb, var(--a-card) 92%, transparent);
  box-shadow: none; color: var(--a-ink);
}
.auth-social-button:hover:not(:disabled) { transform: none; border-color: var(--a-accent); }
.auth-social-button:focus-visible { outline: 2px solid var(--a-accent); outline-offset: 2px; }
.auth-footer-switch { display: none; }
.wx-qr-card {
  border: 1px solid var(--a-line);
  border-radius: var(--radius-xl);
  background: #ffffff;
  box-shadow: var(--shadow-3);
}
.dark .wx-qr-card { background: #17171a; color: var(--paper-white); }
.wx-qr-head h3 {
  font-family: "Noto Serif CJK SC", "Noto Serif SC", "Songti SC", serif;
  font-size: 21px; font-weight: 600; letter-spacing: -.01em;
}
.wx-qr-close, .wx-qr-link {
  min-height: 48px; border-radius: 999px;
}
.wx-qr-link--primary { background: var(--ink); color: var(--paper); }
.dark .wx-qr-link--primary { background: var(--paper); color: var(--ink); }
@keyframes auth-enter { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
@keyframes auth-panel-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
.auth-intro-content > *, .auth-form-shell > * {
  animation: auth-enter 550ms var(--ease-out) both;
}
.auth-intro-content > *:nth-child(2) { animation-delay: 80ms; }
.auth-form-shell > *:nth-child(2) { animation-delay: 60ms; }
.auth-form-shell > *:nth-child(3) { animation-delay: 120ms; }
.auth-form-shell > *:nth-child(4) { animation-delay: 180ms; }
.auth-form-shell > *:nth-child(n+5) { animation-delay: 240ms; }
.auth-auth-form, .auth-login-panel { animation: auth-panel-in var(--motion-slow) var(--ease-out) both; }
@media (max-width: 1023px) {
  .auth-layout { grid-template-columns: 1fr; }
  .auth-entry { padding-top: 2rem; }
}
@media (max-width: 640px) {
  .auth-form-shell { padding: 24px 20px; border-radius: var(--radius-xl); }
  .auth-entry { padding-inline: 16px; }
}
@media (prefers-reduced-motion: reduce) {
  .auth-intro-content > *, .auth-form-shell > *,
  .auth-auth-form, .auth-login-panel { animation: none; }
  .auth-mode-indicator, .auth-method-indicator { transition: none; }
}

/* ===== 登录卡窄宽修复（2026-12-18） ===== */
.auth-ambient { opacity: .35; mask-image: radial-gradient(ellipse 70% 60% at 18% 0%, #000 0%, transparent 70%); -webkit-mask-image: radial-gradient(ellipse 70% 60% at 18% 0%, #000 0%, transparent 70%); }
.auth-layout { grid-template-columns: minmax(0, 1fr) 440px; column-gap: clamp(2rem, 3.5vw, 3.5rem); padding-inline: clamp(1.5rem, 3vw, 2.5rem); box-sizing: border-box; }
.auth-intro { padding-inline: 0; }
.auth-entry { padding-inline: 0; justify-content: stretch; }
.auth-form-shell { width: 100%; max-width: 440px; min-width: 0; box-sizing: border-box; margin-inline: auto; }
.auth-mode-segment, .auth-method-tabs { height: 52px; box-sizing: border-box; }
.auth-mode-option, .auth-method-tab { height: 42px; min-height: 42px; padding: 0 8px; white-space: nowrap; display: flex; align-items: center; justify-content: center; }
.auth-input { border-radius: var(--radius-md); padding-inline: 1rem; }
.primary-button, .secondary-button, .auth-social-button { border-radius: var(--radius-md); }
.auth-social-button { padding-inline: .75rem; gap: .5rem; }
.auth-social-label { overflow: visible; text-overflow: clip; white-space: nowrap; }
.auth-entry-header h2 { white-space: nowrap; }
@media (max-width: 1023px) {
  .auth-layout { grid-template-columns: 1fr; padding-inline: 1.25rem; }
  .auth-form-shell { max-width: 440px; }
}
@media (max-width: 640px) {
  .auth-layout { padding-inline: 1rem; }
  .auth-entry-header h2 { white-space: normal; }
}

.auth-social-note {
  margin: 12px 0 0;
  text-align: center;
  font-size: 12.5px;
  line-height: 1.7;
  color: rgb(113, 113, 122);
}

/* ===== 登录页动效（2026-12-21）：点阵呼吸漂移在 AmbientOrbit；此处 logo 点环脉冲 /
   标题字距入场 / 表单 stagger 弹性入场 / 聚焦上浮 / 快捷登录逐个弹出 ===== */
.auth-logo-wrap { position: relative; flex: none; }
.auth-logo-ring { position: absolute; inset: -9px; pointer-events: none; }
.auth-logo-ring i {
  position: absolute; top: 50%; left: 50%; width: 3.5px; height: 3.5px; border-radius: 999px;
  background: var(--a-accent);
  transform: rotate(calc(var(--i) * 30deg)) translateY(-27px);
  opacity: .25;
  animation: auth-ring-pulse 2.6s ease-in-out infinite;
  animation-delay: calc(var(--i) * 130ms);
}
@keyframes auth-ring-pulse {
  0%, 100% { opacity: .18; scale: .8; }
  35% { opacity: .95; scale: 1.45; }
}
@keyframes auth-title-tracking {
  from { opacity: 0; letter-spacing: .14em; transform: translateY(10px); }
  to { opacity: 1; letter-spacing: -.03em; transform: none; }
}
.auth-brand-headline { animation: auth-title-tracking 900ms var(--ease-out) both; }
.auth-entry-header h2 { animation: auth-title-tracking 800ms var(--ease-out) 90ms both; }
@keyframes auth-field-in {
  from { opacity: 0; transform: translateY(16px) scale(.985); }
  to { opacity: 1; transform: none; }
}
.auth-auth-form > * {
  animation: auth-field-in 560ms cubic-bezier(.34, 1.4, .64, 1) both;
}
.auth-auth-form > *:nth-child(1) { animation-delay: 120ms; }
.auth-auth-form > *:nth-child(2) { animation-delay: 200ms; }
.auth-auth-form > *:nth-child(3) { animation-delay: 280ms; }
.auth-auth-form > *:nth-child(4) { animation-delay: 360ms; }
.auth-auth-form > *:nth-child(n+5) { animation-delay: 440ms; }
.auth-input {
  transition: transform 220ms var(--ease-out), border-color 220ms ease, box-shadow 220ms ease, background 220ms ease;
}
.auth-input:focus { transform: translateY(-2px); }
.auth-auth-form > div:focus-within .field-label { color: var(--a-accent); }
.field-label { transition: color 220ms ease; }
@keyframes auth-social-pop {
  from { opacity: 0; transform: translateY(12px) scale(.92); }
  to { opacity: 1; transform: none; }
}
.auth-social-button {
  animation: auth-social-pop 520ms cubic-bezier(.34, 1.56, .64, 1) both;
  animation-delay: calc(480ms + var(--i, 0) * 90ms);
}
@media (prefers-reduced-motion: reduce) {
  .auth-logo-ring i, .auth-brand-headline, .auth-entry-header h2,
  .auth-auth-form > *, .auth-social-button { animation: none; }
  .auth-input, .field-label { transition: none; }
  .auth-input:focus { transform: none; }
}
</style>
