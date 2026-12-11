import { describe, expect, it } from "vitest";
import {
  marketRowAfterKey,
  normalizeCell,
  parseMarketPaste,
  validCell,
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
});
