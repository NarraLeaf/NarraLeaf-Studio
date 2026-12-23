import type { LocaleNamespace } from "../types";

export const actions = {
    devMode: {
        tooltip: "開發模式"
    },
    preview: {
        tooltip: "預覽"
    },
    build: {
        tooltip: "建置專案"
    },
    run: {
        devMode: "開發模式",
        preview: "預覽",
        runDevMode: "執行開發模式",
        runPreview: "執行預覽",
        switchMode: "切換執行模式",
        menu: "執行與建置",
        productionBuild: "生產建置…",
        exportPatch: "匯出修補程式…",
        cleanup: "整理專案…",
        runAs: "執行為",
        runWithDlc: "帶 DLC 執行",
        dlcCount: "{active} / {total}",
        language: "語言",
        languageDetail: "開發模式執行時使用的語言",
        languageAuto: "自動",
        languageRemoved: "「{name}」已從專案中移除，開發模式語言已改為「自動」",
        languageMissingRun: "開發模式語言「{code}」不在本專案的語言中。請在執行選單的「語言」中重新選擇",
        previewAsShipped: "生產預覽",
        previewAsShippedDetail: "預覽按玩家收到的受保護形式執行，啟動更慢",
        asShipped: "生產環境",
        resetData: "重設玩家資料",
        resetWhileRunning: "停止後可重設其資料",
        resetDevModeConfirm: "重設開發模式的玩家資料",
        resetPreviewConfirm: "重設預覽的玩家資料",
        resetDetail: "該專案的所有存檔與持久化資料將被清除",
        flushFailed: "介面的最新修改未能儲存，開發模式執行的是上次儲存的版本",
        resetDone: "玩家資料已重設",
        resetFailed: "無法重設玩家資料"
    },
    cleanup: {
        title: "整理專案",
        scanning: "正在檢查專案",
        scanFailed: "無法檢查專案：{message}",
        task: {
            avatars: "自動截取對白頭像",
            projectCache: "清除專案快取",
            blueprintLayout: "格式化全部藍圖",
            danglingNodes: "刪除未連線的藍圖節點",
            orphanComments: "刪除失效註解",
            orphanTranslations: "刪除孤立譯文"
        },
        avatarsOverwrite: "覆寫已有取景",
        amount: {
            differentials: {
                other: "{count} 個差分"
            },
            blueprints: {
                other: "{count} 個藍圖"
            },
            nodes: {
                other: "{count} 個節點"
            },
            comments: {
                other: "{count} 條註解"
            },
            translations: {
                other: "{count} 條譯文"
            }
        },
        nothing: "無需處理",
        cacheBusy: "建置或預覽正在使用",
        storyUnreadable: "故事“{story}”無法讀取",
        noUndo: "無法復原",
        run: "整理",
        failed: "整理未完成：{message}",
        done: {
            title: "專案整理完成：{summary}",
            nothing: "專案整理完成，無需變更",
            separator: "，",
            avatars: "截取 {count} 個頭像",
            projectCache: "清除 {size} 快取",
            blueprintLayout: "格式化 {count} 個藍圖",
            danglingNodes: "刪除 {count} 個節點",
            orphanComments: "刪除 {count} 條註解",
            orphanTranslations: "刪除 {count} 條譯文"
        }
    },
    file: {
        label: "檔案",
        new: {
            label: "新建工作區",
            tooltip: "建立一個新工作區"
        },
        open: {
            label: "開啟工作區",
            tooltip: "開啟一個已有工作區"
        },
        export: {
            label: "匯出專案",
            tooltip: "將目前專案匯出為分發包"
        },
        revealProject: {
            label: "開啟專案所在位置",
            tooltip: "在檔案管理器中顯示本專案的資料夾",
            failed: "無法開啟專案資料夾"
        },
        returnToLauncher: {
            label: "返回啟動器",
            tooltip: "離開目前專案，回到啟動器"
        },
        close: {
            label: "關閉視窗",
            tooltip: "關閉目前視窗"
        }
    },
    help: {
        label: "幫助",
        welcome: {
            label: "開啟歡迎頁",
            tooltip: "開啟歡迎介面"
        },
        tutorial: {
            label: "開啟新手引導",
            tooltip: "一步一步認識基礎操作"
        },
        about: {
            label: "關於",
            tooltip: "關於 NarraLeaf Studio"
        },
        exportLogs: {
            label: "匯出記錄…",
            tooltip: "將 Studio 的全部記錄儲存為 ZIP 壓縮檔",
            done: "記錄已儲存到 {path}",
            failed: "無法匯出記錄"
        }
    },
    export: {
        chooseFolder: "選擇匯出專案包的存放資料夾",
        failed: "無法匯出專案",
        failedWithReason: "{headline}；{reason}",
        reason: {
            folderProtected: "所選資料夾位於 Studio 自身的儲存目錄中；請選擇其他資料夾",
            folderReadOnly: "Studio 沒有寫入所選資料夾的權限",
            folderMissing: "所選資料夾已不存在",
            diskFull: "磁碟空間不足",
            projectUnreadable: "Studio 沒有讀取專案中部分檔案的權限",
            projectFileBusy: "專案中有檔案正被其他程式佔用",
            projectChanged: "匯出期間專案中有檔案被移動或刪除；請重新匯出"
        },
        success: {
            one: "已匯出包含 {count} 個檔案的專案包",
            other: "已匯出包含 {count} 個檔案的專案包"
        }
    }
} satisfies LocaleNamespace<"actions">;
