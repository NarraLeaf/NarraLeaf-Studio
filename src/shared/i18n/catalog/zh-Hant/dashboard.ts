import type { LocaleNamespace } from "../types";

export const dashboard = {
    loading: "正在讀取專案…",
    failed: "無法讀取專案統計資料",
    retry: "重試",
    header: {
        lastActive: "最近活躍",
        trackedSince: "開始統計",
        never: "暫無"
    },
    greeting: {
        lateNight: "深夜",
        morning: "早上好",
        noon: "中午好",
        afternoon: "下午好",
        evening: "晚上好"
    },
    units: {
        words: {
            other: "{count} 字"
        },
        days: {
            other: "{count} 天"
        }
    },
    duration: {
        hoursMinutes: "{hours} 小時 {minutes} 分",
        minutes: "{minutes} 分",
        minutesSeconds: "{minutes} 分 {seconds} 秒",
        seconds: "{seconds} 秒"
    },
    relative: {
        justNow: "剛剛",
        minutesAgo: "{count} 分鐘前",
        hoursAgo: "{count} 小時前",
        daysAgo: "{count} 天前"
    },
    scale: {
        title: "規模",
        scenes: "場景",
        dialogueLines: "對白行",
        totalWords: "字數",
        characters: "角色",
        assets: "資產",
        blueprintNodes: "藍圖節點",
        uiSurfaces: "介面",
        variables: "變數"
    },
    cast: {
        title: "角色對白",
        speaker: "角色",
        lines: "對白",
        words: "字數",
        others: {
            other: "其他 {count} 位角色"
        },
        showAll: "顯示全部",
        showFewer: "收合"
    },
    activity: {
        title: "寫作活動",
        description: "最近 30 天每天新增的字數",
        wordsWritten: "寫作字數",
        activeTime: "活躍時長",
        edits: "編輯次數",
        streak: "連續寫作",
        streakNone: "暫無連續記錄",
        peak: "峰值 {words}",
        empty: "尚未記錄寫作資料。記錄到某一天的寫作內容後，柱狀圖即會出現",
        chartLabel: "最近 30 天每天的寫作字數",
        tooltip: {
            added: "{date} · 新增 {words}",
            removed: "{date} · 刪減 {words}",
            unchanged: "{date} · 無變化",
            start: "{date} · 統計自當天開始，無可比較的基準",
            rebased: "{date} · 字數統計口徑於當天變更，與前一天不可比",
            untracked: "{date} · 早於統計開始時間"
        }
    },
    lastBuild: {
        title: "最近一次建置",
        openReport: "開啟報告"
    },
    builds: {
        title: "建置記錄",
        ok: "成功",
        failed: "失敗",
        empty: "暫無建置記錄",
        emptyHint: "該專案的建置完成後將顯示在此處",
        logEmpty: "本次建置沒有輸出記錄",
        logOmitted: {
            other: "為控制記錄體積，已省略開頭 {count} 行"
        }
    },
    structure: {
        title: "結構",
        chapters: "大綱",
        branches: "分支"
    },
    localization: {
        title: "本機化",
        translated: "已翻譯",
        reviewed: "已審校",
        untranslated: "未翻譯",
        summary: "已翻譯 {completed} / {total}"
    },
    footer: {
        openOnWorkspaceOpen: "每次進入工作區時顯示此儀表板",
        clear: "清空本專案統計資料",
        clearConfirm: "清空本專案的統計資料",
        clearDetail: "將清除寫作曲線、活躍時長、編輯次數與建置記錄。從專案內容統計得出的數字不受影響。此操作無法復原"
    }
} satisfies LocaleNamespace<"dashboard">;
