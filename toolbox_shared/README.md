# 跨工具公共模块（`toolbox_shared`）

本目录存放所有跨工具复用的纯 Python 公共逻辑，根目录不再放置实现模块。调用方统一使用 `from toolbox_shared.<模块> import ...`，工作区路径定位使用 `toolbox_shared.storage.WORKSPACE_ROOT`。

## 模块索引

| 领域 | 模块 | 职责 |
| --- | --- | --- |
| 存储、日志与任务基础 | `storage.py`、`atomic_output.py`、`dates.py`、`china_calendar.py`、`data/`、`log_console.py`、`redaction.py`、`task_cancellation.py`、`task_progress.py` | 托管/开发数据目录映射、原子排他发布、日期解析、2024–2027 官方节假日历、脱敏日志、协作取消与进度回报 |
| 账号、登录与并发隔离 | `credentials.py`、`account_verifier.py`、`auth_loader.py`、`auth_lock.py`、`auth_requests.py`、`browser_runtime.py`、`cli_login.py`、`login_tools.py`、`qingneng_login.py` | 统一清能账号读写、后台校验、按工具隔离的登录态与文件锁、共享请求重试与浏览器运行时解析 |
| Excel 与原生后端适配 | `excel_read.py`、`native_compute.py`、`native_excel.py`、`native_write.py`、`workbook_commit.py`、`workbook_inspection.py` | 与 [native/price-xlsx](../native/price-xlsx/README.md) 通信、流式工作簿检查、写后回读与安全提交/回滚 |
| 市场、清分与日报业务 | `clearing_files.py`、`clearing_layout.py`、`market_contracts.py`、`morning_prices.py`、`morning_weather.py`、`node_prices.py`、`province_excel.py`、`trade_batch.py`、`trade_report.py` | 清分文件日期匹配与表头定位、市场表契约、早报价格/天气抓取、省内表计算、批量交易分析与 HTML 报告 |
| 500kV 断面与拓扑 | `section_schema.py`、`section_topology.py`、`section_basemap.py`、`section_annotation_geometry.py`、`section_prelabel.py`、`section_vision_review.py`、`section_maintenance.py`、`topology_web.py` | 拓扑契约、节点库编辑、底图与标注几何、预标注/视觉校对、检修采集与本地拓扑编辑会话 |
| WPS / 金山文档 | `wps_browser.py`、`wps_config.py`、`wps_paths.py`、`wps_service.py`、`wps_urls.py`、`wps_values.py`、`wps自动/` | 专用 Chrome/CDP 生命周期、配置读写、区域数值映射、在线写入与回读校验 |

更详细的业务边界与回归约定见 [tooling/README.md](../tooling/README.md#模块与发布边界)。
