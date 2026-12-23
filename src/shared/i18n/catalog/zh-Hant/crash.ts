import type { LocaleNamespace } from "../types";

export const crash = {
    screen: {
        title: "本視窗已停止運作",
        detail: "其他視窗不受影響。重新載入會按磁碟上的檔案重建本視窗",
        reload: "重新載入視窗",
        close: "關閉視窗",
        showStackTrace: "顯示堆疊跟蹤",
        copyDetails: "複製詳細資料",
        copied: "錯誤詳細資料已複製到剪貼簿",
        copyFailed: "複製失敗：{error}",
        exportLogs: "匯出記錄",
        exported: "記錄已儲存到 {path}",
        exportFailed: "匯出記錄失敗：{error}",
        saved: "未儲存的改動已寫入磁碟",
        saveFailed: "未儲存的改動無法寫入磁碟"
    },
    rendererGone: {
        title: "視窗已停止運作",
        message: "一個 NarraLeaf Studio 視窗已停止運作",
        messageProject: "{project} 的視窗已停止運作",
        detail: "原因：{reason}。尚未寫入磁碟的改動已遺失",
        detailRepeated: "原因：{reason}。本視窗已連續多次停止運作，不再重新載入",
        reload: "重新載入",
        close: "關閉視窗"
    },
    unresponsive: {
        title: "視窗沒有回應",
        message: "一個 NarraLeaf Studio 視窗沒有回應",
        messageProject: "{project} 的視窗沒有回應",
        detail: "重新載入會捨棄尚未寫入磁碟的改動",
        wait: "繼續等待",
        reload: "重新載入"
    },
    fatal: {
        title: "NarraLeaf Studio 需要關閉",
        message: "NarraLeaf Studio 遇到了無法繼續的錯誤",
        detail: "報告位於 {path}",
        restart: "重新啟動",
        quit: "結束"
    }
} satisfies LocaleNamespace<"crash">;
