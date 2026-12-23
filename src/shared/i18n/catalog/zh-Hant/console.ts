import type { LocaleNamespace } from "../types";

export const console = {
    blueprintEvent: {
        executionStarted: "開始執行",
        executionFinished: "執行結束",
        executionCancelled: "已取消執行",
        nodeEnter: "進入節點",
        nodeExit: "離開節點",
        stateRead: "讀取狀態",
        stateWrite: "寫入狀態",
        bindingEvaluated: "計算綁定",
        functionCall: "呼叫函式",
        functionReturn: "函式返回"
    },
    level: {
        error: "錯誤",
        warning: "警告",
        success: "成功",
        info: "資訊",
        verbose: "詳細"
    },
    channelsAria: "主控台通道",
    filterLevels: "篩選級別",
    findPlaceholder: "尋找記錄",
    export: "匯出記錄",
    exportEmpty: "沒有可匯出的 {label} 記錄",
    exportChoosingFolder: "選擇要匯出 {label} 記錄的資料夾…",
    exportSuccess: "已將 {label} 記錄匯出到 {path}",
    exportFailed: "匯出記錄失敗：{error}",
    emptyFiltered: "沒有符合目前篩選的記錄",
    entryEmpty: "（空）",
    outputFallback: "輸出",
    channels: {
        blueprint: "藍圖",
        build: "建置",
        story: "故事",
        storage: "儲存",
        blueprintDescription: "藍圖執行時與圖表診斷",
        buildDescription: "建置、打包與預覽流程輸出",
        storyDescription: "故事場景預覽診斷與警告",
        storageDescription: "專案檔案寫入：儲存失敗、重試與恢復",
        agent: "Agent",
        agentDescription: "已連線 Studio 的 AI Agent 發起的呼叫"
    },
    sources: {
        blueprintLog: "藍圖記錄"
    },
    devModeStatus: {
        idle: "已停止",
        error: "因錯誤停止"
    }
} satisfies LocaleNamespace<"console">;
