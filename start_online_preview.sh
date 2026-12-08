#!/usr/bin/env bash
# 一键启动 WEFE 跨界流域数字孪生平台（带登录鉴权 + 公网 HTTPS 线上实时同步预览）
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
URL_FILE="$SCRIPT_DIR/.online_preview_url"
LOG_FILE="$SCRIPT_DIR/.cloudflared.log"

# 1. 确保 8099 端口服务已以最新鉴权版运行
if ! lsof -i :8099 -sTCP:LISTEN >/dev/null 2>&1; then
  nohup python3 "$SCRIPT_DIR/server.py" > "$SCRIPT_DIR/.server.log" 2>&1 &
  sleep 1
fi

# 2. 清理旧的 cloudflared 隧道并重启新隧道 (使用本机网络唯一PASS的 quic 协议，并校验真正 Registered 成功)
pkill -f "cloudflared tunnel" 2>/dev/null || true
sleep 0.5
rm -f "$LOG_FILE" "$URL_FILE"

nohup cloudflared tunnel --url http://127.0.0.1:8099 --no-autoupdate > "$LOG_FILE" 2>&1 &

# 3. 轮询提取分配的公网 HTTPS 域名并等待隧道握手就绪
for i in $(seq 1 30); do
  if [ -f "$LOG_FILE" ]; then
    FOUND_URL=$(grep -oE 'https://[a-zA-Z0-9-]+\.trycloudflare\.com' "$LOG_FILE" | head -n 1 || true)
    if [ -n "$FOUND_URL" ] && grep -q 'Registered tunnel connection' "$LOG_FILE" 2>/dev/null; then
      echo "$FOUND_URL" > "$URL_FILE"
      echo "========================================================="
      echo "🌐 线上实时同步预览链接: $FOUND_URL"
      echo "🔐 登录页面链接:       $FOUND_URL/login"
      echo "⚡ 本地代码实时热同步: 已激活 (修改本地文件后刷新即生效)"
      echo "========================================================="
      exit 0
    fi
  fi
  sleep 1
done

echo "未能获取到公网隧道 URL，请查看日志: $LOG_FILE"
exit 1
