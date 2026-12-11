# Rust Excel 与计算后端

共享二进制 `toolbox-price-xlsx` 供 500kV 清洗/拓扑出图、电量汇总、市场日报复盘与补录校验、预测总表读写、收益统计局部检查、WPS 公式缓存扫描与运行日报 PDF 解混使用。源码构建：

```bash
.venv/bin/python native/price-xlsx/build.py
```

发行版随包携带已编译后端，运行端无需安装 Rust/Cargo。Python 适配层位于 `toolbox_shared/native_excel.py`、`native_write.py`、`native_compute.py`、`workbook_inspection.py`。

## 核心操作

| 操作 | 消费者 | 要点 |
| --- | --- | --- |
| `read` / `write` / `read_topology` | 500kV 清洗与拓扑编辑 | 保留有效区起始行偏移与列位置；500kV 节点索引维持“精确优先、最长名优先” |
| `read_cells` / `read_cells_many` | 电量汇总、市场日报机组复盘 | 单进程批量只读值与数字格式（保留 1900/1904 日期、时间、公式缓存、大整数文本）；完整样式仍由 openpyxl 处理 |
| `read_frame` / `write_frame` | 广东电价预测总表 | 精简协议跳过普通单元格样式，按逐行临时文件流式写出 `sheetData` XML，压缩包与样式表仍由 openpyxl 生成 |
| `wps_url_choices` / `wps_formula_caches` | WPS 写入工具 | 展示 `网址（表格名称）` 且不截断含括号标题；流式检查选区缺失公式缓存 |
| `market_manual` | 南方分公司市场日报 | 36 格补录校验、来源优先级（网站 > 手填 > 工作簿）、煤气机台数合并与增减计算 |
| PDF 解混与覆盖率计算 | 广东运行日报 PDF 解析 | 单作用域复用有界子进程，uint8/float64 传输，保留原色相、噪声排除与容量校准规则 |
| 流式局部检查与写后校验 | 功率调整收益统计表 | `toolbox_shared/workbook_inspection.py` 流式仅留 A/B/C/J–N 列，遇复杂合并自动回退完整工作簿 |

## 环境变量开关

| 变量 | 可选值（默认） | 作用 |
| --- | --- | --- |
| `TOOLBOX_XLSX_BACKEND` | `auto` / `rust` / `python`（`auto`） | 控制通用 Excel 原生读写；`rust` 缺失或失败即报错供验收 |
| `TOOLBOX_500KV_BACKEND` | `auto` / `rust` / `python`（`auto`） | 500kV 清洗与拓扑读取独立开关 |
| `TOOLBOX_COMPUTE_BACKEND` | `auto` / `rust` / `python`（`auto`） | 控制运行日报 PDF 颜色解混后端 |
| `TOOLBOX_FEATURE_BACKEND` | `auto` / `python`（`auto`） | 控制电价预测分组 rolling 与批量外生特征优化 |
| `TOOLBOX_BENEFIT_INSPECT_BACKEND` | `auto` / `full` / `stream`（`auto`） | 控制收益统计检查阶段局部流式读取 |
| `TOOLBOX_BENEFIT_VERIFY_BACKEND` | `auto` / `full` / `stream`（`auto`） | 控制收益统计写后校验阶段局部读取 |
| `TOOLBOX_FRAME_TRANSPORT` | `file` / `pipe`（`file`） | `read_frame` JSON 传输方式，默认经临时文件减少整表复制 |
| `TOOLBOX_FORECAST_MERGE` | `incremental` / `full`（`incremental`） | 预测总表仅对受影响键做增量合并，键异常时自动回退全量 |
| `TOOLBOX_EXCEL_SESSION` | `auto` / `oneshot` / `session`（`auto`） | 重复来源交易报告批次复用原生进程与只读缓存（上限 4 项 / 16 MiB） |

交易系统信息尾部检查默认 `native_in_auto=False`（走 Python 读取，严格 `rust` 模式可对比）；现货价格公式回读保持完整读取。

## 验证与基准对比

```bash
# Rust 单测与 Python 适配回归
cargo test --manifest-path native/price-xlsx/Cargo.toml --locked
cd 电力工具箱 && TOOLBOX_XLSX_BACKEND=rust PYTHONPATH=.. ../.venv/bin/python -m unittest discover -s tests -p test_native_excel.py -v
```

离线基准对比脚本（所有输出仅写临时目录，不联网、不改原始输入）：

- `benchmark_consumers.py`：对比电量汇总与市场日报机组复盘读取/导出；
- `benchmark_updates.py` / `benchmark_hotspots.py` / `benchmark_remaining.py` / `benchmark_inspection.py` / `benchmark_all_trials.py`：传入 `--baseline-dir` 快照目录与本地样本，核对 DataFrame/HTML/XLSX 字节一致性与耗时/RSS。
