import { describe, expect, it } from "vitest";
import {
  appendWpsTemplates,
  cleanMarketCell,
  marketRowAfterKey,
  normalizeCell,
  parseMarketPaste,
  planMarketPaste,
  validCell,
  wpsNarrow,
} from "./wpsRegions";

describe("WPS region coordinates", () => {
  it("normalizes pasted coordinates and catches malformed values", () => {
    expect(normalizeCell("  aa12 ")).toBe("AA12");
    expect(validCell(" aa12 ")).toBe(true);
    expect(validCell("")).toBe(true);
    for (const cell of ["A0", "$A$1", "A1:B2", "1B", "A"]) {
      expect(validCell(cell)).toBe(false);
    }
  });
});

describe("manual market input", () => {
  it("leaves single-cell paste to the browser", () => {
    expect(parseMarketPaste(" 1,200 ")).toBeNull();
  });

  it("keeps blank cells and internal rows while cleaning Excel/WPS TSV", () => {
    expect(parseMarketPaste(" 1,200 \t 3.4\r\n\r\n-2\t\r\n\r\n")).toEqual([
      ["1200", "3.4"],
      [""],
      ["-2", ""],
    ]);
  });

  it("navigates within the current column and stops at the first and last row", () => {
    expect(marketRowAfterKey("Enter", false, 0, 3)).toBe(1);
    expect(marketRowAfterKey("Enter", true, 2, 3)).toBe(1);
    expect(marketRowAfterKey("ArrowUp", false, 0, 3)).toBe(0);
    expect(marketRowAfterKey("ArrowDown", false, 2, 3)).toBe(2);
    expect(marketRowAfterKey("Tab", false, 0, 3)).toBeNull();
  });

  it("normalizes full-width digits, separators and placeholder dashes", () => {
    expect(cleanMarketCell("１，２３４．５")).toBe("1234.5");
    expect(cleanMarketCell("\u2212 12")).toBe("-12");
    expect(cleanMarketCell("1\u00a0234")).toBe("1234");
    for (const blank of ["-", "--", "—", "——", " / "])
      expect(cleanMarketCell(blank)).toBe("");
    expect(cleanMarketCell("12%")).toBe("12%");
  });

  it("plans paste from the focused cell and counts dropped non-empty cells", () => {
    const plan = planMarketPaste(
      [
        ["1", "2", "3"],
        ["4", ""],
        ["5", "6"],
      ],
      1,
      1,
      3,
      2,
    );
    expect(plan.cells).toEqual([
      { row: 1, col: 1, text: "1" },
      { row: 2, col: 1, text: "4" },
    ]);
    expect(plan.rows).toBe(2);
    expect(plan.dropped).toBe(4);
  });
});

describe("WPS layout", () => {
  it("switches to drill-down by workspace width, not window width", () => {
    expect(wpsNarrow(859)).toBe(true);
    expect(wpsNarrow(860)).toBe(false);
  });
});

it("appends templates without replacing bindings or silently reusing a name", () => {
  const row = {
    name: "A",
    local_file: "sample.xlsx",
    source_url: "source",
    kdocs_url: "target",
  };
  const existing = [row];
  const next = appendWpsTemplates(existing, [row, row]);
  expect(existing).toEqual([row]);
  expect(next[0]).toBe(row);
  expect(next.slice(1)).toEqual(
    [1, 2].map((n) => ({
      name: `A（导入 ${n}）`,
      local_file: "",
      source_url: "",
      kdocs_url: "",
    })),
  );
});
