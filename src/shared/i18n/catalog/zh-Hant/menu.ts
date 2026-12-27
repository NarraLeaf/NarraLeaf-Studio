import type { LocaleNamespace } from "../types";

export const menu = {
    windowTitle: {
        launcher: "啟動器",
        settings: "設定",
        workspace: "工作區",
        projectWizard: "新增專案",
        devMode: "開發模式",
        pluginPermission: "外掛權限",
        projectTrust: "信任專案",
        serverSignIn: "伺服器登入",
        agentAccess: "Agent 接入",
        serverTrust: "信任伺服器"
    },
    app: {
        about: "關於 {name}",
        preferences: "偏好設定…",
        services: "服務",
        hide: "隱藏 {name}",
        hideOthers: "隱藏其他",
        unhide: "全部顯示",
        quit: "結束 {name}",
        pressAgainToQuit: "再按一次 ⌘Q 結束"
    },
    tray: {
        openLauncher: "開啟啟動器",
        checkForUpdates: "檢查更新…",
        quit: "結束 {name}",
        residencyNotice: {
            title: "NarraLeaf Studio 仍在執行",
            body: "它留在通知區域，以便下載和更新繼續完成。右鍵按一下圖示可重新開啟或結束"
        }
    },
    file: {
        title: "說明",
        new: "新建工作區",
        open: "開啟工作區",
        openRecent: "最近開啟的工作區",
        noRecent: "無最近工作區",
        export: "匯出專案",
        revealProject: "開啟專案所在位置",
        close: "關閉工作區",
        returnToLauncher: "返回啟動器"
    },
    edit: {
        title: "編輯",
        undo: "復原",
        redo: "重做",
        cut: "剪下",
        copy: "複製",
        paste: "貼上",
        pasteAndMatchStyle: "貼上並相符樣式",
        delete: "刪除",
        selectAll: "全選",
        speech: {
            title: "語音",
            startSpeaking: "開始朗讀",
            stopSpeaking: "停止朗讀"
        }
    },
    dev: {
        title: "開發"
    },
    window: {
        title: "視窗",
        close: "關閉視窗",
        minimize: "最小化",
        zoom: "縮放",
        front: "全部置於頂層",
        leftSidebar: "切換左邊欄顯示",
        bottomPanel: "切換底邊欄顯示",
        rightSidebar: "切換右邊欄顯示"
    },
    help: {
        title: "幫助",
        welcome: "開啟歡迎頁",
        tutorial: "新手引導",
        docs: "說明",
        feedback: "問題回饋",
        exportLogs: "匯出記錄…",
        about: "關於 {name}"
    }
} satisfies LocaleNamespace<"menu">;
