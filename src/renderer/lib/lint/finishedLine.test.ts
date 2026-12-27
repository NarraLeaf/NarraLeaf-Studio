import { describe, expect, it, vi } from "vitest";
import { createTranslator } from "@shared/i18n";

const locale = vi.hoisted(() => ({ current: "en" as "en" | "zh" | "ja" }));
vi.mock("@/lib/i18n", () => ({
    translate: (...args: Parameters<ReturnType<typeof createTranslator>["t"]>) => createTranslator(locale.current).t(...args),
    translateN: (...args: Parameters<ReturnType<typeof createTranslator>["tn"]>) => createTranslator(locale.current).tn(...args),
}));

import { formatLintFinishedLine } from "./finishedLine";

describe("the line that closes a sweep", () => {
    it("writes the time it took in the interface's language, unit included", () => {
        const report = { counts: { error: 0, warning: 2, minor: 0, info: 0 }, startedAt: 1000, finishedAt: 1412 };
        expect(formatLintFinishedLine(report)).toBe("0 errors, 2 warnings in 0.4s");
        locale.current = "zh";
        expect(formatLintFinishedLine(report)).toBe("0 个错误，2 个警告，用时 0.4 秒");
    });
});
