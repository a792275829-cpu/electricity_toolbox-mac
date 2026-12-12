import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import { ask, message } from "@tauri-apps/plugin-dialog";
import { call } from "../api";
import { Button, Frame, Modal, Segments, choosePath } from "./controls";
import { Icon } from "./icons";
import {
  appendWpsTemplates,
  normalizeCell,
  validCell,
  wpsNarrow,
} from "./wpsRegions";
import { TextField } from "./PageForms";
import { wpsConnectionStatus, copyTableRow, type Values } from "./types";

const regionFields = [
  ["source_sheet", "来源工作表"],
  ["source_start", "来源起始单元格"],
  ["source_end", "来源结束单元格"],
  ["target_sheet", "目标工作表"],
  ["target_start", "目标起始单元格"],
  ["target_end", "目标结束单元格"],
] as const;
const blankRegion = () =>
  Object.fromEntries(regionFields.map(([key]) => [key, ""]));
const copy = <T,>(value: T): T => structuredClone(value);

type DocumentEditorGuard = {
  canLeave: () => Promise<boolean>;
  operationBlockReason: () => string;
};

function DocumentEditor({
  initial,
  config,
  save,
  guard,
  onBack,
  execute,
}: {
  initial: Values;
  config: Values;
  save: (draft: Values) => Promise<string>;
  guard: Ref<DocumentEditorGuard>;
  onBack: () => void;
  execute: (action: string, values: Values) => Promise<any>;
}) {
  const initialDraft = (): Values => ({
    ...copy(initial),
    regions: (initial.regions ?? []).map((region: Values) =>
      Object.fromEntries(
        regionFields.map(([key]) => [
          key,
          key.endsWith("sheet")
            ? String(region[key] ?? "")
            : normalizeCell(region[key]),
        ]),
      ),
    ),
    source_doc_title:
      config.document_titles?.[initial.source_url] ??
      initial.source_doc_title ??
      "",
    target_doc_title:
      config.document_titles?.[initial.kdocs_url] ??
      initial.target_doc_title ??
      "",
  });
  const [draft, setDraft] = useState<Values>(initialDraft);
  const form = useRef<HTMLDivElement>(null);
  const regionFocus = useRef<number | null>(null);
  const [regionErrors, setRegionErrors] = useState<
    Record<number, Record<string, string>>
  >({});
  const [sourceSheets, setSourceSheets] = useState<string[]>([]);
  const [targetSheets, setTargetSheets] = useState<string[]>([]);
  const [status, setStatus] = useState("");
  const [saveState, setSaveState] = useState({ text: "", failed: false });
  const [saving, setSaving] = useState(false);
  const baseline = useRef(copy(draft));
  const confirming = useRef(false);
  const savingNow = useRef(false);
  const [reading, setReading] = useState(false);
  const revision = useRef(0);
  const latest = useRef(draft);
  latest.current = draft;
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline.current);

  const validateDraft = (value: Values): string => {
    if (value.source_type === "kdocs" && !String(value.source_url ?? "").trim())
      return "请填写来源表格链接。";
    if (value.source_type !== "kdocs" && !String(value.local_file ?? "").trim())
      return "请选择本地来源文件。";
    if (!String(value.kdocs_url ?? "").trim()) return "请填写目标表格链接。";
    if (!value.regions?.length) return "请至少添加一个写入区域。";
    return "";
  };

  function readDraft() {
    const value: Values = {
      ...draft,
      regions: draft.regions.map((region: Values) => ({ ...region })),
    };
    form.current
      ?.querySelectorAll<HTMLInputElement>(
        "input[data-field], input[data-wps-region]",
      )
      .forEach((input) => {
        const { field, wpsRegion, wpsKey } = input.dataset;
        if (field) value[field] = input.value;
        if (wpsRegion !== undefined && wpsKey)
          value.regions[Number(wpsRegion)][wpsKey] = wpsKey.endsWith("sheet")
            ? input.value
            : normalizeCell(input.value);
      });
    return value;
  }

  async function saveDraft(): Promise<boolean> {
    if (savingNow.current || confirming.current || reading) return false;
    const current = readDraft();
    const problem = validateDraft(current);
    if (problem) {
      setSaveState({ text: problem, failed: true });
      return false;
    }
    savingNow.current = true;
    setSaving(true);
    setDraft(current);
    setSaveState({ text: "正在保存配置…", failed: false });
    try {
      const validations = await Promise.all(
        current.regions.map((region: Values) =>
          call<Record<string, string>>("ui.wps.region.validate", region),
        ),
      );
      const errors = Object.fromEntries(
        validations.map((value, index) => [index, value]),
      );
      setRegionErrors(errors);
      const invalidRow = validations.findIndex(
        (value: Record<string, string>) => Object.keys(value).length > 0,
      );
      if (invalidRow >= 0) {
        const [key, detail] = Object.entries(validations[invalidRow])[0];
        setSaveState({
          text: `第 ${invalidRow + 1} 行：${detail}`,
          failed: true,
        });
        requestAnimationFrame(() =>
          form.current
            ?.querySelector<HTMLInputElement>(
              `[data-wps-region="${invalidRow}"][data-wps-key="${key}"]`,
            )
            ?.focus(),
        );
        return false;
      }
      const error = await save(current);
      if (error) throw new Error(error);
      baseline.current = copy(current);
      setSaveState({ text: "配置已保存", failed: false });
      return true;
    } catch (error) {
      setSaveState({ text: `配置保存失败：${String(error)}`, failed: true });
      return false;
    } finally {
      setSaving(false);
      savingNow.current = false;
    }
  }

  function hasUnsavedChanges() {
    return JSON.stringify(readDraft()) !== JSON.stringify(baseline.current);
  }

  async function confirmLeave() {
    if (savingNow.current || confirming.current) return false;
    if (!hasUnsavedChanges()) return true;
    confirming.current = true;
    let choice: string;
    try {
      choice = await message("当前配置有未保存的修改。", {
        title: "未保存的修改",
        kind: "warning",
        buttons: { yes: "保存并继续", no: "放弃修改", cancel: "继续编辑" },
      });
    } catch (error) {
      setSaveState({ text: String(error), failed: true });
      return false;
    } finally {
      confirming.current = false;
    }
    if (choice === "放弃修改" || choice === "No") return true;
    if (choice !== "保存并继续" && choice !== "Yes") return false;
    // 保存失败（校验不通过或写入报错）时留在当前编辑态，错误已在详情底栏展示。
    return await saveDraft();
  }

  useImperativeHandle(guard, () => ({
    canLeave: confirmLeave,
    operationBlockReason() {
      if (savingNow.current) return "正在保存配置，请稍后重试。";
      if (confirming.current) return "请先处理当前配置的未保存修改。";
      return hasUnsavedChanges()
        ? "当前配置有未保存的修改，请先保存配置。"
        : "";
    },
  }));
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (
        event.metaKey &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.shiftKey &&
        !event.repeat &&
        !event.isComposing &&
        event.key.toLowerCase() === "s" &&
        form.current?.getClientRects().length &&
        !document.querySelector("dialog[open]")
      ) {
        event.preventDefault();
        void saveDraft();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  });
  useEffect(() => {
    if (regionFocus.current === null) return;
    form.current
      ?.querySelector<HTMLInputElement>(
        `[data-wps-region="${regionFocus.current}"]`,
      )
      ?.focus();
    regionFocus.current = null;
  }, [draft.regions]);

  useEffect(() => {
    revision.current++;
    setSourceSheets([]);
    setReading(false);
  }, [draft.source_url, draft.local_file, draft.source_type]);

  async function read(target = false) {
    const token = ++revision.current;
    setReading(true);
    setStatus("正在后台读取工作表，您可以继续编辑配置…");
    const candidate = readDraft();
    latest.current = candidate;
    setDraft(candidate);
    try {
      if (!target && candidate.source_type === "excel") {
        const sheets = await call<string[]>("ui.local.sheets", {
          path: candidate.local_file,
        });
        if (token === revision.current) setSourceSheets(sheets);
      } else {
        const url = target ? candidate.kdocs_url : candidate.source_url;
        const info = await execute("inspect", {
          config: JSON.stringify(config),
          operation: JSON.stringify({
            method: "read_online_document_info",
            arguments: {
              url,
              browser_mode: config.browser_mode,
              cdp_url: config.cdp_url,
            },
          }),
        });
        if (
          token !== revision.current ||
          (target ? latest.current.kdocs_url : latest.current.source_url) !==
            url
        )
          return;
        (target ? setTargetSheets : setSourceSheets)(info.sheets ?? []);
        setDraft((current) => ({
          ...current,
          [target ? "target_doc_title" : "source_doc_title"]: info.title ?? "",
        }));
      }
      if (token === revision.current) setStatus("工作表读取完成。");
    } catch (error) {
      if (token === revision.current)
        setStatus(`读取失败，已保留原有工作表配置。${String(error)}`);
    } finally {
      if (token === revision.current) setReading(false);
    }
  }

  const set = (key: string, value: any) => {
    setSaveState({ text: "", failed: false });
    setDraft((current) => ({
      ...current,
      [key]: value,
      ...(key === "source_url" ? { source_doc_title: "" } : {}),
      ...(key === "kdocs_url" ? { target_doc_title: "" } : {}),
    }));
  };

  const row = (key: string, label: string, button?: string, target = false) => (
    <div className="form-row" key={key}>
      <label htmlFor={`field-${key}`}>{label}</label>
      <TextField
        field={key}
        label={label}
        value={draft[key]}
        readOnly={key === "source_doc_title"}
        list={key.endsWith("url") ? "wps-url-history" : undefined}
        onChange={(value) => {
          set(key, value);
          if (key === "kdocs_url") {
            revision.current++;
            setTargetSheets([]);
            setReading(false);
          }
        }}
      />
      {button && (
        <Button
          id={`wps-inspect-${key}`}
          data-action="inspect"
          disabled={reading}
          run={() => {
            void read(target);
          }}
        >
          {reading ? "读取中…" : button}
        </Button>
      )}
    </div>
  );

  const isOnlineSource = draft.source_type === "kdocs";

  function updateRegion(index: number, key: string, value: string) {
    setDraft((current) => ({
      ...current,
      regions: current.regions.map((region: Values, row: number) =>
        row === index ? { ...region, [key]: value } : region,
      ),
    }));
    setRegionErrors((current) => ({
      ...current,
      [index]: { ...current[index], [key]: "" },
    }));
    setSaveState({ text: "", failed: false });
  }

  function changeRegions(change: (rows: Values[]) => Values[]) {
    const current = readDraft();
    setDraft({ ...current, regions: change(current.regions) });
    setRegionErrors({});
    setSaveState({ text: "", failed: false });
  }

  return (
    <div className="wps-detail" ref={form}>
      <div className="wps-back">
        <Button variant="quiet" run={onBack}>
          ← 返回配置列表
        </Button>
      </div>
      <fieldset disabled={saving} className="wps-edit-fields">
        <datalist id="wps-url-history">
          {(config.recent_urls ?? []).map((url: string) => (
            <option key={url} value={url}>
              {config.document_titles?.[url] ?? url}
            </option>
          ))}
        </datalist>
        <Frame title="来源与目标">
          <div className="dialog-form">
            {row("name", "配置名称")}
            <div className="form-row">
              <label>数据来源</label>
              <Segments
                label="数据来源"
                choices={[
                  ["excel", "本地表格"],
                  ["kdocs", "金山文档"],
                ]}
                value={draft.source_type}
                onChange={(value) => set("source_type", value)}
              />
            </div>
            {isOnlineSource ? (
              <>
                {row("source_url", "来源表格链接", "刷新来源工作表")}
                {draft.source_doc_title &&
                  row("source_doc_title", "来源表格名称")}
              </>
            ) : (
              <div className="form-row">
                <label htmlFor="field-local_file">本地文件</label>
                <TextField
                  field="local_file"
                  label="本地文件"
                  value={draft.local_file}
                  onChange={(value) => set("local_file", value)}
                />
                <Button
                  run={() => {
                    void choosePath("wps.local_file", draft.local_file)
                      .then((value) => {
                        if (value) set("local_file", String(value));
                      })
                      .catch((error) => setStatus(String(error)));
                  }}
                >
                  选择文件
                </Button>
                <Button
                  disabled={reading || !draft.local_file}
                  run={() => {
                    void read(false);
                  }}
                >
                  {reading ? "读取中…" : "刷新工作表"}
                </Button>
              </div>
            )}
            {row("kdocs_url", "目标表格链接", "刷新目标工作表", true)}
          </div>
          {status && (
            <p className="muted" role="status">
              {status}
            </p>
          )}
        </Frame>
        <Frame
          title={`写入区域（${draft.regions.length}）`}
          actions={
            <Button
              icon={<Icon name="plus" size={14} />}
              run={() =>
                changeRegions((rows) => {
                  const last = rows.at(-1);
                  regionFocus.current = rows.length;
                  return [
                    ...rows,
                    {
                      ...blankRegion(),
                      source_sheet: last?.source_sheet ?? sourceSheets[0] ?? "",
                      target_sheet: last?.target_sheet ?? targetSheets[0] ?? "",
                    },
                  ];
                })
              }
            >
              添加区域
            </Button>
          }
        >
          <datalist id="wps-source-sheets">
            {sourceSheets.map((sheet) => (
              <option key={sheet} value={sheet} />
            ))}
          </datalist>
          <datalist id="wps-target-sheets">
            {targetSheets.map((sheet) => (
              <option key={sheet} value={sheet} />
            ))}
          </datalist>
          <div className="wps-region-scroll">
            <table className="wps-regions" aria-label="写入区域">
              <thead>
                <tr>
                  {regionFields.map(([key, label]) => (
                    <th key={key} scope="col">
                      {label.replace("单元格", "")}
                    </th>
                  ))}
                  <th scope="col">操作</th>
                </tr>
              </thead>
              <tbody>
                {draft.regions.map((region: Values, index: number) => (
                  <tr key={index}>
                    {regionFields.map(([key, label]) => {
                      const sheet = key.endsWith("sheet");
                      const error = regionErrors[index]?.[key];
                      const invalid =
                        !!error || (!sheet && !validCell(region[key]));
                      return (
                        <td key={key}>
                          <input
                            id={`wps-region-${index}-${key}`}
                            aria-label={`第 ${index + 1} 行 ${label}`}
                            aria-invalid={invalid || undefined}
                            title={
                              error ||
                              (invalid ? "请输入 A1 格式的单元格" : label)
                            }
                            list={
                              sheet
                                ? key === "source_sheet"
                                  ? "wps-source-sheets"
                                  : "wps-target-sheets"
                                : undefined
                            }
                            data-wps-region={index}
                            data-wps-key={key}
                            value={region[key] ?? ""}
                            onChange={(event) =>
                              updateRegion(
                                index,
                                key,
                                event.currentTarget.value,
                              )
                            }
                            onBlur={
                              sheet
                                ? undefined
                                : (event) => {
                                    const value = normalizeCell(
                                      event.currentTarget.value,
                                    );
                                    if (value !== region[key])
                                      updateRegion(index, key, value);
                                  }
                            }
                          />
                        </td>
                      );
                    })}
                    <td className="wps-row-actions">
                      <Button
                        variant="quiet"
                        icon={<Icon name="copy" size={14} />}
                        aria-label={`复制第 ${index + 1} 行`}
                        run={() =>
                          changeRegions(
                            (rows) => copyTableRow(rows, index).rows,
                          )
                        }
                      >
                        {null}
                      </Button>
                      <Button
                        variant="quiet"
                        icon={<Icon name="trash" size={14} />}
                        aria-label={`删除第 ${index + 1} 行`}
                        run={() =>
                          changeRegions((rows) =>
                            rows.filter((_, row) => row !== index),
                          )
                        }
                      >
                        {null}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!draft.regions.length && (
              <p className="muted">添加区域以设置来源与目标单元格。</p>
            )}
          </div>
        </Frame>
      </fieldset>
      <footer className="wps-detail-footer">
        <span
          className={saveState.failed ? "field-error" : "muted"}
          role={saveState.failed ? "alert" : "status"}
        >
          {saveState.text || (dirty ? "有未保存修改" : "无未保存修改")}
        </span>
        <span className="toolbar-spacer" />
        <Button
          disabled={saving}
          run={() => {
            setDraft(copy(baseline.current));
            setRegionErrors({});
            setSaveState({ text: "", failed: false });
            form.current
              ?.querySelectorAll<HTMLInputElement>(
                "input[data-field], input[data-wps-region]",
              )
              .forEach((input) => {
                const { field, wpsRegion, wpsKey } = input.dataset;
                const saved = field
                  ? baseline.current[field]
                  : baseline.current.regions[Number(wpsRegion)]?.[wpsKey!];
                input.value = saved ?? "";
              });
          }}
        >
          还原更改
        </Button>
        <Button
          primary
          disabled={saving || reading}
          shortcut="⌘S"
          run={() => void saveDraft()}
        >
          {saving ? "保存中…" : "保存配置"}
        </Button>
      </footer>
    </div>
  );
}

type WriteTarget = {
  label: string;
  state: "pending" | "unknown" | "verified";
  indexes: number[];
  ranges: string[];
  names: string[];
};
type Recovery = { revision: string; targets: WriteTarget[] };

export function WpsEditor({
  config,
  onConfig,
  execute,
  busy = false,
  closeGuard,
}: {
  config: Values;
  busy?: boolean;
  closeGuard?: Ref<() => Promise<boolean>>;
  onConfig: (value: Values) => Promise<void>;
  execute: (action: string, values: Values) => Promise<any>;
}) {
  const [selected, setSelected] = useState<number[]>([]);
  const [editing, setEditing] = useState<number | null>(
    config.configs?.length ? 0 : null,
  );
  const [drilled, setDrilled] = useState(false);
  const editingRef = useRef(editing);
  editingRef.current = editing;
  const body = useRef<HTMLDivElement>(null);
  const [editorVersion, setEditorVersion] = useState(0);
  const detailGuard = useRef<DocumentEditorGuard>(null);
  const persisting = useRef(false);
  const [persistBusy, setPersistBusy] = useState(false);
  async function canLeave() {
    return (
      !persisting.current && ((await detailGuard.current?.canLeave()) ?? true)
    );
  }
  useImperativeHandle(closeGuard, () => canLeave);
  const [login, setLogin] = useState({ state: "unknown", message: "尚未检查" });
  const [checkingAction, setCheckingAction] = useState<"" | "login" | "status">(
    "",
  );
  const [preview, setPreview] = useState<any>(null);
  const [configError, setConfigError] = useState("");
  const [operationError, setOperationError] = useState("");
  const [connectionOpen, setConnectionOpen] = useState(false);
  const configRef = useRef(config);
  configRef.current = config;

  const configs: Values[] = config.configs ?? [];
  const selection = selected.map((index) => configs[index]).filter(Boolean);
  const target = (row: Values) =>
    row.target_doc_title ||
    config.document_titles?.[row.kdocs_url] ||
    row.kdocs_url ||
    "未设置目标";
  const persist = async (patch: Values) => {
    const value = { ...configRef.current, ...patch };
    if (persisting.current) return "正在保存另一项更改，请稍后重试。";
    persisting.current = true;
    setPersistBusy(true);
    try {
      await onConfig(value);
      configRef.current = value;
      setConfigError("");
      return "";
    } catch (error) {
      const reason = String(error);
      setConfigError(reason);
      return reason;
    } finally {
      persisting.current = false;
      setPersistBusy(false);
    }
  };
  async function status(action: "login" | "status") {
    setCheckingAction(action);
    try {
      const result = await execute(action, {
        config: JSON.stringify(configRef.current),
        operation: JSON.stringify({}),
        selected_indexes: "1",
      });
      setConnectionOpen(
        result.state !== "logged_in" && result.state !== "logged_out",
      );
      const next = {
        state: result.state ?? "unknown",
        message: result.message ?? wpsConnectionStatus(result),
      };
      setLogin(next);
      return next;
    } catch (error) {
      const next = { state: "unknown", message: String(error) };
      setLogin(next);
      setConnectionOpen(true);
      return next;
    } finally {
      setCheckingAction("");
    }
  }
  const recheck = useRef(() => {});
  recheck.current = () => {
    if (login.state === "logged_out" && !checkingAction && !busy)
      void status("status");
  };
  useEffect(() => {
    const onFocus = () => recheck.current();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);
  function canApply() {
    const reason = persisting.current
      ? "正在保存配置，请稍后重试。"
      : (detailGuard.current?.operationBlockReason() ?? "");
    setOperationError(reason);
    return !reason;
  }

  const [recovery, setRecovery] = useState<Recovery | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [recoveryError, setRecoveryError] = useState("");
  const readVersion = useRef(0);
  async function readRecovery(open = false) {
    const version = ++readVersion.current;
    try {
      const next = await call<Recovery | null>("wps.recovery", {
        config: configRef.current,
      });
      if (version !== readVersion.current) return;
      setRecoveryError("");
      setRecovery(next);
      if (next && open) setReviewOpen(true);
      if (!next) setReviewOpen(false);
    } catch (error) {
      if (version === readVersion.current) setRecoveryError(String(error));
    }
  }
  useEffect(() => {
    if (!busy) void readRecovery();
  }, [config, busy]);

  async function endReview() {
    if (
      !recovery ||
      !(await ask(
        "请先逐份核对在线表格。结束后不再保留本批次的防重复写入保护，不会撤销已写数据，也不会自动续写。",
        {
          title: "结束本批次？",
          kind: "warning",
          okLabel: "已核对，结束批次",
          cancelLabel: "继续保留",
        },
      ))
    )
      return;
    try {
      await call("wps.review", { revision: recovery.revision, reviewed: true });
      setSelected([]);
      setOperationError("");
    } catch (error) {
      setOperationError(String(error));
    }
    await readRecovery();
  }

  async function apply(previewOnly = false, retry?: WriteTarget) {
    const indexes = retry?.indexes ?? selected;
    if (busy || checkingAction) return;
    if (!previewOnly && recovery && !retry) {
      setReviewOpen(true);
      return;
    }
    if (!indexes.length) return;
    const snapshot = configRef.current;
    if (
      retry?.state === "unknown" &&
      !(await ask(
        `${retry.label}\n${retry.ranges.join("、")}\n可能已写入部分或全部数据。请先在线核对，只有确定仍需覆盖这些区域时才继续。`,
        {
          title: "核对结果不明的目标",
          kind: "warning",
          okLabel: "已核对，仍需重写",
          cancelLabel: "取消",
        },
      ))
    )
      return;
    if (retry) setReviewOpen(false);
    if (!canApply()) return;
    const session = await status("status");
    if (session.state !== "logged_in") {
      setConnectionOpen(true);
      await message(session.message, {
        title: "WPS 登录状态",
        kind: "warning",
      });
      return;
    }
    if (!canApply()) return;
    if (configRef.current !== snapshot) {
      setOperationError("配置已变化，请重新选择目标。");
      return;
    }
    try {
      const result = await execute(previewOnly ? "preview" : "run", {
        config: JSON.stringify(configRef.current),
        selected_indexes: indexes.map((index) => index + 1).join(","),
        operation: JSON.stringify(
          retry
            ? {
                revision: recovery?.revision,
                reviewed: retry.state === "unknown",
              }
            : {},
        ),
      });
      if (previewOnly) setPreview(result);
      else if (result) setSelected([]);
    } catch (error) {
      setOperationError(String(error));
    } finally {
      if (!previewOnly) await readRecovery(true);
    }
  }
  const disabled = busy || !!checkingAction || persistBusy;
  const everySelected = !!configs.length && selected.length === configs.length;
  const initialDraft =
    editing === null
      ? null
      : editing < 0
        ? {
            name: "",
            source_type: "excel",
            source_url: "",
            local_file: "",
            kdocs_url: "",
            regions: [],
          }
        : configs[editing];

  async function edit(index: number) {
    if (index !== editing) {
      if (!(await canLeave())) return;
      setEditing(index);
      setEditorVersion((version) => version + 1);
    }
    setDrilled(true);
    if (wpsNarrow(body.current?.clientWidth ?? 0))
      requestAnimationFrame(() =>
        document.getElementById("field-name")?.focus(),
      );
  }

  async function returnToList() {
    if (!(await canLeave())) return;
    setDrilled(false);
    setEditorVersion((version) => version + 1);
    requestAnimationFrame(() =>
      document
        .getElementById(
          editing === -1 ? "wps-add-config" : `wps-config-${editing}`,
        )
        ?.focus(),
    );
  }

  async function changeRows(
    rows: Values[],
    selection: number[],
    next: number | null,
  ) {
    if (await persist({ configs: rows })) return;
    setSelected(selection);
    setEditing(next);
    setEditorVersion((version) => version + 1);
  }

  async function move(index: number, delta: number) {
    if (!(await canLeave())) return;
    // 「保存并继续」可能刚写入配置，须读取最新值而非本次渲染的闭包。
    const configs: Values[] = configRef.current.configs ?? [];
    const editing = editingRef.current;
    const next = index + delta;
    if (next < 0 || next >= configs.length) return;
    const rows = [...configs];
    [rows[index], rows[next]] = [rows[next], rows[index]];
    const relocate = (row: number) =>
      row === index ? next : row === next ? index : row;
    await changeRows(
      rows,
      selected.map(relocate).sort((a, b) => a - b),
      editing === null ? null : relocate(editing),
    );
  }

  async function duplicate(index: number) {
    if (!(await canLeave())) return;
    const configs: Values[] = configRef.current.configs ?? [];
    const result = copyTableRow(configs, index, true);
    await changeRows(
      result.rows,
      selected.map((row) => (row >= result.selected ? row + 1 : row)),
      result.selected,
    );
  }

  async function remove(index: number) {
    if (
      !(await canLeave()) ||
      !(await ask("确认删除此配置？", {
        title: "删除配置",
        kind: "warning",
        okLabel: "确认删除配置",
        cancelLabel: "取消",
      }))
    )
      return;
    const configs: Values[] = configRef.current.configs ?? [];
    const editing = editingRef.current;
    const rows = configs.filter((_, row) => row !== index);
    const next =
      editing === null
        ? null
        : editing === index
          ? rows.length
            ? Math.min(index, rows.length - 1)
            : null
          : editing > index
            ? editing - 1
            : editing;
    await changeRows(
      rows,
      selected
        .filter((row) => row !== index)
        .map((row) => (row > index ? row - 1 : row)),
      next,
    );
  }

  async function save(draft: Values) {
    const current = configRef.current;
    const rows = [...current.configs];
    const index = editing === -1 ? rows.length : editing!;
    rows[index] = draft;
    const titles = { ...current.document_titles };
    if (draft.source_url && draft.source_doc_title)
      titles[draft.source_url] = draft.source_doc_title;
    if (draft.kdocs_url && draft.target_doc_title)
      titles[draft.kdocs_url] = draft.target_doc_title;
    const urls = [
      ...new Set(
        [
          draft.source_url,
          draft.kdocs_url,
          ...(current.recent_urls ?? []),
        ].filter(Boolean),
      ),
    ];
    const error = await persist({
      configs: rows,
      document_titles: titles,
      recent_urls: urls,
    });
    if (!error) {
      editingRef.current = index;
      setEditing(index);
    }
    return error;
  }

  return (
    <div
      className="wps-body"
      ref={body}
      data-drilled={drilled && !!initialDraft}
    >
      <div className="wps-topbar">
        <span
          className={`badge ${login.state === "logged_in" ? "success" : login.state === "logged_out" ? "warning" : ""}`}
          title={login.message}
          role="status"
        >
          <Icon
            name={
              login.state === "logged_in"
                ? "success"
                : login.state === "logged_out"
                  ? "warning"
                  : "info"
            }
            size={14}
          />
          {login.state === "logged_in"
            ? "浏览器已连接"
            : login.state === "logged_out"
              ? "等待 WPS 登录"
              : "尚未检查连接"}
        </span>
        <Button
          id="wps-writer-action-status"
          data-action="status"
          disabled={disabled}
          run={() => void status("status")}
        >
          {checkingAction === "status" ? "检查中…" : "检查登录"}
        </Button>
        <Button
          id="wps-writer-action-login"
          data-action="login"
          disabled={disabled}
          run={() => void status("login")}
        >
          {checkingAction === "login" ? "登录中…" : "打开登录窗口"}
        </Button>
        <Button
          variant="quiet"
          icon={<Icon name="chevron" size={14} />}
          aria-expanded={connectionOpen}
          aria-controls="wps-connection-settings"
          run={() => setConnectionOpen((open) => !open)}
        >
          连接设置
        </Button>
        <span className="toolbar-spacer" />
        <div
          role="group"
          aria-label="预览与写入"
          style={{
            display: "inline-flex",
            gap: "var(--space-2)",
            marginInlineStart: "auto",
          }}
        >
          <Button
            id="wps-writer-action-preview"
            data-action="preview"
            disabled={disabled || !selection.length}
            title={!selection.length ? "请勾选要预览的配置" : undefined}
            run={() => void apply(true)}
          >
            预览选中（{selection.length}）
          </Button>
          <Button
            id="wps-writer-action-run"
            data-action="run"
            primary
            icon={<Icon name="play" size={14} />}
            shortcut="⌘↩"
            disabled={
              disabled || !!recoveryError || (!recovery && !selection.length)
            }
            title={
              recovery
                ? "上次写入尚未核对"
                : !selection.length
                  ? "请勾选要写入的配置"
                  : undefined
            }
            run={() => void apply()}
          >
            {recovery ? "核对上次写入" : `写入选中（${selection.length}）`}
          </Button>
        </div>
      </div>
      <div
        id="wps-connection-settings"
        hidden={!connectionOpen}
        className="wps-connection"
      >
        <Frame>
          <div className="form-row">
            <label>连接方式</label>
            <Segments
              label="连接方式"
              field="browser_mode"
              choices={[
                ["managed_cdp", "WPS 专用浏览器（推荐）"],
                ["cdp", "连接已打开的浏览器"],
              ]}
              value={config.browser_mode}
              disabled={disabled}
              onChange={(browser_mode) => {
                void persist({ browser_mode });
                setLogin({ state: "unknown", message: "尚未检查" });
              }}
            />
          </div>
          <div className="form-row">
            <label htmlFor="field-cdp_url">浏览器连接地址</label>
            <TextField
              field="cdp_url"
              label="浏览器连接地址"
              value={config.cdp_url}
              disabled={disabled}
              onChange={() => {
                setLogin({
                  state: "unknown",
                  message: "连接地址已修改，请检查登录状态",
                });
              }}
              onBlur={(cdp_url) => {
                if (cdp_url !== config.cdp_url) void persist({ cdp_url });
              }}
            />
          </div>
        </Frame>
      </div>
      {recoveryError && (
        <p role="alert" className="error">
          无法读取上次写入记录，暂不能写入：{recoveryError}{" "}
          <Button run={() => void readRecovery()}>重新读取</Button>
        </p>
      )}
      {configError && (
        <p className="error" role="alert">
          配置保存失败：{configError}
        </p>
      )}
      {operationError && (
        <p className="error" role="alert">
          {operationError}
        </p>
      )}
      <div className="wps-workspace">
        <section className="wps-master" aria-label="写入配置">
          <div className="table-toolbar">
            <label className="tb-check">
              <input
                type="checkbox"
                aria-label="全选配置"
                checked={everySelected}
                disabled={!configs.length || disabled}
                ref={(input) => {
                  if (input)
                    input.indeterminate = !!selected.length && !everySelected;
                }}
                onChange={(event) =>
                  setSelected(
                    event.target.checked
                      ? configs.map((_, index) => index)
                      : [],
                  )
                }
              />
              <span>
                已选 {selected.length} / 共 {configs.length}
              </span>
            </label>
            <span className="toolbar-spacer" />
            <Button
              id="wps-add-config"
              icon={<Icon name="plus" size={14} />}
              disabled={disabled}
              run={() => void edit(-1)}
            >
              新建配置
            </Button>
          </div>
          <div className="table-toolbar">
            <Button
              disabled={disabled}
              run={() => {
                void (async () => {
                  if (!(await canLeave())) return;
                  const path = await choosePath("wps.import", "", ["json"]);
                  if (!path) return;
                  const imported = await call<Values>("wps.import", { path });
                  const original = configRef.current;
                  if (
                    !(await ask(
                      `将追加 ${imported.configs.length} 份模板，保留现有 ${original.configs.length} 份配置和连接设置。模板不含文件路径或文档链接，需重新指定来源和目标。\n${imported.configs.map((row: Values) => row.name).join("、")}`,
                      {
                        title: "导入写入模板",
                        okLabel: "追加模板",
                        cancelLabel: "取消",
                      },
                    ))
                  )
                    return;
                  if (original !== configRef.current || !canApply()) return;
                  if (
                    await persist({
                      configs: appendWpsTemplates(
                        original.configs,
                        imported.configs,
                      ),
                    })
                  )
                    return;
                  setSelected([]);
                  setEditing(original.configs.length);
                  setEditorVersion((version) => version + 1);
                })().catch((error) => setOperationError(String(error)));
              }}
            >
              导入
            </Button>
            <Button
              disabled={disabled}
              run={() => {
                void (async () => {
                  const path = await choosePath(
                    "wps.export",
                    "WPS写入配置.json",
                    ["json"],
                    false,
                    false,
                    true,
                  );
                  if (path) await call("wps.export", { path, config });
                })().catch((error) => setOperationError(String(error)));
              }}
            >
              导出
            </Button>
          </div>
          <ul className="wps-config-list">
            {configs.map((row, index) => (
              <li key={index} data-editing={editing === index || undefined}>
                <input
                  type="checkbox"
                  aria-label={`勾选 ${row.name}`}
                  disabled={disabled}
                  checked={selected.includes(index)}
                  onChange={(event) => {
                    setSelected(
                      event.target.checked
                        ? [...selected, index].sort((a, b) => a - b)
                        : selected.filter((item) => item !== index),
                    );
                  }}
                />
                <Button
                  id={`wps-config-${index}`}
                  className="wps-config-name"
                  variant="quiet"
                  aria-current={editing === index || undefined}
                  aria-label={row.name || "未命名配置"}
                  run={() => void edit(index)}
                >
                  <strong>{row.name || "未命名配置"}</strong>
                  <small className="muted" title={target(row)}>
                    {target(row)}
                  </small>
                </Button>
                <span className="badge">{row.regions.length} 区</span>
                <div className="wps-config-row-actions">
                  <Button
                    variant="quiet"
                    icon={<Icon name="up" size={14} />}
                    aria-label={`上移 ${row.name}`}
                    disabled={disabled || index === 0}
                    run={() => void move(index, -1)}
                  >
                    {null}
                  </Button>
                  <Button
                    variant="quiet"
                    icon={<Icon name="down" size={14} />}
                    aria-label={`下移 ${row.name}`}
                    disabled={disabled || index === configs.length - 1}
                    run={() => void move(index, 1)}
                  >
                    {null}
                  </Button>
                  <Button
                    variant="quiet"
                    icon={<Icon name="duplicate" size={14} />}
                    aria-label={`复制 ${row.name}`}
                    disabled={disabled}
                    run={() => void duplicate(index)}
                  >
                    {null}
                  </Button>
                  <Button
                    variant="quiet"
                    icon={<Icon name="trash" size={14} />}
                    aria-label={`删除 ${row.name}`}
                    disabled={disabled}
                    run={() =>
                      void remove(index).catch((error) =>
                        setOperationError(String(error)),
                      )
                    }
                  >
                    {null}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          {!configs.length && (
            <p className="muted">新建配置，或导入已有的 WPS 写入配置。</p>
          )}
          {!!selection.length && (
            <details className="wps-target-summary">
              <summary>已选目标（{selection.length}）</summary>
              <ul>
                {selection.map((row, index) => (
                  <li key={selected[index]} title={row.kdocs_url}>
                    <strong>{target(row)}</strong>
                    <ul>
                      {row.regions.map(
                        (region: Values, regionIndex: number) => (
                          <li key={regionIndex}>
                            {region.target_sheet}!{region.target_start}:
                            {region.target_end}
                          </li>
                        ),
                      )}
                    </ul>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
        {initialDraft && (
          <DocumentEditor
            key={editorVersion}
            initial={initialDraft}
            config={config}
            guard={detailGuard}
            onBack={() => void returnToList()}
            execute={execute}
            save={save}
          />
        )}
      </div>
      {reviewOpen && recovery && (
        <Modal title="核对上次写入" wide onClose={() => setReviewOpen(false)}>
          <p>已回读一致的目标不会重写。续写会重新读取来源，仅处理所选目标。</p>
          {operationError && (
            <p className="error" role="alert">
              {operationError}
            </p>
          )}
          {recovery.targets.map((row, i) => (
            <Frame key={i} title={row.names.join("、")}>
              <p style={{ overflowWrap: "anywhere" }}>{row.label}</p>
              <p>{row.ranges.join("、")}</p>
              <strong>
                {
                  {
                    verified: "已保存，回读一致",
                    unknown: "结果不明，可能已写入，请在线核对",
                    pending: "尚未开始",
                  }[row.state]
                }
              </strong>
              {row.state !== "verified" &&
                (row.indexes.length ? (
                  <Button
                    disabled={disabled || !!recoveryError}
                    run={() => void apply(false, row)}
                  >
                    {row.state === "unknown"
                      ? "核对后重写此目标"
                      : "仅写入此目标"}
                  </Button>
                ) : (
                  <p>原配置已更改或无法唯一匹配，请人工核对，不能直接续写。</p>
                ))}
            </Frame>
          ))}
          <footer>
            <Button
              disabled={disabled}
              run={() =>
                void endReview().catch((error) =>
                  setOperationError(String(error)),
                )
              }
            >
              结束本批次
            </Button>
            <Button run={() => setReviewOpen(false)}>稍后核对</Button>
          </footer>
        </Modal>
      )}
      {preview && (
        <Modal title="预览写入数据" wide onClose={() => setPreview(null)}>
          <p>{preview.message}</p>
          {preview.regions?.map((region: any) => (
            <Frame
              key={region.index}
              title={`${region.target} · ${region.sheet}!${region.range}`}
            >
              <div className="preview-values">
                <table
                  aria-label={`${region.target} · ${region.sheet}!${region.range}`}
                >
                  <thead>
                    <tr>
                      {region.values[0]?.map((_: unknown, index: number) => (
                        <th key={index} scope="col">
                          {index + 1}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {region.values.map((row: any[], index: number) => (
                      <tr key={index}>
                        {row.map((value, cell) => (
                          <td key={cell}>{String(value ?? "")}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Frame>
          ))}
          <footer>
            <Button run={() => setPreview(null)}>关闭</Button>
          </footer>
        </Modal>
      )}
    </div>
  );
}
