# 四项性能试验（2026-10-21）

状态：历史基准快照（2026-10-21），仅供追溯当时优化依据；现行开关与行为见 [../README.md](../README.md)。

## 试验项

- 收益写后校验仅保留实际写入的 C/J–N 单元格，继续核对值、数字格式和规范化样式编号（`TOOLBOX_BENEFIT_VERIFY_BACKEND`）。
- `read_frame` 默认通过临时文件接收 JSON，Python 复用私有解析结果中的行列表；Rust 提前释放 XML／calamine 数据并转移 JSON 数组所有权（`TOOLBOX_FRAME_TRANSPORT`）。
- 总表按日期／时刻只对受影响的历史行和增量做原有 `groupby.last`，再与未触及历史拼接排序（`TOOLBOX_FORECAST_MERGE`）。
- 交易报告批次包含重复来源时，默认在批次作用域内复用原生进程和只读 JSON 缓存（`TOOLBOX_EXCEL_SESSION`）。

## 实测中位数（当时样本）

真实样本每项交替三轮、独立工作进程的中位数：

- 收益完整检查／副本写入／回读：2.177 → 1.968 秒（其中回读 0.505 → 0.281 秒）
- 97,440 × 55 总表读取：3.145 → 2.821 秒，Python／Rust 各自峰值 557 → 452 / 918 → 549 MiB
- 192 条含覆盖增量合并：0.110 → 0.092 秒；96 条纯追加：0.107 → 0.088 秒
- 重复来源四次批量：0.341 → 0.243 秒（不同文件批量仅 0.343 → 0.337 秒，未默认启用会话）

## 复现说明

`benchmark_all_trials.py` 使用 `--baseline-dir` 快照（包含 `bin/toolbox-price-xlsx`）、`--forecast`、`--benefit`、`--batch-inputs`、`--output`。全部业务输出在临时目录；核对全部 XLSX 包成员、DataFrame 数据／dtype 及 HTML 字节，确认原输入摘要不变。RSS 包含进程导入和输入准备，分别记录 Python／子进程各自高水位，不相加，也不代表完整 GUI／联网任务峰值。
