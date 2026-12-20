<template>
  <AppLayout title="社交">
    <main class="social-page">
      <!-- 头部 -->
      <section class="social-hero social-hero-compact">
        <div>
          <h1>社交</h1>
          <p class="social-hero-copy">把做到的成果，给指定的人看。默认私密，逐项授权。</p>
          <p v-if="contactLine" class="social-contact-line">公开联系方式：{{ contactLine }}</p>
        </div>
        <div class="social-hero-actions">
          <button type="button" class="workbench-secondary" @click="toggleNotifications">
            通知<span v-if="unread" class="social-badge">{{ unread }}</span>
          </button>
        </div>
      </section>

      <!-- 通知面板 -->
      <section v-if="showNotifications" class="social-panel">
        <div class="social-panel-head">
          <h2>通知</h2>
          <button type="button" class="social-link-btn" :disabled="!notifications.length" @click="markAllRead">
            全部标为已读
          </button>
        </div>
        <p v-if="notificationsLoading" class="social-muted">正在加载通知…</p>
        <p v-else-if="!notifications.length" class="social-muted">暂无通知。关注、回关、戳鼓励和评论请教会出现在这里。</p>
        <ul v-else class="social-notify-list">
          <li v-for="item in notifications" :key="item.id" :class="{ 'is-unread': !item.readAt && !item.read }">
            <div>
              <strong>{{ notificationTitle(item) }}</strong>
              <p v-if="notificationBody(item)">{{ notificationBody(item) }}</p>
            </div>
            <time>{{ formatTime(item.createdAt) }}</time>
          </li>
        </ul>
      </section>

      <!-- 加载 / 失败 -->
      <section v-if="loading && !loadedOnce" class="social-panel social-empty">
        <p class="social-muted">正在加载社交数据…</p>
      </section>
      <section v-else-if="loadError && !loadedOnce" class="social-panel social-empty">
        <h2>社交数据没加载出来</h2>
        <p class="social-muted">{{ loadError }}</p>
        <button type="button" class="workbench-primary" @click="loadAll">重试</button>
      </section>

      <!-- 社交未开启：引导空状态 -->
      <section v-else-if="!settings.socialEnabled" class="social-panel social-empty">
        <p class="social-kicker">默认私密</p>
        <h2>社交还没开启</h2>
        <p class="social-muted social-empty-copy">
          开启后才能搜索关注朋友、进共修房间、分享成就卡。开启本身不会公开任何数据：
          好友互看、逐习惯可见、证据展示、同修在场都要你再逐项打开；
          关掉总开关，所有对外可见性立即失效（数据不删，恢复后按原授权）。
        </p>
        <ul class="social-empty-points">
          <li>好友看到的是成果卡：做了什么、自报或系统佐证、连续性——看不到计划、笔记正文和专注任务。</li>
          <li>线下完成的习惯自报即可，系统佐证只是把 App 内行为自动附上。</li>
          <li>只能靠精确用户名搜索关注（昵称可重名、不可搜），没有陌生人发现。</li>
        </ul>
        <button type="button" class="workbench-primary" :disabled="busyKey === 'enable-social'" @click="enableSocial">
          {{ busyKey === 'enable-social' ? '开启中…' : '开启社交' }}
        </button>
      </section>

      <template v-else>
        <!-- 四区页签 -->
        <nav class="social-tabs" aria-label="社交分区">
          <button
            v-for="item in tabs"
            :key="item.key"
            type="button"
            :class="{ 'is-active': tab === item.key }"
            @click="switchTab(item.key)"
          >
            {{ item.label }}
            <span v-if="item.key === 'friends' && incomingRequests.length" class="social-badge">{{ incomingRequests.length }}</span>
            <span v-if="item.key === 'messages' && unreadTotal" class="social-badge">{{ unreadTotal > 99 ? '99+' : unreadTotal }}</span>
          </button>
        </nav>

        <!-- ============ 消息（通知聚合置顶 + 私聊仅互关） ============ -->
        <section v-if="tab === 'messages'" class="social-stack">
          <MessagesPanel :friends="friends" @open-notifications="toggleNotifications" @go-friends="switchTab('friends')" />
        </section>

        <!-- ============ 模板分享闭环 ============ -->
        <section v-else-if="tab === 'templates'" class="social-stack">
          <TemplatesPanel :friends="friends" :rooms="rooms" />
        </section>

        <!-- ============ 关系（关注 / 粉丝 / 互关好友） ============ -->
        <section v-else-if="tab === 'friends'" class="social-stack">
          <div class="social-grid-2">
            <article class="social-panel">
              <div class="social-panel-head"><h2>按用户名搜索关注</h2></div>
              <p class="social-muted">输入对方的精确用户名（不是昵称），回关后互关 = 好友。关注本身不公开你的任何数据。</p>
              <div class="social-form">
                <label>用户名
                  <input v-model.trim="usernameInput" type="text" placeholder="对方的精确用户名（不是昵称）" maxlength="64" @keyup.enter="searchByUsername" />
                </label>
                <button type="button" class="workbench-primary" :disabled="!usernameInput || busyKey === 'search-username'" @click="searchByUsername">
                  搜索
                </button>
              </div>
              <div v-if="searchResult" class="social-sub-block">
                <ul class="social-person-list">
                  <li>
                    <span class="social-avatar">
                      <img v-if="avatarOf(searchResult.user)" :src="avatarOf(searchResult.user)" alt="" />
                      <i v-else>{{ initialOf(searchResult.user.nickname || searchResult.user.username) }}</i>
                    </span>
                    <div class="social-person-main">
                      <strong>{{ searchResult.user.nickname || searchResult.user.username }}</strong>
                      <p class="social-muted">@{{ searchResult.user.username }} · 关注 {{ searchResult.counts?.following ?? 0 }} · 粉丝 {{ searchResult.counts?.followers ?? 0 }} · 好友 {{ searchResult.counts?.friends ?? 0 }}</p>
                    </div>
                    <div class="social-inline">
                      <button type="button" class="workbench-secondary social-btn-sm" @click="goUserProfile(searchResult.user.username)">主页</button>
                      <button
                        v-if="searchResult.relation === 'stranger' || searchResult.relation === 'follower'"
                        type="button" class="workbench-primary social-btn-sm"
                        :disabled="busyKey === 'follow-search'"
                        @click="followSearchResult"
                      >{{ searchResult.relation === 'follower' ? '回关' : '关注' }}</button>
                      <span v-else class="social-muted">{{ relationText(searchResult.relation) }}</span>
                    </div>
                  </li>
                </ul>
              </div>
              <div v-if="outgoingRequests.length" class="social-sub-block">
                <h3>我发出的关注请求（私密账号）</h3>
                <ul class="social-plain-list">
                  <li v-for="req in outgoingRequests" :key="req.id">
                    <span>{{ personName(req, 'to') }}</span>
                    <span class="social-muted">等待对方批准</span>
                  </li>
                </ul>
              </div>
            </article>

            <article class="social-panel">
              <div class="social-panel-head"><h2>我的主页</h2></div>
              <p class="social-muted">把主页链接发给朋友，对方登录后关注你，你回关即成好友。没有绕过关注的直达通道。</p>
              <div class="social-inline">
                <button type="button" class="workbench-secondary" @click="router.push('/profile')">打开成长主页</button>
                <button type="button" class="social-link-btn" @click="copyMyProfileLink">复制主页链接</button>
              </div>
              <div class="social-form">
                <label>存量好友邀请码（宽限兑换，转为关注）
                  <input v-model.trim="codeInput" type="text" placeholder="输入对方的旧邀请码" maxlength="32" />
                </label>
                <button type="button" class="workbench-secondary" :disabled="!codeInput || busyKey === 'request-code'" @click="requestByCode">
                  兑换并关注
                </button>
              </div>
            </article>
          </div>

          <article v-if="incomingRequests.length" class="social-panel">
            <div class="social-panel-head"><h2>关注请求</h2><span class="social-muted">{{ incomingRequests.length }} 条待批准（私密账号）</span></div>
            <ul class="social-person-list">
              <li v-for="req in incomingRequests" :key="req.id">
                <span class="social-avatar">
                  <img v-if="personAvatar(req, 'from')" :src="personAvatar(req, 'from')" alt="" />
                  <i v-else>{{ initialOf(personName(req, 'from')) }}</i>
                </span>
                <div class="social-person-main">
                  <strong>{{ personName(req, 'from') }}</strong>
                  <p class="social-muted">想关注你。批准后对方成为关注者，仍只能看到你授权公开的内容。</p>
                </div>
                <div class="social-inline">
                  <button type="button" class="workbench-primary social-btn-sm" :disabled="busyKey === `accept-${req.id}`" @click="handleRequest(req, true)">批准</button>
                  <button type="button" class="workbench-secondary social-btn-sm" :disabled="busyKey === `reject-${req.id}`" @click="handleRequest(req, false)">拒绝</button>
                </div>
              </li>
            </ul>
          </article>

          <nav class="social-tabs" aria-label="关系列表">
            <button v-for="item in relationTabs" :key="item.key" type="button" :class="{ 'is-active': relationTab === item.key }" @click="relationTab = item.key">
              {{ item.label }} {{ item.count }}
            </button>
          </nav>

          <article v-if="relationTab === 'following'" class="social-panel">
            <div class="social-panel-head"><h2>我关注的</h2><span class="social-muted">单向关注只看对方授权给关注者的内容</span></div>
            <p v-if="!following.length" class="social-muted">还没有关注任何人。搜朋友的用户名关注他吧。</p>
            <ul v-else class="social-person-list">
              <li v-for="person in following" :key="person.userId">
                <span class="social-avatar"><img v-if="avatarOf(person)" :src="avatarOf(person)" alt="" /><i v-else>{{ initialOf(person.nickname || person.username) }}</i></span>
                <div class="social-person-main">
                  <strong>{{ person.nickname || person.username }}</strong>
                  <p class="social-muted">@{{ person.username }}{{ person.isMutual ? ' · 互关好友' : '' }}</p>
                </div>
                <div class="social-inline">
                  <button type="button" class="workbench-secondary social-btn-sm" @click="goUserProfile(person.username)">主页</button>
                  <button type="button" class="social-link-btn is-danger" @click="confirmUnfollow(person)">取关</button>
                </div>
              </li>
            </ul>
          </article>

          <article v-else-if="relationTab === 'followers'" class="social-panel">
            <div class="social-panel-head"><h2>关注我的</h2><span class="social-muted">回关后互关 = 好友；也可移除关注者（不通知对方）</span></div>
            <p v-if="!followers.length" class="social-muted">还没有人关注你。把主页链接发给朋友吧。</p>
            <ul v-else class="social-person-list">
              <li v-for="person in followers" :key="person.userId">
                <span class="social-avatar"><img v-if="avatarOf(person)" :src="avatarOf(person)" alt="" /><i v-else>{{ initialOf(person.nickname || person.username) }}</i></span>
                <div class="social-person-main">
                  <strong>{{ person.nickname || person.username }}</strong>
                  <p class="social-muted">@{{ person.username }}{{ person.isMutual ? ' · 互关好友' : '' }}</p>
                </div>
                <div class="social-inline">
                  <button v-if="!person.iFollow" type="button" class="workbench-primary social-btn-sm" :disabled="busyKey === `follow-${person.userId}`" @click="followBack(person)">回关</button>
                  <button type="button" class="workbench-secondary social-btn-sm" @click="goUserProfile(person.username)">主页</button>
                  <button type="button" class="social-link-btn is-danger" @click="confirmRemoveFollower(person)">移除</button>
                </div>
              </li>
            </ul>
          </article>

          <template v-else>
          <article class="social-panel">
            <div class="social-panel-head">
              <h2>互关好友</h2>
              <span class="social-muted">{{ friends.length }} 人 · 今日进度只统计对方已授权公开的习惯</span>
            </div>
            <p v-if="!friends.length" class="social-muted">还没有互关好友。关注朋友、等他回关，或回关关注你的人。</p>
            <div v-else class="social-friend-grid">
              <article v-for="friend in friends" :key="friend.userId" class="social-friend-card" :class="{ 'is-selected': selectedFriend?.userId === friend.userId }">
                <header>
                  <span class="social-avatar">
                    <img v-if="avatarOf(friend)" :src="avatarOf(friend)" alt="" />
                    <i v-else>{{ initialOf(friend.nickname || friend.username) }}</i>
                  </span>
                  <div class="social-person-main">
                    <strong>{{ friend.nickname || friend.username || '好友' }}</strong>
                    <p class="social-muted">{{ friend.username ? `@${friend.username}` : '' }}</p>
                  </div>
                  <span v-if="friend.hasEvidence" class="social-chip is-evidence" title="今日有系统佐证的成果">系统佐证</span>
                </header>
                <div class="social-progress" aria-hidden="true">
                  <i :style="{ width: `${progressPercent(friend.todayDone, friend.todayTotal)}%` }"></i>
                </div>
                <p class="social-muted">
                  <template v-if="friend.todayTotal">今日已打 {{ friend.todayDone ?? 0 }}/{{ friend.todayTotal }}</template>
                  <template v-else>已开启互看，暂未公开习惯</template>
                </p>
                <div class="social-inline social-wrap">
                  <button type="button" class="workbench-primary social-btn-sm" @click="switchTab('messages')">私聊</button>
                  <button type="button" class="workbench-secondary social-btn-sm" @click="openFriendToday(friend)">今日成果</button>
                  <button type="button" class="social-link-btn" @click="goUserProfile(friend.username)">主页</button>
                  <button type="button" class="social-link-btn" @click="togglePokePicker(friend.userId, 'remind')">戳鼓励</button>
                  <button type="button" class="social-link-btn" @click="togglePokePicker(friend.userId, 'cheer')">夸一下</button>
                  <button type="button" class="social-link-btn is-danger" @click="confirmUnfollow(friend)">取关</button>
                  <button type="button" class="social-link-btn is-danger" @click="confirmBlock(friend.userId, friend.nickname || friend.username)">拉黑</button>
                </div>
                <div v-if="pokePicker?.userId === friend.userId" class="social-preset-row">
                  <span class="social-muted">{{ pokePicker.kind === 'cheer' ? '选一句夸夸：' : '选一句鼓励：' }}</span>
                  <button
                    v-for="preset in pokePresets[pokePicker.kind]"
                    :key="preset"
                    type="button"
                    class="social-chip-btn"
                    :disabled="busyKey === `poke-${friend.userId}`"
                    @click="sendPoke(friend, pokePicker.kind, preset)"
                  >{{ preset }}</button>
                </div>
              </article>
            </div>
          </article>

          <!-- 好友今日成果卡 -->
          <article v-if="selectedFriend" class="social-panel">
            <div class="social-panel-head">
              <h2>{{ selectedFriend.nickname || selectedFriend.username }} 的今日成果</h2>
              <button type="button" class="social-link-btn" @click="selectedFriend = null; friendCards = []">收起</button>
            </div>
            <p v-if="friendTodayLoading" class="social-muted">正在加载成果卡…</p>
            <p v-else-if="!friendCards.length" class="social-muted">对方暂未公开任何习惯，或今日还没有可展示的成果。</p>
            <div v-else class="social-card-grid">
              <article v-for="card in friendCards" :key="card.habitId" class="social-result-card">
                <header>
                  <span class="social-habit-icon">{{ card.icon || '◎' }}</span>
                  <strong>{{ card.habitName || '习惯' }}</strong>
                  <span v-if="card.streak != null" class="social-muted">连续 {{ card.streak }} 天</span>
                </header>
                <p class="social-result-state" :class="{ 'is-done': card.checkedToday }">
                  {{ card.checkedToday ? '今日已完成' : '今日未打' }}
                </p>
                <div v-if="card.checkedToday" class="social-evidence-row">
                  <template v-if="isEvidenceCard(card)">
                    <span class="social-chip is-evidence">系统佐证</span>
                    <span v-for="(ev, i) in card.evidence" :key="i" class="social-chip">
                      {{ ev.label || evidenceTypeLabel(ev.type) }}{{ ev.value != null && ev.value !== '' ? ` ${ev.value}` : '' }}
                    </span>
                  </template>
                  <span v-else class="social-chip is-self">自报</span>
                </div>
                <p v-if="card.selfNote" class="social-self-note"><span>自述</span>{{ card.selfNote }}</p>
                <div v-if="card.weekTarget != null || (card.last7 && card.last7.length)" class="social-continuity">
                  <span v-if="card.weekTarget != null">本周 {{ card.weekDone ?? 0 }}/{{ card.weekTarget }}</span>
                  <span v-if="card.last7 && card.last7.length" class="social-dots" title="近 7 天">
                    <i v-for="(day, i) in card.last7" :key="i" :class="{ 'is-done': dayDone(day) }"></i>
                  </span>
                </div>
                <div class="social-inline">
                  <button v-if="!card.checkedToday" type="button" class="social-link-btn" @click="togglePokePicker(selectedFriend.userId, 'remind')">戳一下</button>
                  <button v-else type="button" class="social-link-btn" @click="togglePokePicker(selectedFriend.userId, 'cheer')">夸一下</button>
                </div>
                <div v-if="pokePicker?.userId === selectedFriend.userId" class="social-preset-row">
                  <button
                    v-for="preset in pokePresets[pokePicker.kind]"
                    :key="preset"
                    type="button"
                    class="social-chip-btn"
                    :disabled="busyKey === `poke-${selectedFriend.userId}`"
                    @click="sendPoke(selectedFriend, pokePicker.kind, preset)"
                  >{{ preset }}</button>
                </div>
              </article>
            </div>
          </article>
          </template>
        </section>

        <!-- ============ 房间 ============ -->
        <section v-else-if="tab === 'rooms'" class="social-stack">
          <div class="social-grid-2">
            <article class="social-panel">
              <div class="social-panel-head"><h2>创建共修房间</h2></div>
              <p class="social-muted">一个房间一个共同习惯；成员加入时会克隆一份习惯到自己账号，退出不删习惯与历史。</p>
              <form class="social-form" @submit.prevent="submitRoom">
                <label>房间名<input v-model.trim="roomForm.name" required maxlength="40" placeholder="比如：晨读共修组" /></label>
                <div class="social-form-row">
                  <label>共同习惯<input v-model.trim="roomForm.habitName" required maxlength="40" placeholder="比如：英语精读" /></label>
                  <label class="social-field-narrow">图标<input v-model.trim="roomForm.icon" maxlength="4" placeholder="◎" /></label>
                </div>
                <div class="social-form-row">
                  <label>频率
                    <select v-model="roomForm.frequency">
                      <option value="daily">每天</option>
                      <option value="weekly">每周</option>
                    </select>
                  </label>
                  <label>目标次数<input v-model.number="roomForm.target" type="number" min="1" max="99" /></label>
                </div>
                <div class="social-form-row">
                  <label>周期
                    <select v-model.number="roomForm.cycleDays">
                      <option :value="7">7 天</option>
                      <option :value="21">21 天</option>
                      <option :value="0">长期</option>
                    </select>
                  </label>
                  <label>人数上限<input v-model.number="roomForm.maxMembers" type="number" min="2" max="30" /></label>
                </div>
                <label class="social-check"><input v-model="roomForm.joinApproval" type="checkbox" /> 加入需房主审批</label>
                <button type="submit" class="workbench-primary" :disabled="busyKey === 'create-room'">
                  {{ busyKey === 'create-room' ? '创建中…' : '创建房间' }}
                </button>
              </form>
            </article>

            <article class="social-panel">
              <div class="social-panel-head"><h2>用邀请码入房</h2></div>
              <p class="social-muted">房间没有公开列表，只能靠邀请码加入。入房不等于同意公开专注状态，在场可见逐房间单独开。</p>
              <form class="social-form" @submit.prevent="submitJoinRoom">
                <label>房间邀请码<input v-model.trim="joinCode" required maxlength="32" placeholder="输入房间邀请码" /></label>
                <button type="submit" class="workbench-secondary" :disabled="busyKey === 'join-room'">
                  {{ busyKey === 'join-room' ? '加入中…' : '加入房间' }}
                </button>
              </form>
              <div class="social-sub-block">
                <h3>我的房间</h3>
                <p v-if="!rooms.length" class="social-muted">还没有房间，创建一个或用邀请码加入。</p>
                <ul v-else class="social-plain-list">
                  <li v-for="room in rooms" :key="room.id">
                    <button type="button" class="social-room-link" :class="{ 'is-active': selectedRoomId === room.id }" @click="openRoom(room.id)">
                      <strong>{{ room.name }}</strong>
                      <span class="social-muted">{{ room.memberCount ?? '—' }} 人 · {{ room.role === 'owner' ? '房主' : '成员' }}</span>
                    </button>
                  </li>
                </ul>
              </div>
            </article>
          </div>

          <article v-if="selectedRoomId" class="social-panel">
            <p v-if="roomLoading" class="social-muted">正在加载房间…</p>
            <template v-else-if="roomDetail">
              <div class="social-panel-head">
                <div>
                  <h2>{{ roomDetail.room?.name || '共修房间' }}</h2>
                  <p class="social-muted">
                    {{ roomHabitName(roomDetail.room) }}
                    <template v-if="roomDetail.room?.cycleDays"> · {{ roomDetail.room.cycleDays }} 天周期</template>
                    <template v-if="roomDetail.room?.maxMembers"> · 上限 {{ roomDetail.room.maxMembers }} 人</template>
                  </p>
                </div>
                <div class="social-inline social-wrap">
                  <button type="button" class="social-link-btn" :disabled="busyKey === 'room-invite'" @click="makeRoomInvite">生成入房邀请码</button>
                  <template v-if="roomInviteCode">
                    <code class="social-code">{{ roomInviteCode }}</code>
                    <button type="button" class="social-link-btn" @click="copyText(roomInviteCode, '入房邀请码已复制')">复制</button>
                  </template>
                  <button v-if="isRoomOwner" type="button" class="social-link-btn is-danger" @click="confirmDissolveRoom">解散房间</button>
                  <button v-else type="button" class="social-link-btn is-danger" @click="confirmLeaveRoom">退出房间</button>
                </div>
              </div>

              <!-- 同修在场排 -->
              <div class="social-presence">
                <div class="social-presence-head">
                  <h3>同修中</h3>
                  <span class="social-muted">只显示专注中与约时长，不显示在做什么；无历史可查</span>
                </div>
                <p v-if="!roomDetail.presence?.length" class="social-muted">现在没有同修在专注。</p>
                <ul v-else class="social-presence-row">
                  <li v-for="person in roomDetail.presence" :key="person.userId">
                    <span class="social-avatar is-presence">
                      <img v-if="avatarOf(person)" :src="avatarOf(person)" alt="" />
                      <i v-else>{{ initialOf(person.nickname) }}</i>
                      <em aria-hidden="true"></em>
                    </span>
                    <span>{{ person.nickname || '同修' }}</span>
                    <span class="social-muted">专注中 · 约 {{ person.minutesBucket ?? 0 }} 分钟</span>
                  </li>
                </ul>
                <div class="social-presence-controls">
                  <label class="social-switch-row">
                    <span>
                      <strong>同修时可见我的专注状态</strong>
                      <small>逐房间授权，默认关；关掉后立即从他人视角消失</small>
                    </span>
                    <button
                      type="button"
                      role="switch"
                      class="social-switch"
                      :aria-checked="!!roomDetail.myShowPresence"
                      :class="{ 'is-on': roomDetail.myShowPresence }"
                      :disabled="busyKey === 'presence-settings'"
                      @click="togglePresenceSettings"
                    ><i></i></button>
                  </label>
                  <div class="social-inline">
                    <button type="button" class="workbench-secondary social-btn-sm" :disabled="!roomDetail.myShowPresence || busyKey === 'presence'" @click="setPresence(true)">
                      我正在专注，显示在场
                    </button>
                    <button type="button" class="social-link-btn" :disabled="busyKey === 'presence'" @click="setPresence(false)">本次不公开 / 隐藏</button>
                  </div>
                </div>
              </div>

              <!-- 集体进度 -->
              <div v-if="collectiveRows.length" class="social-collective">
                <h3>集体进度</h3>
                <div v-if="collectivePercent != null" class="social-progress is-large" aria-hidden="true">
                  <i :style="{ width: `${collectivePercent}%` }"></i>
                </div>
                <ul class="social-collective-rows">
                  <li v-for="row in collectiveRows" :key="row.label"><span>{{ row.label }}</span><strong>{{ row.value }}</strong></li>
                </ul>
                <p class="social-muted">只看全房一起到哪了，不排个人名次；自报与系统佐证同权计入。</p>
              </div>

              <!-- 今日墙 -->
              <h3 class="social-wall-title">今日墙</h3>
              <p v-if="!roomMembers.length" class="social-muted">暂无成员数据。</p>
              <div v-else class="social-card-grid">
                <article v-for="member in roomMembers" :key="member.userId || member.id" class="social-result-card">
                  <header>
                    <span class="social-avatar">
                      <img v-if="avatarOf(member)" :src="avatarOf(member)" alt="" />
                      <i v-else>{{ initialOf(member.nickname || member.username) }}</i>
                    </span>
                    <strong>{{ member.nickname || member.username || '成员' }}</strong>
                    <span v-if="member.role === 'owner'" class="social-chip">房主</span>
                    <span v-if="member.streak != null" class="social-muted">连续 {{ member.streak }} 天</span>
                  </header>
                  <p class="social-result-state" :class="{ 'is-done': memberChecked(member) }">
                    {{ memberChecked(member) ? '今日已完成' : '今日未打' }}
                    <template v-if="member.habitName"> · {{ member.habitName }}</template>
                  </p>
                  <div v-if="memberChecked(member)" class="social-evidence-row">
                    <template v-if="isEvidenceCard(member)">
                      <span class="social-chip is-evidence">系统佐证</span>
                      <span v-for="(ev, i) in member.evidence" :key="i" class="social-chip">
                        {{ ev.label || evidenceTypeLabel(ev.type) }}{{ ev.value != null && ev.value !== '' ? ` ${ev.value}` : '' }}
                      </span>
                    </template>
                    <span v-else class="social-chip is-self">自报</span>
                  </div>
                  <p v-if="member.selfNote" class="social-self-note"><span>自述</span>{{ member.selfNote }}</p>
                  <div v-if="isRoomOwner && member.role !== 'owner' && (member.userId || member.id) !== myId" class="social-inline">
                    <button type="button" class="social-link-btn is-danger" @click="confirmKick(member)">移出房间</button>
                  </div>
                </article>
              </div>
            </template>
            <p v-else class="social-muted">房间详情没加载出来，<button type="button" class="social-link-btn" @click="openRoom(selectedRoomId)">重试</button></p>
          </article>
        </section>

        <!-- ============ 分享 ============ -->
        <section v-else-if="tab === 'shares'" class="social-stack">
          <article class="social-panel">
            <div class="social-panel-head"><h2>发一张分享卡</h2></div>
            <p class="social-muted">
              分享的是冻结快照：发出后原文改动不影响它，你可随时撤回。没有全网公开选项，受众只能是互关好友、关注者、某个房间、指定好友或仅自己。
              笔记片段请先检查人名、账号、金额等敏感信息。
            </p>
            <form class="social-form" @submit.prevent="submitShare">
              <div class="social-form-row">
                <label>类型
                  <select v-model="shareForm.type">
                    <option value="achievement">成就卡</option>
                    <option value="weekly">周报</option>
                    <option value="note_snippet">笔记片段</option>
                  </select>
                </label>
                <label>标题<input v-model.trim="shareForm.title" required maxlength="80" placeholder="比如：英语精读连续 21 天" /></label>
              </div>
              <label>内容
                <textarea v-model.trim="shareForm.body" required rows="4" maxlength="2000" placeholder="写下成果、方法或片段。评论区里可以被请教。"></textarea>
              </label>
              <div class="social-form-row">
                <label>受众
                  <select v-model="shareForm.audienceType">
                    <option value="friend_all">互关好友</option>
                    <option value="follower_all">关注者可见</option>
                    <option value="room">某个房间</option>
                    <option value="user">指定互关好友</option>
                    <option value="self">仅自己存档</option>
                  </select>
                </label>
                <label v-if="shareForm.audienceType === 'room'">房间
                  <select v-model="shareForm.audienceId" required>
                    <option value="" disabled>选择房间</option>
                    <option v-for="room in rooms" :key="room.id" :value="room.id">{{ room.name }}</option>
                  </select>
                </label>
                <label v-else-if="shareForm.audienceType === 'user'">好友
                  <select v-model="shareForm.audienceId" required>
                    <option value="" disabled>选择好友</option>
                    <option v-for="friend in friends" :key="friend.userId" :value="friend.userId">{{ friend.nickname || friend.username }}</option>
                  </select>
                </label>
                <label>有效期
                  <select v-model.number="shareForm.expireDays">
                    <option :value="7">7 天</option>
                    <option :value="30">30 天</option>
                    <option :value="0">长期</option>
                  </select>
                </label>
              </div>
              <label v-if="myTemplateUses.length">方案来源署名（可选）
                <select v-model="shareForm.sourceTemplateId">
                  <option value="">不标注</option>
                  <option v-for="use in myTemplateUses" :key="use.templateId" :value="use.templateId">
                    方案来自 {{ use.author?.nickname || use.author?.username }} @{{ use.author?.username }} · {{ use.title }}
                  </option>
                </select>
              </label>
              <label class="social-check"><input v-model="shareForm.commentEnabled" type="checkbox" /> 允许受众评论 / 请教</label>
              <button type="submit" class="workbench-primary" :disabled="busyKey === 'create-share'">
                {{ busyKey === 'create-share' ? '发布中…' : '确认发布' }}
              </button>
            </form>
          </article>

          <article class="social-panel">
            <div class="social-panel-head">
              <h2>分享流</h2>
              <button type="button" class="social-link-btn" :disabled="sharesLoading" @click="loadShares">刷新</button>
            </div>
            <p v-if="sharesLoading" class="social-muted">正在加载分享…</p>
            <p v-else-if="!shares.length" class="social-muted">暂无分享。你和好友、房间成员发的成就卡、周报、笔记片段会出现在这里。</p>
            <div v-else class="social-share-list">
              <article v-for="share in shares" :key="share.id" class="social-share-card">
                <header>
                  <span class="social-avatar">
                    <img v-if="avatarOf(shareAuthor(share))" :src="avatarOf(shareAuthor(share))" alt="" />
                    <i v-else>{{ initialOf(shareAuthorName(share)) }}</i>
                  </span>
                  <div class="social-person-main">
                    <strong>{{ share.title || shareTypeLabel(share.type) }}</strong>
                    <p class="social-muted">
                      {{ shareAuthorName(share) }} · {{ shareTypeLabel(share.type) }}
                      <template v-if="share.createdAt"> · {{ formatTime(share.createdAt) }}</template>
                      <template v-if="share.expireAt"> · 有效至 {{ formatTime(share.expireAt) }}</template>
                    </p>
                  </div>
                  <span v-if="share.tier" class="social-chip" :class="isEvidenceCard(share) ? 'is-evidence' : 'is-self'">
                    {{ isEvidenceCard(share) ? '系统佐证' : '自报' }}
                  </span>
                </header>
                <p class="social-share-body">{{ shareBodyText(share) }}</p>
                <p v-if="share.sourceTemplate" class="social-muted">方案来自 {{ share.sourceTemplate.author?.nickname || share.sourceTemplate.author?.username }} @{{ share.sourceTemplate.author?.username }} · 「{{ share.sourceTemplate.title }}」</p>
                <div v-if="share.evidence?.length" class="social-evidence-row">
                  <span v-for="(ev, i) in share.evidence" :key="i" class="social-chip">
                    {{ ev.label || evidenceTypeLabel(ev.type) }}{{ ev.value != null && ev.value !== '' ? ` ${ev.value}` : '' }}
                  </span>
                </div>
                <div class="social-inline social-wrap">
                  <button type="button" class="social-link-btn" :disabled="busyKey === `react-${share.id}`" @click="reactToShare(share)">
                    有收获<template v-if="shareReactCount(share) != null"> · {{ shareReactCount(share) }}</template>
                  </button>
                  <button type="button" class="social-link-btn" @click="toggleComments(share)">
                    {{ expandedShareId === share.id ? '收起评论' : '评论 / 请教' }}
                  </button>
                  <button v-if="isMine(share)" type="button" class="social-link-btn is-danger" @click="confirmDeleteShare(share)">撤回</button>
                  <template v-else>
                    <button type="button" class="social-link-btn" @click="openReport('share', share.id, share.title || '分享')">举报</button>
                    <button v-if="shareAuthorId(share)" type="button" class="social-link-btn is-danger" @click="confirmBlock(shareAuthorId(share), shareAuthorName(share))">拉黑作者</button>
                  </template>
                </div>

                <div v-if="expandedShareId === share.id" class="social-comments">
                  <p v-if="commentsLoadingId === share.id" class="social-muted">正在加载评论…</p>
                  <p v-else-if="!(commentsByShare[share.id] || []).length" class="social-muted">还没有评论。看到有用的方法，可以请教一句。</p>
                  <ul v-else class="social-comment-list">
                    <li v-for="comment in commentsByShare[share.id]" :key="comment.id" :class="{ 'is-pinned': comment.isPinned || comment.pinned }">
                      <div class="social-comment-main">
                        <strong>{{ commentAuthorName(comment) }}</strong>
                        <span v-if="comment.kind === 'question'" class="social-chip is-question">请教</span>
                        <span v-if="comment.isPinned || comment.pinned" class="social-chip">置顶</span>
                        <span v-if="comment.resolvedAt || comment.resolved" class="social-chip is-evidence">已解答</span>
                        <p>{{ comment.body }}</p>
                        <span class="social-muted">{{ formatTime(comment.createdAt) }}</span>
                      </div>
                      <div class="social-inline social-wrap">
                        <button v-if="isMine(share) && comment.kind === 'question' && !(comment.resolvedAt || comment.resolved)" type="button" class="social-link-btn" @click="resolveOneComment(share, comment)">标记已解答</button>
                        <button v-if="isMine(share)" type="button" class="social-link-btn" @click="pinOneComment(share, comment)">置顶</button>
                        <button v-if="isMine(comment) || isMine(share)" type="button" class="social-link-btn is-danger" @click="confirmDeleteComment(share, comment)">删除</button>
                        <button v-if="!isMine(comment)" type="button" class="social-link-btn" @click="openReport('comment', comment.id, '评论')">举报</button>
                        <button v-if="!isMine(comment) && commentAuthorId(comment)" type="button" class="social-link-btn is-danger" @click="confirmBlock(commentAuthorId(comment), commentAuthorName(comment))">拉黑</button>
                      </div>
                    </li>
                  </ul>
                  <form v-if="share.commentEnabled !== false" class="social-comment-form" @submit.prevent="submitComment(share)">
                    <select v-model="commentKinds[share.id]" aria-label="评论类型">
                      <option value="comment">评论</option>
                      <option value="question">请教</option>
                    </select>
                    <input v-model.trim="commentDrafts[share.id]" maxlength="500" placeholder="纯文本，500 字内" />
                    <button type="submit" class="workbench-secondary social-btn-sm" :disabled="!commentDrafts[share.id] || busyKey === `comment-${share.id}`">发送</button>
                  </form>
                  <p v-else class="social-muted">作者已关闭这张卡的评论。</p>
                </div>
              </article>
            </div>
          </article>
        </section>

        <!-- ============ 设置 ============ -->
        <section v-else-if="tab === 'settings'" class="social-stack">
          <article class="social-panel">
            <div class="social-panel-head"><h2>社交与可见性</h2></div>
            <p class="social-muted">每个开关都写清谁能看到什么。证据与在场永远逐项授权，不会被预设一键打开。</p>
            <div class="social-switch-list">
              <label v-for="item in settingSwitches" :key="item.key" class="social-switch-row">
                <span><strong>{{ item.label }}</strong><small>{{ item.hint }}</small></span>
                <button
                  type="button"
                  role="switch"
                  class="social-switch"
                  :aria-checked="!!settings[item.key]"
                  :aria-label="item.label"
                  :class="{ 'is-on': settings[item.key] }"
                  :disabled="busyKey === 'settings'"
                  @click="toggleSetting(item.key)"
                ><i></i></button>
              </label>
              <label class="social-switch-row">
                <span><strong>评论权限</strong><small>谁可以评论我分享的卡片</small></span>
                <select v-model="settings.commentPolicy" class="social-select" :disabled="busyKey === 'settings'" @change="saveSettings">
                  <option value="audience">仅卡片受众</option>
                  <option value="none">不接受评论</option>
                </select>
              </label>
              <label class="social-switch-row">
                <span><strong>主页连续天数</strong><small>成长主页身份卡对谁可见（默认互关好友）</small></span>
                <select v-model="settings.profileStreakAudience" class="social-select" :disabled="busyKey === 'settings'" @change="saveSettings">
                  <option value="mutual">互关好友</option>
                  <option value="follower">关注者</option>
                  <option value="none">不公开</option>
                </select>
              </label>
              <label class="social-switch-row">
                <span><strong>主页本周成果</strong><small>专注/复习/打卡/计划块汇总对谁可见（默认不公开）</small></span>
                <select v-model="settings.profileWeeklyAudience" class="social-select" :disabled="busyKey === 'settings'" @change="saveSettings">
                  <option value="none">不公开</option>
                  <option value="mutual">互关好友</option>
                  <option value="follower">关注者</option>
                </select>
              </label>
              <label class="social-switch-row">
                <span><strong>主页属性雷达</strong><small>专注/学习/运动/作息/记录/坚持六维对谁可见（默认不公开）</small></span>
                <select v-model="settings.profileRadarAudience" class="social-select" :disabled="busyKey === 'settings'" @change="saveSettings">
                  <option value="none">不公开</option>
                  <option value="mutual">互关好友</option>
                  <option value="follower">关注者</option>
                </select>
              </label>
              <label class="social-switch-row">
                <span><strong>主页成就墙</strong><small>已解锁成就与人生清单已完成项对谁可见（默认不公开）</small></span>
                <select v-model="settings.profileAchievementsAudience" class="social-select" :disabled="busyKey === 'settings'" @change="saveSettings">
                  <option value="none">不公开</option>
                  <option value="mutual">互关好友</option>
                  <option value="follower">关注者</option>
                </select>
              </label>
            </div>
          </article>

          <article class="social-panel">
            <div class="social-panel-head">
              <h2>逐习惯可见性</h2>
              <button type="button" class="social-link-btn" :disabled="visibilityLoading" @click="loadVisibility">刷新</button>
            </div>
            <p class="social-muted">
              勾选公开 ≠ 公开证据：证据逐习惯、逐类型授权，只下发聚合数（专注分钟、复习题数等），
              不下发任务标题、笔记正文、单题记录。关闭证据展示后，成果卡呈「自报」形态。
            </p>
            <p v-if="visibilityLoading" class="social-muted">正在加载习惯可见性…</p>
            <p v-else-if="!visibilityList.length" class="social-muted">暂无可设置的习惯。先在习惯页创建习惯，再回来逐项授权。</p>
            <div v-else class="social-visibility-list">
              <article v-for="item in visibilityList" :key="item.habitId" class="social-visibility-card">
                <header>
                  <span class="social-habit-icon">{{ item.icon || '◎' }}</span>
                  <strong>{{ item.habitName || '习惯' }}</strong>
                  <select v-model="item.audience" aria-label="可见范围">
                    <option value="none">不公开</option>
                    <option value="friend">互关好友可见</option>
                    <option value="follower">关注者可见</option>
                    <option value="room">房间可见</option>
                  </select>
                </header>
                <div class="social-check-grid">
                  <label class="social-check"><input v-model="item.showStreak" type="checkbox" /> 公开连续天数</label>
                  <label class="social-check"><input v-model="item.showSelfNote" type="checkbox" /> 展示打卡自述</label>
                  <label class="social-check"><input v-model="item.showEvidence" type="checkbox" /> 展示系统证据</label>
                </div>
                <div v-if="item.showEvidence" class="social-check-grid">
                  <label v-for="type in evidenceTypes" :key="type.key" class="social-check">
                    <input
                      type="checkbox"
                      :checked="item.evidenceTypes.includes(type.key)"
                      @change="toggleEvidenceType(item, type.key, $event.target.checked)"
                    /> {{ type.label }}证据
                  </label>
                </div>
                <button type="button" class="workbench-secondary social-btn-sm" :disabled="busyKey === `visibility-${item.habitId}`" @click="saveVisibility(item)">
                  {{ busyKey === `visibility-${item.habitId}` ? '保存中…' : '保存这个习惯的可见性' }}
                </button>
              </article>
            </div>
          </article>

          <div class="social-grid-2">
            <article class="social-panel">
              <div class="social-panel-head">
                <h2>拉黑名单</h2>
                <button type="button" class="social-link-btn" :disabled="blocksLoading" @click="loadBlocks">刷新</button>
              </div>
              <p class="social-muted">拉黑即双向不可见、自动解除双向关注，戳与分享随之失效；不通知对方。</p>
              <p v-if="blocksLoading" class="social-muted">正在加载…</p>
              <p v-else-if="!blocks.length" class="social-muted">没有拉黑任何人。</p>
              <ul v-else class="social-person-list">
                <li v-for="block in blocks" :key="blockUserId(block)">
                  <span class="social-avatar">
                    <img v-if="avatarOf(blockPerson(block))" :src="avatarOf(blockPerson(block))" alt="" />
                    <i v-else>{{ initialOf(blockName(block)) }}</i>
                  </span>
                  <div class="social-person-main"><strong>{{ blockName(block) }}</strong></div>
                  <button type="button" class="social-link-btn" :disabled="busyKey === `unblock-${blockUserId(block)}`" @click="unblock(block)">解除拉黑</button>
                </li>
              </ul>
            </article>

            <article class="social-panel">
              <div class="social-panel-head"><h2>公开联系方式</h2></div>
              <p class="social-muted">官方公开联系方式（举报、申诉、合作）。</p>
              <p v-if="!contactEntries.length" class="social-muted">暂未配置公开联系方式。</p>
              <ul v-else class="social-plain-list">
                <li v-for="entry in contactEntries" :key="entry.label">
                  <span class="social-muted">{{ entry.label }}</span>
                  <span class="social-inline">
                    <strong class="social-contact-value">{{ entry.value }}</strong>
                    <button type="button" class="social-link-btn" @click="copyText(entry.value, '联系方式已复制')">复制</button>
                  </span>
                </li>
              </ul>
            </article>
          </div>
        </section>
      </template>

      <!-- 举报表单 -->
      <section v-if="reportTarget" class="social-panel social-report">
        <div class="social-panel-head">
          <h2>举报{{ reportTarget.label ? `：${reportTarget.label}` : '' }}</h2>
          <button type="button" class="social-link-btn" @click="reportTarget = null">取消</button>
        </div>
        <p class="social-muted">提交时自动附证据快照，对方之后删除也不影响审核。处理结果会通过通知告诉你。</p>
        <form class="social-form" @submit.prevent="submitReport">
          <label>分类
            <select v-model="reportForm.category">
              <option value="harassment">骚扰</option>
              <option value="spam">广告引流</option>
              <option value="violation">违规内容</option>
              <option value="impersonation">冒充</option>
              <option value="other">其他</option>
            </select>
          </label>
          <label>补充说明（可选）
            <textarea v-model.trim="reportForm.detail" rows="3" maxlength="500" placeholder="简单说明情况"></textarea>
          </label>
          <button type="submit" class="workbench-primary" :disabled="busyKey === 'report'">
            {{ busyKey === 'report' ? '提交中…' : '提交举报' }}
          </button>
        </form>
      </section>
    </main>
  </AppLayout>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppLayout from '@/components/AppLayout.vue'
import { useAuthStore } from '@/stores/auth'
import { useToast } from '@/composables/useToast.js'
import { confirmDialog } from '@/composables/useGlobalDialog.js'
import { resolveMediaUrl } from '@/utils/media.js'
import MessagesPanel from '@/components/social/MessagesPanel.vue'
import TemplatesPanel from '@/components/social/TemplatesPanel.vue'
import {
  getSocialOverview,
  updateSocialSettings,
  createSocialInvite,
  requestFriend,
  acceptFriendRequest,
  rejectFriendRequest,
  removeFriend,
  getFriendToday,
  getHabitVisibility,
  updateHabitVisibility,
  pokeFriend,
  getBlocks,
  blockUser,
  unblockUser,
  createRoom,
  getRooms,
  getRoom,
  joinRoom,
  leaveRoom,
  kickRoomMember,
  dissolveRoom,
  updateRoomPresenceSettings,
  reportRoomPresence,
  createShare,
  getShares,
  deleteShare,
  getShareComments,
  createShareComment,
  deleteComment,
  resolveComment,
  pinComment,
  reactShare,
  createReport,
  getSocialNotifications,
  markSocialNotificationsRead,
  getSocialContact,
  searchSocialUser,
  followUser,
  unfollowUser,
  removeFollower,
  approveFollowRequest,
  rejectFollowRequest,
  getMyTemplateUses
} from '@/api/social.js'

const authStore = useAuthStore()
const toast = useToast()
const route = useRoute()
const router = useRouter()
const myId = computed(() => authStore.user?.id ?? authStore.user?.userId ?? null)

const tabs = [
  { key: 'messages', label: '消息' },
  { key: 'friends', label: '关系' },
  { key: 'templates', label: '模板' },
  { key: 'rooms', label: '房间' },
  { key: 'shares', label: '分享' },
  { key: 'settings', label: '设置' }
]
const tab = ref('friends')

const loading = ref(false)
const loadedOnce = ref(false)
const loadError = ref('')
const busyKey = ref('')

const settings = reactive({
  socialEnabled: false,
  discoverable: false,
  friendCheckinVisible: false,
  showStreak: false,
  pokeEnabled: true,
  commentPolicy: 'audience',
  privateAccount: false,
  followNotifyMuted: false,
  profileStreakAudience: 'mutual',
  profileWeeklyAudience: 'none',
  profileRadarAudience: 'none',
  profileAchievementsAudience: 'none'
})
const settingSwitches = [
  { key: 'socialEnabled', label: '社交总开关', hint: '关掉后所有好友/房间可见性立即失效，戳也收不到（数据不删）' },
  { key: 'discoverable', label: '允许通过用户名找到我', hint: '关时别人搜不到你、关注不了你；搜到只显示昵称与头像' },
  { key: 'privateAccount', label: '私密账号', hint: '开后关注需你批准；关时关注即时生效，但关注者默认看不到任何数据' },
  { key: 'friendCheckinVisible', label: '互关好友互看打卡', hint: '开后仍要逐习惯勾选公开范围，不勾习惯好友什么也看不到' },
  { key: 'showStreak', label: '互看卡公开连续天数', hint: '随互看成果卡展示连续性；关掉只公开今日状态' },
  { key: 'pokeEnabled', label: '接收戳鼓励', hint: '互关好友的戳/夸会聚合进通知，默认无声' },
  { key: 'followNotifyMuted', label: '新关注通知静音', hint: '开后有人关注/回关你不再进通知' }
]

const friends = ref([])
const following = ref([])
const followers = ref([])
const relationTab = ref('friends')
const searchResult = ref(null)
const incomingRequests = ref([])
const outgoingRequests = ref([])
const rooms = ref([])
const unread = ref(0)
const messagesUnread = ref(0)
const unreadTotal = computed(() => unread.value + messagesUnread.value)
const contact = ref(null)

const showNotifications = ref(false)
const notifications = ref([])
const notificationsLoading = ref(false)

const codeInput = ref('')
const usernameInput = ref('')
const selectedFriend = ref(null)
const friendCards = ref([])
const friendTodayLoading = ref(false)
const pokePicker = ref(null)
const pokePresets = {
  remind: ['冲', '捞你一把', '今天稳了'],
  cheer: ['太稳了', '保持住', '这节奏可以']
}

const roomForm = reactive({ name: '', habitName: '', icon: '', frequency: 'daily', target: 1, cycleDays: 21, maxMembers: 12, joinApproval: false })
const joinCode = ref('')
const selectedRoomId = ref(null)
const roomDetail = ref(null)
const roomLoading = ref(false)
const roomInviteCode = ref('')
let presenceTimer = null

const shareForm = reactive({ type: 'achievement', title: '', body: '', audienceType: 'friend_all', audienceId: '', expireDays: 30, commentEnabled: true, sourceTemplateId: '' })
const myTemplateUses = ref([])
const shares = ref([])
const sharesLoading = ref(false)
const expandedShareId = ref(null)
const commentsByShare = reactive({})
const commentDrafts = reactive({})
const commentKinds = reactive({})
const commentsLoadingId = ref(null)

const visibilityList = ref([])
const visibilityLoading = ref(false)
const evidenceTypes = [
  { key: 'focus', label: '专注' },
  { key: 'review', label: '复习' },
  { key: 'note', label: '笔记' },
  { key: 'plan', label: '计划块' }
]
const blocks = ref([])
const blocksLoading = ref(false)

const reportTarget = ref(null)
const reportForm = reactive({ category: 'harassment', detail: '' })

// —— 通用归一：契约未写死的形状做别名兜底，页面不因字段别名白屏 ——
const asArray = (data, keys = []) => {
  if (Array.isArray(data)) return data
  if (data && typeof data === 'object') {
    for (const key of keys) if (Array.isArray(data[key])) return data[key]
    for (const value of Object.values(data)) if (Array.isArray(value)) return value
  }
  return []
}
const avatarOf = (person) => resolveMediaUrl(person?.avatar || person?.avatarUrl || '')
const initialOf = (name) => String(name || '习').trim().slice(0, 1) || '习'
const progressPercent = (done, total) => {
  if (!total) return 0
  return Math.min(100, Math.round(((done ?? 0) / total) * 100))
}
const formatTime = (value) => {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return date.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}
const evidenceTypeLabel = (type) => evidenceTypes.find((item) => item.key === type)?.label || type || '证据'
const isEvidenceCard = (card) => {
  const tier = String(card?.tier || '')
  return tier.includes('evidence') || tier.includes('佐证') || (Array.isArray(card?.evidence) && card.evidence.length > 0)
}
const dayDone = (day) => (typeof day === 'object' && day !== null ? !!(day.done ?? day.checked ?? day.checkedToday) : !!day)

const personOf = (req, side) => {
  if (!req || typeof req !== 'object') return {}
  const nested = side === 'from'
    ? (req.from || req.fromUser || req.sender || req.user)
    : (req.to || req.toUser || req.receiver || req.user)
  return nested && typeof nested === 'object' ? nested : req
}
const personName = (req, side) => {
  const person = personOf(req, side)
  return person.nickname || person.name || person.username
    || (side === 'from' ? req.fromNickname || req.fromUsername : req.toNickname || req.toUsername)
    || '一位朋友'
}
const personAvatar = (req, side) => avatarOf(personOf(req, side))

const contactEntries = computed(() => {
  const raw = contact.value
  if (!raw) return []
  if (typeof raw === 'string') return [{ label: '联系方式', value: raw }]
  const labels = { wechat: '微信', qq: 'QQ', email: '邮箱', url: '链接', website: '官网', note: '说明', text: '联系方式', value: '联系方式' }
  return Object.entries(raw)
    .filter(([, value]) => ['string', 'number'].includes(typeof value) && String(value).trim())
    .map(([key, value]) => ({ label: labels[key] || key, value: String(value) }))
})
const contactLine = computed(() => contactEntries.value.map((entry) => `${entry.label} ${entry.value}`).join(' · '))

// —— 请求封装：失败给友好提示，不抛到页面 ——
const run = async (key, fn, successMessage) => {
  busyKey.value = key
  try {
    const response = await fn()
    if (!response?.success) {
      toast.error(response?.error || '操作没成功，请稍后重试')
      return null
    }
    if (successMessage) toast.success(successMessage)
    return response.data ?? {}
  } catch (error) {
    toast.error(error?.message || '网络不太稳，请稍后重试')
    return null
  } finally {
    if (busyKey.value === key) busyKey.value = ''
  }
}

const copyText = async (text, message) => {
  try {
    await navigator.clipboard.writeText(String(text))
    toast.success(message)
  } catch {
    toast.info(`复制失败，请手动复制：${text}`)
  }
}

// —— 加载 ——
const applyOverview = (data = {}) => {
  if (data.settings) Object.assign(settings, data.settings)
  friends.value = asArray(data.friends).map((friend) => ({
    ...friend,
    userId: friend.userId ?? friend.id
  }))
  following.value = asArray(data.following).map((x) => ({ ...x, userId: x.userId ?? x.id }))
  followers.value = asArray(data.followers).map((x) => ({ ...x, userId: x.userId ?? x.id }))
  incomingRequests.value = asArray(data.incomingRequests)
  outgoingRequests.value = asArray(data.outgoingRequests)
  rooms.value = asArray(data.rooms)
  unread.value = data.notificationsUnread ?? data.unread ?? 0
  messagesUnread.value = data.messagesUnread ?? 0
  if (data.contact !== undefined) contact.value = data.contact
}

const loadAll = async () => {
  loading.value = true
  loadError.value = ''
  try {
    const response = await getSocialOverview()
    if (!response?.success) {
      loadError.value = response?.error || '社交服务暂时不可用，请稍后重试。'
      if (!loadedOnce.value) toast.error(loadError.value)
      return
    }
    applyOverview(response.data || {})
    loadedOnce.value = true
    if (contact.value == null) {
      const contactResponse = await getSocialContact().catch(() => null)
      if (contactResponse?.success) contact.value = contactResponse.data ?? null
    }
  } catch (error) {
    loadError.value = error?.message || '网络不太稳，请稍后重试。'
  } finally {
    loading.value = false
  }
}

const switchTab = (key) => {
  tab.value = key
  if (!settings.socialEnabled) return
  if (key === 'shares') {
    if (!shares.value.length) loadShares()
    getMyTemplateUses().then((r) => { if (r?.success) myTemplateUses.value = r.data }).catch(() => null)
  }
  if (key === 'settings') {
    if (!visibilityList.value.length) loadVisibility()
    loadBlocks()
  }
  if (key === 'rooms') loadRooms()
}

// —— 通知 ——
const notificationTitle = (item) => item.title || item.payload?.title || ({
  poke: '好友戳了你',
  follow: '有人关注了你',
  follow_back: '对方回关了你，已互关好友',
  follow_request: '新的关注请求',
  follow_approved: '关注请求已批准',
  request: '新的关注请求',
  friend_request: '新的关注请求',
  comment: '分享收到评论',
  question: '有人向你请教',
  question_resolved: '请教已解答',
  report_result: '举报处理结果',
  template_used: '有人在用你的方案',
  template_thanked: '有人感谢了你的方案',
  sanction: '社交处罚通知',
  reaction: '分享收到「有收获」'
}[item.type] || '社交通知')
const notificationBody = (item) => {
  if (item.type === 'template_used') return `「${item.payload?.title || '你的方案'}」被导入了（匿名聚合，感谢后才实名）`
  if (item.type === 'template_thanked') return `${item.payload?.from?.nickname || item.payload?.from?.username || '一位朋友'} @${item.payload?.from?.username || ''} 感谢你的方案「${item.payload?.title || ''}」`
  return item.body || item.message || item.payload?.body || item.payload?.message || item.payload?.presetText || item.payload?.preset || ''
}

const toggleNotifications = async () => {
  showNotifications.value = !showNotifications.value
  if (!showNotifications.value) return
  notificationsLoading.value = true
  try {
    const response = await getSocialNotifications()
    if (response?.success) notifications.value = asArray(response.data, ['notifications', 'list', 'items'])
    else toast.error(response?.error || '通知加载失败，请稍后重试')
  } finally {
    notificationsLoading.value = false
  }
}
const markAllRead = async () => {
  const data = await run('notifications-read', markSocialNotificationsRead, '通知已全部标为已读')
  if (data === null) return
  notifications.value = notifications.value.map((item) => ({ ...item, read: true, readAt: item.readAt || new Date().toISOString() }))
  unread.value = 0
}

// —— 设置 ——
const saveSettings = async () => {
  const data = await run('settings', () => updateSocialSettings({ ...settings }), '社交设置已保存')
  if (data === null) {
    await loadAll() // 回滚到服务端状态
    return false
  }
  if (data && typeof data === 'object' && Object.keys(data).length) Object.assign(settings, data.settings || data)
  return true
}
const toggleSetting = async (key) => {
  settings[key] = !settings[key]
  const ok = await saveSettings()
  if (ok && key === 'socialEnabled' && !settings.socialEnabled) {
    toast.info('社交已关闭，所有对外可见性已失效')
  }
}
const enableSocial = async () => {
  settings.socialEnabled = true
  const ok = await run('enable-social', () => updateSocialSettings({ ...settings }), '社交已开启，接下来逐项授权你想公开的内容')
  if (ok === null) {
    settings.socialEnabled = false
    return
  }
  await loadAll()
}

// —— 好友 ——
const relationTabs = computed(() => [
  { key: 'friends', label: '好友', count: friends.value.length },
  { key: 'following', label: '关注', count: following.value.length },
  { key: 'followers', label: '粉丝', count: followers.value.length }
])
const relationText = (relation) => ({
  mutual: '互关好友', following: '已关注', follower: '关注了你', self: '这是你自己'
}[relation] || '')
const goUserProfile = (username) => { if (username) router.push(`/u/${username}`) }
const copyMyProfileLink = () => {
  const username = authStore.user?.username
  if (!username) { toast.error('还没设置用户名'); return }
  copyText(`${window.location.origin}/u/${username}`, '主页链接已复制')
}
const searchByUsername = async () => {
  searchResult.value = null
  const data = await run('search-username', () => searchSocialUser(usernameInput.value))
  if (data === null) return
  searchResult.value = data
}
const followSearchResult = async () => {
  const prevRelation = searchResult.value.relation
  searchResult.value.relation = prevRelation === 'follower' ? 'mutual' : 'following'
  const data = await run('follow-search', () => followUser({ username: searchResult.value.user.username }))
  if (data === null && searchResult.value) searchResult.value.relation = prevRelation
  if (data === null) return
  toast.success(data.kind === 'follow_request' ? '已发送关注请求，等对方批准' : (data.relation === 'mutual' ? '已互关，成为好友' : '已关注'))
  searchResult.value = null
  usernameInput.value = ''
  loadAll()
}
const followBack = async (person) => {
  // 乐观更新：点了立刻变互关，后台刷新校准，失败回滚
  person.iFollow = true
  person.isMutual = true
  const data = await run(`follow-${person.userId}`, () => followUser({ userId: person.userId }),
    '已回关，互关成为好友。对方仍只能看到你授权公开的内容')
  if (data === null) { person.iFollow = false; person.isMutual = false }
  else loadAll()
}
const requestByCode = async () => {
  const data = await run('request-code', () => requestFriend({ code: codeInput.value }))
  if (data === null) return
  toast.success(data.kind === 'room' ? '已加入房间' : (data.kind === 'follow_request' ? '已发送关注请求，等对方批准' : '已关注对方，等对方回关'))
  codeInput.value = ''
  loadAll()
}
const handleRequest = async (req, accept) => {
  const data = await run(
    `${accept ? 'accept' : 'reject'}-${req.id}`,
    () => (accept ? approveFollowRequest(req.id) : rejectFollowRequest(req.id)),
    accept ? '已批准关注' : '已拒绝这条请求'
  )
  if (data !== null) loadAll()
}
const openFriendToday = async (friend) => {
  selectedFriend.value = friend
  friendCards.value = []
  friendTodayLoading.value = true
  try {
    const response = await getFriendToday(friend.userId)
    if (!response?.success) {
      toast.error(response?.error || '好友成果加载失败，请稍后重试')
      return
    }
    const data = response.data || {}
    if (data.user) selectedFriend.value = { ...friend, ...data.user, userId: data.user.userId ?? data.user.id ?? friend.userId }
    friendCards.value = asArray(data.cards, ['cards', 'habits', 'list'])
  } finally {
    friendTodayLoading.value = false
  }
}
const togglePokePicker = (userId, kind) => {
  pokePicker.value = pokePicker.value?.userId === userId && pokePicker.value?.kind === kind
    ? null
    : { userId, kind }
}
const sendPoke = async (friend, kind, preset) => {
  const data = await run(
    `poke-${friend.userId}`,
    () => pokeFriend({ toId: friend.userId, kind, preset }),
    kind === 'cheer' ? `已夸一下：${preset}` : `已戳鼓励：${preset}`
  )
  if (data !== null) pokePicker.value = null
}
const confirmUnfollow = async (person) => {
  const ok = await confirmDialog({
    title: '取关',
    message: `取关 ${person.nickname || person.username || '这位朋友'} 后不通知对方；若原本互关，好友关系解除，互看与好友受众分享立即失效。`,
    confirmText: '取关'
  })
  if (!ok) return
  const data = await run(`unfollow-${person.userId}`, () => unfollowUser(person.userId), '已取关')
  if (data === null) return
  if (selectedFriend.value?.userId === person.userId) {
    selectedFriend.value = null
    friendCards.value = []
  }
  loadAll()
}
const confirmRemoveFollower = async (person) => {
  const ok = await confirmDialog({
    title: '移除关注者',
    message: `移除后 ${person.nickname || person.username || '对方'} 不再关注你，不通知对方，7 天内不能再关注你。`,
    confirmText: '移除'
  })
  if (!ok) return
  const data = await run(`remove-follower-${person.userId}`, () => removeFollower(person.userId), '已移除关注者')
  if (data !== null) loadAll()
}
const confirmBlock = async (userId, name) => {
  if (userId == null) return
  const ok = await confirmDialog({
    title: '拉黑',
    message: `拉黑 ${name || '对方'} 后双向不可见、自动解除好友，戳与分享随之失效；不通知对方，可在设置里解除。`,
    confirmText: '拉黑'
  })
  if (!ok) return
  const data = await run(`block-${userId}`, () => blockUser(userId), '已拉黑')
  if (data === null) return
  loadAll()
  if (tab.value === 'shares') loadShares()
}

// —— 房间 ——
const loadRooms = async () => {
  try {
    const response = await getRooms()
    if (response?.success) rooms.value = asArray(response.data, ['rooms', 'list', 'items'])
  } catch { /* 总览里已有房间列表，失败不打扰 */ }
}
const roomHabitName = (room) => room?.habitName || room?.habitTemplate?.name || room?.template?.habitName || '共同习惯'
const isRoomOwner = computed(() => {
  const room = roomDetail.value?.room
  return room?.role === 'owner' || (room?.ownerId != null && String(room.ownerId) === String(myId.value))
    || rooms.value.find((item) => item.id === selectedRoomId.value)?.role === 'owner'
})
const roomMembers = computed(() => asArray(roomDetail.value?.members))
const memberChecked = (member) => !!(member.checkedToday ?? member.todayDone ?? member.card?.checkedToday ?? member.done)
const collectiveRows = computed(() => {
  const collective = roomDetail.value?.collective
  if (!collective || typeof collective !== 'object') return []
  const rows = []
  const push = (label, value) => { if (value != null && value !== '') rows.push({ label, value }) }
  if (collective.weekDone != null || collective.weekTarget != null) push('本周全房完成', `${collective.weekDone ?? 0}/${collective.weekTarget ?? '—'}`)
  push('本周完成率', collective.rate != null ? `${Math.round(collective.rate <= 1 ? collective.rate * 100 : collective.rate)}%` : (collective.percent != null ? `${Math.round(collective.percent)}%` : null))
  push('全房累计打卡', collective.totalCheckins != null ? `${collective.totalCheckins} 次` : null)
  push('全房同修累计', collective.focusMinutes != null ? `${collective.focusMinutes} 分钟` : (collective.focusHours != null ? `${collective.focusHours} 小时` : null))
  push('今日已打', collective.todayDone != null ? `${collective.todayDone}/${collective.todayTotal ?? roomMembers.value.length}` : null)
  return rows
})
const collectivePercent = computed(() => {
  const collective = roomDetail.value?.collective
  if (!collective) return null
  if (collective.rate != null) return Math.min(100, Math.round(collective.rate <= 1 ? collective.rate * 100 : collective.rate))
  if (collective.percent != null) return Math.min(100, Math.round(collective.percent))
  if (collective.weekTarget) return progressPercent(collective.weekDone, collective.weekTarget)
  return null
})

const openRoom = async (roomId, silent = false) => {
  selectedRoomId.value = roomId
  if (!silent) {
    roomLoading.value = true
    roomInviteCode.value = ''
  }
  try {
    const response = await getRoom(roomId)
    if (!response?.success) {
      if (!silent) toast.error(response?.error || '房间详情加载失败，请稍后重试')
      return
    }
    const data = response.data || {}
    roomDetail.value = {
      room: data.room || data,
      members: asArray(data.members),
      presence: asArray(data.presence),
      collective: data.collective || null,
      myHabitId: data.myHabitId ?? null,
      myShowPresence: !!(data.myShowPresence ?? data.showPresence)
    }
    startPresencePolling()
  } catch {
    if (!silent) toast.error('网络不太稳，房间详情没加载出来')
  } finally {
    roomLoading.value = false
  }
}
// 在场是临时态：房间打开期间低频刷新详情（只读，不上报心跳）
const startPresencePolling = () => {
  stopPresencePolling()
  presenceTimer = window.setInterval(() => {
    if (tab.value === 'rooms' && selectedRoomId.value && settings.socialEnabled) {
      openRoom(selectedRoomId.value, true)
    }
  }, 30000)
}
const stopPresencePolling = () => {
  if (presenceTimer) window.clearInterval(presenceTimer)
  presenceTimer = null
}

const submitRoom = async () => {
  const data = await run('create-room', () => createRoom({ ...roomForm, icon: roomForm.icon || undefined }), '房间已创建')
  if (data === null) return
  const roomId = data.id ?? data.room?.id
  roomForm.name = ''
  roomForm.habitName = ''
  roomForm.icon = ''
  await loadAll()
  if (roomId != null) openRoom(roomId)
}
const submitJoinRoom = async () => {
  const data = await run('join-room', () => joinRoom(joinCode.value), '已加入房间，共同习惯已克隆到你的账号')
  if (data === null) return
  joinCode.value = ''
  const roomId = data.id ?? data.room?.id ?? data.roomId
  await loadAll()
  if (roomId != null) openRoom(roomId)
}
const makeRoomInvite = async () => {
  const data = await run('room-invite', () => createSocialInvite({ type: 'room', roomId: selectedRoomId.value }))
  if (data === null) return
  roomInviteCode.value = data.code || data.inviteCode || ''
  if (roomInviteCode.value) toast.success('入房邀请码已生成')
  else toast.error('邀请码没生成成功，请稍后重试')
}
const togglePresenceSettings = async () => {
  const next = !roomDetail.value.myShowPresence
  const data = await run(
    'presence-settings',
    () => updateRoomPresenceSettings(selectedRoomId.value, next),
    next ? '已开启：同修时可见你的专注状态' : '已关闭在场可见'
  )
  if (data !== null && roomDetail.value) roomDetail.value.myShowPresence = next
}
const setPresence = async (visible) => {
  const data = await run(
    'presence',
    () => reportRoomPresence(selectedRoomId.value, visible),
    visible ? '已显示在场：同修能看到你专注中' : '已隐藏本次在场'
  )
  if (data !== null) openRoom(selectedRoomId.value, true)
}
const confirmLeaveRoom = async () => {
  const ok = await confirmDialog({
    title: '退出房间',
    message: '退出后共同习惯与打卡历史保留在你的账号里，只是断开房间可见性。',
    confirmText: '退出'
  })
  if (!ok) return
  const data = await run('leave-room', () => leaveRoom(selectedRoomId.value), '已退出房间，习惯与历史保留')
  if (data === null) return
  selectedRoomId.value = null
  roomDetail.value = null
  stopPresencePolling()
  loadAll()
}
const confirmDissolveRoom = async () => {
  const ok = await confirmDialog({
    title: '解散房间',
    message: '解散后所有成员的习惯与打卡历史仍保留在各自账号里，房间可见性与在场随之失效。',
    confirmText: '解散'
  })
  if (!ok) return
  const data = await run('dissolve-room', () => dissolveRoom(selectedRoomId.value), '房间已解散')
  if (data === null) return
  selectedRoomId.value = null
  roomDetail.value = null
  stopPresencePolling()
  loadAll()
}
const confirmKick = async (member) => {
  const userId = member.userId ?? member.id
  const ok = await confirmDialog({
    title: '移出房间',
    message: `把 ${member.nickname || member.username || '这位成员'} 移出房间？对方的习惯与历史不受影响。`,
    confirmText: '移出'
  })
  if (!ok) return
  const data = await run(`kick-${userId}`, () => kickRoomMember(selectedRoomId.value, userId), '成员已移出')
  if (data !== null) openRoom(selectedRoomId.value, true)
}

// —— 分享与评论 ——
const shareTypeLabel = (type) => ({ achievement: '成就卡', weekly: '周报', note_snippet: '笔记片段' }[type] || '分享')
const shareAuthor = (share) => (share.author && typeof share.author === 'object' ? share.author : share)
const shareAuthorId = (share) => share.authorId ?? share.author?.userId ?? share.author?.id ?? null
const shareAuthorName = (share) => shareAuthor(share).nickname || share.authorName || shareAuthor(share).username || '一位朋友'
const shareBodyText = (share) => {
  if (typeof share.body === 'string') return share.body
  return share.body?.text || share.body?.content || share.content || ''
}
const shareReactCount = (share) => share.reactCount ?? share.learnedCount ?? share.reactionCount ?? null
const isMine = (item) => item.isMine === true
  || (myId.value != null && String(item.authorId ?? item.author?.userId ?? item.author?.id ?? '') === String(myId.value))

const loadShares = async () => {
  sharesLoading.value = true
  try {
    const response = await getShares()
    if (response?.success) shares.value = asArray(response.data, ['shares', 'list', 'items'])
    else toast.error(response?.error || '分享流加载失败，请稍后重试')
  } catch {
    toast.error('网络不太稳，分享流没加载出来')
  } finally {
    sharesLoading.value = false
  }
}
const submitShare = async () => {
  const payload = {
    type: shareForm.type,
    title: shareForm.title,
    body: shareForm.body,
    audienceType: shareForm.audienceType,
    commentEnabled: shareForm.commentEnabled
  }
  if (shareForm.audienceType === 'room' || shareForm.audienceType === 'user') payload.audienceId = shareForm.audienceId
  if (shareForm.expireDays) payload.expireDays = shareForm.expireDays
  if (shareForm.sourceTemplateId) payload.sourceTemplateId = shareForm.sourceTemplateId
  const data = await run('create-share', () => createShare(payload), '已发布，这是冻结快照，可随时撤回')
  if (data === null) return
  shareForm.title = ''
  shareForm.body = ''
  loadShares()
}
const confirmDeleteShare = async (share) => {
  const ok = await confirmDialog({
    title: '撤回分享',
    message: '撤回后受众立即看不到这张卡，评论随之失效。',
    confirmText: '撤回'
  })
  if (!ok) return
  const data = await run(`delete-share-${share.id}`, () => deleteShare(share.id), '已撤回')
  if (data !== null) loadShares()
}
const reactToShare = async (share) => {
  const data = await run(`react-${share.id}`, () => reactShare(share.id), '已标记「有收获」')
  if (data !== null) loadShares()
}
const loadComments = async (share) => {
  commentsLoadingId.value = share.id
  try {
    const response = await getShareComments(share.id)
    if (response?.success) commentsByShare[share.id] = asArray(response.data, ['comments', 'list', 'items'])
    else toast.error(response?.error || '评论加载失败，请稍后重试')
  } finally {
    commentsLoadingId.value = null
  }
}
const toggleComments = (share) => {
  if (expandedShareId.value === share.id) {
    expandedShareId.value = null
    return
  }
  expandedShareId.value = share.id
  if (!commentKinds[share.id]) commentKinds[share.id] = 'comment'
  loadComments(share)
}
const commentAuthorId = (comment) => comment.authorId ?? comment.author?.userId ?? comment.author?.id ?? null
const commentAuthorName = (comment) => {
  const author = comment.author && typeof comment.author === 'object' ? comment.author : comment
  return author.nickname || comment.authorName || author.username || '一位朋友'
}
const submitComment = async (share) => {
  const body = commentDrafts[share.id]
  if (!body) return
  const kind = commentKinds[share.id] || 'comment'
  const data = await run(
    `comment-${share.id}`,
    () => createShareComment(share.id, { kind, body }),
    kind === 'question' ? '请教已发出' : '评论已发送'
  )
  if (data === null) return
  commentDrafts[share.id] = ''
  loadComments(share)
}
const confirmDeleteComment = async (share, comment) => {
  const ok = await confirmDialog({ title: '删除评论', message: '删除后不可恢复。', confirmText: '删除' })
  if (!ok) return
  const data = await run(`delete-comment-${comment.id}`, () => deleteComment(comment.id), '评论已删除')
  if (data !== null) loadComments(share)
}
const resolveOneComment = async (share, comment) => {
  const data = await run(`resolve-${comment.id}`, () => resolveComment(comment.id), '已标记已解答')
  if (data !== null) loadComments(share)
}
const pinOneComment = async (share, comment) => {
  const data = await run(`pin-${comment.id}`, () => pinComment(comment.id), '已置顶')
  if (data !== null) loadComments(share)
}

// —— 设置：逐习惯可见性 / 拉黑 ——
const loadVisibility = async () => {
  visibilityLoading.value = true
  try {
    const response = await getHabitVisibility()
    if (!response?.success) {
      toast.error(response?.error || '习惯可见性加载失败，请稍后重试')
      return
    }
    visibilityList.value = asArray(response.data, ['habits', 'list', 'items']).map((item) => {
      const vis = item.visibility || {}
      const current = vis.friend || vis.follower || vis.room || item
      return {
        habitId: item.habitId ?? item.id,
        habitName: item.habitName ?? item.name,
        icon: item.icon,
        audience: current.audience || 'none',
        showStreak: !!current.showStreak,
        showEvidence: !!current.showEvidence,
        showSelfNote: current.showSelfNote !== false,
        evidenceTypes: Array.isArray(current.evidenceTypes) ? [...current.evidenceTypes] : []
      }
    })
  } finally {
    visibilityLoading.value = false
  }
}
const toggleEvidenceType = (item, type, checked) => {
  item.evidenceTypes = checked
    ? [...new Set([...item.evidenceTypes, type])]
    : item.evidenceTypes.filter((entry) => entry !== type)
}
const saveVisibility = async (item) => {
  const data = await run(
    `visibility-${item.habitId}`,
    async () => {
      if (item.audience === 'none') {
        // 不公开 = 清除全部受众授权
        let last = null
        for (const audience of ['friend', 'follower', 'room']) {
          last = await updateHabitVisibility(item.habitId, { audience, enabled: false })
          if (!last?.success) return last
        }
        return last
      }
      return updateHabitVisibility(item.habitId, {
        audience: item.audience,
        showStreak: item.showStreak,
        showEvidence: item.showEvidence,
        evidenceTypes: item.evidenceTypes,
        showSelfNote: item.showSelfNote
      })
    },
    `「${item.habitName || '习惯'}」的可见性已保存`
  )
  return data
}
const blockPerson = (block) => (block.blocked && typeof block.blocked === 'object' ? block.blocked : (block.user && typeof block.user === 'object' ? block.user : block))
const blockUserId = (block) => block.blockedId ?? block.userId ?? blockPerson(block).userId ?? blockPerson(block).id ?? block.id
const blockName = (block) => blockPerson(block).nickname || blockPerson(block).username || '已拉黑用户'
const loadBlocks = async () => {
  blocksLoading.value = true
  try {
    const response = await getBlocks()
    if (response?.success) blocks.value = asArray(response.data, ['blocks', 'list', 'items'])
    else toast.error(response?.error || '拉黑名单加载失败，请稍后重试')
  } finally {
    blocksLoading.value = false
  }
}
const unblock = async (block) => {
  const userId = blockUserId(block)
  const data = await run(`unblock-${userId}`, () => unblockUser(userId), '已解除拉黑（好友关系不会自动恢复）')
  if (data !== null) loadBlocks()
}

// —— 举报 ——
const openReport = (targetType, targetId, label) => {
  reportTarget.value = { targetType, targetId, label }
  reportForm.category = 'harassment'
  reportForm.detail = ''
  window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' })
}
const submitReport = async () => {
  const data = await run('report', () => createReport({
    targetType: reportTarget.value.targetType,
    targetId: reportTarget.value.targetId,
    category: reportForm.category,
    detail: reportForm.detail || undefined
  }), '举报已提交，处理结果会通过通知告诉你')
  if (data !== null) reportTarget.value = null
}

onMounted(() => {
  const q = route.query.tab
  if (q === 'notifications') { toggleNotifications() }
  else if (['messages', 'friends', 'templates', 'rooms', 'shares', 'settings'].includes(q)) {
    tab.value = q
    if (route.query.rel && ['friends', 'following', 'followers'].includes(route.query.rel)) relationTab.value = route.query.rel
  }
  loadAll().then(() => { if (tab.value === 'settings') switchTab('settings'); if (tab.value === 'shares') switchTab('shares') })
})
onBeforeUnmount(stopPresencePolling)
</script>

<style scoped>
.social-page { display: grid; gap: 1rem; color: var(--workbench-text); padding-bottom: 2.5rem; }
.social-kicker { margin: 0; color: var(--workbench-text-muted); font-size: 0.66rem; font-weight: 860; letter-spacing: 0.18em; text-transform: uppercase; }
.social-muted { color: var(--workbench-text-muted); font-size: 0.84rem; line-height: 1.7; margin: 0; }
.social-hero {
  display: flex; justify-content: space-between; gap: 1.25rem; align-items: flex-start;
  border: 1px solid var(--workbench-border); border-radius: calc(var(--workbench-radius) * 1.12);
  background:
    radial-gradient(circle at 8% 0%, rgb(var(--workbench-accent-rgb) / 0.14), transparent 34%),
    linear-gradient(145deg, color-mix(in srgb, var(--workbench-glass-highlight) 52%, transparent), transparent 48%),
    var(--workbench-surface);
  box-shadow: inset 0 1px 0 var(--workbench-glass-highlight), 0 16px 48px var(--workbench-glass-shadow);
  backdrop-filter: blur(var(--workbench-backdrop-blur)) saturate(170%);
  -webkit-backdrop-filter: blur(var(--workbench-backdrop-blur)) saturate(170%);
  padding: clamp(1.2rem, 3vw, 2.1rem);
}
.social-hero h1 { margin: 0.6rem 0 0; font-size: clamp(1.7rem, 3.6vw, 2.7rem); font-weight: 860; letter-spacing: -0.06em; line-height: 1.05; }
.social-hero-copy { max-width: 44rem; margin: 0.8rem 0 0; color: var(--workbench-text-muted); font-size: 0.9rem; line-height: 1.8; }
.social-contact-line { margin: 0.7rem 0 0; color: rgb(var(--workbench-accent-rgb)); font-size: 0.82rem; font-weight: 700; }
.social-hero-actions { display: flex; gap: 0.6rem; flex-shrink: 0; }
.social-badge {
  display: inline-grid; place-items: center; min-width: 1.25rem; height: 1.25rem;
  margin-left: 0.4rem; padding: 0 0.3rem; border-radius: 999px;
  background: rgb(var(--workbench-accent-rgb)); color: var(--workbench-page);
  font-size: 0.7rem; font-weight: 860;
}
.social-panel {
  border: 1px solid var(--workbench-border); border-radius: calc(var(--workbench-radius) * 1.02);
  background: linear-gradient(145deg, color-mix(in srgb, var(--workbench-glass-highlight) 50%, transparent), transparent 50%), var(--workbench-surface);
  box-shadow: inset 0 1px 0 var(--workbench-glass-highlight), 0 12px 34px color-mix(in srgb, var(--workbench-glass-shadow) 70%, transparent);
  backdrop-filter: blur(calc(var(--workbench-backdrop-blur) * 0.8)) saturate(165%);
  -webkit-backdrop-filter: blur(calc(var(--workbench-backdrop-blur) * 0.8)) saturate(165%);
  padding: clamp(1rem, 2vw, 1.4rem);
  display: grid; gap: 0.9rem; align-content: start;
}
.social-panel-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; flex-wrap: wrap; }
.social-panel h2 { margin: 0; font-size: 1.15rem; font-weight: 840; letter-spacing: -0.04em; }
.social-panel h3 { margin: 0; font-size: 0.92rem; font-weight: 820; }
.social-empty { justify-items: start; }
.social-empty h2 { font-size: clamp(1.4rem, 2.6vw, 2rem); }
.social-empty-copy { max-width: 42rem; }
.social-empty-points { margin: 0; padding-left: 1.1rem; color: var(--workbench-text-muted); font-size: 0.86rem; line-height: 1.9; }
.social-tabs { display: flex; gap: 0.5rem; flex-wrap: wrap; }
.social-tabs button {
  border: 1px solid var(--workbench-border); border-radius: 999px;
  background: var(--workbench-surface-muted); color: var(--workbench-text-muted);
  padding: 0.55rem 1.1rem; font-size: 0.88rem; font-weight: 780; cursor: pointer;
  transition: all var(--workbench-motion-duration) var(--workbench-ease);
}
.social-tabs button:hover { color: var(--workbench-text); border-color: rgb(var(--workbench-accent-rgb) / 0.4); }
.social-tabs button.is-active { background: var(--workbench-text); color: var(--workbench-page); border-color: transparent; }
.social-stack { display: grid; gap: 1rem; }
.social-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem; align-items: start; }
.social-form { display: grid; gap: 0.8rem; }
.social-form label { display: grid; gap: 0.35rem; font-size: 0.82rem; font-weight: 760; color: var(--workbench-text); }
.social-form input, .social-form select, .social-form textarea, .social-select,
.social-comment-form input, .social-comment-form select, .social-visibility-card select {
  border: 1px solid var(--workbench-border); border-radius: 12px;
  background: var(--workbench-surface-muted); color: var(--workbench-text);
  padding: 0.6rem 0.75rem; font-size: 0.88rem; font-weight: 500; width: 100%;
}
.social-form textarea { resize: vertical; line-height: 1.7; }
.social-form-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); gap: 0.8rem; }
.social-field-narrow { max-width: 6rem; }
.social-check { display: flex !important; align-items: center; gap: 0.5rem; font-weight: 640 !important; cursor: pointer; }
.social-check input { width: auto !important; accent-color: rgb(var(--workbench-accent-rgb)); }
.social-check-grid { display: flex; flex-wrap: wrap; gap: 0.5rem 1.1rem; }
.social-inline { display: flex; align-items: center; gap: 0.6rem; }
.social-wrap { flex-wrap: wrap; }
.social-btn-sm { min-height: 2.25rem; padding: 0 0.85rem; font-size: 0.8rem; }
.social-link-btn {
  border: 0; background: none; padding: 0.25rem 0.1rem; cursor: pointer;
  color: rgb(var(--workbench-accent-rgb)); font-size: 0.82rem; font-weight: 780;
}
.social-link-btn:hover { text-decoration: underline; }
.social-link-btn:disabled { opacity: 0.5; cursor: not-allowed; text-decoration: none; }
.social-link-btn.is-danger { color: hsl(var(--destructive)); }
.social-code {
  border: 1px dashed rgb(var(--workbench-accent-rgb) / 0.55); border-radius: 10px;
  background: rgb(var(--workbench-accent-rgb) / 0.1); color: var(--workbench-text);
  padding: 0.4rem 0.7rem; font-size: 1rem; font-weight: 860; letter-spacing: 0.14em;
}
.social-sub-block { display: grid; gap: 0.6rem; border-top: 1px solid var(--workbench-border); padding-top: 0.9rem; }
.social-plain-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.55rem; }
.social-plain-list li { display: flex; justify-content: space-between; align-items: center; gap: 1rem; font-size: 0.88rem; }
.social-person-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.7rem; }
.social-person-list li {
  display: flex; align-items: center; gap: 0.85rem;
  border: 1px solid var(--workbench-border); border-radius: calc(var(--workbench-radius) * 0.78);
  background: var(--workbench-surface-muted); padding: 0.8rem 0.95rem;
}
.social-avatar {
  position: relative; display: grid; place-items: center; flex-shrink: 0;
  width: 2.6rem; height: 2.6rem; border-radius: 999px; overflow: visible;
  background: rgb(var(--workbench-accent-rgb) / 0.16); color: rgb(var(--workbench-accent-rgb));
  font-weight: 860;
}
.social-avatar img { width: 100%; height: 100%; border-radius: 999px; object-fit: cover; }
.social-avatar i { font-style: normal; }
.social-avatar.is-presence em {
  position: absolute; right: 0; bottom: 0; width: 0.72rem; height: 0.72rem;
  border-radius: 999px; background: rgb(var(--workbench-accent-rgb));
  border: 2px solid var(--workbench-page);
}
.social-person-main { min-width: 0; flex: 1; display: grid; gap: 0.1rem; }
.social-person-main strong { font-size: 0.92rem; font-weight: 820; overflow-wrap: anywhere; }
.social-chip {
  display: inline-flex; align-items: center; border: 1px solid var(--workbench-border);
  border-radius: 999px; padding: 0.18rem 0.6rem; font-size: 0.72rem; font-weight: 760;
  color: var(--workbench-text-muted); background: var(--workbench-surface-muted); white-space: nowrap;
}
.social-chip.is-evidence { border-color: rgb(var(--workbench-accent-rgb) / 0.5); color: rgb(var(--workbench-accent-rgb)); background: rgb(var(--workbench-accent-rgb) / 0.1); }
.social-chip.is-self { border-style: dashed; }
.social-chip.is-question { border-color: rgb(var(--workbench-accent-rgb) / 0.5); color: rgb(var(--workbench-accent-rgb)); }
.social-chip-btn {
  border: 1px solid rgb(var(--workbench-accent-rgb) / 0.45); border-radius: 999px;
  background: rgb(var(--workbench-accent-rgb) / 0.08); color: var(--workbench-text);
  padding: 0.32rem 0.75rem; font-size: 0.8rem; font-weight: 760; cursor: pointer;
}
.social-chip-btn:hover { background: rgb(var(--workbench-accent-rgb) / 0.18); }
.social-preset-row { display: flex; align-items: center; flex-wrap: wrap; gap: 0.45rem; }
.social-friend-grid, .social-card-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(17rem, 1fr)); gap: 0.85rem; }
.social-friend-card, .social-result-card, .social-share-card, .social-visibility-card {
  display: grid; gap: 0.65rem; align-content: start;
  border: 1px solid var(--workbench-border); border-radius: calc(var(--workbench-radius) * 0.85);
  background: var(--workbench-surface-muted); padding: 1rem;
  box-shadow: inset 0 1px 0 var(--workbench-glass-highlight);
  transition: border-color var(--workbench-motion-duration) var(--workbench-ease), transform var(--workbench-motion-duration) var(--workbench-ease);
}
.social-friend-card:hover, .social-result-card:hover { border-color: rgb(var(--workbench-accent-rgb) / 0.35); transform: translateY(-1px); }
.social-friend-card.is-selected { border-color: rgb(var(--workbench-accent-rgb) / 0.6); }
.social-friend-card header, .social-result-card header, .social-share-card header, .social-visibility-card header {
  display: flex; align-items: center; gap: 0.7rem;
}
.social-result-card header strong, .social-visibility-card header strong { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.social-habit-icon {
  display: grid; place-items: center; width: 2.2rem; height: 2.2rem; flex-shrink: 0;
  border-radius: 12px; background: rgb(var(--workbench-accent-rgb) / 0.13);
  color: rgb(var(--workbench-accent-rgb)); font-size: 1.05rem;
}
.social-progress { height: 0.45rem; border-radius: 999px; background: color-mix(in srgb, var(--workbench-border) 70%, transparent); overflow: hidden; }
.social-progress i { display: block; height: 100%; border-radius: 999px; background: rgb(var(--workbench-accent-rgb)); transition: width var(--workbench-motion-duration) var(--workbench-ease); }
.social-progress.is-large { height: 0.65rem; }
.social-result-state { margin: 0; font-weight: 800; color: var(--workbench-text-muted); }
.social-result-state.is-done { color: var(--workbench-text); }
.social-evidence-row { display: flex; flex-wrap: wrap; gap: 0.4rem; }
.social-self-note { margin: 0; font-size: 0.86rem; line-height: 1.7; color: var(--workbench-text); }
.social-self-note span {
  display: inline-block; margin-right: 0.45rem; border: 1px dashed var(--workbench-border);
  border-radius: 6px; padding: 0 0.35rem; font-size: 0.7rem; font-weight: 780; color: var(--workbench-text-muted);
}
.social-continuity { display: flex; align-items: center; gap: 0.8rem; color: var(--workbench-text-muted); font-size: 0.8rem; font-weight: 720; }
.social-dots { display: inline-flex; gap: 0.3rem; }
.social-dots i { width: 0.55rem; height: 0.55rem; border-radius: 999px; border: 1px solid var(--workbench-border); }
.social-dots i.is-done { background: rgb(var(--workbench-accent-rgb)); border-color: transparent; }
.social-room-link {
  display: flex; justify-content: space-between; align-items: center; gap: 1rem; width: 100%;
  border: 1px solid var(--workbench-border); border-radius: 12px; cursor: pointer;
  background: var(--workbench-surface-muted); color: var(--workbench-text);
  padding: 0.7rem 0.9rem; font-size: 0.9rem; text-align: left;
}
.social-room-link:hover, .social-room-link.is-active { border-color: rgb(var(--workbench-accent-rgb) / 0.55); }
.social-presence, .social-collective {
  display: grid; gap: 0.75rem; border: 1px solid var(--workbench-border);
  border-radius: calc(var(--workbench-radius) * 0.85); background: var(--workbench-surface-muted); padding: 1rem;
}
.social-presence-head { display: flex; justify-content: space-between; gap: 1rem; flex-wrap: wrap; align-items: baseline; }
.social-presence-row { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 1rem; }
.social-presence-row li { display: grid; justify-items: center; gap: 0.25rem; font-size: 0.82rem; font-weight: 760; text-align: center; }
.social-presence-controls { display: grid; gap: 0.7rem; border-top: 1px solid var(--workbench-border); padding-top: 0.85rem; }
.social-collective-rows { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr)); gap: 0.6rem; }
.social-collective-rows li { display: flex; justify-content: space-between; gap: 1rem; font-size: 0.86rem; color: var(--workbench-text-muted); }
.social-collective-rows strong { color: var(--workbench-text); }
.social-wall-title { margin-top: 0.3rem; }
.social-share-list { display: grid; gap: 0.85rem; }
.social-share-body { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.85; font-size: 0.92rem; }
.social-comments { display: grid; gap: 0.75rem; border-top: 1px solid var(--workbench-border); padding-top: 0.85rem; }
.social-comment-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.65rem; }
.social-comment-list li {
  display: flex; justify-content: space-between; gap: 1rem; align-items: flex-start;
  border: 1px solid var(--workbench-border); border-radius: 12px; padding: 0.75rem 0.9rem;
  background: color-mix(in srgb, var(--workbench-surface) 65%, transparent);
}
.social-comment-list li.is-pinned { border-color: rgb(var(--workbench-accent-rgb) / 0.55); }
.social-comment-main { display: grid; gap: 0.3rem; min-width: 0; }
.social-comment-main p { margin: 0; line-height: 1.75; overflow-wrap: anywhere; font-size: 0.9rem; }
.social-comment-form { display: flex; gap: 0.55rem; align-items: center; }
.social-comment-form select { width: auto; flex-shrink: 0; }
.social-switch-list { display: grid; }
.social-switch-row {
  display: flex; justify-content: space-between; align-items: center; gap: 1.25rem;
  padding: 0.85rem 0; border-bottom: 1px solid var(--workbench-border); cursor: pointer;
}
.social-switch-row:last-child { border-bottom: 0; }
.social-switch-row > span { display: grid; gap: 0.15rem; }
.social-switch-row strong { font-size: 0.92rem; font-weight: 820; }
.social-switch-row small { color: var(--workbench-text-muted); font-size: 0.8rem; line-height: 1.6; }
.social-switch {
  position: relative; flex-shrink: 0; width: 3rem; height: 1.7rem; border-radius: 999px;
  border: 1px solid var(--workbench-border); background: var(--workbench-surface-muted);
  cursor: pointer; transition: background var(--workbench-motion-duration) var(--workbench-ease);
}
.social-switch i {
  position: absolute; top: 50%; left: 0.2rem; width: 1.25rem; height: 1.25rem;
  border-radius: 999px; background: var(--workbench-text-muted);
  transform: translateY(-50%); transition: all var(--workbench-motion-duration) var(--workbench-ease);
}
.social-switch.is-on { background: rgb(var(--workbench-accent-rgb) / 0.85); border-color: transparent; }
.social-switch.is-on i { left: calc(100% - 1.45rem); background: var(--workbench-page); }
.social-switch:disabled { opacity: 0.55; cursor: not-allowed; }
.social-select { width: auto; flex-shrink: 0; }
.social-visibility-list { display: grid; gap: 0.85rem; }
.social-visibility-card header select { width: auto; margin-left: auto; }
.social-visibility-card .workbench-secondary { justify-self: start; }
.social-contact-value { overflow-wrap: anywhere; }
.social-notify-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.6rem; }
.social-notify-list li {
  display: flex; justify-content: space-between; gap: 1rem; align-items: flex-start;
  border: 1px solid var(--workbench-border); border-radius: 12px; padding: 0.75rem 0.9rem;
  background: var(--workbench-surface-muted); font-size: 0.88rem;
}
.social-notify-list li.is-unread { border-color: rgb(var(--workbench-accent-rgb) / 0.55); }
.social-notify-list p { margin: 0.25rem 0 0; color: var(--workbench-text-muted); line-height: 1.65; }
.social-notify-list time { color: var(--workbench-text-muted); font-size: 0.78rem; white-space: nowrap; }
.social-report { border-color: rgb(var(--workbench-accent-rgb) / 0.5); }
@media (max-width: 960px) {
  .social-grid-2 { grid-template-columns: 1fr; }
  .social-hero { flex-direction: column; }
}
@media (max-width: 640px) {
  .social-hero, .social-panel { border-radius: 16px; padding: 1rem; }
  .social-comment-form { flex-wrap: wrap; }
  .social-comment-form input { flex: 1 1 100%; order: 3; }
  .social-person-list li { flex-wrap: wrap; }
  .social-switch-row { align-items: flex-start; }
}

.social-hero-compact { padding: 1rem 1.2rem; align-items: center; }
.social-hero-compact h1 { font-size: 1.45rem; margin: 0; }
.social-hero-compact .social-hero-copy { margin-top: 0.3rem; }
.social-tabs { position: sticky; top: 0.6rem; z-index: 4; }
</style>
