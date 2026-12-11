# 桌面构建与发布

桌面端日常操作与源码调试见 [desktop/README.md](../../desktop/README.md)；本文件是本地构建、GitHub 发布、增量补丁与安装包体积控制的唯一细则文档。

## 本地构建与发布步骤

Apple 芯片原生构建机（需 `uv`、Node/npm、Rust 与根 `.venv`）执行：

```sh
.venv/bin/python packaging/tauri/prepare_payload.py --target aarch64-apple-darwin
cd desktop && npm ci && npm run build -- --bundles app && cd ..
.venv/bin/python packaging/tauri/build_dmg.py desktop/src-tauri/target/release/bundle/macos/电力工具箱.app --output dist
```

GitHub 正式发布（`.github/workflows/desktop-ci.yml`、`desktop-release.yml`，运行于 `macos-15` arm64，最低部署 macOS 14）：

1. 提交源码并确保 Desktop checks 通过。
2. `.venv/bin/python packaging/tauri/version.py set X.Y.Z --notes "变更内容" --highlight "发布要点"`（要点 3–6 条、每条 ≤ 120 字；自动裁剪 `CHANGELOG.md` 为最新 3 个正式版本），提交变更。
3. `.venv/bin/python packaging/tauri/version.py check --tag vX.Y.Z --require-notes`，创建并推送标签 `vX.Y.Z`。
4. Actions 构建 DMG、为最近三个同系列正式版生成并实测还原验签直达补丁、上传附件并核对摘要后发布。

## 脚本与资源职责

| 文件 | 职责 |
| --- | --- |
| `build_support.py` / `prepare_payload.py` | 干净导出源码、隐私排除、锁定依赖构建运行环境与浏览器；`REQUIRED_RUNTIME_ASSETS` 校验必备模板、字体、日历与 [共用应用图标](../../desktop/assets/README.md) |
| `prepare_workspace.py` / `workspace_layout.py` | 托管 `app/` 安装升级与本地修改冲突保护；旧混合目录迁移至 v2（见 [目录约定](../../desktop/docs/directory-layout.md)） |
| `migrate_forecast_data.py` / `migrate_samples.py` | 迁入预测数据总表或独立测试样例（校验哈希、保留已有改动，不入源码发行包） |
| `version.py` | 统一版本与 `CHANGELOG.md`；`check --release-notes` 仅导要点并拼接 `release_notes.md`（无要点时回退整段） |
| `build_dmg.py` / `install_user_app.py` | 生成用户安装 DMG；复制到 `~/Applications`、验签并自动打开，失败回滚，无需管理员权限 |
| `build_updates.py` / `desktop/python/delta_update.py` | 为最近三版生成增量补丁并继承历史路径；客户端选总下载量最小路径，失败回退完整 DMG；跨主/次版本或 `--full-only` 重设基线 |
| `validate_installer.py` / `transfer_asset.py` | 发布前核对 DMG/补丁/索引与 GitHub SHA-256；大包直传中断时用 `transfer_asset.py` 分片补传至 `logs/release-<tag>/transfer/` |
| `requirements-macos.lock` / `requirements-build-macos.lock` | 锁定发行 Python 依赖哈希与构建机字体子集化 wheel |

- **预测总表可选种子**：构建机存在总表（或经 `--forecast-workbook` / `FORECAST_MASTER_WORKBOOK` / `FORECAST_MASTER_URL`+`SHA256` 显式指定）时写入 `payload/defaults/`；未内置时首次运行预测按 `initialDate` 从接口补齐。
- **`dist/` 白名单**：仅放 `ElectricityToolbox-<版本>-apple-silicon.dmg` 及 `.sha256`、`updates/`、`tauri-build/`、迁移 `*.zip`；发布日志与分片放 `logs/release-<tag>/`。
- **补丁本地验证**：构建当前 DMG 后执行 `build_updates.py <当前.app> --base-app <只读旧版.app> --no-fetch-history --output dist`；旧包一律从 GitHub Releases 下载（需代理时见根 README）。

## 安装包体积控制

### 2026-12-10 Phase 1 基准测量

| 产物 | 裁剪前 | 裁剪后 | 减少 |
| --- | ---: | ---: | ---: |
| `.app`（`du -sk`，比较基准） | 1,205,400 KiB | 1,174,016 KiB | 30.65 MiB |
| DMG（ULMO） | 438,902,073 字节 | 428,863,678 字节 | 9.57 MiB |

### 裁剪与压缩规则

- **`prune_runtime.py`**：签名前移除独立 `runtime/node`（JS 复用 Playwright 轮子自带 `driver/node`）、`pip`/`setuptools`/`_distutils_hack`/`ensurepip`、Tcl/Tk、Python 头文件与明确列出的测试目录（保留 NumPy 测试树、许可证与元数据），硬链接 `python3`/`python` 到 `python3.11`，产出 `payload/runtime-pruning.json` 并由 `validate_runtime.py` 离线验签。
- **保留双浏览器（A 方案）**：同时打包完整 Chromium 与 `chromium_headless_shell`（删 headless shell 虽减约 82 MiB，但实测启动 0.12→0.21 秒、RSS 255→743 MiB，双并发约 1.5 GB，故不采用）。
- **`subset_font.py`**：将兜底中文字体裁为 GB2312 + 模块源码非 ASCII + ASCII + FreeType 参考字形（23.96 → 5.47 MiB），保留可变字重轴；风力 7 日样图（1842×1980）逐像素一致；缺 `fontTools` 时退回完整字体。
- **`forecast_seed.py`**：仅在打包阶段将首次安装总表裁为近 12 个月、模型读取的 13 列（24.3 → 2.9 MiB）并回读校验，不动仓库原表。
- **镜像压缩**：发布 DMG 固定用 LZMA（`hdiutil -format ULMO`，`RELEASE_FORMAT`，比默认 zlib 1 级 `UDZO` 小约 165 MiB / −28%，构建多约 2.4 分钟）；应用内增量更新本地重建镜像用 `ULFO`（`LOCAL_FORMAT`，构建 17 秒）。同内容 `UDZO` 波动可达 20 MiB，`ULMO` 约 1.6 MiB，因此体积评估一律以 `.app` 的 `du -sk` 为准。
