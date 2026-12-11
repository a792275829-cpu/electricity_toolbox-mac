# 维护与验证入口

本仓库保留各工具独立入口，不要求将整个工作区安装为单一 Python 包。跨工具公共模块索引见 [toolbox_shared/README.md](../toolbox_shared/README.md)，共享 Rust Excel 后端见 [native/price-xlsx/README.md](../native/price-xlsx/README.md)。

## 环境与测试

- **初始化**：运行 `./setup_macos.command`（根目录 `.venv` + Python 3.11），依赖版本与哈希唯一来源为 `packaging/tauri/requirements-macos.lock`。Node 仅作用于需要它的子工具。
- **完整验证（与 CI 一致）**：
  ```bash
  .venv/bin/python native/price-xlsx/build.py
  .venv/bin/python tooling/run_tests.py --native --report logs/tests.json
  ```
- **针对性验证**：加 `--suite <套件> --pattern 'test_*.py'`，可选套件：`toolbox`、`desktop`、`section`、`trade`、`morning`、`wind`、`spot`、`group`、`transaction`、`report`、`forecast`、`maintenance`。新增测试目录须登记到 `SUITES`。
- **日报真实 PDF 回读**：`TOOLBOX_REPORT_PDF_E2E=1 .venv/bin/python tooling/run_tests.py --native --suite toolbox --pattern test_market_report_manual.py`（文本断言先做 Unicode NFKC 归一化）。
- **执行隔离**：每个测试模块独立进程与临时数据目录，默认超时 180 秒（超时终止进程组），无用例视为失败，结果 JSON 每模块原子写入。
- **更新依赖**：重新生成并审查锁文件，执行初始化、全量测试与启动器 smoke；涉及 openpyxl 时须保留私有接口兼容与 Excel 写入/格式/公式回读测试。

## 工作区清理与日志归档

- **清理产物**：`.venv/bin/python tooling/clean_workspace.py`（默认干跑，确认后加 `--apply`）。`dist/` 按白名单仅保留最新 `--keep`（默认 2）个安装包及 `.sha256`、`updates/`、`tauri-build/`、`*.zip`；另清 `desktop/src-tauri/target` 与非复用 `payload/`（`--drop-runtime` 连运行时一起删，`--keep-build` 仅清 `dist/` 残留）。
- **归档 `logs/`**：`clean_workspace.py --archive-logs`（干跑）将一次性验证报告与旧 `release-v*` 移入 `logs/release-archive/`，保留 `tests.json`、`ci-tests.json` 与最新 `--keep-release` 个发布目录。

## 模块与发布边界

- **导入与隔离**：稳定公共逻辑统一放 `toolbox_shared/` 并正常导入，保持类/锁的唯一身份；`runtime.load_module` 仅作旧独立脚本适配，严禁将 `.venv` 中的 NumPy/pandas 等依赖当工具本地模块清理。
- **路由与契约**：桌面业务通过显式 `tool_id`、动作白名单与 `page_contracts.py` 路由；市场表字段顺序、工作表与 `D`/`D-1`/`D-2`/`D-6` 口径由 `toolbox_shared/market_contracts.py` 与快照 `tooling/fixtures/market_contract.json` 固定。
- **原子发布与错误元数据**：新文件优先经 macOS `renamex_np(RENAME_EXCL)`（或硬链接回退）排他发布，禁止先检查后替换的竞态；任务失败附带结构化 `error_detail`（错误码、工具、动作、阶段、异常类型、退出码）。
- **登录与资源边界**：清能登录检测仅在双状态接口均不可达时补一次只读检测，禁打含 Cookie 的原始请求日志；500kV 检修独占 `500kV断面分析/local_data/检修登录/`；发行源码过滤包含 `toolbox_shared/`、`maintenance_view.js/css` 及新增模块。
- **macOS 辅助功能审计**：`tooling/webview_accessibility_audit.py` 与 `tooling/webview_ui_audit.py` 经 Swift AX 客户端直接操作独立 Tauri 窗口并回读工作簿，用法见 [桌面版说明](../desktop/README.md)。

## 更新兼容矩阵

| 场景 | 预期路径 | 自动验证 |
| --- | --- | --- |
| 同主次版本内最近三版 → 新版 | 校验后还原临时应用 | 合成应用逐版还原并比对清单与安装器 |
| 多步路径小于直达 | 选总下载量最小路径 | 最短路、直达、多步与完整包比较 |
| 跨主/次版本、未知协议、本地改动或补丁损坏 | 自动回退完整 DMG | 生产端拒绝与消费端回退测试 |
| 用户取消 | 结束更新（不回退） | 取消路径单测 |
| 安装或启动失败 | 恢复旧版 | 自动安装与回滚隔离测试 |

正式发布前仍须从最近三个正式版应用副本实际还原并核对文件、权限、符号链接与签名；重大更新用 `--full-only`。

## 安装包性能对比

`tooling/benchmark_installer.py` 在同一台 Mac 串行交替对比两份 `.app` 的 9 类离线场景（预热后默认 7 轮，含导入、Excel 写读、预测模型、浏览器/PDF/Node）：

```sh
.venv/bin/python tooling/benchmark_installer.py \
  --before '/绝对路径/裁剪前.app' --after '/绝对路径/裁剪后.app' \
  --output '/绝对路径/新的结果目录' --repeats 7 --isolate-bytecode-cache
```

输出目录须不存在且位于应用包外；`--isolate-bytecode-cache` 隔离 `.pyc` 缓存；结果原子保存耗时、进程树 RSS、macOS 物理内存账本峰值、输出一致性摘要与 bootstrap 区间。该脚本仅用于开发验证，不入发行 payload。
