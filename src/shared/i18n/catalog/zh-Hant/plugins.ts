import type { LocaleNamespace } from "../types";

export const plugins = {
    installLocal: "從資料夾安裝",
    search: {
        placeholder: "搜尋外掛",
        clear: "清除搜尋"
    },
    tab: {
        installed: "已安裝",
        store: "商店"
    },
    emptyList: "尚未安裝外掛",
    emptyFiltered: "沒有相符“{query}”的外掛",
    authorize: "授權",
    uninstall: "解除安裝",
    uninstallConfirm: "解除安裝外掛「{name}」",
    uninstallDetail: "解除安裝後需要重新安裝才能使用",
    builtIn: "內建",
    noDescription: "暫無說明",
    permissions: "權限",
    noPermissions: "無特殊權限",
    updateAvailable: "有可用更新",
    requiresStudio: "此外掛需要 Studio {range}，目前版本為 {version}",
    openReleasePage: "查看發行說明",
    homepage: "主頁",
    moreActions: "更多操作",
    moreActionsNamed: "{name} 的更多操作",
    field: {
        status: "狀態",
        version: "版本",
        publisher: "發佈者",
        entries: "入口",
        categories: "分類",
        installed: "安裝時間",
        updated: "更新時間"
    },
    status: {
        enabled: "已啟用",
        disabled: "已停用",
        needsAuthorization: "待授權"
    },
    store: {
        install: "安裝",
        installed: "已安裝",
        update: "更新",
        needsStudio: "需要 Studio {range}",
        emptyList: "註冊表中暫無可用外掛",
        offline: "無法連線到外掛註冊表",
        retry: "重試"
    },
    task: {
        installing: "正在安裝外掛…",
        downloading: "正在下載外掛…",
        installed: "外掛已安裝",
        authorizing: "等待授權…",
        authorized: "外掛已授權",
        enabling: "正在啟用外掛…",
        disabling: "正在停用外掛…",
        enabled: "外掛已啟用",
        disabled: "外掛已停用",
        uninstalling: "正在解除安裝外掛…",
        uninstalled: "外掛已解除安裝",
        reloading: "正在重新載入外掛…",
        reloaded: "外掛已重新載入",
        starting: "正在啟動外掛…",
        started: "外掛已啟動"
    },
    error: {
        load: "載入外掛失敗",
        install: "安裝外掛失敗",
        approve: "授權外掛失敗",
        update: "更新外掛失敗",
        uninstall: "解除安裝外掛失敗",
        registry: "無法連線到外掛註冊表",
        download: "下載外掛失敗"
    },
    dependencies: {
        title: "專案依賴",
        unavailable: {
            one: "本專案需要的 {count} 個外掛無法使用",
            other: "本專案需要的 {count} 個外掛無法使用"
        },
        allReady: "本專案需要的外掛均可用",
        open: "開啟依賴",
        installAll: "全部安裝",
        updated: "已更新",
        authorized: "已授權",
        notInRegistry: "不在註冊表中",
        noCompatibleVersion: "無相容版本",
        rescanInProject: "點擊「專案 ▸ 應用程式」中的「重新掃描」以使用已安裝的版本",
        task: {
            running: "正在安裝依賴…",
            done: "依賴已安裝",
            partial: "部分外掛未安裝"
        }
    },
    workspace: {
        reload: "在此工作區重新載入",
        activity: {
            running: "正在此處執行",
            stopped: "未在此處執行",
            runtimeOnly: "僅遊戲執行時",
            runtimeOnlyHint: "該外掛只擴充執行中的遊戲，在編輯器中沒有可執行的部分",
            suppressed: "已為本專案停用",
            suppressedHint: "已安裝的版本與本專案所依賴的版本不相容；點擊「專案 ▸ 應用程式」中的「重新掃描」以使用已安裝的版本",
            failed: "載入失敗"
        },
        pendingReopen: "下次開啟本專案時生效",
        restartHint: "部分外掛修改可能需要重新啟動工作區才能生效",
        restart: "重新啟動",
        restarting: "正在儲存改動並重新啟動…",
        recoveryNotice: "恢復模式不載入任何外掛；此處的變更會在下次正常開啟專案時生效",
        openPanel: "開啟外掛面板",
        error: {
            activate: "無法在此工作區啟動 {name}",
            deactivate: "無法在此工作區停止 {name}",
            loadFailed: "{name} 載入失敗",
            hostFailed: "無法載入外掛",
            frameNotLoaded: "無法開啟外掛的頁面",
            frameNotStarted: "Studio 的外掛執行環境未能啟動。如果持續出現，請重新安裝 Studio",
            entryNotLoaded: "載入外掛程式碼逾時"
        }
    }
} satisfies LocaleNamespace<"plugins">;
