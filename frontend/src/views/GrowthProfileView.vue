<template>
  <AppLayout :title="isSelfView ? '我的' : '成长主页'">
    <main class="growth-page">
      <!-- 顶部栏：左消息（未读点占位，接现有通知），右设置（唯一设置入口） -->
      <div class="growth-topbar">
        <button
          v-if="profile?.isSelf && profile?.socialEnabled"
          type="button"
          class="growth-icon-btn"
          aria-label="消息"
          @click="router.push({ path: '/social', query: { tab: 'messages' } })"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path stroke-linecap="round" stroke-linejoin="round" d="M8 12h8M8 8h8m-8 8h5M21 12a9 9 0 11-4.4-7.6L21 3l-1 4.4A8.96 8.96 0 0121 12z" /></svg>
          <span v-if="profile.unreadTotal ?? profile.notificationsUnread" class="growth-dot">{{ (profile.unreadTotal ?? profile.notificationsUnread) > 99 ? '99+' : (profile.unreadTotal ?? profile.notificationsUnread) }}</span>
        </button>
        <span v-else class="growth-topbar-spacer"></span>
        <button
          v-if="profile?.isSelf"
          type="button"
          class="growth-icon-btn"
          aria-label="设置"
          @click="router.push('/settings')"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path stroke-linecap="round" stroke-linejoin="round" d="M10.3 4.3a1.7 1.7 0 013.4 0l.3 1.6a7 7 0 012.1 1.2l1.5-.6a1.7 1.7 0 012.4 2.4l-.6 1.5a7 7 0 010 2.4l.6 1.5a1.7 1.7 0 01-2.4 2.4l-1.5-.6a7 7 0 01-2.1 1.2l-.3 1.6a1.7 1.7 0 01-3.4 0l-.3-1.6a7 7 0 01-2.1-1.2l-1.5.6a1.7 1.7 0 01-2.4-2.4l.6-1.5a7 7 0 010-2.4l-.6-1.5a1.7 1.7 0 012.4-2.4l1.5.6a7 7 0 012.1-1.2l.3-1.6z" /><circle cx="12" cy="12" r="3.2" /></svg>
        </button>
      </div>

      <section v-if="loading && !profile" class="growth-panel"><p class="growth-muted">正在加载成长主页…</p></section>
      <section v-else-if="loadError && !profile" class="growth-panel growth-empty">
        <h2>主页没加载出来</h2>
        <p class="growth-muted">{{ loadError }}</p>
        <button type="button" class="workbench-primary" @click="load">重试</button>
      </section>

      <template v-else-if="profile">
        <!-- 头部：昵称（可重名）+ @username（唯一）+ 签名 -->
        <section class="growth-head">
          <span class="growth-avatar">
            <img v-if="avatarUrl" :src="avatarUrl" alt="" @error="avatarFailed = true" />
            <i v-else>{{ initial }}</i>
          </span>
          <div class="growth-head-main">
            <h1>{{ profile.user.nickname || profile.user.username }}</h1>
            <p class="growth-username">@{{ profile.user.username }}<template v-if="profile.user.signature"> · {{ profile.user.signature }}</template></p>
            <p v-if="relationLabel" class="growth-relation">{{ relationLabel }}</p>
          </div>
          <div class="growth-head-actions">
            <template v-if="previewAs">
              <button type="button" class="workbench-primary" @click="exitPreview">退出预览</button>
            </template>
            <template v-else-if="profile.isSelf">
              <button type="button" class="workbench-secondary" @click="openEdit">编辑资料</button>
              <button type="button" class="workbench-secondary" @click="copyProfileLink">分享主页</button>
              <select v-if="profile.socialEnabled" class="growth-preview-select" aria-label="以好友视角预览" @change="enterPreview($event.target.value); $event.target.value = ''">
                <option value="">以好友视角预览…</option>
                <option value="mutual">互关好友看到的</option>
                <option value="following">单向关注者看到的</option>
                <option value="stranger">陌生人看到的</option>
              </select>
            </template>
            <template v-else>
              <button
                v-if="profile.relation === 'stranger' || profile.relation === 'follower'"
                type="button"
                class="workbench-primary"
                :disabled="busy || profile.followRequestPending"
                @click="doFollow"
              >
                {{ profile.followRequestPending ? '已申请' : (profile.relation === 'follower' ? '回关' : '关注') }}
              </button>
              <button
                v-else-if="profile.relation === 'following' || profile.relation === 'mutual'"
                type="button"
                class="workbench-secondary"
                :disabled="busy"
                @click="doUnfollow"
              >
                {{ profile.relation === 'mutual' ? '互关好友 · 取关' : '已关注 · 取关' }}
              </button>
            </template>
          </div>
        </section>

        <!-- 社交未开启：自己视角弱提示一行，工具用户零打扰 -->
        <button
          v-if="profile.isSelf && !profile.socialEnabled"
          type="button"
          class="growth-weak-hint"
          @click="router.push({ path: '/social', query: { tab: 'settings' } })"
        >
          开启社交，关注朋友一起坚持 ›
        </button>

        <p v-if="previewAs" class="growth-preview-banner">
          正在预览「{{ { mutual: '互关好友', following: '单向关注者', stranger: '陌生人' }[previewAs] }}」视角看到的主页（服务端按模拟关系裁决）。{{ profile.previewNote || '' }}
        </p>

        <!-- 关系计数公开显数字 -->
        <section v-if="profile.counts" class="growth-counts">
          <button type="button" @click="goRelations('following')"><strong>{{ profile.counts.following }}</strong><span>关注</span></button>
          <button type="button" @click="goRelations('followers')"><strong>{{ profile.counts.followers }}</strong><span>粉丝</span></button>
          <button type="button" @click="goRelations('friends')"><strong>{{ profile.counts.friends }}</strong><span>好友</span></button>
        </section>

        <!-- 身份卡：连续天数（默认互关可见，未授权整块不渲染） -->
        <section v-if="profile.identity" class="growth-panel">
          <div class="growth-identity-row">
            <div>
              <p class="growth-kicker">连续坚持</p>
              <p class="growth-streak"><strong>{{ profile.identity.currentStreak }}</strong> 天</p>
              <p class="growth-muted">
                最长 {{ profile.identity.longestStreak }} 天 · 近 12 周活跃 {{ profile.identity.activeDays ?? '—' }} 天 · 打卡 {{ profile.identity.totalCheckins ?? '—' }} 次
              </p>
            </div>
          </div>
          <div class="growth-heatmap-wrap">
            <div class="growth-heatmap-days" aria-hidden="true"><span>一</span><span>三</span><span>五</span><span>日</span></div>
            <div class="growth-heatmap">
              <i
                v-for="day in profile.identity.heatmap"
                :key="day.date"
                :class="['lv' + (day.level ?? Math.min(4, day.count)), { 'is-future': day.future }]"
                :title="day.future ? day.date : `${day.date} · ${day.count} 次打卡`"
              ></i>
            </div>
          </div>
          <p class="growth-muted growth-heatmap-legend">每列一周（周一至周日），颜色越深当日完成习惯比例越高。</p>
        </section>

        <!-- 本周真实成果（L2 系统聚合，未授权不下发） -->
        <section v-if="profile.weekly" class="growth-panel">
          <h2>本周成果</h2>
          <div class="growth-weekly-grid">
            <div><span>专注</span><strong>{{ formatFocus(profile.weekly.focusMinutes) }}</strong></div>
            <div><span>复习</span><strong>{{ profile.weekly.reviewTotal ? `${profile.weekly.reviewCorrect}/${profile.weekly.reviewTotal}${profile.weekly.reviewAccuracy != null ? ` · ${profile.weekly.reviewAccuracy}%` : ''}` : '—' }}</strong></div>
            <div><span>习惯打卡</span><strong>{{ profile.weekly.habitCheckins }}/{{ profile.weekly.habitTarget }}</strong></div>
            <div><span>计划块完成</span><strong>{{ profile.weekly.planBlocksDone }}</strong></div>
          </div>
          <div v-if="profile.weekly.curve?.length" class="growth-curve">
            <div class="growth-curve-head"><span>近 8 周专注曲线</span><span class="growth-muted">柱高=专注分钟，悬停看打卡/复习</span></div>
            <div class="growth-curve-bars">
              <div
                v-for="w in profile.weekly.curve"
                :key="w.weekStart"
                class="growth-curve-col"
                :title="`${w.weekStart} 起 · 专注 ${formatFocus(w.focusMinutes)} · 打卡 ${w.habitCheckins}/${w.habitTarget} · 复习 ${w.reviewCorrect}/${w.reviewTotal} · 计划块 ${w.planBlocksDone}`"
              >
                <i :style="{ height: curveHeight(w.focusMinutes) }"></i>
                <span>{{ w.weekStart.slice(5) }}</span>
              </div>
            </div>
          </div>
          <p class="growth-muted">系统自动汇总，不可修改。</p>
        </section>

        <!-- G-P2 属性雷达 + 成就墙（授权开关裁决，未授权整块不渲染） -->
        <div v-if="profile.radar || profile.achievements" class="growth-duo">
          <section v-if="profile.radar" class="growth-panel">
            <h2>属性雷达</h2>
            <div class="growth-radar-wrap">
              <svg class="growth-radar" viewBox="0 0 200 200" role="img" aria-label="六维属性雷达图">
                <polygon v-for="ring in [1, 0.66, 0.33]" :key="ring" :points="radarPoints(ring)" class="growth-radar-ring" />
                <line v-for="(d, i) in profile.radar.dimensions" :key="'axis' + d.key" x1="100" y1="100" :x2="radarAxis(i).x" :y2="radarAxis(i).y" class="growth-radar-axis" />
                <polygon :points="radarValuePoints" class="growth-radar-value" />
                <text v-for="(d, i) in profile.radar.dimensions" :key="'label' + d.key" :x="radarLabel(i).x" :y="radarLabel(i).y" text-anchor="middle" class="growth-radar-label">{{ d.label }} {{ d.score }}</text>
              </svg>
            </div>
            <details v-if="profile.isSelf" class="growth-details">
              <summary>六维怎么算的</summary>
              <ul class="growth-radar-basis">
                <li v-for="d in profile.radar.dimensions" :key="d.key"><strong>{{ d.label }} {{ d.score }}</strong><span>{{ d.basis }}</span></li>
              </ul>
            </details>
            <p class="growth-muted">近 {{ profile.radar.windowDays }} 天行为自动聚合，不用额外打卡。</p>
          </section>

          <section v-if="profile.achievements" class="growth-panel">
            <div class="growth-panel-head">
              <h2>成就墙</h2>
              <span class="growth-muted">已解锁 {{ profile.achievements.unlockedCount }}/{{ profile.achievements.total }}</span>
            </div>
            <div class="growth-ach-grid">
              <article
                v-for="a in shownAchievements"
                :key="a.code"
                class="growth-ach"
                :class="{ 'is-locked': !a.unlocked }"
                :title="a.desc"
              >
                <span class="growth-ach-icon">{{ a.icon }}</span>
                <strong>{{ a.title }}</strong>
                <small v-if="a.unlocked">{{ formatDate(a.unlockedAt) }} 解锁</small>
                <small v-else-if="a.threshold">{{ a.current }}/{{ a.threshold }}{{ a.unit }}</small>
              </article>
            </div>
            <details v-if="restAchievements.length" class="growth-details">
              <summary>还有 {{ restAchievements.length }} 个待解锁</summary>
              <div class="growth-ach-grid">
                <article
                  v-for="a in restAchievements"
                  :key="a.code"
                  class="growth-ach is-locked"
                  :title="a.desc"
                >
                  <span class="growth-ach-icon">{{ a.icon }}</span>
                  <strong>{{ a.title }}</strong>
                  <small v-if="a.threshold">{{ a.current }}/{{ a.threshold }}{{ a.unit }}</small>
                </article>
              </div>
            </details>
            <div class="growth-life">
              <div class="growth-panel-head">
                <h3>人生清单</h3>
                <span class="growth-muted">已完成 {{ profile.achievements.lifeList.doneCount }}/{{ profile.achievements.lifeList.total }}</span>
              </div>
              <ul class="growth-life-list">
                <li v-for="item in profile.achievements.lifeList.items" :key="item.id" :class="{ 'is-done': item.status === 'done' }">
                  <button
                    v-if="profile.isSelf"
                    type="button"
                    class="growth-life-check"
                    :aria-label="item.status === 'done' ? '标为未完成' : '标为完成'"
                    @click="toggleLifeItem(item)"
                  >{{ item.status === 'done' ? '✓' : '' }}</button>
                  <span v-else class="growth-life-check is-static">✓</span>
                  <span class="growth-life-title">{{ item.title }}<small v-if="item.targetDate"> · 目标 {{ item.targetDate }}</small></span>
                  <button v-if="profile.isSelf" type="button" class="growth-link" @click="removeLifeItem(item)">删除</button>
                </li>
                <li v-if="!profile.achievements.lifeList.items.length" class="growth-muted">
                  {{ profile.isSelf ? '写下想完成的人生目标，勾掉它时成就墙会亮一格。' : '暂无已完成的人生清单项。' }}
                </li>
              </ul>
              <form v-if="profile.isSelf" class="growth-life-form" @submit.prevent="addLifeItem">
                <input v-model.trim="lifeForm.title" maxlength="80" placeholder="新增人生清单，如：跑一次半马" />
                <input v-model="lifeForm.targetDate" type="date" aria-label="目标日期（可选）" />
                <button type="submit" class="workbench-secondary" :disabled="busy || !lifeForm.title">添加</button>
              </form>
            </div>
          </section>
        </div>

        <!-- 授权习惯卡（互关=好友受众 / 单向=关注者受众） -->
        <section v-if="profile.habitCards?.length" class="growth-panel">
          <h2>今日成果卡</h2>
          <div class="growth-card-grid">
            <article v-for="card in profile.habitCards" :key="card.habitId" class="growth-mini-card">
              <header><strong>{{ card.habitName }}</strong><span v-if="card.streak != null" class="growth-muted">连续 {{ card.streak }} 天</span></header>
              <p :class="card.checkedToday ? 'is-done' : 'growth-muted'">{{ card.checkedToday ? '今日已完成' : '今日未打' }} · 本周 {{ card.weekDone }}/{{ card.weekTarget }}</p>
              <p v-if="card.evidence?.length" class="growth-evidence">
                <span class="growth-chip">系统佐证</span>
                <span v-for="(ev, i) in card.evidence" :key="i" class="growth-chip">{{ ev.label }}</span>
              </p>
              <p v-else-if="card.checkedToday" class="growth-evidence"><span class="growth-chip">自报</span></p>
              <p v-if="card.selfNote" class="growth-muted">自述：{{ card.selfNote }}</p>
            </article>
          </div>
        </section>

        <!-- G-P2 主页三页签：成果卡 / 模板 / 收藏（收藏仅自己） -->
        <section class="growth-panel">
          <div class="growth-tabs" role="tablist">
            <button type="button" role="tab" :class="{ 'is-active': profileTab === 'shares' }" @click="profileTab = 'shares'">
              成果卡<span v-if="profile.shares?.length"> {{ profile.shares.length }}</span>
            </button>
            <button type="button" role="tab" :class="{ 'is-active': profileTab === 'templates' }" @click="profileTab = 'templates'">
              {{ profile.isSelf ? '我分享的模板' : 'TA 分享的模板' }}<span v-if="profile.templates?.length"> {{ profile.templates.length }}</span>
            </button>
            <button v-if="profile.isSelf" type="button" role="tab" :class="{ 'is-active': profileTab === 'favorites' }" @click="profileTab = 'favorites'">
              收藏<span v-if="favoriteCount"> {{ favoriteCount }}</span>
            </button>
            <button
              v-if="profile.isSelf && profileTab === 'templates'"
              type="button"
              class="workbench-secondary growth-tabs-action"
              @click="router.push({ path: '/social', query: { tab: 'templates' } })"
            >+ 发布方案</button>
          </div>

          <template v-if="profileTab === 'shares'">
            <div v-if="!profile.shares?.length" class="growth-empty-tab">
              <p class="growth-muted">{{ profile.isSelf ? '还没发布成果卡。发一张周报/成就卡，互关好友就能看到。' : '对方暂未对你公开成果卡。' }}</p>
              <button v-if="profile.isSelf" type="button" class="workbench-primary" @click="router.push({ path: '/social', query: { tab: 'shares' } })">发成果卡</button>
            </div>
            <div v-else class="growth-card-grid">
              <article v-for="share in profile.shares" :key="share.id" class="growth-mini-card">
                <header><strong>{{ share.title }}</strong></header>
                <p class="growth-share-body">{{ share.body }}</p>
                <p class="growth-muted">{{ audienceLabel(share.audienceType) }} · 有收获 {{ share.reactionCount }} · 评论 {{ share.commentCount }}</p>
                <p v-if="share.sourceTemplate" class="growth-muted">方案来自 {{ share.sourceTemplate.author?.nickname || share.sourceTemplate.author?.username }} @{{ share.sourceTemplate.author?.username }} · 「{{ share.sourceTemplate.title }}」</p>
                <div v-if="!share.isMine && !previewAs" class="growth-tpl-actions">
                  <button type="button" class="workbench-secondary" @click="toggleShareFavorite(share)">{{ share.favorited ? '已收藏' : '收藏' }}</button>
                </div>
              </article>
            </div>
          </template>

          <template v-else-if="profileTab === 'templates'">
            <div v-if="!profile.templates?.length" class="growth-empty-tab">
              <p class="growth-muted">{{ profile.isSelf ? '还没发布方案。把习惯/计划组合发布成活模板，好友导入后执行数据匿名回流。' : '对方暂未对你公开方案。' }}</p>
              <button v-if="profile.isSelf" type="button" class="workbench-primary" @click="router.push({ path: '/social', query: { tab: 'templates' } })">发布方案</button>
            </div>
            <div v-else class="growth-card-grid">
              <article v-for="tpl in profile.templates" :key="tpl.id" class="growth-mini-card">
                <header><strong>{{ tpl.title }}</strong><span class="growth-muted">{{ tpl.stats.label }}</span></header>
                <p v-if="tpl.description" class="growth-share-body">{{ tpl.description }}</p>
                <p class="growth-muted">{{ tpl.habitCount }} 个习惯 · {{ tpl.blockCount }} 个计划块{{ tpl.status === 'delisted' ? ' · 已下架' : '' }}</p>
                <ul class="growth-tpl-items">
                  <li v-for="(h, i) in tpl.structure.habits" :key="'h' + i">{{ h.name }} · {{ h.relativeText }}</li>
                  <li v-for="(b, i) in tpl.structure.blocks" :key="'b' + i">{{ b.title }} · 第 {{ b.dayOffset + 1 }} 天 {{ b.relativeText }}</li>
                </ul>
                <div v-if="!tpl.isMine && !previewAs" class="growth-tpl-actions">
                  <button type="button" class="workbench-primary" :disabled="tpl.imported" @click="adaptId = tpl.id">
                    {{ tpl.imported ? '已在用' : '用这个方案' }}
                  </button>
                  <button type="button" class="workbench-secondary" @click="toggleFavorite(tpl)">{{ tpl.favorited ? '已收藏' : '收藏' }}</button>
                  <button type="button" class="growth-link" @click="reportTemplate(tpl)">举报</button>
                </div>
                <div v-else-if="tpl.isMine && tpl.stats.thanked?.length" class="growth-muted">
                  感谢过你：{{ tpl.stats.thanked.map((u) => `${u.nickname || u.username} @${u.username}`).join('、') }}
                </div>
              </article>
            </div>
          </template>

          <template v-else-if="profileTab === 'favorites' && profile.isSelf">
            <p v-if="!favoriteCount" class="growth-muted">还没收藏。看到好友的好方案或成果卡，点「收藏」就会收进这里（只有你能看到）。</p>
            <template v-if="profile.favorites?.templates?.length">
              <h3 class="growth-fav-head">收藏的方案</h3>
              <div class="growth-card-grid">
                <article v-for="tpl in profile.favorites.templates" :key="'ft' + tpl.id" class="growth-mini-card">
                  <header><strong>{{ tpl.title }}</strong><span class="growth-muted">{{ tpl.author?.nickname || tpl.author?.username }} @{{ tpl.author?.username }}</span></header>
                  <p v-if="tpl.description" class="growth-share-body">{{ tpl.description }}</p>
                  <p class="growth-muted">{{ tpl.habitCount }} 个习惯 · {{ tpl.blockCount }} 个计划块 · {{ tpl.stats.label }}</p>
                  <div class="growth-tpl-actions">
                    <button type="button" class="workbench-primary" :disabled="tpl.imported" @click="adaptId = tpl.id">{{ tpl.imported ? '已在用' : '用这个方案' }}</button>
                    <button type="button" class="workbench-secondary" @click="toggleFavorite(tpl, true)">取消收藏</button>
                  </div>
                </article>
              </div>
            </template>
            <template v-if="profile.favorites?.shares?.length">
              <h3 class="growth-fav-head">收藏的成果卡</h3>
              <div class="growth-card-grid">
                <article v-for="share in profile.favorites.shares" :key="'fs' + share.id" class="growth-mini-card">
                  <header><strong>{{ share.title }}</strong><span class="growth-muted">{{ share.author?.nickname || share.author?.username }} @{{ share.author?.username }}</span></header>
                  <p class="growth-share-body">{{ share.body }}</p>
                  <p v-if="share.sourceTemplate" class="growth-muted">方案来自 {{ share.sourceTemplate.author?.nickname || share.sourceTemplate.author?.username }} @{{ share.sourceTemplate.author?.username }} · 「{{ share.sourceTemplate.title }}」</p>
                  <div class="growth-tpl-actions">
                    <button type="button" class="workbench-secondary" @click="toggleShareFavorite(share, true)">取消收藏</button>
                  </div>
                </article>
              </div>
            </template>
          </template>
        </section>

        <p
          v-if="!profile.isSelf && profile.socialEnabled && !profile.identity && !profile.weekly && !profile.radar && !profile.achievements && !profile.habitCards?.length && !profile.shares?.length && !profile.templates?.length"
          class="growth-muted growth-empty-note"
        >
          对方暂未公开成果。关注后只能看到对方授权给关注者的内容，互关后按对方授权互看。
        </p>
      </template>

      <TemplateAdaptModal v-if="adaptId" :template-id="adaptId" @close="adaptId = null" @imported="load" />

      <!-- 编辑昵称/签名 -->
      <div v-if="showEdit" class="modal-overlay" @click.self="showEdit = false">
        <div class="modal-card max-w-md">
          <div class="growth-edit">
            <h3>编辑资料</h3>
            <label>昵称（可重名，展示用）
              <input v-model.trim="editForm.nickname" maxlength="30" placeholder="请输入昵称" />
            </label>
            <label>一句话签名
              <input v-model.trim="editForm.signature" maxlength="60" placeholder="比如：先把今天过稳" />
            </label>
            <p class="growth-muted">用户名 @{{ profile?.user?.username }} 是唯一身份，注册后不可修改；别人靠用户名精确搜索关注你。</p>
            <div class="growth-edit-actions">
              <button type="button" class="btn-secondary" @click="showEdit = false">取消</button>
              <button type="button" class="btn-primary" :disabled="busy" @click="saveEdit">{{ busy ? '保存中…' : '保存' }}</button>
            </div>
          </div>
        </div>
      </div>
    </main>
  </AppLayout>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppLayout from '@/components/AppLayout.vue'
import { useAuthStore } from '@/stores/auth'
import { useToast } from '@/composables/useToast'
import { confirmDialog } from '@/composables/useGlobalDialog'
import { resolveMediaUrl } from '@/utils/media.js'
import {
  getMyGrowthProfile, getUserGrowthProfile, previewMyGrowthProfile, followUser, unfollowUser,
  favoriteTemplate, unfavoriteTemplate, favoriteShare, unfavoriteShare,
  createLifeListItem, updateLifeListItem, deleteLifeListItem, createReport
} from '@/api/social.js'
import TemplateAdaptModal from '@/components/social/TemplateAdaptModal.vue'
import * as authAPI from '@/api/auth.js'

const route = useRoute()
const router = useRouter()
const authStore = useAuthStore()
const toast = useToast()

const profile = ref(null)
const loading = ref(false)
const loadError = ref('')
const busy = ref(false)
const avatarFailed = ref(false)
const showEdit = ref(false)
const editForm = reactive({ nickname: '', signature: '' })
const adaptId = ref(null)
const profileTab = ref('shares')
const previewAs = ref('')
const lifeForm = reactive({ title: '', targetDate: '' })
const shownAchievements = computed(() => {
  const list = profile.value?.achievements?.achievements || []
  return [...list.filter((a) => a.unlocked), ...list.filter((a) => !a.unlocked).slice(0, 3)]
})
const restAchievements = computed(() => {
  const list = profile.value?.achievements?.achievements || []
  return list.filter((a) => !shownAchievements.value.includes(a))
})
const favoriteCount = computed(() =>
  (profile.value?.favorites?.templates?.length || 0) + (profile.value?.favorites?.shares?.length || 0))

const isSelfView = computed(() => !route.params.username)
const avatarUrl = computed(() => (avatarFailed.value ? '' : resolveMediaUrl(profile.value?.user?.avatar || '')))
const initial = computed(() => String(profile.value?.user?.nickname || '习').slice(0, 1))
const relationLabel = computed(() => ({
  mutual: '互关好友',
  following: '你已关注对方',
  follower: '对方关注了你，回关后成为好友',
  stranger: profile.value?.privateAccount ? '私密账号，关注需对方批准' : ''
}[profile.value?.relation] || ''))

const formatFocus = (minutes) => {
  const m = Number(minutes) || 0
  return m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? `${m % 60}m` : ''}` : `${m}m`
}
const audienceLabel = (type) => ({
  friend_all: '互关好友可见', follower_all: '关注者可见', room: '房间可见', user: '指定好友可见'
}[type] || '成果卡')

const load = async () => {
  loading.value = true
  loadError.value = ''
  avatarFailed.value = false
  try {
    const username = route.params.username
    const response = previewAs.value && !username
      ? await previewMyGrowthProfile(previewAs.value)
      : username ? await getUserGrowthProfile(username) : await getMyGrowthProfile()
    if (!response?.success) {
      loadError.value = response?.error || '主页加载失败'
      profile.value = null
      return
    }
    profile.value = response.data
  } catch (error) {
    loadError.value = error?.message || '网络不太稳，请稍后重试'
  } finally {
    loading.value = false
  }
}

const goRelations = (rel) => {
  if (profile.value?.isSelf) router.push({ path: '/social', query: { tab: 'friends', rel } })
}

const doFollow = async () => {
  busy.value = true
  try {
    const response = await followUser({ username: profile.value.user.username })
    if (!response?.success) { toast.error(response?.error || '关注失败'); return }
    toast.success(response.data?.kind === 'follow_request'
      ? '已发送关注请求，等对方批准'
      : (response.data?.relation === 'mutual' ? '已互关，成为好友' : '已关注'))
    await load()
  } finally { busy.value = false }
}

const doUnfollow = async () => {
  const ok = await confirmDialog({
    title: '取关',
    message: profile.value.relation === 'mutual'
      ? '取关后互关好友关系解除，互看与好友受众分享立即失效。确定取关？'
      : '确定取关？对方不会收到通知。'
  }).catch(() => false)
  if (!ok) return
  busy.value = true
  try {
    const response = await unfollowUser(profile.value.user.userId)
    if (!response?.success) { toast.error(response?.error || '取关失败'); return }
    toast.success('已取关')
    await load()
  } finally { busy.value = false }
}

const copyProfileLink = async () => {
  const url = `${window.location.origin}/u/${profile.value.user.username}`
  try {
    await navigator.clipboard.writeText(url)
    toast.success('主页链接已复制，朋友登录后关注你、等你回关')
  } catch {
    toast.info(`主页链接：${url}`)
  }
}

const openEdit = () => {
  editForm.nickname = profile.value?.user?.nickname || ''
  editForm.signature = profile.value?.user?.signature || ''
  showEdit.value = true
}
const saveEdit = async () => {
  busy.value = true
  try {
    const formData = new FormData()
    formData.append('nickname', editForm.nickname || '')
    formData.append('signature', editForm.signature || '')
    const response = await authAPI.updateProfile(formData)
    if (!response?.success) { toast.error(response?.error || '保存失败'); return }
    authStore.updateUser(response.data)
    showEdit.value = false
    toast.success('资料已更新')
    await load()
  } finally { busy.value = false }
}

const enterPreview = async (as) => { if (!as) return; previewAs.value = as; await load() }
const exitPreview = async () => { previewAs.value = ''; await load() }

const formatDate = (value) => (value ? String(value).slice(0, 10) : '')
const curveHeight = (minutes) => {
  const max = Math.max(60, ...(profile.value?.weekly?.curve || []).map((w) => w.focusMinutes || 0))
  return `${Math.max(4, Math.round(((Number(minutes) || 0) / max) * 72))}px`
}
// 雷达几何：中心 100,100，半径 72，首维朝上顺时针
const radarPoint = (i, ratio) => {
  const angle = (Math.PI * 2 * i) / 6 - Math.PI / 2
  return { x: 100 + 72 * ratio * Math.cos(angle), y: 100 + 72 * ratio * Math.sin(angle) }
}
const radarPoints = (ratio) => Array.from({ length: 6 }, (_, i) => {
  const pt = radarPoint(i, ratio); return `${pt.x},${pt.y}`
}).join(' ')
const radarAxis = (i) => radarPoint(i, 1)
const radarLabel = (i) => radarPoint(i, 1.24)
const radarValuePoints = computed(() => (profile.value?.radar?.dimensions || []).map((d, i) => {
  const pt = radarPoint(i, Math.max(0.04, (Number(d.score) || 0) / 100)); return `${pt.x},${pt.y}`
}).join(' '))

const addLifeItem = async () => {
  busy.value = true
  try {
    const r = await createLifeListItem({ title: lifeForm.title, targetDate: lifeForm.targetDate || undefined })
    if (!r?.success) { toast.error(r?.error || '添加失败'); return }
    lifeForm.title = ''; lifeForm.targetDate = ''
    toast.success('已加入人生清单')
    await load()
  } finally { busy.value = false }
}
const toggleLifeItem = async (item) => {
  const next = item.status === 'done' ? 'todo' : 'done'
  const r = await updateLifeListItem(item.id, { status: next })
  if (!r?.success) { toast.error(r?.error || '操作失败'); return }
  if (next === 'done') toast.success('人生清单完成一项，成就墙已更新')
  await load()
}
const removeLifeItem = async (item) => {
  const ok = await confirmDialog({ title: '删除清单项', message: `删除「${item.title}」？` }).catch(() => false)
  if (!ok) return
  const r = await deleteLifeListItem(item.id)
  if (!r?.success) { toast.error(r?.error || '删除失败'); return }
  await load()
}

const toggleFavorite = async (tpl, reload = false) => {
  const r = tpl.favorited ? await unfavoriteTemplate(tpl.id) : await favoriteTemplate(tpl.id)
  if (!r?.success) { toast.error(r?.error || '操作失败'); return }
  tpl.favorited = !tpl.favorited
  if (reload) await load()
}
const toggleShareFavorite = async (share, reload = false) => {
  const r = share.favorited ? await unfavoriteShare(share.id) : await favoriteShare(share.id)
  if (!r?.success) { toast.error(r?.error || '操作失败'); return }
  share.favorited = !share.favorited
  if (reload) await load()
}
const reportTemplate = async (tpl) => {
  const r = await createReport({ targetType: 'template', targetId: tpl.id, category: 'spam' })
  if (!r?.success) { toast.error(r?.error || '举报失败'); return }
  toast.success('已举报，处理结果会通过通知告诉你')
}

watch(() => route.params.username, load)
onMounted(load)
</script>

<style scoped>
.growth-page { display: grid; gap: 1rem; max-width: 880px; margin: 0 auto; padding: 0.5rem 0 2rem; }
.growth-topbar { display: flex; justify-content: space-between; align-items: center; }
.growth-topbar-spacer { width: 40px; }
.growth-icon-btn { position: relative; width: 40px; height: 40px; border-radius: 999px; display: grid; place-items: center; border: 1px solid var(--workbench-border, var(--paper-line)); background: var(--workbench-surface, var(--white)); color: inherit; cursor: pointer; }
.growth-icon-btn svg { width: 20px; height: 20px; }
.growth-dot { position: absolute; top: -4px; right: -4px; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 999px; background: #c2410c; color: var(--white); font-size: 11px; display: grid; place-items: center; }
.growth-head { display: flex; gap: 1rem; align-items: center; flex-wrap: wrap; }
.growth-avatar { width: 76px; height: 76px; border-radius: 999px; overflow: hidden; display: grid; place-items: center; background: var(--workbench-text, #1c1917); color: var(--workbench-page, #faf7f0); font-size: 30px; flex: none; }
.growth-avatar img { width: 100%; height: 100%; object-fit: cover; }
.growth-avatar i { font-style: normal; }
.growth-head-main { flex: 1; min-width: 180px; }
.growth-head-main h1 { font-size: 1.6rem; margin: 0; }
.growth-username { margin: 0.25rem 0 0; opacity: 0.72; }
.growth-relation { margin: 0.25rem 0 0; font-size: 0.85rem; opacity: 0.6; }
.growth-head-actions { display: flex; gap: 0.5rem; flex-wrap: wrap; }
.growth-weak-hint { text-align: left; padding: 0.8rem 1rem; border-radius: var(--radius-md); border: 1px dashed var(--workbench-border, var(--sand)); background: transparent; color: inherit; cursor: pointer; opacity: 0.85; }
.growth-counts { display: flex; gap: 2rem; }
.growth-counts button { background: none; border: 0; color: inherit; cursor: pointer; display: grid; gap: 2px; padding: 0; text-align: left; }
.growth-counts strong { font-size: 1.15rem; }
.growth-counts span { font-size: 0.82rem; opacity: 0.65; }
.growth-panel { border: 1px solid var(--workbench-border, var(--paper-line)); border-radius: var(--radius-lg); padding: 1.1rem 1.2rem; background: var(--workbench-surface, var(--white)); }
.growth-panel h2 { font-size: 1rem; margin: 0 0 0.8rem; }
.growth-kicker { font-size: 0.78rem; letter-spacing: 0.08em; opacity: 0.6; margin: 0; }
.growth-streak { font-size: 1.1rem; margin: 0.2rem 0; }
.growth-streak strong { font-size: 2rem; }
.growth-muted { opacity: 0.65; font-size: 0.88rem; }
.growth-preview-select { padding: 0.5rem 0.7rem; border-radius: var(--radius-md); border: 1px solid var(--workbench-border, var(--sand)); background: transparent; color: inherit; }
.growth-preview-banner { padding: 0.8rem 1rem; border-radius: var(--radius-md); border: 1px dashed #b45309; background: rgb(180 83 9 / 0.08); margin: 0; font-size: 0.9rem; }
.growth-heatmap-wrap { display: flex; gap: 0.5rem; margin-top: 0.8rem; }
.growth-heatmap-days { display: grid; grid-template-rows: repeat(7, 1fr); font-size: 0.68rem; opacity: 0.55; }
.growth-heatmap-days span:nth-child(1) { grid-row: 1; } .growth-heatmap-days span:nth-child(2) { grid-row: 3; }
.growth-heatmap-days span:nth-child(3) { grid-row: 5; } .growth-heatmap-days span:nth-child(4) { grid-row: 7; }
.growth-heatmap { flex: 1; display: grid; grid-template-rows: repeat(7, 1fr); grid-auto-flow: column; grid-auto-columns: 1fr; gap: 3px; }
.growth-heatmap i { aspect-ratio: 1; border-radius: var(--radius-sm); background: rgb(120 113 108 / 0.14); }
.growth-heatmap i.is-future { background: transparent; border: 1px dashed rgb(120 113 108 / 0.25); }
.growth-heatmap-legend { margin: 0.5rem 0 0; }
.growth-curve { margin-top: 1rem; }
.growth-curve-head { display: flex; justify-content: space-between; gap: 1rem; font-size: 0.88rem; margin-bottom: 0.5rem; }
.growth-curve-bars { display: grid; grid-template-columns: repeat(8, 1fr); gap: 0.5rem; align-items: end; }
.growth-curve-col { display: grid; gap: 0.3rem; justify-items: center; }
.growth-curve-col i { width: 70%; min-height: 4px; border-radius: var(--radius-sm) var(--radius-sm) 2px 2px; background: rgb(180 83 9 / 0.75); display: block; }
.growth-curve-col span { font-size: 0.7rem; opacity: 0.6; }
.growth-duo { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 1rem; }
.growth-radar-wrap { display: grid; place-items: center; }
.growth-radar { width: min(280px, 100%); }
.growth-radar-ring { fill: none; stroke: rgb(120 113 108 / 0.3); }
.growth-radar-axis { stroke: rgb(120 113 108 / 0.25); }
.growth-radar-value { fill: rgb(180 83 9 / 0.28); stroke: #b45309; stroke-width: 2; }
.growth-radar-label { font-size: 11px; fill: currentColor; opacity: 0.85; }
.growth-radar-basis { list-style: none; padding: 0; margin: 0.6rem 0; display: grid; gap: 0.35rem; font-size: 0.86rem; }
.growth-radar-basis li { display: flex; gap: 0.6rem; } .growth-radar-basis span { opacity: 0.68; }
.growth-ach-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 0.6rem; }
.growth-ach { border: 1px solid var(--workbench-border, var(--paper-line)); border-radius: var(--radius-md); padding: 0.7rem; display: grid; gap: 0.2rem; justify-items: center; text-align: center; }
.growth-ach.is-locked { opacity: 0.45; filter: grayscale(0.7); }
.growth-ach-icon { font-size: 1.5rem; } .growth-ach strong { font-size: 0.86rem; } .growth-ach small { opacity: 0.65; font-size: 0.72rem; }
.growth-life { margin-top: 1.1rem; border-top: 1px solid var(--workbench-border, var(--paper-line)); padding-top: 0.9rem; }
.growth-life h3, .growth-fav-head { margin: 0; font-size: 0.95rem; }
.growth-life-list { list-style: none; padding: 0; margin: 0.6rem 0; display: grid; gap: 0.45rem; }
.growth-life-list li { display: flex; align-items: center; gap: 0.6rem; }
.growth-life-list li.is-done .growth-life-title { text-decoration: line-through; opacity: 0.65; }
.growth-life-check { width: 22px; height: 22px; border-radius: 999px; border: 1.5px solid #b45309; background: transparent; color: #b45309; cursor: pointer; flex: none; display: grid; place-items: center; font-size: 0.8rem; }
.growth-life-check.is-static { cursor: default; }
.growth-life-title { flex: 1; } .growth-life-title small { opacity: 0.6; }
.growth-life-form { display: flex; gap: 0.5rem; flex-wrap: wrap; }
.growth-life-form input { padding: 0.55rem 0.7rem; border-radius: var(--radius-md); border: 1px solid var(--workbench-border, var(--sand)); background: transparent; color: inherit; }
.growth-life-form input:first-child { flex: 1; min-width: 180px; }
.growth-tabs { display: flex; gap: 0.4rem; align-items: center; flex-wrap: wrap; margin-bottom: 0.9rem; }
.growth-tabs button[role='tab'] { border: 0; background: transparent; color: inherit; padding: 0.5rem 0.9rem; border-radius: 999px; cursor: pointer; opacity: 0.7; font-size: 0.95rem; }
.growth-tabs button[role='tab'].is-active { background: rgb(180 83 9 / 0.14); opacity: 1; font-weight: 600; }
.growth-tabs-action { margin-left: auto; }
.growth-fav-head { margin: 0.8rem 0 0.6rem; }
.growth-heatmap i.lv1 { background: rgb(180 83 9 / 0.35); }
.growth-heatmap i.lv2 { background: rgb(180 83 9 / 0.55); }
.growth-heatmap i.lv3 { background: rgb(180 83 9 / 0.78); }
.growth-heatmap i.lv4 { background: rgb(154 52 18 / 0.95); }
.growth-weekly-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 0.9rem; }
.growth-weekly-grid span { display: block; font-size: 0.82rem; opacity: 0.65; }
.growth-weekly-grid strong { font-size: 1.2rem; }
.growth-card-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 0.8rem; }
.growth-mini-card { border: 1px solid var(--workbench-border, var(--paper-line)); border-radius: var(--radius-md); padding: 0.9rem; }
.growth-mini-card header { display: flex; justify-content: space-between; gap: 0.5rem; }
.growth-mini-card .is-done { color: #15803d; }
.growth-evidence { display: flex; flex-wrap: wrap; gap: 0.35rem; }
.growth-chip { font-size: 0.76rem; padding: 0.12rem 0.5rem; border-radius: 999px; border: 1px solid var(--workbench-border, var(--sand)); }
.growth-share-body { white-space: pre-wrap; word-break: break-word; }
.growth-panel-head { display: flex; justify-content: space-between; align-items: center; gap: 1rem; }
.growth-tpl-items { margin: 0.4rem 0; padding-left: 1.1rem; opacity: 0.8; font-size: 0.88rem; display: grid; gap: 0.2rem; }
.growth-tpl-actions { display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center; margin-top: 0.6rem; }
.growth-link { background: none; border: 0; color: inherit; opacity: 0.6; cursor: pointer; }
.growth-empty { text-align: center; }
.growth-empty-note { text-align: center; padding: 1rem; }
.growth-edit { padding: 1.4rem; display: grid; gap: 1rem; }
.growth-edit h3 { margin: 0; }
.growth-edit label { display: grid; gap: 0.4rem; font-size: 0.9rem; }
.growth-edit input { padding: 0.65rem 0.8rem; border-radius: var(--radius-md); border: 1px solid var(--workbench-border, var(--sand)); background: transparent; color: inherit; }
.growth-edit-actions { display: flex; gap: 0.6rem; justify-content: flex-end; }

.growth-details { margin-top: 0.7rem; }
.growth-details summary { cursor: pointer; color: var(--workbench-text-muted, #78716c); font-size: 0.88rem; font-weight: 600; padding: 0.4rem 0.1rem; }
.growth-empty-tab { display: grid; gap: 0.7rem; justify-items: start; padding: 0.4rem 0; }
</style>
