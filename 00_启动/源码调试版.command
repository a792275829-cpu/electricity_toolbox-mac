#!/bin/zsh
set -euo pipefail

launcher_dir=${0:A:h}

case "${1:-}" in
  "")
    exec "$launcher_dir/Tauri开发版.command" --webview-ui
    ;;
  --webview-ui-sample)
    exec "$launcher_dir/Tauri开发版.command" --webview-ui-sample
    ;;
  *)
    print -u2 -r -- '用法：源码调试版.command [--webview-ui-sample]'
    exit 2
    ;;
esac
