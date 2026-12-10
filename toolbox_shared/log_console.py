"""Shared headless error explanation and log buffer utilities."""
from __future__ import annotations

import re
from bisect import bisect_right

from .redaction import redact


class _LogBuffer:
    """Index complete log chunks without joining the entire run for each page."""

    def __init__(self):
        self.chunks = []
        self.ends = []
        self.length = 0

    def append(self, content):
        if content:
            self.chunks.append(content)
            self.length += len(content)
            self.ends.append(self.length)

    def slice(self, start, end):
        index = bisect_right(self.ends, start)
        parts = []
        while index < len(self.chunks) and start < end:
            offset = self.ends[index - 1] if index else 0
            part = self.chunks[index][start - offset:end - offset]
            parts.append(part)
            start += len(part)
            index += 1
        return "".join(parts)

    def find(self, query, start=0, *, ignore_case=False):
        index = bisect_right(self.ends, start)
        carry = ""
        pattern = re.compile(re.escape(query), re.IGNORECASE) if ignore_case else None
        while index < len(self.chunks):
            offset = self.ends[index - 1] if index else 0
            offset = max(start, offset)
            part = self.chunks[index][offset - (self.ends[index - 1] if index else 0):]
            block = carry + part
            match = pattern.search(block) if pattern is not None else None
            found = (match.start() if match else -1) if pattern is not None else block.find(query)
            if found >= 0:
                return offset - len(carry) + found
            carry = block[-(len(query) - 1):] if len(query) > 1 else ""
            index += 1
        return -1


def explain_error(text: str) -> tuple[str, str] | None:
    """Use specific failure signals, never ordinary mentions of login/network."""
    lower = text.lower()
    if re.search(r"(?:失败[：:]|(?:RuntimeError|ValueError)[：:]).*读取容量信息.*失败", text):
        message = re.sub(r"^.*?(?:失败[：:]|(?:RuntimeError|ValueError)[：:])\s*", "", text).strip()
        return (message[:500], "容量信息接口请求失败，请检查网站服务及本模块登录状态后重试；该错误与尚未出数的实时均价无关。")
    # Keep the concrete date/field from the business error instead of showing
    # the outer CalledProcessError and its command line.
    data_context = any(word in text for word in (
        "电量", "电价", "负荷", "出清", "开机台数", "市场行情", "运行日报", "数据", "时段"))
    missing = any(word in text for word in (
        "未填报", "无数据", "暂无数据", "未返回", "为空", "缺少", "缺失", "不足24", "不完整", "应有完整"))
    informational_price = bool(re.search(r"日均价[:：].*=.*差值=", text))
    if data_context and missing and not informational_price and not any(word in text for word in (
        "Traceback", "CalledProcessError", "Command '[", "模板", "工作表 XML", "组件", "依赖", "字段名")):
        message = re.sub(r"^.*?(?:失败[：:]|(?:ValueError|RuntimeError|KeyError)[：:])\s*", "", text).strip()
        return (message[:500], "请核对提示中的日期、公司和字段，在来源网页或文件中确认是否已填报完整；数据补齐后重新运行。未填报值不能按 0 参与计算或覆盖已有数据。")
    rules = (
        (("modulenotfounderror", "importerror", "no module named", "缺少运行依赖"), "缺少运行依赖", "开发版请运行 setup_macos.command；安装版请更新或重新安装工具箱。"),
        (("executable doesn't exist", "playwright install", "找不到浏览器"), "浏览器组件缺失", "开发版请重新初始化环境；安装版请更新或重新安装工具箱。"),
        (("permissionerror", "permission denied", "operation not permitted", "只读", "文件被占用"), "文件访问权限不足或被占用", "关闭占用文件的 Excel/WPS，检查文件和输出目录的访问权限后重试。"),
        (("filenotfounderror", "no such file or directory", "文件不存在", "找不到文件"), "找不到输入文件或程序", "重新选择输入文件，确认文件未移动且安装目录完整。"),
        (("err_proxy_connection_failed", "err_tunnel_connection_failed", "econnrefused", "proxy connection failed"), "代理或网络连接失败", "日志中的代理或目标地址拒绝连接。请检查代理软件是否运行、代理地址和端口是否正确；恢复连接后重试，当前无法确认登录是否失效。"),
        (("登录状态已过期", "登录状态不可用", "登录失败", "登录过期", "登录已过期", "未登录", "请先登录", "unauthorized", "status 401", "认证失败"), "需要重新登录", "登录状态已失效或认证未通过，请在本模块重新登录；若仍失败，请检查账号密码。各模块登录状态独立。"),
        (("status 403", "forbidden", "无访问权限"), "没有访问权限", "确认账号有目标网页或文档的访问、编辑权限。"),
        (("等待登录态锁超时", "profile is already in use", "processsingleton", "浏览器配置被占用"), "浏览器或登录状态正在被占用", "等待本模块其他任务退出，再关闭其专用浏览器后重试。"),
        (("name_not_resolved", "getaddrinfo failed", "connection refused", "connection reset", "网络连接失败"), "网络连接失败", "检查网络、代理和目标网站是否能正常访问，再重试。"),
        (("timeout", "timed out", "超时"), "请求或等待超时", "检查网络及目标网站；若需登录，完成登录后重试。上传或写入前先确认是否已有部分成功。"),
        (("no space left on device", "磁盘空间不足"), "磁盘空间不足", "释放输出目录所在磁盘的空间后重试，先核对是否已有部分输出。"),
        (("jsondecodeerror", "expecting value: line 1 column 1", "接口返回非json"), "接口返回了无法解析的内容", "检查网站是否正常、登录是否失效；若网站已改版，请复制错误详情以便适配。"),
        (("certificate_verify_failed", "err_cert_"), "安全连接证书校验失败", "检查系统日期、网络代理及目标网站证书，勿关闭证书校验。"),
        (("badzipfile", "not a zip file", "invalidfileexception", "文件损坏"), "工作簿格式不正确或文件损坏", "用 Excel/WPS 打开文件并另存为有效的 .xlsx 文件，再重新选择。"),
        (("worksheet does not exist", "worksheet named", "工作表不存在", "未找到工作表", "找不到工作表"), "工作表或模板不匹配", "核对所选文件、工作表名称和模板版本，保留原始文件后重试。"),
        (("回读不一致", "回读数据与来源不一致"), "写入结果与来源不一致", "核对目标文档、工作表和写入区域；检查已写入内容后再决定是否重试。"),
    )
    for markers, summary, advice in rules:
        if any(marker in lower for marker in markers):
            return summary, advice
    return None
