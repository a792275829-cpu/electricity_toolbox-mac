import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type Ref,
} from "react";
import { ask } from "@tauri-apps/plugin-dialog";
import { call } from "../api";
import { Button, Modal, shiftDate } from "./controls";
import type { Values } from "./types";
import {
  marketRowAfterKey,
  parseMarketPaste,
  planMarketPaste,
} from "./wpsRegions";

const valueTypes = ["value", "comparison"] as const;
const marketTabs = [
  ["day_ahead", "日前市场"],
  ["realtime", "实时市场"],
] as const;
const invalidNumber = (value: unknown) => {
  const text = String(value ?? "").trim();
  return (
    !!text &&
    (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text) ||
      !Number.isFinite(Number(text)))
  );
};

export function ManualMarket({
  reportDate,
  initial,
  onSave,
  onClose,
  closeGuard,
}: {
  reportDate: string;
  initial: Values;
  onSave: (value: Values) => void;
  onClose: () => void;
  closeGuard: Ref<() => Promise<boolean>>;
}) {
  const [fields, setFields] = useState<
    { key: string; name: string; unit: string }[]
  >([]);
  const [period, setPeriod] = useState("day_ahead");
  const [data, setData] = useState<Values>({
    ...initial,
    report_date: reportDate,
  });
  const [preview, setPreview] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [fieldsError, setFieldsError] = useState("");
  const inputs = useRef<HTMLDivElement>(null);
  const revision = useRef(0);
  const immediatePreview = useRef(false);
  const savingNow = useRef(false);
  const [pasteStatus, setPasteStatus] = useState("");
  // 粘贴会拦截浏览器默认行为，需自备一步撤销；任何后续手工编辑即失效。
  const [pasteUndo, setPasteUndo] = useState<Values | null>(null);
  const confirming = useRef(false);
  async function loadFields() {
    setFieldsError("");
    try {
      setFields(await call<any[]>("ui.market.fields"));
    } catch (error) {
      setFieldsError(`无法加载填写字段：${String(error)}`);
    }
  }
  const [error, setError] = useState("");
  useEffect(() => {
    void loadFields();
  }, []);
  useEffect(() => {
    let stale = false;
    const currentRevision = revision.current;
    const delay = immediatePreview.current ? 0 : 180;
    immediatePreview.current = false;
    const timer = setTimeout(() => {
      void call<any>("ui.market.preview", { data, date: reportDate })
        .then((result) => {
          if (!stale && revision.current === currentRevision) {
            setPreview(result);
            setError("");
          }
        })
        .catch((error) => {
          if (!stale && revision.current === currentRevision) {
            setPreview(null);
            setError(String(error));
          }
        });
    }, delay);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [data, reportDate]);
  function readManual() {
    const current = { ...data, [period]: { ...data[period] } };
    inputs.current
      ?.querySelectorAll<HTMLInputElement>("input[data-market-key]")
      .forEach((input) => {
        const key = input.dataset.marketKey!;
        current[period][key] = {
          ...current[period][key],
          [input.dataset.marketType!]: input.value,
        };
      });
    return current;
  }
  function change() {
    revision.current++;
    setPasteStatus("");
    setPasteUndo(null);
    setData(readManual());
  }
  const hasText = (record: Values, key: string, type: string) =>
    String(record[key]?.[type] ?? "").trim();
  async function confirmDiscard(text: string) {
    if (savingNow.current || confirming.current) return false;
    confirming.current = true;
    try {
      return await ask(text, {
        title: "确认放弃录入",
        kind: "warning",
        okLabel: "放弃",
        cancelLabel: "继续编辑",
      });
    } catch (error) {
      setError(String(error));
      return false;
    } finally {
      confirming.current = false;
    }
  }
  async function canClose() {
    if (savingNow.current || confirming.current) return false;
    const current = readManual();
    const dirty = ["day_ahead", "realtime"].some((key) =>
      fields.some((field) =>
        ["value", "comparison"].some(
          (type) =>
            hasText(current[key] ?? {}, field.key, type) !==
            hasText(initial[key] ?? {}, field.key, type),
        ),
      ),
    );
    return (
      !dirty || (await confirmDiscard("两个页签中的修改尚未保存，确认关闭？"))
    );
  }
  useImperativeHandle(closeGuard, () => canClose);
  async function close() {
    if (await canClose()) onClose();
  }
  async function save() {
    if (
      savingNow.current ||
      confirming.current ||
      !fields.length ||
      fieldsError
    )
      return;
    savingNow.current = true;
    revision.current++;
    setSaving(true);
    try {
      // Always validate the actual controls, including the last edit before save.
      const result = await call<any>("ui.market.preview", {
        data: readManual(),
        date: reportDate,
      });
      onSave(result.data);
    } catch (error) {
      setPreview(null);
      setError(String(error));
    } finally {
      savingNow.current = false;
      setSaving(false);
    }
  }
  const countFilled = (tab: string, complete = false) =>
    fields.filter(({ key }) => {
      const present = (type: (typeof valueTypes)[number]) =>
        hasText(data[tab] ?? {}, key, type);
      return complete ? valueTypes.every(present) : valueTypes.some(present);
    }).length;

  function selectPeriod(next: string) {
    if (next === period) return;
    revision.current++;
    setData(readManual());
    setPasteStatus("");
    setPasteUndo(null);
    setPeriod(next);
  }

  function paste(
    event: ClipboardEvent<HTMLInputElement>,
    row: number,
    col: number,
  ) {
    const matrix = parseMarketPaste(event.clipboardData.getData("text/plain"));
    if (!matrix) return;
    event.preventDefault();
    const before = readManual();
    const next = { ...before, [period]: { ...before[period] } };
    const plan = planMarketPaste(
      matrix,
      row,
      col,
      fields.length,
      valueTypes.length,
    );
    plan.cells.forEach(({ row: r, col: c, text }) => {
      const { key } = fields[r];
      next[period][key] = { ...next[period][key], [valueTypes[c]]: text };
    });
    revision.current++;
    immediatePreview.current = true;
    setPreview(null);
    setData(next);
    setPasteUndo(before);
    setPasteStatus(
      `已从剪贴板填充 ${plan.rows} 行数据` +
        (plan.dropped ? `，超出表格的 ${plan.dropped} 个单元格已忽略` : "") +
        "（⌘Z 撤销）",
    );
  }

  function undoPaste() {
    if (!pasteUndo) return;
    revision.current++;
    immediatePreview.current = true;
    setPreview(null);
    setData(pasteUndo);
    setPasteUndo(null);
    setPasteStatus("已撤销粘贴");
  }

  function moveCell(
    event: KeyboardEvent<HTMLInputElement>,
    row: number,
    type: string,
  ) {
    if (
      pasteUndo &&
      event.metaKey &&
      !event.shiftKey &&
      !event.altKey &&
      !event.ctrlKey &&
      event.key.toLowerCase() === "z"
    ) {
      event.preventDefault();
      undoPaste();
      return;
    }
    if (
      event.nativeEvent.isComposing ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey
    )
      return;
    const next = marketRowAfterKey(
      event.key,
      event.shiftKey,
      row,
      fields.length,
    );
    if (next === null) return;
    event.preventDefault();
    const input = document.getElementById(
      `market-${period}-${fields[next].key}-${type}`,
    );
    input?.focus();
  }

  return (
    <Modal
      title="手动填写数据"
      className="market-modal"
      wide
      onClose={() => void close()}
      onKeyDown={(event) => {
        if (
          event.key === "Enter" &&
          event.metaKey &&
          !event.nativeEvent.isComposing &&
          !event.repeat
        ) {
          event.preventDefault();
          void save();
        }
      }}
    >
      <div className="market-context">
        <div className="tb-tabs" role="tablist" aria-label="市场时段">
          {marketTabs.map(([key, name], index) => {
            const count = countFilled(key, true);
            const any = countFilled(key);
            return (
              <button
                key={key}
                id={`market-tab-${key}`}
                role="tab"
                aria-selected={period === key}
                aria-controls={`market-panel-${key}`}
                tabIndex={period === key ? 0 : -1}
                disabled={saving}
                onClick={() => selectPeriod(key)}
                onKeyDown={(event) => {
                  if (
                    !["ArrowLeft", "ArrowRight", "Home", "End"].includes(
                      event.key,
                    )
                  )
                    return;
                  event.preventDefault();
                  const nextKey =
                    marketTabs[
                      event.key === "Home"
                        ? 0
                        : event.key === "End"
                          ? 1
                          : 1 - index
                    ][0];
                  selectPeriod(nextKey);
                  document.getElementById(`market-tab-${nextKey}`)?.focus();
                }}
              >
                {name}{" "}
                <span
                  className={`badge ${count && count === fields.length ? "success" : any ? "info" : ""}`}
                >
                  {count}/{fields.length}
                </span>
              </button>
            );
          })}
        </div>
        <p className="badge info">
          当前：
          {period === "day_ahead" ? reportDate : shiftDate(reportDate, -2)}{" "}
          {period === "day_ahead" ? "日前" : "实时"}　 对比：
          {period === "day_ahead"
            ? shiftDate(reportDate, -1)
            : shiftDate(reportDate, -2)}{" "}
          日前
        </p>
      </div>
      <div
        id={`market-panel-${period}`}
        role="tabpanel"
        aria-labelledby={`market-tab-${period}`}
        className="manual-market"
        ref={inputs}
      >
        {fieldsError && (
          <div role="alert">
            {fieldsError}
            <Button
              run={() => {
                void loadFields();
              }}
            >
              重试加载
            </Button>
          </div>
        )}
        {!fields.length && !fieldsError && (
          <p role="status">正在加载填写字段…</p>
        )}
        {!!fields.length && (
          <p className="muted">
            可从 Excel 或 WPS 复制当前值、对比值，粘贴到表格中的任意输入格。
          </p>
        )}
        <div className="table-scroll">
          <table
            key={period}
            aria-label={
              period === "day_ahead" ? "日前市场数据" : "实时市场数据"
            }
          >
            <thead>
              <tr>
                {["指标", "当前值", "对比值", "增减（自动）"].map((label) => (
                  <th key={label} scope="col">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {fields.map((field, row) => {
                const delta = preview?.deltas?.[period]?.[field.key];
                return (
                  <tr key={field.key}>
                    <td>
                      {field.name}（{field.unit}）
                    </td>
                    {valueTypes.map((type, col) => (
                      <td key={type}>
                        <input
                          id={`market-${period}-${field.key}-${type}`}
                          data-market-key={field.key}
                          data-market-type={type}
                          aria-label={`${field.name}${type === "value" ? "当前值" : "对比值"}`}
                          value={data[period]?.[field.key]?.[type] ?? ""}
                          disabled={saving}
                          inputMode="decimal"
                          aria-invalid={
                            invalidNumber(data[period]?.[field.key]?.[type]) ||
                            undefined
                          }
                          onChange={change}
                          onPaste={(event) => paste(event, row, col)}
                          onKeyDown={(event) => moveCell(event, row, type)}
                        />
                      </td>
                    ))}
                    <td>
                      <span
                        className={`market-delta ${delta > 0 ? "up" : delta < 0 ? "down" : "muted"}`}
                      >
                        {formatMarketDelta(delta)}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
      <footer>
        <Button
          variant="quiet"
          disabled={saving || !countFilled(period)}
          run={() => {
            void confirmDiscard("清空当前页签中填写的所有数值？").then(
              (confirmed) => {
                if (!confirmed) return;
                revision.current++;
                setPasteStatus("");
                setPasteUndo(null);
                setData({ ...data, [period]: {} });
              },
            );
          }}
        >
          清空本页
        </Button>
        <span role="status" className="muted">
          {pasteStatus}
        </span>
        {pasteUndo && (
          <Button variant="quiet" disabled={saving} run={undoPaste}>
            撤销粘贴
          </Button>
        )}
        <span className="toolbar-spacer" />
        <Button disabled={saving} run={() => void close()}>
          取消
        </Button>
        <Button
          primary
          shortcut="⌘↩"
          disabled={saving || !fields.length || !!fieldsError}
          run={() => {
            void save();
          }}
        >
          {saving ? "正在校验…" : "保存并返回"}
        </Button>
      </footer>
    </Modal>
  );
}

export function formatMarketDelta(value?: number | null): string {
  return value == null ? "—" : value > 0 ? `+${value}` : String(value);
}
