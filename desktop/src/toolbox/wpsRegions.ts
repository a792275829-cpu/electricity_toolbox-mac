export const normalizeCell = (value: unknown) =>
  String(value ?? "")
    .trim()
    .toUpperCase();

export function validCell(value: unknown) {
  const cell = normalizeCell(value);
  return !cell || /^[A-Z]+[1-9]\d*$/.test(cell);
}

export function parseMarketPaste(text: string): string[][] | null {
  if (!/[\t\r\n]/.test(text)) return null;
  return text
    .replace(/(?:\r\n|\r|\n)+$/, "")
    .split(/\r\n|\r|\n/)
    .map((row) =>
      row.split("\t").map((cell) => cell.replaceAll(",", "").trim()),
    );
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
