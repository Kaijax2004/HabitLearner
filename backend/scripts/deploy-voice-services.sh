#!/bin/bash
# 自托管语音服务一键部署（宝塔终端 root 执行）
# 1) hl-asr：SenseVoiceSmall int8 转写容器（node:20-slim glibc，4 线程，限 900MB）
# 2) hl-voice-llm：Qwen3.5-2B Q4_K_M 润色容器（llama.cpp，6 线程，限 2.6GB）
# 两者只做语音转写+润色，不做对话/计划；接入后端 .env 后重建 backend。
set -euo pipefail

DEPLOY_DIR=/www/wwwroot/api.habitlearner.cn/habitlearner-deploy
ASR_MODEL_DIR=/www/wwwroot/voice-asr-models
LLM_MODEL_DIR=/www/wwwroot/voice-llm-models
LLM_FILE=Qwen3.5-2B-Q4_K_M.gguf

echo "== 资源 =="; free -m | head -2; nproc; df -h /www | tail -1
mkdir -p "$ASR_MODEL_DIR" "$LLM_MODEL_DIR"

echo "== SenseVoice 模型 =="
if [ ! -s "$ASR_MODEL_DIR/model.int8.onnx" ]; then
  # 优先复用后端已下载的模型（uploads/asr-model 宿主机路径）
  FOUND=$(find /www/wwwroot -path '*uploads/asr-model/model.int8.onnx' -size +200M 2>/dev/null | head -1 || true)
  if [ -n "${FOUND:-}" ]; then
    cp "$(dirname "$FOUND")/model.int8.onnx" "$(dirname "$FOUND")/tokens.txt" "$ASR_MODEL_DIR/"
    echo "复用已下载模型: $FOUND"
  else
    cd /tmp
    curl -L --fail --retry 3 -o asr.tar.bz2 \
      "https://gh-proxy.com/https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17.tar.bz2"
    tar xjf asr.tar.bz2
    cp sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17/model.int8.onnx \
       sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17/tokens.txt "$ASR_MODEL_DIR/"
    rm -rf asr.tar.bz2 sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17
  fi
fi
ls -lh "$ASR_MODEL_DIR"

echo "== Qwen 润色模型 =="
if [ ! -s "$LLM_MODEL_DIR/$LLM_FILE" ] || [ "$(stat -c%s "$LLM_MODEL_DIR/$LLM_FILE")" -lt 1000000000 ]; then
  ok=0
  for url in \
    "https://hf-mirror.com/jc-builds/Qwen3.5-2B-Q4_K_M-GGUF/resolve/main/Qwen3.5-2B-Q4_K_M.gguf" \
    "https://huggingface.co/jc-builds/Qwen3.5-2B-Q4_K_M-GGUF/resolve/main/Qwen3.5-2B-Q4_K_M.gguf"; do
    echo "try $url"
    if curl -L --fail --retry 3 -C - -o "$LLM_MODEL_DIR/$LLM_FILE.part" "$url"; then ok=1; break; fi
  done
  [ "$ok" = 1 ] || { echo "Qwen 模型下载失败"; exit 1; }
  mv "$LLM_MODEL_DIR/$LLM_FILE.part" "$LLM_MODEL_DIR/$LLM_FILE"
fi
ls -lh "$LLM_MODEL_DIR/$LLM_FILE"

echo "== 后端容器与网络 =="
BACKEND=$(docker ps --format '{{.Names}} {{.Ports}}' | awk '/18080/ {print $1; exit}')
[ -z "${BACKEND:-}" ] && BACKEND=$(docker ps --format '{{.Names}}' | grep -iE 'backend|habitlearner' | head -1 || true)
echo "backend: ${BACKEND:-未知}"
NETWORK=""
[ -n "${BACKEND:-}" ] && NETWORK=$(docker inspect "$BACKEND" --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}}{{end}}' | head -1)
echo "network: ${NETWORK:-bridge}"
NET_ARGS=()
if [ -n "${NETWORK:-}" ] && [ "$NETWORK" != "bridge" ]; then NET_ARGS=(--network "$NETWORK"); fi

echo "== 启动 hl-asr =="
docker rm -f hl-asr >/dev/null 2>&1 || true
docker run -d --name hl-asr --restart unless-stopped \
  "${NET_ARGS[@]}" --cpus 4 --memory 900m --memory-swap 900m \
  -p 127.0.0.1:18081:8080 \
  -v "$ASR_MODEL_DIR:/models:ro" \
  -v "$DEPLOY_DIR/backend/scripts/asr-server.js:/app/asr-server.js:ro" \
  -w /app node:20-slim \
  sh -c "npm init -y >/dev/null 2>&1 && npm i sherpa-onnx-node@2.0.4 --no-audit --no-fund && node asr-server.js"

echo "== 启动 hl-voice-llm =="
docker rm -f hl-voice-llm >/dev/null 2>&1 || true
docker run -d --name hl-voice-llm --restart unless-stopped \
  "${NET_ARGS[@]}" --cpus 6 --memory 2600m --memory-swap 2600m \
  -p 127.0.0.1:18082:8080 \
  -v "$LLM_MODEL_DIR:/models:ro" \
  ghcr.io/ggml-org/llama.cpp:server \
  -m "/models/$LLM_FILE" --host 0.0.0.0 --port 8080 \
  -c 2048 --parallel 1 --threads 6 --threads-batch 6 -b 1024 -ub 1024 --alias qwen3.5-2b

echo "== 等待健康 =="
for i in $(seq 1 72); do
  a=$(curl -s --max-time 3 http://127.0.0.1:18081/health || true)
  l=$(curl -s --max-time 3 http://127.0.0.1:18082/health || true)
  echo "asr=$a llm=$l"
  if echo "$a" | grep -q '"status"' && echo "$l" | grep -q '"status"'; then break; fi
  sleep 5
  [ "$i" = 72 ] && { docker logs --tail 30 hl-asr; docker logs --tail 30 hl-voice-llm; exit 1; }
done

echo "== 润色实测 =="
time curl -s --max-time 120 http://127.0.0.1:18082/v1/chat/completions \
  -H 'Content-Type: application/json' \
  -d '{"model":"qwen3.5-2b","temperature":0,"max_tokens":300,"enable_thinking":false,"chat_template_kwargs":{"enable_thinking":false},"messages":[{"role":"system","content":"把用户口述整理成精简成文：去语气词口头禅重复，保留全部事实，只输出整理后文字。"},{"role":"user","content":"嗯那个就是说我明天早上啊要去公司开会然后呢记得带上电脑还有那个合同也要带"}]}'
echo
docker stats --no-stream hl-asr hl-voice-llm

echo "== 后端接入 =="
cd "$DEPLOY_DIR"
touch .env
grep -vE '^(ASR_SERVICE_URL|VOICE_POLISH_LLM_URL)=' .env > .env.tmp && mv .env.tmp .env
if [ -n "${NETWORK:-}" ] && [ "$NETWORK" != "bridge" ]; then
  echo "ASR_SERVICE_URL=http://hl-asr:8080" >> .env
  echo "VOICE_POLISH_LLM_URL=http://hl-voice-llm:8080/v1" >> .env
else
  echo "ASR_SERVICE_URL=http://host.docker.internal:18081" >> .env
  echo "VOICE_POLISH_LLM_URL=http://host.docker.internal:18082/v1" >> .env
  echo "警告: 默认 bridge，需确认后端容器 host.docker.internal 可达"
fi
docker compose config --services
docker compose up -d backend || docker compose up -d
sleep 8
curl -s --max-time 15 https://api.habitlearner.cn/api/health; echo
echo "== 完成 =="
