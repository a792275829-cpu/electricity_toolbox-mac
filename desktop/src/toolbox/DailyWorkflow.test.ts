import { describe, expect, it } from "vitest";
import { dailyValues, workflowConfirmation } from "./DailyWorkflow";

const context = {
  dates: { d: "2027-01-01", d1: "2026-12-31", d2: "2026-12-30" },
  files: { d: "/D.xlsx", d1: "/D-1.xlsx", d2: "/D-2.xlsx" },
  review_dir: "/复盘/1-2",
};

describe("每日工作流参数", () => {
  it("以跨年的 D-1 导出上网电量", () => {
    expect(dailyValues("online-energy", context, {})).toEqual({
      start_date: "2026-12-31",
      end_date: "2026-12-31",
    });
  });

  it("交易分析与早报沿用各自的清分文件口径", () => {
    expect(dailyValues("trade-analysis", context, {})).toEqual({
      files: ["/D.xlsx", "/D-2.xlsx"],
    });
    expect(dailyValues("report", context, { generate_word: true })).toEqual({
      report_date: "2027-01-01",
      online_workbook: "/D-1.xlsx",
      day_ahead_workbook: "/D.xlsx",
      daily_workbook: "/D-2.xlsx",
    });
  });

  it("在开始前拒绝缺少的必要清分文件", () => {
    const incomplete = { ...context, files: { ...context.files, d2: "" } };
    expect(() => dailyValues("trade-analysis", incomplete, {})).toThrow(
      "D、D-2",
    );
    expect(() =>
      dailyValues("report", incomplete, { generate_word: true }),
    ).toThrow("D、D-1、D-2");
    expect(
      dailyValues("report", incomplete, { fetch_data: true }).report_date,
    ).toBe("2027-01-01");
  });

  it("写前确认列出所选场站及原始日期", () => {
    const tool = {
      id: "spot-price",
      name: "现货",
      category: "报表",
      fields: [],
      actions: [],
    };
    const values = {
      ...dailyValues("spot-price", context, {}),
      guihu_workbook: "/归湖.xlsx",
      guihu_selected: true,
      haifeng_workbook: "/海风.xlsx",
      haifeng_selected: false,
    };
    expect(workflowConfirmation(tool, values)).toBe(
      "现货\n2026-12-31 至 2027-01-01\n/归湖.xlsx",
    );
  });
});
