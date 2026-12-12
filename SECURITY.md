# 安全政策

## 支持的版本

项目仅对以下版本提供安全修复与更新支持：

| 版本 | 支持状态 |
| --- | --- |
| 最新正式版（[Releases](https://github.com/a792275829-cpu/electricity-toolbox-scripts/releases/latest)） | 支持 |
| `main` 分支源码 | 支持 |
| 历史旧版本 | 请通过应用内「开始更新」或下载最新 DMG 升级 |

## 报告安全漏洞

如发现潜在安全漏洞（例如凭据泄露风险、更新验签缺陷、权限越界或依赖高危漏洞），**请勿在公开 Issue 或 Pull Request 中披露细节**。

请通过 GitHub 私人安全通告渠道提交：

- [提交私人安全报告](https://github.com/a792275829-cpu/electricity-toolbox-scripts/security/advisories/new)

报告时建议提供：

1. 影响范围与触发条件（工具箱版本、macOS 版本及复现步骤）。
2. 预期影响及可能的修复建议（如有）。
3. 脱敏后的日志片段。

## 数据与凭据脱敏要求

在提交任何 Issue、PR 或安全报告时，请务必隐去以下敏感信息：

- 清能网站、交易系统、集团平台及 WPS/KDocs 的账号、密码、Token、Cookie 与 `auth_state.json` 内容。
- 本地真实业务工作簿、内部电价/电量/出力等生产经营数据。
- 包含个人目录名或内部代理凭据的完整环境变量与日志。
