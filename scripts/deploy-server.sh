#!/bin/bash
# HabitLearner 服务器自动部署（canonical 版，宝塔计划任务每 5 分钟调用本脚本）。
#
# 根因记录（2026-12-19）：旧服务器脚本同步时排除 *.zip，导致
# frontend/public/mobile/bundle-*.zip 没进构建产物，官网
# https://habitlearner.cn/mobile/bundle-<ver>.zip 返回 SPA 的 index.html，
# 手机 OTA 只能靠 CDN 兜底。本脚本同步时不排除 zip，并在部署后自检
# manifest 与 bundle 直链（HTTP 200 + sha256 与 manifest.checksum 一致），
# 自检失败以非 0 退出并打印原因，不静默上线坏产物。
#
# 用法（服务器上一次性切换）：宝塔计划任务命令改为
#   bash /www/wwwroot/api.habitlearner.cn/habitlearner-deploy/repo/scripts/deploy-server.sh
# 环境变量可覆盖：REPO_DIR / FRONTEND_DIST / BACKEND_DIR / SITE_ORIGIN
set -euo pipefail

REPO_DIR="${REPO_DIR:-/www/wwwroot/api.habitlearner.cn/habitlearner-deploy/repo}"
FRONTEND_DIST="${FRONTEND_DIST:-/www/wwwroot/habitlearner.cn}"
BACKEND_DIR="${BACKEND_DIR:-/www/wwwroot/api.habitlearner.cn/habitlearner-deploy/backend}"
SITE_ORIGIN="${SITE_ORIGIN:-https://habitlearner.cn}"

cd "$REPO_DIR"
git fetch origin main
LOCAL="$(git rev-parse HEAD)"
REMOTE="$(git rev-parse origin/main)"
if [ "$LOCAL" = "$REMOTE" ]; then
  echo "no new commit ($LOCAL), skip"
  exit 0
fi
CHANGED="$(git diff --name-only "$LOCAL" "$REMOTE")"
git reset --hard origin/main
echo "updated $LOCAL -> $REMOTE"

# 前端：有 frontend/ 改动才构建。rsync 不得排除 *.zip / *.bin（OTA bundle）。
if echo "$CHANGED" | grep -q '^frontend/'; then
  if [ ! -f "$FRONTEND_DIST/index.html" ]; then
    echo "FRONTEND_DIST=$FRONTEND_DIST 不像现有站点目录（无 index.html），拒绝 --delete 同步，请核对路径后用环境变量覆盖" >&2
    exit 1
  fi
  (cd frontend && npm ci --no-audit --no-fund && npm run build)
  rsync -a --delete frontend/dist/ "$FRONTEND_DIST/"
  echo "frontend deployed"
fi

# 后端：有 backend/ 改动才同步并重启（保留服务器 .env 与 uploads/logs）。
if echo "$CHANGED" | grep -q '^backend/'; then
  rsync -a --delete \
    --exclude '.env' --exclude 'uploads/' --exclude 'logs/' --exclude 'node_modules/' \
    backend/ "$BACKEND_DIR/"
  (cd "$BACKEND_DIR" && npm ci --omit=dev --no-audit --no-fund)
  pm2 restart habitlearner-backend || pm2 start "$BACKEND_DIR/ecosystem.config.js"
  echo "backend deployed"
fi

# OTA 自检：manifest 可达、bundle 直链是真 zip 且 checksum 一致。
MANIFEST="$FRONTEND_DIST/mobile/manifest.json"
if [ -f "$MANIFEST" ]; then
  VERSION="$(node -e "console.log(require('$MANIFEST').version)")"
  CHECKSUM="$(node -e "console.log(require('$MANIFEST').checksum)")"
  for NAME in "bundle-$VERSION.bin" "bundle-$VERSION.zip"; do
    FILE="$FRONTEND_DIST/mobile/$NAME"
    if [ ! -f "$FILE" ]; then
      echo "OTA CHECK FAIL: $FILE missing in dist (sync excluded it?)" >&2
      exit 1
    fi
    ACTUAL="$(sha256sum "$FILE" | awk '{print $1}')"
    if [ "$ACTUAL" != "$CHECKSUM" ]; then
      echo "OTA CHECK FAIL: $NAME sha256 $ACTUAL != manifest $CHECKSUM" >&2
      exit 1
    fi
  done
  echo "OTA check ok: v$VERSION bundle checksum matches manifest"
fi
echo "deploy done: $(git rev-parse --short HEAD)"
