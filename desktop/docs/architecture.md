# 桌面版两层架构

桌面版由 Tauri + WebView/React 界面外壳与独立 Python 业务服务两层构成，覆盖 16 个业务工具、任务中心、账号管理、运行诊断、日志、每日工作流及 WPS 配置器。仅维护 macOS Apple 芯片版（macOS 14+）。

```text
Tauri + WebView / React 主界面（desktop/src/、desktop/src-tauri/src/）
        ↕ JSON-lines（stdin / stdout）
Python 业务服务（desktop/python/service_bridge.py、电力工具箱/toolbox/service.py）
        ↕ 任务引擎（toolbox/tasks/）、按需工作进程（desktop/python/task_worker.py）
各业务工具脚本 / toolbox_shared/ / 必需的 Node 上传脚本与独立浏览器
```

## 分层职责

- **Tauri + WebView / React 层**（`desktop/src/`、`desktop/src-tauri/`）：负责单实例、系统托盘、窗口生命周期、原生菜单与快捷键、文件拖拽、主题与通知、16 个工具表单与辅助面板渲染，以及向 Python 服务转发业务 RPC。
- **Python 业务服务层**（`desktop/python/service_bridge.py`、`电力工具箱/toolbox/service.py`）：负责工具目录与字段契约、白名单动作校验、任务并发调度、协作取消、事件流与日志缓冲、账号验证、每日工作流检查点、应用内更新检查与补丁下载。
- **业务执行层**（各工具目录、`toolbox_shared/`、`native/price-xlsx/`）：复用原有解析、计算、登录、Excel/WPS 写入、报告生成与上传实现；耗时任务在独立工作进程中执行，避免阻塞服务通信。

## 协议与任务隔离

- Rust 外壳与 Python 服务通过标准输入输出的 JSON-lines 协议通信；启动时校验协议版本，服务端只接受已注册的 `tool_id`、动作与白名单字段，拒绝任意命令执行。
- `start` 请求携带唯一请求标识：相同标识与参数返回已有任务，不同参数复用标识直接报错，避免连接抖动导致重复写入或上传。业务失败不自动重试，日志保留首条有效错误、退出码与脱敏后的 traceback。
- 只读文件检查（如工作簿表名、诊断）在后台线程池并行派发，不阻塞任务状态查询与取消响应。
- 采集、分析类独立进程支持按进程组取消；写入与上传任务沿工作进程传递协作取消信号，在提交前或当前批次结束后收尾退出。
- Node 仅在私有数据批量上传等必需操作中由 `toolbox.runtime.node_executable()` 按需调用；各工具继续使用独立的登录态、锁和浏览器 profile。

## 退出与故障恢复

- 正常退出前先保存完整账号并检查不可中断的写入／上传任务；确认后请求 Python 服务有序退出，再退出外壳。
- 若 Python 后台已异常断连，外壳仍允许直接关闭窗口或 `Cmd+Q` 退出，避免窗口卡死；后台异常不会自动重放写入。
- 发行版启动前由 `prepare_workspace.py` 按发行清单校验托管源码，检测到本地源码修改时停止覆盖并显示启动故障提示，恢复流程见 [startup-recovery.md](startup-recovery.md)。

## 验证入口

- 桌面 Python 服务与更新单测：`.venv/bin/python tooling/run_tests.py --suite desktop`
- 前端单测与构建：`npm --prefix desktop test && npm --prefix desktop run web:build`
- Tauri Rust 单测：`cargo test --manifest-path desktop/src-tauri/Cargo.toml --locked`
- 启动冒烟检查：`TOOLBOX_SMOKE=1 ./00_启动/电力工具箱.command`

源码调试入口为 `00_启动/源码调试版.command`（离线样例加 `--webview-ui-sample`），完整操作与验收记录见 [桌面版说明](../README.md) 与 [docs/README.md](README.md)。
