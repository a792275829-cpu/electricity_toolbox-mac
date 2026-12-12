import {
  memo,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type Ref,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { message } from "@tauri-apps/plugin-dialog";
import { call } from "../api";
import { Button, Modal, copyText } from "./controls";
import { Icon } from "./icons";
import {
  needsManualLogin,
  taskLabels,
  terminal,
  type Task,
  type Tool,
} from "./types";

const basename = (path: string) => path.split("/").pop() ?? path;

export const TaskResults = memo(function TaskResults({
  task,
}: {
  task?: Task;
}) {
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
  const [zoom, setZoom] = useState("");
  if (!outputs.length && !missing.length && !caption) return null;
  return (
    <section className="task-results" aria-label="本次结果">
      <span className="muted">本次结果</span>
      {caption && !outputs.length && <span role="status">{caption}</span>}
      {typeof thumbnail === "string" &&
        thumbnail.startsWith("data:image/jpeg;base64,") && (
          <Button
            variant="quiet"
            className="wind-preview-button"
            aria-label="放大风力预测截图"
            run={() => setZoom(thumbnail)}
          >
            <img className="wind-thumbnail" src={thumbnail} alt="" />
          </Button>
        )}
      {zoom && (
        <Modal title="风力预测截图" wide onClose={() => setZoom("")}>
          <img className="wind-preview" src={zoom} alt="本次风力预测截图" />
        </Modal>
      )}
      {outputs.map((path) => (
        <Button
          key={path}
          title={path}
          className="result-chip"
          icon={<Icon name="file" size={14} />}
          run={() => {
            void invoke("open_path", { path }).catch((error) =>
              message(String(error), { title: "打开结果失败", kind: "error" }),
            );
          }}
        >
          <span>{basename(path)}</span>
        </Button>
      ))}
      {!!missing.length && (
        <span className="badge warning" role="status">
          缺少场站：{missing.join("、")}
        </span>
      )}
    </section>
  );
});

export function ExecutionDock({
  actionSlot,
  resultTask,
  ...props
}: ComponentProps<typeof LogConsole> & {
  actionSlot?: Ref<HTMLDivElement>;
  resultTask?: Task;
}) {
  return (
    <div className="execution-dock">
      <LogConsole {...props} />
      <TaskResults task={props.busy ? undefined : resultTask} />
      {actionSlot && <div className="dock-actions" ref={actionSlot} />}
    </div>
  );
}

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
                已用 {String(Math.floor(elapsed / 60)).padStart(2, "0")}:
                {String(elapsed % 60).padStart(2, "0")}
              </span>
            )}
          </>
        )}
        {busy && (
          <Button
            variant="danger"
            icon={<Icon name="stop" size={14} />}
            disabled={!cancellable}
            run={cancel}
          >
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
          <span aria-label="运行日志">
            <Icon name="terminal" />
          </span>
          <span className="log-summary" title={summary}>
            {summary}
          </span>

          <Button
            icon={<Icon name="copy" size={14} />}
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
            icon={<Icon name="chevron" size={14} />}
            aria-expanded={inlineOpen}
            run={() => setInlineOpen((open) => !open)}
          >
            {inlineOpen ? "收起日志" : "展开日志"}
          </Button>
          <Button
            icon={<Icon name="search" size={14} />}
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
