import type { LocaleNamespace } from "../types";

export const welcome = {
    title: "歡迎使用 NarraLeaf Studio",
    subtitle: "可以從新建場景、資產庫或幫助瀏覽器開始",
    needStoryFirst: "先在故事面板中新建一個故事，再新增場景",
    quickActions: {
        newScene: {
            label: "新建場景",
            description: "新增場景並開始編寫"
        },
        openAssets: {
            label: "開啟資產",
            description: "匯入圖片、音訊與影片"
        },
        help: {
            label: "幫助",
            description: "Studio 各個部分的行為"
        },
        titlePage: {
            label: "新建標題頁",
            description: "帶有可用的「開始」「繼續」按鈕"
        }
    },
    reopenHint: {
        menu: "在「幫助 → 開啟歡迎頁」中重新開啟本頁",
        palette: "在命令面板中搜尋「開啟歡迎頁」重新開啟本頁"
    }
} satisfies LocaleNamespace<"welcome">;
