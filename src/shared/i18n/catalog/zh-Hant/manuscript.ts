import type { LocaleNamespace } from "../types";

export const manuscript = {
    importCommand: "匯入劇本文件…",
    importPickerTitle: "匯入劇本文件",
    wizardTitle: "匯入 {file}",
    importAction: "匯入",
    sceneCount: {
        one: "{count} 個場景",
        other: "{count} 個場景"
    },
    table: {
        sheet: "工作表",
        headerRow: "首行為列名",
        role: {
            speaker: "說話人",
            text: "台詞",
            note: "備註",
            scene: "場景"
        },
        none: "無",
        column: "第 {n} 列",
        columnNamed: "第 {n} 列：{name}"
    },
    error: {
        unreadable: "無法讀取 {file}",
        notOffice: "{file} 不是 Word 文件或試算表",
        tooLarge: "{file} 過大，無法匯入",
        empty: "{file} 中沒有台詞",
        unsupported: "{file} 不是受支援的劇本格式",
        failed: "匯入未能完成",
        writeFailed: "無法寫入 {file}"
    },
    imported: {
        one: "已匯入 {count} 個場景",
        other: "已匯入 {count} 個場景"
    },
    historyLabel: "歷史",
    defaultSceneName: "匯入的場景",
    exportCommand: "匯出劇本文件（PDF、Word）…",
    exportSceneCommand: "將場景匯出為劇本文件（PDF、Word）…",
    exportTitle: "匯出劇本文件",
    format: {
        label: "格式",
        pdf: "PDF",
        docx: "Word 文件"
    },
    scenes: {
        label: "場景",
        all: "全部場景",
        selectAll: "全選",
        selectNone: "清空"
    },
    speakers: {
        label: "角色",
        all: "全部角色",
        lineCount: {
            one: "{count} 句",
            other: "{count} 句"
        }
    },
    context: {
        label: "每句台詞前的脈絡",
        none: "無",
        lines: {
            one: "{count} 句",
            other: "{count} 句"
        }
    },
    include: {
        label: "包含",
        ids: "行 ID",
        directions: "舞台指示與備註",
        branches: "選項分支"
    },
    exportAction: "匯出",
    exported: "劇本已匯出到 {path}",
    noScenes: "請至少選擇一個場景",
    noLines: "沒有符合所選條件的台詞",
    linesFor: "{names} 的台詞",
    unnamedSpeaker: "未命名",
    gap: "已省略若干行",
    pageOf: "第 {page} 頁，共 {total} 頁"
} satisfies LocaleNamespace<"manuscript">;
