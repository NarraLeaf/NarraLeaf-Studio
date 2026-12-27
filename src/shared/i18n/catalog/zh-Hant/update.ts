import type { LocaleNamespace } from "../types";

export const update = {
    title: "更新",
    status: {
        idle: "NarraLeaf Studio 已是最新版本",
        checking: "正在檢查更新…",
        available: "有新版本 {version}",
        downloading: "正在下載 {version}…",
        preparing: "正在準備 {version}…",
        ready: "{version} 已下載完成，可以安裝",
        readyFast: "{version} 已準備就緒",
        error: "檢查更新失敗",
        failed: "{version} 下載失敗",
        manual: "有新版本 {version} 可供下載"
    },
    errors: {
        connection: "無法連線到下載伺服器（{reason}）",
        unsigned: "來自 {host} 的更新沒有簽章，未下載",
        badSignature: "來自 {host} 的更新簽章無效，未下載",
        noVerificationKey: "此版本不含驗證更新所需的金鑰，未下載任何內容"
    },
    versions: "目前版本 {current}",
    readyHint: "結束 Studio 時也會自動安裝",
    retryAt: "Studio 將在 {time} 自動重試",
    indicator: {
        label: "軟體更新"
    },
    actions: {
        check: "檢查更新",
        download: "下載更新",
        retry: "重試",
        install: "重新啟動並安裝",
        restart: "重新啟動並更新",
        cancel: "取消更新",
        releaseNotes: "更新說明",
        openDownloadPage: "開啟下載頁"
    },
    unsupported: {
        macos: "此版本的 Studio 無法自行安裝更新。請下載新版本並取代應用程式一次，此後的更新將自動安裝",
        macosLocation: "Studio 無法在目前位置取代自身。請將 NarraLeaf Studio 移至「應用程式」資料夾後重新開啟",
        linuxAppImage: "Studio 只有在從可寫入資料夾中的 AppImage 執行時，才能自動安裝更新。請將 AppImage 移至可寫入的資料夾後重新開啟，或從發佈頁下載新版本",
        development: "開發版本無法自行更新",
        platform: "此版本無法自行安裝更新。請從發佈頁下載新版本"
    },
    setting: {
        checkOnLaunch: {
            label: "自動檢查更新",
            description: "Studio 啟動後以及執行期間每隔數小時查詢一次新版本"
        },
        autoDownload: {
            label: "自動下載更新",
            description: "在後台下載並準備新版本，重新啟動 Studio 後生效"
        },
        source: {
            label: "更新下載源",
            description: "下載新版本所用的伺服器。選擇自動時會比較 GitHub 與 GitCode 的速度，使用較快的一個",
            options: {
                auto: "自動",
                gitcode: "GitCode（中國大陸）"
            }
        }
    },
    notification: {
        message: "NarraLeaf Studio {version} 可用",
        detail: "目前執行的是 {current}",
        action: "查看更新",
        readyMessage: "NarraLeaf Studio {version} 已準備就緒",
        readyDetail: "重新啟動以完成更新"
    },
    launcher: {
        available: "更新到 {version}",
        progress: "正在更新到 {version}…",
        ready: "重新啟動以更新到 {version}"
    },
    quitPrompt: {
        title: "更新正在進行",
        message: "NarraLeaf Studio 正在下載更新",
        detail: "現在結束會捨棄已下載的部分",
        keepDownloading: "繼續下載",
        quitAnyway: "仍然結束"
    }
} satisfies LocaleNamespace<"update">;
