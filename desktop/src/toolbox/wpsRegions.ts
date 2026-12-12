export const normalizeCell = (value: unknown) =>
  String(value ?? "")
    .trim()
    .toUpperCase();

export function validCell(value: unknown) {
  const cell = normalizeCell(value);
  return !cell || /^[A-Z]+[1-9]\d*$/.test(cell);
}

/** WPS 主从分栏所需的最小容器宽度（像素），低于此宽度改为列表 ↔ 详情下钻。 */
export const WPS_SPLIT_MIN_WIDTH = 860;

export const wpsNarrow = (width: number) => width < WPS_SPLIT_MIN_WIDTH;

const MARKET_PLACEHOLDERS = new Set(["-", "--", "—", "——", "/", "／"]);

/** 清洗从 Excel / WPS 复制的单个数值：全角转半角、去千分位与空白、占位符视为空。 */
export function cleanMarketCell(cell: string) {
  const text = cell
    .normalize("NFKC")
    .replace(/[\u2212\u2012\u2013]/g, "-")
    .replace(/[,\s\u00a0]/g, "");
  return MARKET_PLACEHOLDERS.has(text) ? "" : text;
}

export function parseMarketPaste(text: string): string[][] | null {
  if (!/[\t\r\n]/.test(text)) return null;
  return text
    .replace(/(?:\r\n|\r|\n)+$/, "")
    .split(/\r\n|\r|\n/)
    .map((row) => row.split("\t").map(cleanMarketCell));
}

/** 计算粘贴矩阵从 (row, col) 起写入的单元格，并统计超出表格被忽略的非空单元格数。 */
export function planMarketPaste(
  matrix: string[][],
  row: number,
  col: number,
  rowCount: number,
  colCount: number,
) {
  const cells: { row: number; col: number; text: string }[] = [];
  let dropped = 0;
  matrix.forEach((values, rowOffset) =>
    values.forEach((text, colOffset) => {
      const r = row + rowOffset;
      const c = col + colOffset;
      if (r < rowCount && c < colCount) cells.push({ row: r, col: c, text });
      else if (text) dropped++;
    }),
  );
  const rows = new Set(cells.map((cell) => cell.row)).size;
  return { cells, rows, dropped };
}

export function marketRowAfterKey(
  key: string,
  shift: boolean,
  row: number,
  length: number,
) {
  const offset =
    key === "ArrowDown" || (key === "Enter" && !shift)
      ? 1
      : key === "ArrowUp" || (key === "Enter" && shift)
        ? -1
        : 0;
  return offset ? Math.min(length - 1, Math.max(0, row + offset)) : null;
}

/** Portable templates never replace existing bound rows or inherit their endpoints. */
export function appendWpsTemplates<T extends { name: string }>(
  existing: T[],
  templates: T[],
) {
  const names = new Set(existing.map((row) => row.name));
  const additions = templates.map((row) => {
    let name = row.name;
    for (let n = 1; names.has(name); n++) name = `${row.name}（导入 ${n}）`;
    names.add(name);
    return { ...row, name, local_file: "", source_url: "", kdocs_url: "" };
  });
  return [...existing, ...additions];
}
