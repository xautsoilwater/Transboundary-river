#!/bin/bash
DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"

# 检查 8099 端口是否已在监听
if ! lsof -i :8099 -sTCP:LISTEN >/dev/null 2>&1; then
    nohup python3 "$DIR/server.py" >/dev/null 2>&1 &
    sleep 0.8
fi

# 打开默认浏览器 (同时适配 localhost 和 127.0.0.1)
open "http://localhost:8099/index.html"
