import { createPortal } from "react-dom";
import { FileListCard } from "./FileListCard";
import { Icon } from "./icons";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { invoke } from "@tauri-apps/api/core";
import { message } from "@tauri-apps/plugin-dialog";
import { call } from "../api";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  Button,
  Check,
  DateFields,
  Frame,
  Segments,
  choosePath,
  copyText,
  shiftDate,
} from "./controls";
import type { Tool, Values } from "./types";

const fileName = (path: string) =>
  path.replace(/\/+$/, "").split("/").pop() || path;
const stations = [
  ["guihu", "归湖"],
  ["tuolian", "鮀莲"],
  ["haifeng", "海风"],
];
const reportInputs = [
  ["online_workbook", "前一日 Excel（上网电量）", -1],
  ["day_ahead_workbook", "报告日 Excel（日前电量/价格）", 0],
  ["daily_workbook", "前两日 Excel（日清数据）", -2],
] as const;
const reportSources = [
  ["day_report", "D 日收益表", 0],
  ["previous_report", "D-1 日收益表", -1],
  ["d2_report", "D-2 日收益表", -2],
] as const;

export function TextField({
  field,
  value,
  onChange,
  onBlur,
  disabled = false,
  type = "text",
  label,
  readOnly = false,
  list,
  errorId,
  placeholder,
  min,
  max,
  step,
}: {
  field: string;
  value: any;
  onChange: (value: string) => void;
  onBlur?: (value: string) => void;
  disabled?: boolean;
  type?: string;
  label?: string;
  readOnly?: boolean;
  list?: string;
  errorId?: string;
  placeholder?: string;
  min?: number;
  max?: number;
  step?: number;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.value !== String(value ?? ""))
      ref.current.value = String(value ?? "");
  }, [value]);
  return (
    <input
      ref={ref}
      id={`field-${field}`}
      data-field={field}
      aria-label={label ?? field}
      aria-invalid={errorId ? true : undefined}
      aria-describedby={errorId}
      type={type}
      defaultValue={value ?? ""}
      placeholder={placeholder}
      min={min}
      max={max}
      step={step}
      onInput={(event) => onChange(event.currentTarget.value)}
      onBlur={onBlur && ((event) => onBlur(event.currentTarget.value))}
      disabled={disabled}
      readOnly={readOnly}
      list={list}
    />
  );
}

type Props = {
  actionSlot?: HTMLDivElement | null;
  tool: Tool;
  values: Values;
  setValues: (patch: Values) => void;
  busy: boolean;
  matching?: boolean;
  run: (action?: string) => void;
  openOutput: () => void;
  autoMatch: () => void;
  manual: () => void;
  editor: () => void;
  reportDate: (path: string, reportError?: boolean) => void;
  resultPaths?: string[];
  uploadPreview?: {
    source: string;
    groups: {
      unit: string;
      target: string;
      files: string[];
      duplicates: string[];
    }[];
  };
};
export function PageForms(props: Props) {
  const {
    tool,
    values: v,
    setValues: update,
    busy,
    run,
    openOutput,
    autoMatch,
    manual,
    editor,
    reportDate,
  } = props;
  const id = tool.id;
  const pdfPath = id === "daily-pdf-parser" ? String(v.pdf_path ?? "") : "";
  const [pdfDate, setPdfDate] = useState({ path: "", date: "" });
  const [copiedPath, setCopiedPath] = useState({ field: "", text: "" });
  useEffect(() => {
    if (!copiedPath.text) return;
    const timer = setTimeout(
      () => setCopiedPath({ field: "", text: "" }),
      2500,
    );
    return () => clearTimeout(timer);
  }, [copiedPath]);
  useEffect(() => {
    if (!pdfPath) return;
    let ignored = false;
    const timer = setTimeout(() => {
      void call<string>("ui.daily.date", { path: pdfPath })
        .then((date) => {
          if (!ignored) setPdfDate({ path: pdfPath, date });
        })
        .catch(() => {
          if (!ignored) setPdfDate({ path: pdfPath, date: "" });
        });
    }, 250);
    return () => {
      ignored = true;
      clearTimeout(timer);
    };
  }, [pdfPath]);

  const action = (label: string, run: () => void, field?: string) => (
    <Button
      key={label}
      data-field={field}
      icon={
        label.startsWith("打开") ? (
          <Icon name="external" size={14} />
        ) : undefined
      }
      disabled={busy && !label.startsWith("打开")}
      run={run}
    >
      {label}
    </Button>
  );
  const businessAction = (
    label: string,
    taskAction = "run",
    primary = true,
  ) => (
    <Button
      id={`${id}-action-${taskAction}`}
      data-action={taskAction}
      primary={primary}
      icon={<Icon name={primary ? "play" : "file"} size={14} />}
      shortcut={primary ? "⌘↩" : undefined}
      disabled={busy}
      run={() => run(taskAction)}
    >
      {label}
    </Button>
  );
  const options = (
    <div className="form-options">
      <Check
        label="覆盖非空单元格"
        field="overwrite"
        value={!!v.overwrite}
        onChange={(overwrite) => update({ overwrite })}
      />
      <Check
        label="写入前生成时间戳备份"
        field="create_backup"
        value={!!v.create_backup}
        onChange={(create_backup) => update({ create_backup })}
      />
    </div>
  );
  const dates = (label: string, single?: string, optional = false) => (
    <div className="form-row">
      <label htmlFor={`${single ?? id}-start`}>{label}</label>
      <DateFields
        label={label}
        key={id + single}
        id={single ?? id}
        start={String(v[single ?? "start_date"] ?? "")}
        end={String(v.end_date ?? "")}
        range={!single}
        optional={optional}
        disabled={busy}
        onChange={(start, end) =>
          update(
            single ? { [single]: start } : { start_date: start, end_date: end },
          )
        }
      />
    </div>
  );
  async function applyPaths(
    field: string,
    paths: string[],
    directory = false,
    multiple = false,
  ) {
    const key = `${id}.${field}`;
    if (id === "group-upload" && field === "files") {
      const inspected = await call<Values>("ui.group.inspect", {
        files: paths,
      });
      update(inspected);
      if (inspected._selection)
        await call("ui.dialog.remember", {
          key,
          paths: inspected.files,
          path: paths[0],
        });
      return;
    }
    const value = multiple
      ? [...new Set([...(v[field] ?? []), ...paths])]
      : paths[0];
    update({ [field]: value });
    if (!directory && id !== "private-batch-upload")
      await call("ui.dialog.remember", {
        key,
        path: paths[0],
        ...(multiple ? { paths: value } : {}),
      });
    if (id === "daily-pdf-parser" && field === "pdf_path")
      update({
        output_path: await call<string>("ui.daily.output", {
          path: paths[0],
        }),
      });
    if (id === "market-report" && field === "day_report") reportDate(paths[0]);
  }
  const drag = useRef<
    (paths: string[], x: number, y: number, dropping: boolean) => void
  >(() => {});
  const highlighted = useRef<HTMLElement | null>(null);
  function highlight(target: HTMLElement | null) {
    if (highlighted.current === target) return;
    highlighted.current?.removeAttribute("data-drag-over");
    if (target) target.dataset.dragOver = "true";
    highlighted.current = target;
  }
  drag.current = (paths, x, y, dropping) => {
    if (busy || !paths.length || document.querySelector("dialog[open]")) {
      highlight(null);
      return;
    }
    const point = document.elementFromPoint(
      x / devicePixelRatio,
      y / devicePixelRatio,
    );
    const page = point?.closest("main[data-tool]");
    if (page?.getAttribute("data-tool") !== id) {
      highlight(null);
      return;
    }
    const node = point?.closest<HTMLElement>("[data-drop-field]") ?? null;
    const target = node?.dataset.dropField;
    const fields = [...page.querySelectorAll<HTMLElement>("[data-drop-field]")]
      .filter((node) => node.getClientRects().length > 0)
      .map((node) => node.dataset.dropField!);
    const compatible = tool.fields.filter(
      (field) =>
        fields.includes(field.key) &&
        (!target || target === field.key) &&
        ["file", "files"].includes(field.kind) &&
        (field.kind === "files"
          ? id !== "group-upload" || paths.length === 1
          : paths.length === 1) &&
        paths.every((path) =>
          (field.key === "topology_path"
            ? ["md", "json"]
            : (field.extensions ?? ["xlsx", "xls"])
          ).some((extension) => path.toLowerCase().endsWith(`.${extension}`)),
        ),
    );
    highlight(!dropping && compatible.length === 1 ? node : null);
    if (!dropping) return;
    if (compatible.length !== 1) {
      if (fields.length)
        void message("请将支持的文件直接拖到对应的文件选择项。", {
          title: "选择文件",
          kind: "warning",
        });
      return;
    }
    const field = compatible[0];
    void applyPaths(
      field.key,
      paths,
      false,
      field.kind === "files" && id !== "group-upload",
    ).catch((cause) =>
      message(String(cause), { title: "选择文件失败", kind: "error" }),
    );
  };
  useEffect(() => {
    let active = true;
    let paths: string[] = [];
    // The listener uses the current page and input state without resubscribing.
    try {
      const subscribe = getCurrentWebview().onDragDropEvent(({ payload }) => {
        if (!active) return;
        if (payload.type === "leave") {
          paths = [];
          highlight(null);
          return;
        }
        if (payload.type === "enter") paths = payload.paths;
        drag.current(
          payload.type === "drop" ? payload.paths : paths,
          payload.position.x,
          payload.position.y,
          payload.type === "drop",
        );
        if (payload.type === "drop") paths = [];
      });
      void subscribe.catch(() => {});
      return () => {
        active = false;
        highlight(null);
        void subscribe.then((dispose) => dispose()).catch(() => {});
      };
    } catch {
      return;
    }
  }, []);
  async function choose(
    field: string,
    directory = false,
    multiple = false,
    extensions?: string[],
    saveFile = false,
  ) {
    try {
      const selected = await choosePath(
        `${id}.${field}`,
        String(v[field] ?? ""),
        extensions ??
          tool.fields.find((f) => f.key === field)?.extensions ?? [
            "xlsx",
            "xls",
          ],
        directory,
        multiple,
        saveFile,
        directory || id === "private-batch-upload",
      );
      if (selected)
        await applyPaths(
          field,
          Array.isArray(selected) ? selected : [selected],
          directory,
          multiple,
        );
    } catch (error) {
      await message(String(error), { title: "选择文件失败", kind: "error" });
    }
  }
  const path = (
    field: string,
    label: string,
    directory = false,
    button = "选择文件",
    extensions?: string[],
    saveFile = false,
    detail?: ReactNode,
  ) => (
    <div
      className="file-field"
      key={field}
      data-drop-field={!directory && !saveFile ? field : undefined}
    >
      <div className="form-row path-row">
        <label htmlFor={`field-${field}`}>{label}</label>
        <div className="file-value">
          <div className="file-input-group">
            <TextField
              field={field}
              label={label}
              value={v[field]}
              placeholder={directory ? "未选择目录" : "未选择文件"}
              onChange={(value) => {
                update({ [field]: value });
                if (field === "day_report") update({ _report_date: "" });
              }}
              onBlur={
                field === "day_report"
                  ? (value) => reportDate(value, false)
                  : undefined
              }
            />
            {v[field] && (
              <Button
                variant="quiet"
                icon={
                  <Icon
                    name={
                      copiedPath.field === field &&
                      copiedPath.text === "路径已复制"
                        ? "check"
                        : "copy"
                    }
                    size={14}
                  />
                }
                aria-label="复制完整路径"
                title={
                  copiedPath.field === field ? copiedPath.text : "复制完整路径"
                }
                run={() => {
                  void copyText(String(v[field])).then(
                    () => setCopiedPath({ field, text: "路径已复制" }),
                    () => setCopiedPath({ field, text: "复制失败" }),
                  );
                }}
              >
                {null}
              </Button>
            )}
          </div>
          {(detail || v[field]) && (
            <div className="muted file-context">
              {v[field] && (
                <span title={String(v[field])}>
                  {fileName(String(v[field]).replace(/\/$/, ""))}
                </span>
              )}
              {detail}
            </div>
          )}
        </div>
        <Button
          icon={
            <Icon
              name={directory || button === "打开目录" ? "folder" : "file"}
              size={14}
            />
          }
          run={() => {
            if (button === "打开目录") {
              void call<string>("ui.business.directory", {
                path: String(v[field] ?? ""),
                workbook: field === "master_workbook",
              })
                .then((path) => invoke("open_path", { path }))
                .catch((error) =>
                  message(String(error), { title: "目录无效", kind: "error" }),
                );
            } else void choose(field, directory, false, extensions, saveFile);
          }}
          disabled={busy}
        >
          {button}
        </Button>
      </div>
    </div>
  );
  const selectedFiles = (v.files ?? []) as string[];
  const updateFiles = (paths: string[]) => {
    update({
      files: paths,
      ...(id === "group-upload" ? { _selection: "", _summary: "" } : {}),
    });
    if (id !== "private-batch-upload")
      void call("ui.dialog.remember", { key: `${id}.files`, paths }).catch(
        (error) =>
          message(String(error), { title: "保存文件选择失败", kind: "error" }),
      );
  };
  const files = (extensions: string[], extra?: ReactNode) => (
    <FileListCard
      paths={selectedFiles}
      extensions={extensions}
      chooseLabel={id === "group-upload" ? "选择能销文件" : undefined}
      choose={() =>
        void choose("files", false, id !== "group-upload", extensions)
      }
      clear={() => updateFiles([])}
      remove={(path) =>
        updateFiles(selectedFiles.filter((file) => file !== path))
      }
      disabled={busy}
      actions={extra}
    />
  );
  const fileRows = (files: string[]) => (
    <ul className="work-file-list">
      {files.map((file) => (
        <li key={file} title={file}>
          {fileName(file)}
        </li>
      ))}
    </ul>
  );
  const start = String(v.start_date ?? "");
  const end = String(v.end_date ?? "");
  let body: ReactNode;
  let dockActions: ReactNode;
  if (id === "online-energy") {
    dockActions = (
      <>
        {action("打开输出目录", openOutput)}
        {businessAction("开始导出")}
      </>
    );
    body = (
      <>
        <Frame title="运行参数">{dates("导出日期")}</Frame>
      </>
    );
  } else if (id === "wind-forecast") {
    dockActions = (
      <>
        {action("打开输出目录", openOutput)}
        {businessAction("生成截图")}
      </>
    );
    body = (
      <>
        <Frame title="运行参数">{dates("运行日期", "run_date")}</Frame>
      </>
    );
  } else if (id === "market-table") {
    dockActions = <>{businessAction("开始更新")}</>;
    body = (
      <>
        <Frame title="日期与目标工作簿">
          {dates("日前日期范围")}
          {path("workbook", "市场 Excel")}
        </Frame>
        <Frame title="写入保护选项">{options}</Frame>
      </>
    );
  } else if (["spot-price", "power-benefit", "transaction-info"].includes(id)) {
    const transaction = id === "transaction-info";
    const benefit = id === "power-benefit";
    dockActions = (
      <>
        {action("打开工作簿目录", openOutput)}
        {businessAction("抓取并更新")}
      </>
    );
    body = (
      <>
        {transaction ? (
          <Frame title="日期与目标工作簿">
            {path("workbook", "目标工作簿")}
            {dates("日前日期范围", undefined, true)}
            {shiftDate(end, -3) && (
              <p className="badge info date-context">
                日前 {start || "按表接续"} 至 {end}，实际{" "}
                {shiftDate(start, -3) || "按表接续"} 至 {shiftDate(end, -3)}。
              </p>
            )}
          </Frame>
        ) : (
          <>
            <Frame title="日期范围">
              {dates(benefit ? "日期范围" : "更新日期", undefined, benefit)}
            </Frame>
            <Frame title="场站工作簿">
              {stations.map(([key, name]) => (
                <section
                  className="station-setting"
                  data-inactive={!v[key + "_selected"] || undefined}
                  key={key}
                >
                  <Check
                    label={name}
                    option
                    field={key + "_selected"}
                    value={!!v[key + "_selected"]}
                    onChange={(selected) =>
                      update({ [key + "_selected"]: selected })
                    }
                  />
                  {path(key + "_workbook", name + "工作簿")}

                  {props.resultPaths?.includes(v[key + "_workbook"]) && (
                    <Button
                      className="station-result"
                      run={() => {
                        const path = v[key + "_workbook"];
                        void invoke("open_path", { path }).catch((error) =>
                          message(String(error), {
                            title: "打开工作簿失败",
                            kind: "error",
                          }),
                        );
                      }}
                    >
                      查看本次工作簿
                    </Button>
                  )}
                </section>
              ))}
            </Frame>
            {benefit && v.haifeng_selected && (
              <p className="input-notice">
                {start
                  ? "海风将覆盖所选日期内目标列的值及公式。"
                  : "海风已选，请填写开始日期。"}
              </p>
            )}
          </>
        )}
        <Frame title="写入保护选项">{options}</Frame>
      </>
    );
  } else if (id === "guangdong-price") {
    const forecastStart = shiftDate(v.run_date, 1);
    const count = Number(v.forecast_days);
    const forecastEnd = shiftDate(v.run_date, count);
    body = (
      <>
        <Frame title="1. 补齐历史数据总表" className="compact">
          {dates("运行日 D", "run_date")}
          {path("master_workbook", "数据总表", false, "打开目录")}
          <div className="page-actions">
            {businessAction("补齐数据总表", "update")}
          </div>
        </Frame>
        <Frame title="2. 使用总表预测 D+1 至 D+15" className="compact">
          <div className="form-row">
            <label>建模输入表</label>
            <span className="wrap" title={v.master_workbook}>
              {fileName(v.master_workbook ?? "")}
            </span>
          </div>
          {path("prediction_output_dir", "预测输出目录", true, "选择目录")}
          <div className="form-row">
            <label htmlFor="field-training_months">
              滚动训练月数（0 为自动）
            </label>
            <TextField
              field="training_months"
              label="滚动训练月数"
              type="number"
              min={0}
              step={1}
              value={v.training_months}
              onChange={(value) => update({ training_months: value })}
            />
          </div>
          <div className="form-row">
            <label htmlFor="field-forecast_days">预测天数（1–15）</label>
            <TextField
              field="forecast_days"
              label="预测天数"
              type="number"
              min={1}
              max={15}
              step={1}
              value={v.forecast_days}
              onChange={(value) => update({ forecast_days: value })}
            />
          </div>
          {forecastStart &&
            Number.isInteger(count) &&
            count >= 1 &&
            count <= 15 && (
              <p role="status">
                本次预测 {forecastStart}
                {count > 1 ? ` 至 ${forecastEnd}` : ""}
              </p>
            )}
          <div className="page-actions">
            {businessAction("运行日前预测", "predict")}
            {action("打开预测目录", openOutput)}
          </div>
        </Frame>
      </>
    );
  } else if (id === "summary-upload" || id === "daily-pdf-parser") {
    const summary = id === "summary-upload";
    const labels: Record<string, string | undefined> = summary
      ? { summary: "开始汇总", upload: "开始上传", both: "汇总并上传" }
      : { both: "解析并上传", parse: "开始解析", upload: "上传已有文件" };
    const preview =
      props.uploadPreview?.source === String(v.input_dir ?? "").trim()
        ? props.uploadPreview
        : undefined;
    const count = preview?.groups.reduce(
      (sum, group) => sum + group.files.length,
      0,
    );
    const uploadMode = v.mode === "upload";
    dockActions = (
      <>
        {summary &&
          v.mode !== "summary" &&
          businessAction("预览上传文件", "preview", false)}
        {action("打开输出目录", openOutput)}
        {businessAction(labels[v.mode] ?? "开始执行")}
      </>
    );
    body = (
      <>
        <Frame title="执行设置">
          <div className="form-row">
            <label>执行功能</label>
            <Segments
              label="执行功能"
              field="mode"
              choices={
                summary
                  ? [
                      ["summary", "仅汇总"],
                      ["upload", "仅上传"],
                      ["both", "汇总并上传"],
                    ]
                  : [
                      ["both", "解析并上传"],
                      ["parse", "仅解析"],
                      ["upload", "仅上传"],
                    ]
              }
              value={v.mode}
              onChange={(mode) => update({ mode })}
            />
          </div>
          {summary ? (
            path("input_dir", "复盘文件夹", true, "选择文件夹")
          ) : (
            <>
              {path("pdf_path", "运行日报 PDF", false, "选择 PDF", ["pdf"])}
              {path(
                "output_path",
                uploadMode ? "已有报价容量 Excel" : "输出 Excel",
                false,
                uploadMode ? "选择 Excel" : "选择位置",
                ["xlsx"],
                !uploadMode,
              )}
            </>
          )}
          {!summary && v.pdf_path && (
            <p
              className={`badge ${pdfDate.path !== pdfPath ? "info" : pdfDate.date ? "success" : "warning"}`}
            >
              {pdfDate.path !== pdfPath
                ? "正在识别报告日期"
                : pdfDate.date
                  ? `报告日期 ${pdfDate.date}`
                  : "未能识别报告日期，请核对 PDF"}
            </p>
          )}
        </Frame>
        {summary && preview && (
          <Frame title={`待上传文件预览（${count}）`}>
            {count === 0 && <p>未找到可上传文件，请核对复盘目录。</p>}
            {preview.groups.map((group) => (
              <section className="upload-plan-group" key={group.unit}>
                <h3>
                  {group.unit} · {group.target}
                </h3>
                {fileRows(group.files)}
                {!!group.duplicates.length && (
                  <p className="input-notice">
                    同类文件可能覆盖：{group.duplicates.join("、")}
                  </p>
                )}
              </section>
            ))}
          </Frame>
        )}
      </>
    );
  } else if (id === "trade-analysis" || id === "section-analysis") {
    const section = id === "section-analysis";
    const matchFiles = !section && (
      <Button disabled={busy || props.matching} run={autoMatch}>
        {props.matching ? "匹配中…" : "自动匹配D和D-2"}
      </Button>
    );
    dockActions = (
      <>
        {action(section ? "打开结果目录" : "打开输出目录", openOutput)}
        {businessAction("开始分析")}
      </>
    );
    body = (
      <>
        <Frame title={section ? "节点电价文件" : "待分析文件"}>
          {files(["xlsx"], matchFiles)}
          {!section && v._match_rows && (
            <ul className="work-file-list">
              {v._match_rows.map(
                ({ date, path }: { date: string; path: string }) => (
                  <li key={date}>
                    {date}　
                    {selectedFiles.includes(path) ? fileName(path) : "未匹配"}
                  </li>
                ),
              )}
            </ul>
          )}
        </Frame>
        {section ? (
          <Frame title="分析设置">
            {path("topology_path", "拓扑名单", false, "选择文件", [
              "md",
              "json",
            ])}
            {path("output_root", "结果目录", true, "选择目录")}
            <div className="form-row">
              <label htmlFor="field-threshold">价差阈值</label>
              <TextField
                field="threshold"
                label="价差阈值"
                type="number"
                value={v.threshold}
                onChange={(threshold) => update({ threshold })}
              />
              <span className="muted">元/MWh</span>
            </div>
          </Frame>
        ) : (
          <Frame title="分析设置">
            {path("output_dir", "输出目录", true, "选择目录")}
          </Frame>
        )}

        {section && (
          <details className="workflow-details">
            <summary>
              <Icon name="chevron" size={14} /> 拓扑与检修
            </summary>
            <div className="page-actions">
              {action("浏览器编辑", editor)}
              {businessAction("检修登录", "login", false)}
            </div>
          </details>
        )}
      </>
    );
  } else if (id === "report" || id === "market-report") {
    const market = id === "market-report";
    const reportLabel =
      v.fetch_data && v.generate_word
        ? "生成 Excel 和 Word"
        : v.fetch_data
          ? "生成 Excel"
          : v.generate_word
            ? "生成 Word"
            : "选择输出后生成";
    const inner = (
      <>
        {market ? (
          <div className="form-row">
            <label htmlFor="field-_report_date">报告日期</label>
            <TextField
              field="_report_date"
              label="报告日期"
              value={v._report_date ?? ""}
              onChange={() => {}}
              readOnly
            />
          </div>
        ) : (
          dates("报告日期", "report_date")
        )}
        {market ? (
          reportSources.map(([field, name, shift]) =>
            path(
              field,
              name,
              false,
              "选择文件",
              undefined,
              false,
              shiftDate(v._report_date ?? "", shift) || undefined,
            ),
          )
        ) : (
          <>
            {reportInputs.map(([field, name, shift]) => {
              const file = v._report_match?.[field];
              const date = shiftDate(v.report_date ?? "", shift);
              const existing = v._report_existing_dates?.[field];
              const mismatch =
                existing &&
                existing.path === v[field] &&
                existing.date !== date;
              const matched =
                v._match_date === v.report_date && file && file === v[field];
              const state = matched
                ? "已自动匹配"
                : mismatch
                  ? `日期不符，文件名日期 ${existing.date}`
                  : v[field]
                    ? "已填写，请核对文件日期"
                    : "未匹配";
              return path(
                field,
                name,
                false,
                "选择文件",
                undefined,
                false,
                <>
                  {date && <span>{date}</span>}
                  {state && (
                    <span
                      className={`badge ${mismatch ? "warning" : matched ? "success" : ""}`}
                    >
                      {state}
                    </span>
                  )}
                </>,
              );
            })}
            {path("template_report", "Word 模板（可选）", false, "选择文件", [
              "docx",
            ])}
          </>
        )}
      </>
    );
    dockActions = (
      <>
        {market &&
          action(v.manual_market ? "查看已补录数据" : "手动填写数据", manual)}
        {action("打开输出目录", openOutput)}
        {businessAction(market ? "生成日报" : reportLabel)}
      </>
    );
    body = (
      <>
        <Frame
          title="报告日期与来源"
          actions={
            !market && (
              <Button disabled={busy || props.matching} run={autoMatch}>
                {props.matching ? "匹配中…" : "按日期自动匹配 Excel"}
              </Button>
            )
          }
        >
          {inner}
        </Frame>
        {!market && (
          <div className="form-options">
            <Check
              option
              label="抓取网站数据并汇总 Excel"
              field="fetch_data"
              value={v.fetch_data}
              onChange={(fetch_data) => update({ fetch_data })}
            />
            <Check
              option
              label="生成 Word 报告"
              field="generate_word"
              value={v.generate_word}
              onChange={(generate_word) => update({ generate_word })}
            />
          </div>
        )}
      </>
    );
  } else if (id === "group-upload" || id === "private-batch-upload") {
    const group = id === "group-upload";
    dockActions = (
      <>
        {!group && !!selectedFiles.length && (
          <span className="muted">
            上传至 {v.unit}，共 {selectedFiles.length} 个文件
          </span>
        )}
        {businessAction("开始上传")}
      </>
    );
    body = (
      <>
        <Frame title="上传配置">
          {group ? (
            v._summary && <p>{v._summary}</p>
          ) : (
            <>
              <div className="form-row">
                <label>上传单元</label>
                <Segments
                  label="上传单元"
                  field="unit"
                  choices={["海风", "鮀莲", "归湖", "东莞", "汕头", "海门"].map(
                    (name) => [name, name],
                  )}
                  value={v.unit}
                  onChange={(unit) => update({ unit })}
                />
              </div>
              <div className="form-row">
                <label>账单类型</label>
                <Check
                  label="月度结算单"
                  value={v.summary_type !== "none"}
                  onChange={(checked) =>
                    update({ summary_type: checked ? "formal" : "none" })
                  }
                />
                <Segments
                  label="账单类型"
                  field="summary_type"
                  choices={[
                    ["formal", "正式账单"],
                    ["temporary", "临时账单"],
                  ]}
                  value={v.summary_type}
                  disabled={v.summary_type === "none"}
                  onChange={(summary_type) => update({ summary_type })}
                />
              </div>
            </>
          )}
          {group ? (
            <Check
              label="已上传数据也覆盖"
              field="force"
              value={v.force}
              onChange={(force) => update({ force })}
            />
          ) : (
            <Check
              label="上传后回读数据状态"
              field="verify"
              value={v.verify}
              onChange={(verify) => update({ verify })}
            />
          )}
        </Frame>
        <Frame title="待上传文件">
          {files(
            group ? ["xlsx", "xls"] : ["xlsx", "xls", "csv", "pdf", "zip"],
          )}
          {group && v._selection && (
            <ul className="work-file-list">
              {String(v._selection)
                .split("\n")
                .map((item) => (
                  <li key={item}>{item}</li>
                ))}
            </ul>
          )}
        </Frame>
      </>
    );
  }
  return (
    <>
      <div
        className={`page-content ${id}`}
        style={
          {
            "--label-width":
              id === "report"
                ? "159px"
                : id === "daily-pdf-parser"
                  ? "122px"
                  : "92px",
          } as CSSProperties
        }
      >
        {body}
      </div>
      {dockActions &&
        (props.actionSlot ? (
          createPortal(dockActions, props.actionSlot)
        ) : (
          <div className="dock-actions">{dockActions}</div>
        ))}
    </>
  );
}
