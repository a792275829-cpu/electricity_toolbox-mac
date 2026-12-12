import { describe, expect, it } from "vitest";
import { pickedDateRange } from "./controls";

describe("日期范围选择", () => {
  it("只编辑结束日期时保留开始日，让表单展示和手输一致的倒序错误", () => {
    expect(pickedDateRange("end", "2027-01-01", "2026-12-30")).toEqual([
      "2027-01-01",
      "2026-12-30",
    ]);
  });

  it("新选完整范围时仍允许从后往前选", () => {
    expect(pickedDateRange("start", "2027-01-01", "2026-12-30")).toEqual([
      "2026-12-30",
      "2027-01-01",
    ]);
  });

  it.each(["", "2027-02-29", "2027-01-01", "2027-01-07"])(
    "只编辑结束日期不改写原有输入：%s",
    (start) => {
      expect(pickedDateRange("end", start, "2027-01-07")).toEqual([
        start,
        "2027-01-07",
      ]);
    },
  );
});
