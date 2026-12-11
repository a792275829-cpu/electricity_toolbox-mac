# 桌面端工程文档索引

桌面端日常操作与开发入口见 [../README.md](../README.md)，打包与发布细则见 [../../packaging/tauri/README.md](../../packaging/tauri/README.md)。

## 现行规范

| 文档 | 内容 | 状态 |
| --- | --- | --- |
| [architecture.md](architecture.md) | Tauri + WebView/React 与 Python 业务服务两层架构 | 现行规范 |
| [directory-layout.md](directory-layout.md) | 源码工程布局、用户运行目录 v2 与兼容迁移规则 | 现行规范 |
| [startup-recovery.md](startup-recovery.md) | 启动源码冲突故障记录、人工恢复流程与后续改进要求 | 现行规范（含 2026-11-02 故障记录） |

## 历史验收记录

以下文档记录 2026-11-17 WebView 迁移阶段的专项验收快照，仅供追溯边界与验证方法，不作为当前全量能力承诺：

| 文档 | 内容 | 状态与失效提示 |
| --- | --- | --- |
| [2026-11-17-webview-ui.md](2026-11-17-webview-ui.md) | 16 页 WebView 界面与离线 AX 验收记录 | 历史验收快照（当时对照旧版基线） |
| [2026-11-17-webview-accessibility.md](2026-11-17-webview-accessibility.md) | 导出页试点（`--webview-pilot`）macOS AX 测量记录 | 历史验收快照，仅覆盖单页试点 |
| [2026-11-17-webview-business.md](2026-11-17-webview-business.md) | 真实抓取、PDF、交易副本写入与 WPS 读取抽样记录 | 历史验收快照，不替代最新回归 |
| [2026-11-17-webview-business-coverage.md](2026-11-17-webview-business-coverage.md) | 16 业务 / 36 操作接入覆盖清单 | 历史覆盖基线，后续新增动作以 `service_catalog.py` 为准 |
