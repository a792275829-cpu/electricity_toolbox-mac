import { describe, expect, it } from "vitest";
import {
  dailyValues,
  workflowConfirmation,
  cancelledLaunch,
  missingDailyFiles,
} from "./DailyWorkflow";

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

describe("每日工作流恢复与预检", () => {
  it("取消重试保留原任务号、待核对状态及已保存的参数", () => {
    const original = {
      tool: "market-table",
      state: "running",
      task: "old-task",
      values: { workbook: "/sample/市场.xlsx" },
    } as const;
    expect(cancelledLaunch(original)).toEqual(original);
    expect(
      cancelledLaunch({ ...original, state: "failed", error: "原任务失败" }),
    ).toMatchObject({
      task: "old-task",
      state: "failed",
      error: "原任务失败",
    });
  });

  it("仅首次取消标记本次启动已取消", () => {
    expect(
      cancelledLaunch({ tool: "market-table", state: "waiting", values: {} }),
    ).toMatchObject({
      state: "failed",
      error: "本次启动已取消，可重试或跳过。",
    });
  });

  it("按所选步骤和 Word 开关列出实际缺件，不拦截纯取数", () => {
    expect(
      missingDailyFiles(["online-energy", "trade-analysis"], {}, false),
    ).toEqual(["D", "D-2"]);
    expect(
      missingDailyFiles(["trade-analysis"], { d: "D", d2: "D2" }, false),
    ).toEqual([]);
    expect(
      missingDailyFiles(
        ["report", "trade-analysis"],
        { d: "D", d2: "D2" },
        true,
      ),
    ).toEqual(["D-1"]);
    expect(missingDailyFiles(["report"], {}, false)).toEqual([]);
  });
});
