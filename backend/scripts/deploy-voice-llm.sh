#!/bin/bash
# 自托管语音润色小模型部署（只做语音转写润色精简，不做对话/计划）
# Qwen3.5-2B Q4_K_M + llama.cpp server，限 4 线程 / 2.6GB 内存 / 并发 1，
# 与 SenseVoice 转写（后端进程内，2 线程，约 400MB）共存，不挤 MySQL。
# 在宝塔终端以 root 执行：bash deploy-voice-llm.sh
set -euo pipefail

MODEL_DIR=/www/wwwroot/voice-llm-models
MODEL_FILE=Qwen3.5-2B-Q4_K_M.gguf
MODEL_URLS=(
  "https://hf-mirror.com/jc-builds/Qwen3.5-2B-Q4_K_M-GGUF/resolve/main/Qwen3.5-2B-Q4_K_M.gguf"
  "https://huggingface.co/jc-builds/Qwen3.5-2B-Q4_K_M-GGUF/resolve/main/Qwen3.5-2B-Q4_K_M.gguf"
)
DEPLOY_DIR=/www/wwwroot/api.habitlearner.cn/habitlearner-deploy

echo "== 服务器资源 =="
free -m | head -2
nproc
df -h /www | tail -1

mkdir -p "$MODEL_DIR"
if [ ! -s "$MODEL_DIR/$MODEL_FILE" ] || [ "$(stat -c%s "$MODEL_DIR/$MODEL_FILE")" -lt 1000000000 ]; then
  echo "== 下载模型（约 1.28GB）=="
  ok=0
  for url in "${MODEL_URLS[@]}"; do
    echo "try $url"
    if curl -L --fail --retry 3 -C - -o "$MODEL_DIR/$MODEL_FILE.part" "$url"; then ok=1; break; fi
  done
  [ "$ok" = 1 ] || { echo "模型下载失败"; exit 1; }
  mv "$MODEL_DIR/$MODEL_FILE.part" "$MODEL_DIR/$MODEL_FILE"
fi
ls -lh "$MODEL_DIR/$MODEL_FILE"

echo "== 找后端容器与网络 =="
BACKEND=$(docker ps --format '{{.Names}} {{.Ports}}' | awk '/18080/ {print $1; exit}')
if [ -z "${BACKEND:-}" ]; then
  BACKEND=$(docker ps --format '{{.Names}}' | grep -iE 'backend|habitlearner' | head -1 || true)
fi
echo "backend container: ${BACKEND:-未知}"
NETWORK=""
if [ -n "${BACKEND:-}" ]; then
  NETWORK=$(docker inspect "$BACKEND" --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}}{{end}}' | head -1)
fi
echo "network: ${NETWORK:-默认 bridge}"

echo "== 启动 llama.cpp 容器 =="
docker rm -f hl-voice-llm >/dev/null 2>&1 || true
NET_ARGS=()
if [ -n "${NETWORK:-}" ] && [ "$NETWORK" != "bridge" ]; then NET_ARGS=(--network "$NETWORK"); fi
docker run -d --name hl-voice-llm --restart unless-stopped \
  "${NET_ARGS[@]}" \
  --cpus 4 --memory 2600m --memory-swap 2600m \
  -p 127.0.0.1:18082:8080 \
  -v "$MODEL_DIR:/models:ro" \
  ghcr.io/ggml-org/llama.cpp:server \
  -m "/models/$MODEL_FILE" \
  --host 0.0.0.0 --port 8080 \
  -c 4096 --parallel 1 --threads 4 --threads-batch 4 \
  --alias qwen3.5-2b

echo "== 等待健康 =="
for i in $(seq 1 60); do
  if curl -s --max-time 3 http://127.0.0.1:18082/health | grep -q '"status"'; then
    curl -s http://127.0.0.1:18082/health; echo; break
  fi
  sleep 5
  [ "$i" = 60 ] && { echo "llama.cpp 未就绪，看日志:"; docker logs --tail 50 hl-voice-llm; exit 1; }
done

echo "== 润色实测 =="
time curl -s --max-time 120 http://127.0.0.1:18082/v1/chat/completions \
  -H 'Content-Type: application/json' \
  -d '{"model":"qwen3.5-2b","temperature":0.2,"max_tokens":300,"messages":[{"role":"system","content":"把用户口述整理成精简成文：去语气词口头禅重复，保留全部事实，只输出整理后文字。"},{"role":"user","content":"嗯那个就是说我明天早上啊要去公司开会然后呢记得带上电脑还有那个合同也要带"}]}'
echo
docker stats --no-stream hl-voice-llm

echo "== 后端接入 =="
cd "$DEPLOY_DIR"
touch .env
grep -v '^VOICE_POLISH_LLM_URL=' .env > .env.tmp && mv .env.tmp .env
if [ -n "${NETWORK:-}" ] && [ "$NETWORK" != "bridge" ]; then
  echo "VOICE_POLISH_LLM_URL=http://hl-voice-llm:8080/v1" >> .env
else
  echo "VOICE_POLISH_LLM_URL=http://host.docker.internal:18082/v1" >> .env
  echo "警告: 后端在默认 bridge，需确认容器内 host.docker.internal 可达"
fi
docker compose config --services
docker compose up -d backend || docker compose up -d
sleep 8
curl -s --max-time 15 https://api.habitlearner.cn/api/health; echo
echo "== 完成 =="
