import type { LocaleNamespace } from "../types";

export const storyVars = {
    value: {
        true: "真",
        false: "假"
    },
    row: {
        nameAria: "變數名",
        defaultName: "變數",
        nameTaken: "已有名為「{name}」的變數，存檔變數與持久變數無法同名",
        defaultPlaceholder: "預設值",
        defaultAria: "預設值",
        delete: "刪除變數",
        deleteConfirm: "刪除變數「{name}」",
        deleteDetail: "藍圖中讀取或設定該變數的節點會被清空",
        deleteUnavailable: "介面文件未能讀取，暫時無法刪除該變數"
    },
    scene: {
        title: "場景變數",
        hint: "在故事中使用 /local 聲明，點擊行可跳到聲明處"
    },
    saved: {
        title: "存檔變數",
        hint: "在專案裡定義，值儲存在存檔檔案中"
    },
    persistent: {
        title: "持久變數",
        hint: "在專案中定義，應用程式級，與藍圖共享"
    }
} satisfies LocaleNamespace<"storyVars">;
