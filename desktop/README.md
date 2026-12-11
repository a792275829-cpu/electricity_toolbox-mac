# Tauri 桌面版

桌面版采用两层架构（仅维护 macOS 14+ Apple 芯片版），目录与故障恢复规范见 [桌面文档索引](docs/README.md)：

```text
Tauri + WebView / React 主界面（desktop/src/、desktop/src-tauri/src/）
        ↕ JSON-lines（stdin / stdout，启动校验协议版本）
Python 业务服务（desktop/python/service_bridge.py、电力工具箱/toolbox/service.py）
        ↕ 任务引擎（toolbox/tasks/）、按需工作进程（desktop/python/task_worker.py）
各业务工具脚本 / toolbox_shared/ / 按需调用的 Node 上传脚本与独立浏览器
```

- **协议与隔离**：服务端仅接受白名单 `tool_id`、动作与字段；`start` 请求按唯一标识防重放，失败不自动重试并保留首条有效错误、退出码与脱敏 traceback；只读检查在后台线程池派发，不阻塞状态与取消响应；采集/分析支持进程组取消，写入/上传走协作取消。
- **退出与保护**：正常退出前保存账号并检查不可中断的写入/上传任务；若 Python 后台已断连，外壳仍允许直接关闭或 `Cmd+Q` 退出。发行版启动前由 `prepare_workspace.py` 按清单校验托管源码，检测到本地修改时停止覆盖，恢复流程见 [启动故障恢复](docs/startup-recovery.md)。

## 日常操作

- **快捷键**：`⌘K` 打开命令面板（切工具、看说明、查更新、开每日工作流），`⌘Enter` 执行主操作，`⌘.` 开合辅助面板。
- **拖拽与文件记忆**：支持从 Finder 拖入文件填写参数；文件选择按字段保存在本机数据目录并重启回填（私有数据批量上传每次重选）。
- **任务与外观**：任务中心最新置顶，支持单次产物/日志查看、按原参数重试与清空本次终态记录；窗口失焦完成时发 macOS 通知；深色模式跟随系统。
- **每日工作流**：以基准日 `D` 自动匹配下载目录的 `D`/`D-1`/`D-2` 清分文件，顺序编排 8 个高频工具；涉及覆盖、写表或上传时逐项确认，支持跳过、关闭面板后台继续及失败后断点续跑。
- **日志与日期**：每页可筛选/复制/保存近期日志；日期框支持日历弹层、手填与键盘方向键/`Page Up`/`Page Down` 选择。

## 源码调试与验证模式

首次开发需 Node 22、Rust stable 与 Xcode Command Line Tools（启动器按需初始化 `.venv` 与 `npm ci`）。修改 Rust 价格后端后先跑 `.venv/bin/python native/price-xlsx/build.py`；禁止向正式版 `app/` 或 `.app` 复制调试代码。

```bash
# 真实业务模式（默认进入 WPS 写入工具）
./00_启动/源码调试版.command
# 离线验收模式（仅允许运行最多 3 天的上网电量样例，不联网、不上传）
./00_启动/源码调试版.command --webview-ui-sample
# 单页导出试点模式（仅 debug 构建）
./00_启动/Tauri开发版.command --webview-pilot
```

- 调试模式数据隔离在 `~/Library/Application Support/com.electricity.toolbox/development/data/`（按 `webview-ui` / `webview-ui-sample` / `webview-pilot` 分目录），不触碰正式版账号与浏览器状态。
- 右下角“重启源码版”会先保存账号并检查运行中任务与未应用的接线图编辑再重启；离线样例与真实模式不可混用，切换前先退出旧窗口。
- 正式版如遇“检测到本地源码修改”，按 [启动故障恢复](docs/startup-recovery.md) 处理。

### macOS AX 自动化验收

需控制端具备辅助功能权限，仅操作离线样例窗口（不通过 DOM 注入替代系统操作）：

```bash
# 完整 16 页离线样例验收（先启动 --webview-ui-sample）
.venv/bin/python tooling/webview_ui_audit.py --pid <logs/webview-ui-process.json 中的 ui_pid>
# 导出页试点验收（先启动 --webview-pilot）
.venv/bin/python tooling/webview_accessibility_audit.py
```

## 构建、发布与应用内更新

本地构建命令、资源包裁剪、GitHub Actions 正式发布步骤、增量补丁策略与体积测量均统一维护在 [打包与发布说明](../packaging/tauri/README.md)。

- 发行版仅分发 Apple 芯片 DMG、`.dmg.sha256`、`update-manifest.json` 与 `.patch.tar.xz`（内置 Python 3.11、Node 22、Playwright 与 Chromium），采用 ad-hoc 签名，首次打开可能需在系统“隐私与安全性”允许。
- 启动或手动检查更新时请求 GitHub `/releases/latest`（遇 403/429 自动回退正式版页面检测，无需客户端令牌），自动选择总下载量最小的升级路径；补丁不适用、旧应用被改或校验失败时自动回退完整 DMG（取消不回退）。

## 数据、安装与更新行为

### 数据目录

用户目录位于 `~/Library/Application Support/com.electricity.toolbox/`，分 `app/`（清单托管源码）、`data/`（账号、各工具独立 profile/总表/输出）、`samples/`、`state/`、`backups/`、`logs/`、`cache/`，详见 [目录约定](docs/directory-layout.md)。WPS 默认的 3 项配置及 39 个写入区域来自 `wps自动/wps_excel_to_kdocs_config.defaults.json`，升级保留用户本机配置。

### 首次安装与旧版迁移

打开 DMG，退出正在运行的旧工具箱，双击“安装到我的应用程序.command”（或手动拖入 `~/Applications`）。安装器安装到 `~/Applications/电力工具箱.app`、验签并自动启动，无需管理员权限；替换失败自动回滚。旧 PKG 版迁移一次即可保留原用户数据目录，确认正常后可手动删除 `/Applications` 旧副本并更新 Dock 快捷方式。

### DMG 更新行为

点击“开始更新”后自动保存账号并阻止新任务，后台下载增量补丁或完整 DMG 并核对大小、SHA-256、镜像完整性、应用标识、版本与签名；校验通过后由独立安装进程等待旧进程退出，再替换 `~/Applications/电力工具箱.app` 并重启，全程保留配置、登录态与业务数据（0.1.12 及更早版本需按旧提示升级一次）。

## 验证

```sh
.venv/bin/python tooling/run_tests.py --suite desktop
cargo test --manifest-path desktop/src-tauri/Cargo.toml --locked
npm --prefix desktop test && npm --prefix desktop run web:build
TOOLBOX_SMOKE=1 ./00_启动/电力工具箱.command
```

真实取数、登录、Excel/WPS 写入、上传及跨 Mac 安装/更新须在目标环境与有效账号下业务验收；自动测试不向生产网站写入数据。
