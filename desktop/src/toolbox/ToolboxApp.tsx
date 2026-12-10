import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ask, message } from "@tauri-apps/plugin-dialog";
import { call } from "../api";
import { Button, Check, Modal, choosePath, copyText } from "./controls";
import { PageForms, TextField } from "./PageForms";
import { WpsEditor } from "./WpsEditor";
import { ManualMarket } from "./ManualMarket";
import { Commands } from "./Commands";
import { DailyWorkflow } from "./DailyWorkflow";
import {
  terminal,
  taskLabels,
  restoreTaskLogs,
  appendLog,
  needsManualLogin,
  type EventBatch,
  type Bootstrap,
  type Task,
  type Tool,
  type Values,
} from "./types";
import "./toolbox.css";

const stamp = () => new Date().toLocaleTimeString("zh-CN", { hour12: false });
const basename = (path: string) => path.split("/").pop() ?? path;

function Credentials({
  register,
  login,
  sample,
  loginAvailable,
  loginTask,
  onStatus,
}: {
  register: (flush: (required?: boolean) => Promise<boolean>) => void;
  login: () => void;
  sample: boolean;
  loginAvailable: boolean;
  loginTask?: Task;
  onStatus: (status: string) => void;
}) {
  const [pair, setPair] = useState({ username: "", password: "" });
  const latest = useRef(pair);
  latest.current = pair;
  const [show, setShow] = useState(false);
  const [state, setState] = useState<any>({
    text: "",
    kind: "neutral",
  });
  useEffect(() => onStatus(state.text), [onStatus, state.text]);
  const dirty = useRef(false);
  const box = useRef<HTMLDivElement>(null);
  const usernameInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (usernameInput.current) usernameInput.current.value = pair.username;
  }, [pair.username]);
  useEffect(() => {
    if (passwordInput.current) passwordInput.current.value = pair.password;
  }, [pair.password]);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const generation = useRef(0);
  async function verify() {
    clearTimeout(timer.current);
    if (!(await flush(true, false))) return;
    try {
      setState(await call("ui.credentials.verify"));
    } catch {
      setState({ text: "✗ 验证失败，请重试", kind: "error", retry: true });
    }
  }
  async function flush(required = false, autoVerify = true) {
    clearTimeout(timer.current);
    const current = {
      username: usernameInput.current?.value ?? latest.current.username,
      password: passwordInput.current?.value ?? latest.current.password,
    };
    if (
      current.username !== latest.current.username ||
      current.password !== latest.current.password
    ) {
      latest.current = current;
      generation.current++;
      dirty.current = true;
      setPair(current);
    }
    if (!current.username.trim() || !current.password) {
      if (required)
        setState({ text: "账号和密码需填写完整，尚未保存", kind: "error" });
      return !required;
    }
    if (!dirty.current) return true;
    try {
      const revision = generation.current;
      const result = await call("ui.credentials.save", current);
      if (generation.current === revision) {
        dirty.current = false;
        setState(result);
        if (autoVerify && !box.current?.contains(document.activeElement))
          timer.current = setTimeout(() => {
            void verify();
          }, 500);
      }
      return true;
    } catch {
      setState({ text: "保存失败，请检查本机文件写入权限", kind: "error" });
      return false;
    }
  }
  register(flush);
  useEffect(() => {
    let disposed = false;
    void call<{ username: string; password: string }>("ui.credentials.load")
      .then((saved) => {
        if (disposed) return;
        latest.current = saved;
        setPair(saved);
        if (saved.username && saved.password) {
          setState({
            text: "账号已保存，待验证",
            kind: "neutral",
            retry: true,
          });
          timer.current = setTimeout(() => {
            void verify();
          }, 300);
        }
      })
      .catch(() =>
        setState({ text: "读取失败，请检查本机账号配置文件", kind: "error" }),
      );
    return () => {
      disposed = true;
      clearTimeout(timer.current);
    };
  }, []);
  useEffect(() => {
    if (!state.running) return;
    let disposed = false;
    let timeout: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const result = await call<any>("ui.credentials.status").catch(() => ({
        text: "验证状态读取失败，请重试",
        kind: "error",
        retry: true,
        running: false,
      }));
      if (disposed) return;
      setState(result);
      if (result.running)
        timeout = setTimeout(() => {
          void poll();
        }, 350);
    };
    void poll();
    return () => {
      disposed = true;
      clearTimeout(timeout);
    };
  }, [state.running]);
  function edit(key: "username" | "password", value: string) {
    generation.current++;
    dirty.current = true;
    latest.current = { ...latest.current, [key]: value };
    setPair(latest.current);
    clearTimeout(timer.current);
    void call("ui.credentials.cancel");
    setState({ text: "账号已修改，等待自动保存", kind: "neutral" });
    timer.current = setTimeout(() => {
      void flush();
    }, 1000);
  }
  return (
    <div
      ref={box}
      className="credentials-panel"
      onBlur={() => {
        const needsVerification =
          dirty.current || state.text === "账号已保存，待验证";
        setTimeout(() => {
          if (!box.current?.contains(document.activeElement)) {
            void flush(false, false).then((ok) => {
              if (
                ok &&
                needsVerification &&
                !dirty.current &&
                latest.current.username &&
                latest.current.password
              ) {
                clearTimeout(timer.current);
                timer.current = setTimeout(() => {
                  void verify();
                }, 500);
              }
            });
          }
        }, 0);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          void verify();
        }
      }}
    >
      <h2>清能网站账号</h2>
      <div className="account-fields">
        <label htmlFor="account-username">账号</label>
        <input
          id="account-username"
          ref={usernameInput}
          autoComplete="username"
          defaultValue={pair.username}
          onInput={(event) => edit("username", event.currentTarget.value)}
        />
        <label htmlFor="account-password">密码</label>
        <input
          id="account-password"
          ref={passwordInput}
          type={show ? "text" : "password"}
          autoComplete="current-password"
          defaultValue={pair.password}
          onInput={(event) => edit("password", event.currentTarget.value)}
        />
      </div>
      <div className="account-actions">
        <Check label="显示密码" value={show} onChange={setShow} />
        {state.text && (
          <span
            className={`account-status ${state.kind ?? "neutral"}`}
            role="status"
          >
            {state.text}
          </span>
        )}
      </div>
      {state.running && (
        <Button
          run={() => {
            void call("ui.credentials.cancel").then(setState);
          }}
        >
          停止验证
        </Button>
      )}
      {state.retry && !state.running && (
        <Button
          run={() => {
            void verify();
          }}
        >
          重试验证
        </Button>
      )}
      {!sample &&
        loginAvailable &&
        !state.running &&
        (state.kind === "manual" || needsManualLogin(loginTask)) && (
          <Button id="account-login" run={login}>
            打开登录窗口
          </Button>
        )}
    </div>
  );
}

function Diagnostics() {
  const [report, setReport] = useState<any>(null);
  const [selected, setSelected] = useState(0);
  const [copyStatus, setCopyStatus] = useState("");
  const [fileReport, setFileReport] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (!copyStatus) return;
    const timer = setTimeout(() => setCopyStatus(""), 2500);
    return () => clearTimeout(timer);
  }, [copyStatus]);
  async function refresh() {
    setSelected(0);
    setRefreshing(true);
    try {
      const next = await call<any>("ui.diagnostics");
      setReport(next);
      if (next?.errors || next?.warnings) setExpanded(true);
    } catch (error) {
      setReport({
        errors: 1,
        warnings: 0,
        time: "",
        summary: String(error),
        issues: [],
      });
      setExpanded(true);
    } finally {
      setRefreshing(false);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  const healthLabel = !report
    ? "正在检查…"
    : report.errors
      ? `× 发现 ${report.errors} 项异常`
      : report.warnings
        ? `! 环境可用，有 ${report.warnings} 项提醒`
        : "✓ 环境正常";
  const healthKind = !report
    ? ""
    : report.errors
      ? "error"
      : report.warnings
        ? "warning"
        : "ok";
  return (
    <section className="diagnostic-panel">
      <details
        open={expanded}
        onToggle={(event) => setExpanded(event.currentTarget.open)}
      >
        <summary className="diagnostic-trigger">
          <span className="diagnostic-title">运行诊断</span>
          <span className={`diagnostic-badge ${healthKind}`}>
            {healthLabel}
          </span>
        </summary>
        <div className="diagnostic-body">
          <div className="rail-header">
            <p className="muted">
              {report?.warnings || report?.errors
                ? `${report.warnings} 提醒 · ${report.errors} 异常 · ${report.time}`
                : `检查于 ${report?.time ?? ""}`}
            </p>
            <Button
              disabled={refreshing}
              run={() => {
                void refresh();
              }}
            >
              {refreshing ? "检查中…" : "重新检查"}
            </Button>
          </div>
          {report?.summary && (
            <details className="diagnostic-full">
              <summary>完整诊断报告</summary>
              <pre className="diagnostic-summary">{report.summary}</pre>
            </details>
          )}
          {!!report?.issues.length && (
            <>
              <select
                size={Math.min(3, report.issues.length)}
                aria-label="诊断检查项"
                value={selected}
                onChange={(event) => setSelected(Number(event.target.value))}
              >
                {report.issues.map((issue: any, index: number) => (
                  <option key={index} value={index}>
                    {issue.status === "error" ? "×" : "!"} {issue.name}
                  </option>
                ))}
              </select>
              <p className="muted">{report.issues[selected]?.detail}</p>
            </>
          )}
          <div className="rail-two-buttons">
            <Button
              run={() => {
                void choosePath("diagnostics", "", [
                  "xlsx",
                  "xls",
                  "pdf",
                  "docx",
                  "json",
                  "md",
                  "txt",
                ])
                  .then(async (path) => {
                    if (path) {
                      const result = await call<any>("ui.diagnostics", {
                        path,
                      });
                      setFileReport(result.summary);
                    }
                  })
                  .catch((error) => setFileReport(String(error)));
              }}
            >
              检查文件…
            </Button>
            <Button
              run={() => {
                if (report)
                  void copyText(report.summary).then(
                    () => setCopyStatus("诊断报告已复制"),
                    () => setCopyStatus("诊断报告复制失败"),
                  );
              }}
            >
              复制报告
            </Button>
          </div>
          {copyStatus && (
            <p className="muted" role="status">
              {copyStatus}
            </p>
          )}
          {fileReport && (
            <pre className="diagnostic-summary" role="status">
              {fileReport}
            </pre>
          )}
        </div>
      </details>
    </section>
  );
}

const TaskResults = memo(function TaskResults({ task }: { task?: Task }) {
  const outputs: string[] = [
    ...new Set<string>(
      (task?.result?.outputs ?? []).filter(
        (path: unknown) => typeof path === "string" && path,
      ),
    ),
  ];
  const missing: string[] = task?.result?.missing ?? [];
  const thumbnail = task?.result?.thumbnail;
  const caption = task?.result?.message;
  if (!outputs.length && !missing.length && !caption) return null;
  return (
    <section className="task-results" aria-label="本次结果">
      <span className="muted">本次结果</span>
      {caption && !outputs.length && <span role="status">{caption}</span>}
      {typeof thumbnail === "string" &&
        thumbnail.startsWith("data:image/jpeg;base64,") && (
          <img
            className="wind-thumbnail"
            src={thumbnail}
            alt="本次风力预测截图预览"
          />
        )}
      {outputs.map((path) => (
        <Button
          key={path}
          title={path}
          run={() => {
            void invoke("open_path", { path }).catch((error) =>
              message(String(error), { title: "打开结果失败", kind: "error" }),
            );
          }}
        >
          打开 {basename(path)}
        </Button>
      ))}
      {!!missing.length && (
        <span role="status">缺少场站：{missing.join("、")}</span>
      )}
    </section>
  );
});

function LogConsole({
  tool,
  text,
  status,
  busy,
  cancel,
  cancellable,
  version,
  task,
  manualLogin,
}: {
  tool: Tool;
  text: string;
  status: string;
  busy: boolean;
  cancel: () => void;
  cancellable: boolean;
  version: string;
  task?: Task;
  manualLogin?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [inlineOpen, setInlineOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const [now, setNow] = useState(Date.now);
  const inlineLogRef = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (!copyStatus) return;
    const timer = setTimeout(() => setCopyStatus(""), 2500);
    return () => clearTimeout(timer);
  }, [copyStatus]);
  useEffect(() => {
    if (inlineOpen && inlineLogRef.current)
      inlineLogRef.current.scrollTop = inlineLogRef.current.scrollHeight;
  }, [inlineOpen, text]);
  useEffect(() => {
    if (!busy || !task?.started_at) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [busy, task?.started_at]);
  const started = task?.started_at ? new Date(task.started_at) : null;
  const elapsed = started
    ? Math.max(0, Math.floor((now - started.getTime()) / 1000))
    : 0;
  const header = `模块：${tool.name}  版本：${version}${started ? `  最近任务开始时间：${started.toLocaleString("sv-SE")}` : ""}\n`;
  const contents = header + text;
  const matches = query
    ? contents.split("\n").filter((line) => line.includes(query))
    : [];
  const trimmed = text.trimEnd();
  const showLog = busy || !!trimmed;
  const summary =
    trimmed.slice(trimmed.lastIndexOf("\n") + 1) || "暂无运行日志";
  if (!showLog && !status && task?.state !== "failed") return null;
  return (
    <div
      className={`task-console ${tool.id === "wps-writer" ? "wps-log" : ""}`}
    >
      <div className="task-feedback" hidden={!busy && !status}>
        <span id={`${tool.id}-status`} role="status" aria-live="polite">
          {busy && task && !terminal(task)
            ? (taskLabels[task.state] ?? status)
            : status}
        </span>
        {busy && task && !terminal(task) && (
          <>
            <progress
              aria-label="任务进度"
              max={1}
              value={task.progress ?? undefined}
            />
            {task.progress != null && (
              <span>{Math.round(task.progress * 100)}%</span>
            )}
            {started && (
              <span className="muted">
                已用 {elapsed >= 60 ? `${Math.floor(elapsed / 60)} 分 ` : ""}
                {elapsed % 60} 秒
              </span>
            )}
          </>
        )}
        {busy && (
          <Button disabled={!cancellable} run={cancel}>
            取消任务
          </Button>
        )}
      </div>
      {!busy && task?.state === "failed" && (
        <div className="error">
          <p role="alert">{task.error || "任务执行失败"}</p>
          {manualLogin && needsManualLogin(task) && (
            <Button run={manualLogin}>打开浏览器人工登录</Button>
          )}
          {showLog && (
            <Button run={() => setExpanded(true)}>查看运行日志</Button>
          )}
        </div>
      )}
      {showLog && (
        <div className="log-toolbar">
          <span>运行日志</span>
          <span className="log-summary" title={summary}>
            {summary}
          </span>

          <Button
            run={() => {
              const errors = text
                .split("\n")
                .filter((line) =>
                  /错误|失败|Error|Exception|Traceback/.test(line),
                );
              if (!errors.length) {
                setCopyStatus("未发现错误行");
                return;
              }
              void copyText(errors.join("\n")).then(
                () => setCopyStatus(`已复制 ${errors.length} 行`),
                () => setCopyStatus("复制失败"),
              );
            }}
          >
            复制错误
          </Button>
          <Button
            aria-expanded={inlineOpen}
            run={() => setInlineOpen((open) => !open)}
          >
            {inlineOpen ? "收起日志" : "展开日志"}
          </Button>
          <Button
            run={() => {
              setCopyStatus("");
              setExpanded(true);
            }}
          >
            查找/导出
          </Button>
        </div>
      )}
      {showLog && inlineOpen && (
        <pre ref={inlineLogRef} className="inline-log" tabIndex={0}>
          {text.trim() ? contents : "暂无运行日志"}
        </pre>
      )}
      {!expanded && copyStatus && (
        <p className="muted" role="status">
          {copyStatus}
        </p>
      )}
      {expanded && (
        <Modal title="运行日志" wide onClose={() => setExpanded(false)}>
          <div className="table-toolbar">
            <label>
              查找{" "}
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            {query && <span role="status">匹配 {matches.length} 行</span>}
            {copyStatus && <span role="status">{copyStatus}</span>}
            <Button
              run={() => {
                void copyText(contents).then(
                  () => setCopyStatus("运行日志已复制"),
                  () => setCopyStatus("复制失败"),
                );
              }}
            >
              复制所保留日志
            </Button>
            <Button
              run={() => {
                void call<string>("ui.logs.save", {
                  tool_id: tool.id,
                  text: contents,
                })
                  .then((path) =>
                    message(`已保存：${path}`, { title: "保存日志" }),
                  )
                  .catch((error) =>
                    message(String(error), {
                      title: "保存日志失败",
                      kind: "error",
                    }),
                  );
              }}
            >
              保存日志
            </Button>
          </div>
          <pre className="expanded-log" tabIndex={0}>
            {!query
              ? contents
              : matches.length
                ? matches.map((line, index) => {
                    const match = line.indexOf(query);
                    return (
                      <span key={index}>
                        {line.slice(0, match)}
                        <mark>{query}</mark>
                        {line.slice(match + query.length)}
                        {"\n"}
                      </span>
                    );
                  })
                : "未找到匹配内容"}
          </pre>
        </Modal>
      )}
    </div>
  );
}

function parseManualMarket(value: unknown): Values {
  if (typeof value !== "string" || !value) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed
      : {};
  } catch {
    return {};
  }
}

export function ToolboxApp({
  sample = false,
  dev = false,
  backendDisconnected = false,
  hostError = "",
  dismissHostError,
}: {
  sample?: boolean;
  dev?: boolean;
  backendDisconnected?: boolean;
  hostError?: string;
  dismissHostError?: () => void;
}) {
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [current, setCurrent] = useState(() => {
    if (sample) return "online-energy";
    try {
      return localStorage.getItem("toolbox.lastTool") || "online-energy";
    } catch {
      return "online-energy";
    }
  });
  const [matching, setMatching] = useState(false);
  const [forms, setForms] = useState<Record<string, Values>>({});
  const formsRef = useRef(forms);
  formsRef.current = forms;
  const [tasks, setTasks] = useState<Task[]>([]);
  const tasksRef = useRef(tasks);
  const [logs, setLogs] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const [narrow, setNarrow] = useState(
    () => window.matchMedia("(max-width: 1250px)").matches,
  );
  const [rail, setRail] = useState(false);
  useEffect(() => {
    const breakpoint = window.matchMedia("(max-width: 1250px)");
    const resize = (event: MediaQueryListEvent) => setNarrow(event.matches);
    breakpoint.addEventListener("change", resize);
    return () => breakpoint.removeEventListener("change", resize);
  }, []);
  const [allTasks, setAllTasks] = useState(false);
  const [hiddenTasks, setHiddenTasks] = useState<Set<string>>(() => new Set());
  const [taskDetails, setTaskDetails] = useState("");
  const [taskLogs, setTaskLogs] = useState<Record<string, string>>({});
  const [commandsOpen, setCommandsOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [dailyOpen, setDailyOpen] = useState(false);
  const [accountStatus, setAccountStatus] = useState("");
  const wpsSave = useRef(Promise.resolve());
  const [wps, setWps] = useState<Values | null>(null);
  const [editorEpoch, setEditorEpoch] = useState(0);
  const [manual, setManual] = useState(false);
  const manualClose = useRef<(() => Promise<boolean>) | null>(null);
  const [updatePanel, setUpdatePanel] = useState<any>(null);
  const [error, setError] = useState("");
  const [bootError, setBootError] = useState("");
  const [bootAttempt, setBootAttempt] = useState(0);
  const [editorError, setEditorError] = useState("");
  const [formError, setFormError] = useState<{
    message: string;
    field?: string;
  } | null>(null);
  const formAlert = useRef<HTMLParagraphElement>(null);
  const [availableUpdate, setAvailableUpdate] = useState<any>(null);
  const updateCheck = useRef<Promise<any> | null>(null);
  const waiters = useRef(
    new Map<
      string,
      {
        promise: Promise<Task>;
        resolve: (task: Task) => void;
        reject: (error: Error) => void;
      }
    >(),
  );
  const disconnectedRef = useRef(backendDisconnected);
  disconnectedRef.current = backendDisconnected;
  useEffect(() => {
    if (!backendDisconnected) return;
    for (const waiting of waiters.current.values()) {
      waiting.reject(new Error("业务后台已退出，任务结果待核对。"));
    }
    waiters.current.clear();
  }, [backendDisconnected]);
  const page = useRef<HTMLDivElement>(null);
  const flush = useRef<(required?: boolean) => Promise<boolean>>(
    async () => true,
  );
  const cursor = useRef(0);
  const requests = useRef(new Map<string, { signature: string; id: string }>());
  const ended = useRef(new Set<string>());
  const changing = useRef(false);
  const refreshFlight = useRef<Promise<Task[]> | null>(null);
  const updateJob = useRef<string | null>(null);
  const append = (id: string, text: string) =>
    setLogs((previous) => ({
      ...previous,
      [id]: appendLog(previous[id] ?? "", text),
    }));
  const appendTaskLogs = (batch: EventBatch) => {
    if (!batch.events.some((event) => event.kind === "log")) return;
    setTaskLogs((previous) => {
      const next = { ...previous };
      for (const event of batch.events) {
        if (event.kind === "log")
          next[event.task_id] = appendLog(
            next[event.task_id] ?? "",
            event.message,
          );
      }
      return next;
    });
  };
  useEffect(() => {
    void Promise.all([
      call<Bootstrap>("ui.bootstrap"),
      call<Task[]>("tasks"),
      call<Values>("wps.get"),
      call<EventBatch>("events", { after: 0 }),
    ])
      .then(([data, history, config, batch]) => {
        setBoot(data);
        setForms(
          Object.fromEntries(
            data.catalog.map((tool) => [
              tool.id,
              {
                ...Object.fromEntries(
                  tool.fields.map((field) => [field.key, field.default]),
                ),
                files: [],
                _selected_files: [],
                ...data.initial?.[tool.id],
              },
            ]),
          ),
        );
        const restoredDayReport = data.initial?.["market-report"]?.day_report;
        if (restoredDayReport)
          void call<string>("ui.market.report_date", {
            path: restoredDayReport,
          })
            .then((day) =>
              setForms((previous) => {
                const report = previous["market-report"];
                if (
                  report.day_report !== restoredDayReport ||
                  report._report_date
                )
                  return previous;
                return {
                  ...previous,
                  "market-report": { ...report, _report_date: day },
                };
              }),
            )
            .catch(() => {}); // The report action can show a file-specific error.
        setTasks(history);
        tasksRef.current = history;
        history.filter(terminal).forEach((task) => ended.current.add(task.id));
        setWps(config);
        cursor.current = batch.cursor;
        setLogs(restoreTaskLogs(history, batch));
        appendTaskLogs(batch);
      })
      .catch((error) => setBootError(String(error)));
  }, [bootAttempt]);
  const refresh = useCallback(async () => {
    if (refreshFlight.current) return refreshFlight.current;
    const work = (async () => {
      const [history, batch] = await Promise.all([
        call<Task[]>("tasks"),
        call<EventBatch>("events", { after: cursor.current }),
      ]);
      cursor.current = batch.cursor;
      appendTaskLogs(batch);
      const previousTasks = new Map(
        tasksRef.current.map((task) => [task.id, task]),
      );
      const nextTasks = history.map((task) => {
        const previous = previousTasks.get(task.id);
        return previous &&
          previous.state === task.state &&
          previous.started_at === task.started_at &&
          previous.cancellable === task.cancellable &&
          previous.progress === task.progress &&
          previous.message === task.message &&
          previous.error === task.error
          ? previous
          : task;
      });
      if (
        nextTasks.length !== tasksRef.current.length ||
        nextTasks.some((task, index) => task !== tasksRef.current[index])
      ) {
        tasksRef.current = nextTasks;
        setTasks(nextTasks);
      }
      if (batch.truncated) {
        for (const tool of new Set(
          history.map((task) => task.tool_id).filter(Boolean),
        ))
          append(tool, "后台日志缓冲区已满，部分日志无法恢复。");
      }
      setError("");
      const byId = new Map(history.map((task) => [task.id, task]));
      for (const event of batch.events) {
        const task = byId.get(event.task_id);
        if (task && event.kind === "log") append(task.tool_id, event.message);
        if (event.task_id === updateJob.current && event.kind === "progress")
          setUpdatePanel((previous: any) => ({
            ...previous,
            progress: event.progress,
          }));
      }
      for (const task of history) {
        if (!terminal(task)) continue;
        waiters.current.get(task.id)?.resolve(task);
        waiters.current.delete(task.id);
        if (!ended.current.has(task.id)) {
          ended.current.add(task.id);
          requests.current.delete(task.tool_id);
          append(
            task.tool_id,
            `${task.result?.message ?? taskLabels[task.state]}${task.error ? `：${task.error}` : ""}`,
          );
        }
      }
      return history;
    })();
    refreshFlight.current = work;
    try {
      return await work;
    } finally {
      refreshFlight.current = null;
    }
  }, []);
  const runningCount = tasks.filter((task) => !terminal(task)).length;
  useEffect(() => {
    if (!boot || backendDisconnected) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = async () => {
      try {
        if (refreshFlight.current) await refreshFlight.current.catch(() => {});
        if (!disposed) await refresh();
      } catch (cause) {
        if (!disposed) setError(`后台状态读取失败：${String(cause)}`);
      }
    };
    const subscribe = listen<{ kind: string }>(
      "backend-event",
      ({ payload }) => {
        if (disposed || payload.kind !== "tasks-changed" || timer) return;
        timer = setTimeout(() => {
          timer = undefined;
          void read();
        }, 100);
      },
    );
    void subscribe.then(read).catch((cause) => {
      if (!disposed) setError(`无法订阅后台任务：${String(cause)}`);
    });
    const onFocus = () => void read();
    window.addEventListener("focus", onFocus);
    return () => {
      disposed = true;
      clearTimeout(timer);
      window.removeEventListener("focus", onFocus);
      void subscribe.then((dispose) => dispose()).catch(() => {});
    };
  }, [boot, backendDisconnected, refresh]);

  function awaitTask(id: string): Promise<Task> {
    const task = tasksRef.current.find((item) => item.id === id);
    if (task && terminal(task)) return Promise.resolve(task);
    if (disconnectedRef.current)
      return Promise.reject(new Error("业务后台已退出，任务结果待核对。"));
    const waiting = waiters.current.get(id);
    if (waiting) return waiting.promise;
    let resolve!: (result: Task) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<Task>((complete, fail) => {
      resolve = complete;
      reject = fail;
    });
    waiters.current.set(id, { promise, resolve, reject });
    return promise;
  }
  async function execute(
    toolId: string,
    action = "run",
    override: Values = {},
    wait = false,
    replay?: { gate: string },
  ): Promise<any> {
    const tool = boot!.catalog.find((tool) => tool.id === toolId)!;
    const values = { ...formsRef.current[toolId], ...override };
    if (!replay && toolId === current && page.current) {
      page.current
        .querySelectorAll<
          HTMLInputElement | HTMLSelectElement
        >("input[data-field], select[data-field]")
        .forEach((input) => {
          const key = input.dataset.field!;
          if (input instanceof HTMLInputElement && input.type === "checkbox")
            values[key] = input.checked;
          else if (
            input instanceof HTMLInputElement &&
            input.type === "radio"
          ) {
            if (input.checked) values[key] = input.value;
          } else values[key] = input.value;
        });
    }
    const accepted = Object.fromEntries(
      tool.fields.map((field) => [
        field.key,
        values[field.key] ?? field.default,
      ]),
    );
    Object.assign(accepted, override);
    if (
      !replay &&
      toolId === "group-upload" &&
      action === "run" &&
      !values._selection
    ) {
      if (page.current?.dataset.tool === toolId)
        setFormError({ field: "files", message: "请添加可识别的能销文件。" });
      return null;
    }
    if (
      toolId === "daily-pdf-parser" &&
      action === "run" &&
      values.mode === "upload" &&
      values.pdf_path &&
      !values.output_path
    ) {
      if (page.current?.dataset.tool === toolId)
        setFormError({
          field: "output_path",
          message: "请选择已有报价容量 Excel。",
        });
      return null;
    }
    setPending((previous) => ({ ...previous, [toolId]: true }));
    try {
      const prepared = await call<any>("prepare_task", {
        tool_id: toolId,
        action,
        values: accepted,
        field_feedback: !replay && toolId !== "wps-writer",
      });
      if (prepared.field_error) {
        if (page.current?.dataset.tool === toolId)
          setFormError(prepared.field_error);
        return null;
      }
      if (
        (await call<boolean>("ui.requires_credentials", {
          tool_id: toolId,
          action,
          values: accepted,
        })) &&
        !(await flush.current(true))
      ) {
        setRail(true);
        throw new Error("账号尚未保存，请在辅助面板填写账号和密码。");
      }
      const confirmation = [replay?.gate, prepared.confirmation]
        .filter(Boolean)
        .join("\n\n");
      if (
        confirmation &&
        !(await ask(confirmation, {
          title: toolId === "wps-writer" ? "确认写入" : "确认操作",
          kind: "warning",
          ...(toolId === "wps-writer"
            ? { okLabel: "确认覆盖并写入", cancelLabel: "取消" }
            : {}),
        }))
      )
        return null;
      const signature = JSON.stringify([action, prepared.values]);
      if (requests.current.get(toolId)?.signature !== signature)
        requests.current.set(toolId, { signature, id: crypto.randomUUID() });
      const taskId = await call<string>("start", {
        tool_id: toolId,
        action,
        values: prepared.values,
        request_id: requests.current.get(toolId)!.id,
        confirmed: true,
      });
      if (!replay)
        setForms((previous) => ({
          ...previous,
          [toolId]: { ...previous[toolId], ...prepared.values },
        }));
      append(
        toolId,
        `[${stamp()}] ${tool.actions.find((item) => item.id === action)?.label ?? action}`,
      );
      await refresh().catch((error) =>
        setError(`后台状态读取失败：${String(error)}`),
      );
      if (wait) {
        const task = await awaitTask(taskId);
        if (task.state !== "succeeded")
          throw new Error(task.error ?? "任务已取消");
        return task.result;
      }
      return taskId;
    } finally {
      setPending((previous) => ({ ...previous, [toolId]: false }));
    }
  }
  useEffect(() => {
    if (!formError) return;
    const candidates = Array.from(
      page.current?.querySelectorAll<HTMLElement>("[data-field]") ?? [],
    );
    const field = candidates.find(
      (input) =>
        input.dataset.field === formError.field && !input.matches(":disabled"),
    );
    if (!field) {
      formAlert.current?.focus();
      return;
    }
    const details = field.closest("details");
    if (details) details.open = true;
    const invalid = field.getAttribute("aria-invalid");
    const description = field.getAttribute("aria-describedby");
    field.setAttribute("aria-invalid", "true");
    field.setAttribute(
      "aria-describedby",
      [description, "tool-form-error"].filter(Boolean).join(" "),
    );
    field.focus();
    return () => {
      if (field.getAttribute("aria-invalid") === "true") {
        if (invalid) field.setAttribute("aria-invalid", invalid);
        else field.removeAttribute("aria-invalid");
      }
      if (field.getAttribute("aria-describedby")?.includes("tool-form-error")) {
        if (description) field.setAttribute("aria-describedby", description);
        else field.removeAttribute("aria-describedby");
      }
    };
  }, [formError]);
  async function run(action = "run") {
    setFormError(null);
    try {
      await execute(current, action);
    } catch (error) {
      if (page.current?.dataset.tool === current)
        setFormError({ message: String(error) });
    }
  }
  async function cancel(id: string) {
    try {
      await call("cancel", { task_id: id });
      await refresh();
    } catch (error) {
      await message(String(error), { title: "取消任务失败", kind: "error" });
    }
  }
  function navigate(id: string) {
    const patch: Values = {};
    page.current
      ?.querySelectorAll<
        HTMLInputElement | HTMLSelectElement
      >("input[data-field], select[data-field]")
      .forEach((input) => {
        const key = input.dataset.field!;
        if (input instanceof HTMLInputElement && input.type === "checkbox")
          patch[key] = input.checked;
        else if (input instanceof HTMLInputElement && input.type === "radio") {
          if (input.checked) patch[key] = input.value;
        } else patch[key] = input.value;
      });
    setForms((previous) => ({
      ...previous,
      [current]: { ...previous[current], ...patch },
    }));
    setFormError(null);
    setCurrent(id);
    if (!sample) {
      try {
        localStorage.setItem("toolbox.lastTool", id);
      } catch {}
    }
  }
  async function close(restart = false) {
    if (changing.current) return;
    changing.current = true;
    try {
      if (!(await invoke<boolean>("backend_connected"))) {
        await invoke("webview_close", { cancel: false, restart });
        return;
      }
      if (manualClose.current && !(await manualClose.current())) return;
      if (!(await flush.current())) return;
      await wpsSave.current;
      const history = await call<Task[]>("tasks");
      const active = history.filter((task) => !terminal(task));
      if (active.some((task) => !task.cancellable)) {
        await message("仍有不可安全中断的写入任务，请等待完成。", {
          title: "任务尚未结束",
          kind: "warning",
        });
        return;
      }
      if (
        active.length &&
        !(await ask(`仍有 ${active.length} 个任务运行，是否取消任务并退出？`, {
          title: "确认退出",
          kind: "warning",
        }))
      )
        return;
      const editor = await call<any>("ui.section.status");
      if (
        editor.dirty &&
        !(await ask("浏览器编辑仍有未应用的修改，确认退出？", {
          title: "确认退出",
        }))
      )
        return;
      await invoke("webview_close", { cancel: !!active.length, restart });
    } catch (error) {
      try {
        if (!(await invoke<boolean>("backend_connected"))) {
          await invoke("webview_close", { cancel: false, restart });
          return;
        }
      } catch (closeError) {
        error = closeError;
      }
      await message(String(error), { title: "无法退出", kind: "error" });
    } finally {
      changing.current = false;
    }
  }
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const unlistenClose = listen("toolbox-close-requested", () => {
      void closeRef.current();
    });
    const unlistenUpdate = listen("toolbox-check-updates", () => {
      void checkUpdatesRef.current();
    });
    return () => {
      void unlistenClose.then((dispose) => dispose());
      void unlistenUpdate.then((dispose) => dispose());
    };
  }, []);
  useEffect(() => {
    if (!narrow || !rail) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setRail(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [narrow, rail]);
  useEffect(() => {
    if (current !== "section-analysis") return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      const state = await call<any>("ui.section.status").catch((error) => {
        if (!stopped)
          setEditorError(`接线图编辑状态读取失败：${String(error)}`);
        return null;
      });
      if (stopped || !state) return;
      setEditorError("");
      if (state.applied) {
        setForms((previous) => ({
          ...previous,
          "section-analysis": {
            ...previous["section-analysis"],
            topology_path: state.applied,
          },
        }));
        append(
          "section-analysis",
          "浏览器编辑的拓扑已应用，后续分析使用该快照。",
        );
      }
      if (!stopped && !state.closed)
        timer = setTimeout(() => {
          void poll();
        }, 250);
    }
    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [current, editorEpoch]);
  const fetchUpdate = useCallback(() => {
    if (updateCheck.current) return updateCheck.current;
    const request = (async () => {
      let dispose: (() => void) | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        let finish!: () => void;
        const done = new Promise<void>((resolve) => {
          finish = resolve;
        });
        dispose = await listen<{ kind: string }>(
          "backend-event",
          ({ payload }) => {
            if (
              payload.kind === "update-available" ||
              payload.kind === "update-error"
            )
              finish();
          },
        );
        await call("updates.check");
        let status = await call<any>("updates.status");
        if (status.checking) {
          timer = setTimeout(finish, 30_000);
          await done;
          status = await call<any>("updates.status");
        }
        if (status.checking) return { error: "更新检查超时，请稍后重试。" };
        if (!status.error) setAvailableUpdate(status.release);
        return status.error ? { error: status.error } : status;
      } catch (error) {
        return { error: String(error) };
      } finally {
        clearTimeout(timer);
        dispose?.();
      }
    })();
    updateCheck.current = request;
    void request.finally(() => {
      updateCheck.current = null;
    });
    return request;
  }, []);
  useEffect(() => {
    if (boot && !sample) void fetchUpdate();
  }, [boot, sample, fetchUpdate]);
  async function checkUpdates() {
    if (sample) {
      setUpdatePanel({ error: "离线样例不连接更新服务。" });
      return;
    }
    setUpdatePanel({ checking: true });
    const status = await fetchUpdate();
    setUpdatePanel((previous: any) => (previous?.checking ? status : previous));
  }
  const checkUpdatesRef = useRef(checkUpdates);
  checkUpdatesRef.current = checkUpdates;
  async function waitUpdateTask(id: string) {
    updateJob.current = id;
    const task = await awaitTask(id);
    if (task.state !== "succeeded")
      throw new Error(
        task.state === "cancelled" ? "已取消下载" : (task.error ?? "更新失败"),
      );
    return task.result;
  }
  async function performUpdate() {
    const release = updatePanel?.release;
    if (!release || !release.asset || !(await flush.current())) return;
    try {
      await wpsSave.current;
      await call("ui.credentials.cancel");
      await call("updates.reserve");
      setUpdatePanel({
        release,
        downloading: true,
        progress: 0,
        status: "正在连接 GitHub…",
      });
      const download = await call<string>("updates.download", {
        version: release.version,
      });
      const result = await waitUpdateTask(download);
      setUpdatePanel({
        release,
        installing: true,
        progress: 1,
        status: "正在校验镜像和应用，准备自动安装…",
      });
      const install = await call<string>("updates.prepare_install", {
        version: release.version,
        path: result.outputs[0],
      });
      await waitUpdateTask(install);
      await call("updates.commit_install");
      await invoke("webview_close", { cancel: false });
    } catch (error) {
      try {
        await call("updates.abort");
      } catch {}
      setUpdatePanel({ release, error: String(error) });
    } finally {
      updateJob.current = null;
    }
  }
  function dismissUpdate() {
    if (updatePanel?.installing) return;
    if (updatePanel?.downloading && updateJob.current) {
      void call("cancel", { task_id: updateJob.current });
      setUpdatePanel((previous: any) => ({
        ...previous,
        status: "正在取消下载…",
      }));
    } else setUpdatePanel(null);
  }
  const orderedTasks = useMemo(
    () =>
      [...tasks].sort(
        (a, b) =>
          (a.created_at ? Date.parse(a.created_at) : 0) -
          (b.created_at ? Date.parse(b.created_at) : 0),
      ),
    [tasks],
  );
  useEffect(() => {
    if (boot)
      document
        .getElementById(`nav-${current}`)
        ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [boot, current]);
  const hotkeys = useRef<(event: KeyboardEvent) => void>(() => {});
  hotkeys.current = (event) => {
    if (
      !boot ||
      !event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.shiftKey ||
      event.repeat ||
      event.isComposing ||
      event.defaultPrevented
    )
      return;
    if (document.querySelector("dialog[open]")) return;
    if (["k", "Enter", "."].includes(event.key)) event.preventDefault();
    if (event.key === "k") setCommandsOpen(true);
    if (event.key === ".") setRail((visible) => !visible);
    if (event.key === "Enter") {
      const selector = "button[data-action].primary:not(:disabled)";
      const focused = document.activeElement;
      const primaryActions =
        page.current?.querySelectorAll<HTMLButtonElement>(selector);
      if (
        focused instanceof HTMLButtonElement &&
        focused.matches(selector) &&
        page.current?.contains(focused)
      ) {
        focused.click();
      } else if (primaryActions?.length === 1) {
        primaryActions[0].click();
      } else if (focused && page.current?.contains(focused)) {
        focused
          .closest(".tb-frame")
          ?.querySelector<HTMLButtonElement>(selector)
          ?.click();
      }
    }
  };
  useEffect(() => {
    const handler = (event: KeyboardEvent) => hotkeys.current(event);
    window.addEventListener("keydown", handler);
    const menu = listen("toolbox-commands", () => {
      if (!document.querySelector("dialog[open]")) setCommandsOpen(true);
    });
    return () => {
      window.removeEventListener("keydown", handler);
      void menu.then((dispose) => dispose()).catch(() => {});
    };
  }, []);
  if (!boot)
    return (
      <main className="tb-loading">
        {bootError ? (
          <>
            <p role="alert">{bootError}</p>
            <Button
              run={() => {
                setBootError("");
                setBootAttempt((n) => n + 1);
              }}
            >
              重试加载
            </Button>
            <Button
              run={() => {
                void invoke("webview_close", { cancel: false }).catch(
                  (reason) => setBootError(String(reason)),
                );
              }}
            >
              退出
            </Button>
          </>
        ) : (
          <p role="status">正在加载电力工具箱…</p>
        )}
      </main>
    );
  const tool =
    boot.catalog.find((item) => item.id === current) ?? boot.catalog[0];
  const toolStates = new Map<string, string>();
  for (const item of orderedTasks) {
    if (!item.tool_id) continue;
    if (!terminal(item)) toolStates.set(item.tool_id, "running");
    else if (toolStates.get(item.tool_id) !== "running")
      toolStates.set(item.tool_id, item.state);
  }
  const values = forms[current] ?? {};
  const active = tasks.find(
    (task) => task.tool_id === current && !terminal(task),
  );

  const recentTask = orderedTasks
    .filter((task) => task.tool_id === current && terminal(task))
    .at(-1);
  const visibleTasks = orderedTasks
    .filter((task) => !hiddenTasks.has(task.id))
    .reverse();
  const selectedRecord = tasks.find((task) => task.id === taskDetails);
  const toolForRecord = boot.catalog.find(
    (item) => item.id === selectedRecord?.tool_id,
  );
  async function retry(task: Task) {
    try {
      const original = await call<{
        tool_id: string;
        action: string;
        values: Values;
      }>("task.retry", { task_id: task.id });
      const targets = Object.entries(original.values).flatMap(([key, value]) =>
        (Array.isArray(value) ? value : [value]).filter(
          (item) =>
            typeof item === "string" &&
            item.startsWith("/") &&
            (!key.endsWith("_workbook") ||
              original.values[key.replace("_workbook", "_selected")]),
        ),
      );
      const id = await execute(
        original.tool_id,
        original.action,
        original.values,
        false,
        {
          gate: [
            `重新运行「${task.name}」？将使用该次任务的原始参数。`,
            ...targets,
          ].join("\n"),
        },
      );
      if (id) setTaskDetails(id);
    } catch (cause) {
      await message(String(cause), { title: "重试任务失败", kind: "error" });
    }
  }
  async function manualLogin(toolId: string) {
    setTaskDetails("");
    if (toolId !== current) navigate(toolId);
    try {
      await execute(toolId, "login");
    } catch (cause) {
      await message(String(cause), {
        title: "打开人工登录失败",
        kind: "error",
      });
    }
  }
  const busy =
    !!active ||
    !!pending[current] ||
    !!updatePanel?.downloading ||
    !!updatePanel?.installing;
  const update = (patch: Values) => {
    if (formError) setFormError(null);
    setForms((previous) => ({
      ...previous,
      [current]: { ...previous[current], ...patch },
    }));
  };
  async function openOutput() {
    const selected = { ...values };
    page.current
      ?.querySelectorAll<HTMLInputElement>("input[data-field]")
      .forEach((input) => {
        const key = input.dataset.field!;
        if (input.type === "checkbox") selected[key] = input.checked;
        else if (input.type !== "radio" || input.checked)
          selected[key] = input.value;
      });
    try {
      const path = await call<string>("ui.output.directory", {
        tool_id: current,
        values: selected,
      });
      await invoke("open_path", { path });
    } catch (error) {
      await message(String(error), { title: "打开目录失败", kind: "error" });
    }
  }
  async function autoMatch() {
    if (matching) return;
    setMatching(true);
    try {
      if (current === "trade-analysis") {
        update(await call("ui.trade.match"));
        return;
      }
      const day =
        document.querySelector<HTMLInputElement>('[data-field="report_date"]')
          ?.value ?? values.report_date;
      const result = await call<{
        day: string;
        matched: Values;
        existing: Values;
      }>("ui.report.match", {
        report_date: day,
        paths: {
          online_workbook: values.online_workbook,
          day_ahead_workbook: values.day_ahead_workbook,
          daily_workbook: values.daily_workbook,
        },
      });
      setForms((previous) => {
        const form = previous[current];
        if (form.report_date !== day && form.report_date !== result.day)
          return previous;
        return {
          ...previous,
          [current]: {
            ...form,
            ...result.matched,
            _report_match: result.matched,
            _report_existing_dates: result.existing,
            _match_date: result.day,
          },
        };
      });
    } catch (error) {
      await message(String(error), { title: "自动匹配失败", kind: "error" });
    } finally {
      setMatching(false);
    }
  }
  const uploadPreview =
    current === "summary-upload" && recentTask?.result?.upload_preview;
  return (
    <div className={`toolbox-app ${rail ? "with-rail" : ""}`}>
      <aside className="toolbox-sidebar">
        <h2 className="sidebar-title">电力工作台</h2>
        <div className="update-space">
          {availableUpdate && (
            <Button
              className="new-update"
              run={() => setUpdatePanel({ release: availableUpdate })}
            >
              有新版本
            </Button>
          )}
        </div>
        <nav aria-label="工具模块">
          {[...new Set(boot.catalog.map((item) => item.category))].map(
            (category) => (
              <section key={category}>
                <h2>{category}</h2>
                {boot.catalog
                  .filter((item) => item.category === category)
                  .map((item) => {
                    const state = toolStates.get(item.id);
                    return (
                      <button
                        key={item.id}
                        id={`nav-${item.id}`}
                        className={current === item.id ? "selected" : ""}
                        aria-current={current === item.id ? "page" : undefined}
                        onClick={() => navigate(item.id)}
                      >
                        <span className="nav-label">{item.name}</span>
                        {state && (
                          <span
                            className={`nav-dot ${state}`}
                            aria-label={taskLabels[state] ?? state}
                            title={taskLabels[state] ?? state}
                          />
                        )}
                      </button>
                    );
                  })}
              </section>
            ),
          )}
        </nav>
      </aside>
      <main
        ref={page}
        className={`tool-page ${current === "wps-writer" ? "wps-page" : ""}`}
        data-tool={current}
        id="tool-page"
      >
        {hostError && (
          <div className="error">
            <p role="alert">{hostError}</p>
            <Button run={dismissHostError}>关闭后台错误提示</Button>
          </div>
        )}
        {((!backendDisconnected && error) ||
          (current === "section-analysis" && editorError)) && (
          <div className="error">
            <p role="alert">{(!backendDisconnected && error) || editorError}</p>
            {!backendDisconnected && error && (
              <Button
                run={() => {
                  void refresh().catch(() => {});
                }}
              >
                重试读取任务状态
              </Button>
            )}
            {current === "section-analysis" && editorError && (
              <Button run={() => setEditorEpoch((epoch) => epoch + 1)}>
                重试读取编辑状态
              </Button>
            )}
          </div>
        )}
        <h1 id={`tool-heading-${current}`}>
          {current === "wps-writer" ? "WPS 写入工具" : tool.name}
        </h1>
        {formError && (
          <p
            id="tool-form-error"
            ref={formAlert}
            className="error"
            role="alert"
            tabIndex={-1}
          >
            {formError.message}
          </p>
        )}
        {current === "wps-writer" ? (
          wps && (
            <WpsEditor
              config={wps}
              busy={busy}
              onConfig={async (config) => {
                setWps(config);
                const pending = wpsSave.current
                  .catch(() => {})
                  .then(() => call<void>("wps.save", { config }));
                wpsSave.current = pending;
                await pending;
              }}
              execute={(action, values) =>
                execute("wps-writer", action, values, true)
              }
            />
          )
        ) : (
          <PageForms
            tool={tool}
            values={values}
            setValues={update}
            busy={busy}
            matching={matching}
            run={(action) => {
              void run(action);
            }}
            openOutput={() => {
              void openOutput();
            }}
            autoMatch={() => {
              void autoMatch();
            }}
            editor={() => {
              void call("ui.section.editor", {
                input_path: values.files?.length === 1 ? values.files[0] : null,
              })
                .then(() => setEditorEpoch((epoch) => epoch + 1))
                .catch((error) =>
                  message(String(error), {
                    title: "浏览器编辑",
                    kind: "error",
                  }),
                );
            }}
            manual={() => {
              const path =
                page.current?.querySelector<HTMLInputElement>(
                  '[data-field="day_report"]',
                )?.value ?? values.day_report;
              void call<string>("ui.market.report_date", { path })
                .then((day) => {
                  update({
                    day_report: path,
                    _report_date: day,
                    ...(day !== values._manual_report_date
                      ? { manual_market: "" }
                      : {}),
                  });
                  setManual(true);
                })
                .catch((error) =>
                  message(String(error), {
                    title: "报告日期识别失败",
                    kind: "error",
                  }),
                );
            }}
            resultPaths={
              !busy && recentTask?.state === "succeeded"
                ? recentTask.result?.outputs
                : undefined
            }
            uploadPreview={uploadPreview || undefined}
            reportDate={(path, reportError = true) => {
              if (!path.trim()) return;
              void call<string>("ui.market.report_date", { path })
                .then((day) => {
                  setForms((previous) => {
                    const report = previous["market-report"];
                    if (report.day_report !== path) return previous;
                    return {
                      ...previous,
                      "market-report": {
                        ...report,
                        _report_date: day,
                        ...(day !== report._manual_report_date
                          ? { manual_market: "" }
                          : {}),
                      },
                    };
                  });
                })
                .catch((error) => {
                  if (reportError)
                    void message(String(error), {
                      title: "报告日期识别失败",
                      kind: "error",
                    });
                });
            }}
          />
        )}
        <TaskResults task={recentTask} />
        <LogConsole
          key={current}
          tool={tool}
          version={boot.version}
          text={logs[current] ?? ""}
          status={
            pending[current] && !active
              ? "正在准备…"
              : recentTask?.state === "succeeded"
                ? "已完成"
                : recentTask?.state === "cancelled"
                  ? "已取消"
                  : recentTask?.state === "failed"
                    ? "执行失败"
                    : ""
          }
          task={active ?? recentTask}
          busy={!!active || !!pending[current]}
          cancellable={!!active?.cancellable && active.state !== "cancelling"}
          manualLogin={
            tool.actions.some((action) => action.id === "login")
              ? () => void manualLogin(current)
              : undefined
          }
          cancel={() => {
            if (active) void cancel(active.id);
          }}
        />
      </main>
      {narrow && rail && (
        <div
          className="rail-backdrop"
          aria-hidden="true"
          onClick={() => setRail(false)}
        />
      )}
      <aside id="toolbox-rail" className="toolbox-rail" hidden={!rail}>
        <section className="task-center">
          <h2>任务中心</h2>
          {!visibleTasks.length ? (
            <p className="empty-records">暂无运行记录</p>
          ) : (
            <>
              <ul className="task-list" aria-label="运行记录">
                {(allTasks ? visibleTasks : visibleTasks.slice(0, 12)).map(
                  (task) => (
                    <li key={task.id} className="task-item">
                      <button
                        aria-pressed={taskDetails === task.id}
                        className={`${taskDetails === task.id ? "selected" : ""} ${task.state}`}
                        title={
                          task.tool_id
                            ? `查看「${task.name}」本次运行`
                            : task.name
                        }
                        onClick={() => {
                          setTaskDetails(task.id);
                        }}
                      >
                        {taskLabels[task.state]} · {task.name}
                      </button>
                      {!terminal(task) && task.cancellable && (
                        <Button
                          className="quiet task-inline-cancel"
                          aria-label={`取消 ${task.name}`}
                          run={() => {
                            void cancel(task.id);
                          }}
                        >
                          取消
                        </Button>
                      )}
                    </li>
                  ),
                )}
              </ul>
              {visibleTasks.length > 12 && (
                <Button run={() => setAllTasks(!allTasks)}>
                  {allTasks ? "仅看最近 12 条" : "查看全部"}
                </Button>
              )}
            </>
          )}
          {visibleTasks.some(terminal) && (
            <Button
              className="quiet"
              run={() => {
                setHiddenTasks(
                  (previous) =>
                    new Set([
                      ...previous,
                      ...visibleTasks.filter(terminal).map((task) => task.id),
                    ]),
                );
              }}
            >
              清空已完成
            </Button>
          )}
        </section>
        <Credentials
          sample={sample}
          loginAvailable={
            current !== "wps-writer" &&
            current !== "section-analysis" &&
            tool.actions.some((item) => item.id === "login")
          }
          loginTask={orderedTasks
            .filter((task) => task.tool_id === current)
            .at(-1)}
          onStatus={setAccountStatus}
          register={(handler) => {
            flush.current = handler;
          }}
          login={() => {
            void run("login");
          }}
        />
        <Diagnostics />
      </aside>
      <footer className="toolbox-status">
        {!rail && accountStatus && (
          <span className="account-summary" role="status">
            {accountStatus}
          </span>
        )}
        <span className="toolbar-spacer" />
        {(sample || dev) && (
          <span className={`sample-indicator ${sample ? "sample" : ""}`}>
            {sample ? "离线样例" : "开发调试模式"}
          </span>
        )}
        <Button
          className="quiet"
          aria-controls="toolbox-rail"
          aria-expanded={rail}
          run={() => setRail(!rail)}
        >
          {runningCount > 0
            ? `辅助面板 · ${runningCount} 运行中`
            : rail
              ? "收起辅助面板"
              : "展开辅助面板"}
        </Button>
        <span className="version">v{boot.version}</span>
        {dev && (
          <Button
            className="quiet"
            run={() => {
              void close(true);
            }}
          >
            重启源码版
          </Button>
        )}
      </footer>
      {commandsOpen && (
        <Commands
          onClose={() => setCommandsOpen(false)}
          entries={[
            {
              id: "daily",
              label: "每日工作流",
              keywords: "串联 日清 复盘",
              run: () => setDailyOpen(true),
            },
            {
              id: "update",
              label: "检查更新",
              keywords: "版本",
              run: () => void checkUpdates(),
            },
            {
              id: "tasks",
              label: "任务中心",
              keywords: "历史 日志",
              run: () => setRail(true),
            },
            ...(tool.description || tool.notes
              ? [
                  {
                    id: "notes",
                    label: `查看「${tool.name}」说明`,
                    keywords: "口径 规则 帮助",
                    run: () => setNotesOpen(true),
                  },
                ]
              : []),
            ...boot.catalog.map((item) => ({
              id: item.id,
              label: item.name,
              keywords: item.id,
              run: () => navigate(item.id),
            })),
          ]}
        />
      )}
      {notesOpen && (
        <Modal
          title={`${tool.name} · 说明`}
          onClose={() => setNotesOpen(false)}
        >
          {tool.description && <p>{tool.description}</p>}
          {tool.notes && <p>{tool.notes}</p>}
        </Modal>
      )}
      <DailyWorkflow
        open={dailyOpen}
        onClose={() => setDailyOpen(false)}
        catalog={boot.catalog}
        forms={forms}
        tasks={tasks}
        sample={sample}
        execute={(id, action, input, gate) =>
          execute(id, action, input, false, { gate })
        }
        awaitTask={awaitTask}
      />
      {selectedRecord && (
        <Modal
          title={`${selectedRecord.name} · 本次运行`}
          onClose={() => setTaskDetails("")}
          wide
        >
          <p>
            {
              toolForRecord?.actions.find(
                (item) => item.id === selectedRecord.action,
              )?.label
            }{" "}
            {taskLabels[selectedRecord.state]}{" "}
            {selectedRecord.started_at &&
              new Date(selectedRecord.started_at).toLocaleString("zh-CN")}
          </p>
          {selectedRecord.error && (
            <p className="error" role="alert">
              {selectedRecord.error}
            </p>
          )}
          <TaskResults task={selectedRecord} />
          {taskLogs[selectedRecord.id] && (
            <pre className="record-log">{taskLogs[selectedRecord.id]}</pre>
          )}
          <div className="update-actions">
            {needsManualLogin(selectedRecord) &&
              boot.catalog
                .find((item) => item.id === selectedRecord.tool_id)
                ?.actions.some((action) => action.id === "login") && (
                <Button run={() => void manualLogin(selectedRecord.tool_id)}>
                  打开浏览器人工登录
                </Button>
              )}
            {selectedRecord.state === "failed" && selectedRecord.tool_id && (
              <Button
                disabled={
                  !!pending[selectedRecord.tool_id] ||
                  tasks.some(
                    (task) =>
                      task.tool_id === selectedRecord.tool_id &&
                      !terminal(task),
                  )
                }
                run={() => void retry(selectedRecord)}
              >
                重试任务
              </Button>
            )}
            {!terminal(selectedRecord) && selectedRecord.cancellable && (
              <Button
                disabled={selectedRecord.state === "cancelling"}
                run={() => void cancel(selectedRecord.id)}
              >
                取消任务
              </Button>
            )}
          </div>
        </Modal>
      )}
      {manual && current === "market-report" && (
        <ManualMarket
          reportDate={values._report_date}
          initial={parseManualMarket(values.manual_market)}
          onClose={() => setManual(false)}
          closeGuard={manualClose}
          onSave={(data) => {
            update({
              _manual_report_date: values._report_date,
              manual_market: Object.keys(data).length
                ? JSON.stringify(data)
                : "",
            });
            setManual(false);
          }}
        />
      )}
      {updatePanel && (
        <Modal
          title={updatePanel.release ? "软件更新" : "检查更新"}
          onClose={dismissUpdate}
        >
          {updatePanel.checking ? (
            <p>正在检查更新…</p>
          ) : updatePanel.error && !updatePanel.release ? (
            <p role="alert">{updatePanel.error}</p>
          ) : updatePanel.release ? (
            <>
              <h3>发现新版本 {updatePanel.release.version}</h3>
              <p>
                当前 v{boot.version} → {updatePanel.release.version} · Apple
                芯片
              </p>
              <pre className="release-notes">
                {updatePanel.release.notes ?? updatePanel.release.body ?? ""}
              </pre>
              {(updatePanel.downloading || updatePanel.installing) && (
                <>
                  <progress
                    aria-label="更新进度"
                    max={1}
                    value={updatePanel.progress ?? 0}
                  />
                  <p role="status">{updatePanel.status}</p>
                </>
              )}
              {updatePanel.error && <p role="alert">{updatePanel.error}</p>}
              <footer className="update-actions">
                <Button
                  run={() => {
                    void call("ui.updates.page", {
                      url: updatePanel.release.page,
                    });
                  }}
                >
                  发布页面
                </Button>
                <span className="toolbar-spacer" />
                <Button disabled={!!updatePanel.installing} run={dismissUpdate}>
                  {updatePanel.downloading ? "取消下载" : "稍后"}
                </Button>
                <Button
                  primary
                  disabled={
                    !!updatePanel.downloading ||
                    !!updatePanel.installing ||
                    !updatePanel.release.asset
                  }
                  run={() => {
                    void performUpdate();
                  }}
                >
                  {updatePanel.installing
                    ? "安装准备中…"
                    : updatePanel.downloading
                      ? "下载中…"
                      : updatePanel.error
                        ? "重试下载"
                        : "开始更新"}
                </Button>
              </footer>
            </>
          ) : (
            <p>当前已是最新版本。</p>
          )}
        </Modal>
      )}
    </div>
  );
}
