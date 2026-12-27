import type { LocaleNamespace } from "../types";

export const storySnapshot = {
    empty: "開啟一個故事場景以管理其快照",
    defaults: "預設值",
    defaultsDetail: "每個變數從為它聲明的值開始",
    noVariables: "此場景沒有可用變數",
    add: "新增快照",
    delete: "刪除快照",
    defaultName: "快照",
    nameAria: "快照名稱",
    value: {
        true: "真",
        false: "假"
    }
} satisfies LocaleNamespace<"storySnapshot">;
