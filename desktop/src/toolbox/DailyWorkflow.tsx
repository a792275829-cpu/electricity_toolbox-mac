import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { call } from "../api";
import { Button, Modal, choosePath, shiftDate } from "./controls";
import {
  taskLabels,
  terminal,
  type Task,
  type Tool,
  type Values,
} from "./types";

const days = [
  ["d", "D"],
  ["d1", "D-1"],
  ["d2", "D-2"],
] as const;
type DayKey = (typeof days)[number][0];
type Context = {
  dates: Record<DayKey, string>;
  files: Record<DayKey, string>;
  review_dir: string;
};
const workflowTools = [
  "online-energy",
  "trade-analysis",
  "market-table",
  "transaction-info",
  "power-benefit",
  "spot-price",
  "report",
  "summary-upload",
] as const;
type ToolId = (typeof workflowTools)[number];
type Step = {
  tool: ToolId;
  values: Values;
  state: "waiting" | "running" | "failed" | "succeeded" | "skipped";
  task?: string;
  error?: string;
  outputs?: string[];
};
type Checkpoint = { context: Context; steps: Step[] };
const storageKey = "toolbox.dailyWorkflow.v1";

export function dailyValues(
  id: ToolId,
  context: Context,
  defaults: Values,
): Values {
  const { d, d1 } = context.dates;
  const { files } = context;
  switch (id) {
    case "online-energy":
      return { start_date: d1, end_date: d1 };
    case "trade-analysis":
      if (!files.d || !files.d2)
        throw new Error("交易分析需要 D、D-2 清分文件。");
      return { files: [files.d, files.d2] };
    case "report":
      if (defaults.generate_word && days.some(([key]) => !files[key]))
        throw new Error("早报需要 D、D-1、D-2 三份清分文件。");
      return {
        report_date: d,
        online_workbook: files.d1,
        day_ahead_workbook: files.d,
        daily_workbook: files.d2,
      };
    case "spot-price":
      return { start_date: d1, end_date: d };
    case "market-table":
    case "transaction-info":
    case "power-benefit":
      return { start_date: d, end_date: d };
    case "summary-upload":
      return { input_dir: context.review_dir };
  }
}

export function workflowConfirmation(tool: Tool, values: Values): string {
  const keys = [
    "workbook",
    "input_dir",
    "guihu_workbook",
    "tuolian_workbook",
    "haifeng_workbook",
  ];
  const targets = keys
    .filter(
      (key) =>
        values[key] &&
        (!key.endsWith("_workbook") ||
          values[key.replace("_workbook", "_selected")]),
    )
    .map((key) => String(values[key]));
  if (!targets.length && tool.id !== "report") return "";
  const dates = [
    ...new Set(
      [values.start_date, values.end_date, values.report_date].filter(Boolean),
    ),
  ];
  return [tool.name, dates.join(" 至 "), ...targets].filter(Boolean).join("\n");
}

function restoreCheckpoint(): Checkpoint | null {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || "null");
    return saved?.context?.dates?.d &&
      Array.isArray(saved.steps) &&
      saved.steps.every((step: Step) => workflowTools.includes(step.tool))
      ? saved
      : null;
  } catch {
    return null;
  }
}

export function DailyWorkflow({
  open,
  onClose,
  catalog,
  forms,
  tasks,
  execute,
  awaitTask,
  sample,
}: {
  open: boolean;
  onClose: () => void;
  catalog: Tool[];
  forms: Record<string, Values>;
  tasks: Task[];
  execute: (
    id: string,
    action: string,
    values: Values,
    gate: string,
  ) => Promise<string | null>;
  awaitTask: (id: string) => Promise<Task>;
  sample: boolean;
}) {
  const [checkpoint, setCheckpoint] = useState(() =>
    sample ? null : restoreCheckpoint(),
  );
  const defaultDate =
    catalog
      .find((tool) => tool.id === "market-table")
      ?.fields.find((field) => field.key === "end_date")?.default ?? "";
  const [date, setDate] = useState(
    () => checkpoint?.context.dates.d ?? defaultDate,
  );
  const [files, setFiles] = useState<Partial<Context["files"]>>({});
  const [suggested, setSuggested] = useState<Context | null>(null);
  const matched: Partial<Context["files"]> = suggested?.files ?? {};
  const [reviewPath, setReviewPath] = useState("");
  const [selected, setSelected] = useState<ToolId[]>(
    () => checkpoint?.steps.map(({ tool }) => tool) ?? [],
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const paused = useRef(false);
  const [pausedUi, setPausedUi] = useState(false);
  const byId = new Map(catalog.map((tool) => [tool.id, tool]));

  function save(next: Checkpoint | null) {
    if (!sample) {
      if (next) localStorage.setItem(storageKey, JSON.stringify(next));
      else localStorage.removeItem(storageKey);
    }
    setCheckpoint(next);
  }

  useEffect(() => {
    if (!open || checkpoint || !date) return;
    let current = true;
    void call<Context>("ui.daily.context", { date }).then(
      (result) => {
        if (current) setSuggested(result);
      },
      () => {
        if (current) setSuggested(null);
      },
    );
    return () => {
      current = false;
    };
  }, [date, open, checkpoint]);

  async function launch(mode: "start" | "continue" | "retry" | "skip") {
    if (running.current) return;
    running.current = true;
    paused.current = false;
    setPausedUi(false);
    setBusy(true);
    setError("");
    let next = checkpoint;
    const change = (index: number, patch: Partial<Step>) => {
      next = {
        ...next!,
        steps: next!.steps.map((step, i) =>
          i === index ? { ...step, ...patch } : step,
        ),
      };
      save(next);
    };
    try {
      if (mode === "start" && selected.length) {
        const context = await call<Context>("ui.daily.context", {
          date,
          files,
        });
        const steps: Step[] = [];
        for (const id of workflowTools.filter((id) => selected.includes(id))) {
          const tool = byId.get(id)!;
          const defaults = forms[id] ?? {};
          const values = Object.fromEntries(
            tool.fields.map((field) => [
              field.key,
              defaults[field.key] ?? field.default,
            ]),
          );
          Object.assign(values, dailyValues(id, context, values));
          if (id === "summary-upload")
            values.input_dir = reviewPath || values.input_dir;
          try {
            const prepared = await call<{ values: Values }>("prepare_task", {
              tool_id: id,
              action: "run",
              values,
            });
            steps.push({ tool: id, values: prepared.values, state: "waiting" });
          } catch (cause) {
            throw new Error(`${tool.name}：${String(cause)}`);
          }
        }
        next = { context, steps };
        save(next);
      }
      if (!next) return;
      for (let index = 0; index < next.steps.length; index += 1) {
        const step = next.steps[index];
        if (
          paused.current ||
          step.state === "succeeded" ||
          step.state === "skipped"
        ) {
          if (paused.current) break;
          continue;
        }
        const existing = tasks.find((task) => task.id === step.task);
        if (
          (step.state === "running" || step.state === "failed") &&
          !existing &&
          mode === "continue"
        )
          break;
        if (step.state === "failed" && mode === "continue") break;
        if (
          mode === "skip" &&
          (step.state === "failed" || (step.state === "running" && !existing))
        ) {
          change(index, { state: "skipped" });
          mode = "continue";
          continue;
        }
        try {
          let taskId = step.state === "running" ? existing?.id : undefined;
          if (!taskId) {
            change(index, {
              state: "running",
              task: undefined,
              error: undefined,
            });
            const tool = byId.get(step.tool)!;
            const gate = workflowConfirmation(tool, step.values);
            const output =
              tool.id === "report"
                ? await call<string>("ui.output.directory", {
                    tool_id: tool.id,
                    values: step.values,
                  })
                : "";
            taskId =
              (await execute(
                step.tool,
                "run",
                step.values,
                [gate, output].filter(Boolean).join("\n"),
              )) ?? undefined;
            if (!taskId) {
              change(index, {
                state: "failed",
                error: "步骤未启动，可重试或跳过。",
              });
              break;
            }
            change(index, { task: taskId });
          }
          const task = await awaitTask(taskId);
          if (task.state !== "succeeded") {
            change(index, {
              state: "failed",
              error: task.error || "步骤已取消。",
            });
            break;
          }
          change(index, {
            state: "succeeded",
            outputs: task.result?.outputs ?? [],
          });
          mode = "continue";
        } catch (cause) {
          change(index, { state: "failed", error: String(cause) });
          break;
        }
      }
    } catch (cause) {
      setError(String(cause));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  if (!open) return null;
  const next = checkpoint?.steps.find(
    (step) => step.state !== "succeeded" && step.state !== "skipped",
  );
  const known = tasks.find((task) => task.id === next?.task);
  const uncertain = next?.state === "running" && !known;
  async function choose(key: DayKey | "review") {
    try {
      const value = await choosePath(
        `workflow.${key}`,
        key === "review"
          ? reviewPath || suggested?.review_dir || ""
          : (files[key] ?? matched[key] ?? ""),
        ["xlsx"],
        key === "review",
        false,
        false,
        key === "review",
      );
      if (typeof value !== "string") return;
      if (key === "review") setReviewPath(value);
      else setFiles((previous) => ({ ...previous, [key]: value }));
    } catch (cause) {
      setError(String(cause));
    }
  }
  return (
    <Modal title="每日工作流" wide onClose={onClose}>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {checkpoint ? (
        <>
          <p>基准日 {checkpoint.context.dates.d}</p>
          <ol className="workflow-steps">
            {checkpoint.steps.map((step) => {
              const task = tasks.find((item) => item.id === step.task);
              const state =
                step.state === "running" && task
                  ? taskLabels[task.state]
                  : {
                      waiting: "等待",
                      running: "待核对",
                      failed: "已暂停",
                      succeeded: "完成",
                      skipped: "跳过",
                    }[step.state];
              return (
                <li key={step.tool}>
                  <strong>{byId.get(step.tool)?.name}</strong> · {state}
                  {task && !terminal(task) && (
                    <progress
                      max={1}
                      value={task.progress ?? undefined}
                      aria-label="步骤进度"
                    />
                  )}
                  {step.error && <p role="status">{step.error}</p>}
                  {step.outputs?.map((path) => (
                    <Button
                      className="quiet"
                      key={path}
                      title={path}
                      run={() =>
                        void invoke("open_path", { path }).catch((cause) =>
                          setError(String(cause)),
                        )
                      }
                    >
                      {path.split("/").pop()}
                    </Button>
                  ))}
                </li>
              );
            })}
          </ol>
          {uncertain && (
            <p role="alert">
              上次执行结果未知。请先核对原工作簿或网站，再决定重试或跳过。
            </p>
          )}
          <div className="update-actions">
            {busy ? (
              <Button
                disabled={pausedUi}
                run={() => {
                  paused.current = true;
                  setPausedUi(true);
                }}
              >
                当前步骤结束后暂停
              </Button>
            ) : next && (next.state === "failed" || uncertain) ? (
              <>
                <Button run={() => void launch("skip")}>跳过这一步</Button>
                <Button primary run={() => void launch("retry")}>
                  重试这一步
                </Button>
              </>
            ) : (
              next && (
                <Button primary run={() => void launch("continue")}>
                  继续运行
                </Button>
              )
            )}
            {!busy && (
              <Button
                disabled={!!known && !terminal(known)}
                run={() => {
                  try {
                    save(null);
                    setDate(defaultDate);
                    setFiles({});
                    setSuggested(null);
                    setReviewPath("");
                  } catch (cause) {
                    setError(String(cause));
                  }
                }}
              >
                新建流程
              </Button>
            )}
          </div>
        </>
      ) : (
        <>
          <label className="workflow-date">
            基准日{" "}
            <input
              type="date"
              value={date}
              disabled={busy}
              onChange={(event) => {
                setDate(event.target.value);
                setFiles({});
                setReviewPath("");
                setSuggested(null);
              }}
            />
          </label>
          {days.map(([key, label], index) => (
            <div className="workflow-file" key={key}>
              <Button disabled={busy} run={() => void choose(key)}>
                {label} 清分文件
              </Button>
              <span title={files[key] || matched[key]}>
                {(files[key] || matched[key])?.split("/").pop() ||
                  shiftDate(date, -index) ||
                  "未选择"}
              </span>
            </div>
          ))}
          <fieldset disabled={busy} className="workflow-selection">
            <legend>执行步骤</legend>
            {workflowTools
              .filter(
                (id) => byId.has(id) && (!sample || id === "online-energy"),
              )
              .map((id) => (
                <label key={id}>
                  <input
                    type="checkbox"
                    checked={selected.includes(id)}
                    onChange={(event) =>
                      setSelected((previous) =>
                        event.target.checked
                          ? [...previous, id]
                          : previous.filter((entry) => entry !== id),
                      )
                    }
                  />{" "}
                  {byId.get(id)!.name}
                </label>
              ))}
          </fieldset>
          {selected.includes("summary-upload") && (
            <div className="workflow-file">
              <Button disabled={busy} run={() => void choose("review")}>
                复盘目录
              </Button>
              <span title={reviewPath || suggested?.review_dir}>
                {reviewPath || suggested?.review_dir}
              </span>
            </div>
          )}
          <Button
            primary
            disabled={busy || !date || !selected.length}
            run={() => void launch("start")}
          >
            {busy ? "正在核对…" : "运行所选步骤"}
          </Button>
        </>
      )}
    </Modal>
  );
}
