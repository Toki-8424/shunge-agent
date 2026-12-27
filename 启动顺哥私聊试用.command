#!/bin/bash
set +x
set -eu
set -o pipefail
[[ -t 0 && -t 1 && -t 2 ]] || exit 1
cd -- "$(dirname -- "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
command -v node >/dev/null || { printf '请先安装 Node.js 22。\n'; exit 1; }
printf '请确认旧版和其他试用窗口均已关闭。未关闭请按 Ctrl+C，已关闭请按回车。\n'
IFS= read -r
token="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("hex"))')"
trap 'unset token; printf "\033[2J\033[3J\033[H试用窗口已关闭。\n"' EXIT
printf '看到连接就绪后，5 分钟内复制下一行，只私聊发给顺哥，不要发群或截图。\n帮我做一张招生直播海报 试用#%s\n\n私聊发送「结束试用」或在本机按 Ctrl+C 退出。\n' "$token"
printf '%s\n' "$token" | node trial/gateway.js --live
