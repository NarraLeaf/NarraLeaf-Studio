import type { LocaleNamespace } from "../types";

export const test = {
    action: {
        open: "測試…",
        run: "執行測試",
        stop: "停止測試"
    },
    statusBar: {
        label: "測試"
    },
    category: {
        integrity: "完整性",
        runtime: "執行時",
        compatibility: "相容性",
        custom: "自訂"
    },
    presentation: {
        headless: "無視窗",
        windowed: "有視窗"
    },
    picker: {
        title: "執行測試",
        start: "開始",
        empty: "尚未註冊任何測試",
        parameters: "參數"
    },
    status: {
        running: "執行中",
        passed: "通過",
        failed: "失敗",
        skipped: "已略過",
        cancelled: "已取消",
        errored: "出錯"
    },
    severity: {
        error: "錯誤",
        warning: "警告",
        info: "提示"
    },
    report: {
        title: "測試報告",
        rerunFailed: "無法再次執行該測試",
        empty: "沒有任何結果",
        none: "尚未執行",
        rerun: "重新執行",
        severityFilter: "級別",
        filterAll: "全部",
        findingCounts: "{errors}，{warnings}，{infos}",
        durationSeconds: "{seconds} 秒",
        durationMinutes: "{minutes} 分 {seconds} 秒"
    },
    reason: {
        distrusted: "在設定中信任該專案後才可用",
        frozen: "工作區凍結時無法使用",
        alreadyRunning: "已有測試正在執行",
        parameterEmpty: "本專案中「{parameter}」沒有可選值"
    },
    console: {
        channel: "測試",
        channelDescription: "測試執行及其判定",
        started: "{title} 開始",
        finished: "{title} {status}，用時 {duration}",
        finding: "{severity} {message}"
    },
    toast: {
        passed: "{title} 通過",
        failed: "{title} 失敗",
        skipped: "{title} 已略過",
        cancelled: "{title} 已取消",
        errored: "{title} 未能執行"
    },
    entryPoint: {
        target: {
            story: "故事",
            scene: "場景"
        },
        assembled: "「{blueprint}」中「開始遊戲」的{target}在執行時拼出（來自「{origin}」）",
        unreadNode: "「{blueprint}」中「開始遊戲」的{target}取自「{origin}」，該測試不讀取其資料",
        unreadPluginData: "「{blueprint}」中「開始遊戲」的{target}取自「{origin}」，無法讀取本專案中 {plugin} 的資料",
        engineRows: "「{blueprint}」中「開始遊戲」的{target}取自「{list}」的行，這些行由故事在播放時填入",
        undeclaredVariable: "「{blueprint}」中「開始遊戲」的{target}取自專案未聲明的變數",
        unreadable: "「{blueprint}」中「開始遊戲」的{target}取自該測試無法追蹤的值"
    },
    builtin: {
        projectDiagnostics: {
            title: "專案診斷",
            description: "將專案檢查的全部規則作為一項測試執行",
            summary: {
                passed: "沒有發現問題",
                failed: "{errors} 個錯誤，{warnings} 個警告"
            }
        },
        walkthrough: {
            title: "結局通關",
            description: "從故事的入口場景開始，實際執行遊戲直到某個結局",
            parameter: {
                ending: {
                    label: "結局",
                    description: "要走到的結局",
                    option: "{story} / {scene} / {ending}",
                    unnamed: "未命名結局"
                }
            },
            log: {
                planned: "已規劃路線：{scenes} 個場景，{decisions} 處選擇",
                choosing: "{scene}：選擇「{option}」",
                improvised: "路線之外的選擇，以「{option}」通過"
            },
            finding: {
                endingMissing: "該結局已不在故事中",
                noEntryPoint: "沒有任何地方指定《{story}》從哪個場景開始",
                unreachable: "從《{story}》的起點走不到 {ending}",
                optionMissing: "{scene} 沒有給出「{option}」，這條路線走不通",
                otherEnding: "走到的是 {reached}，不是 {ending}",
                endedWithoutEnding: "故事結束了，但沒有走到 {ending}",
                stalled: "推進 {steps} 步後停住，沒有走到 {ending}",
                cancelled: "推進 {steps} 步後被取消",
                exit: {
                    closed: "遊戲在走到 {ending} 之前關閉了",
                    stopped: "遊戲在走到 {ending} 之前被停止",
                    crashed: "遊戲在走到 {ending} 之前當機了",
                    failedToStart: "遊戲未能啟動"
                }
            },
            summary: {
                passed: "已到達 {ending}"
            }
        },
        routeCoverage: {
            title: "路線覆寫",
            description: "在條件求值後，各場景、選項與結局是否可以到達",
            skipped: {
                noEntryPoint: "沒有故事標明起始位置",
                undecidableEntry: "無法從「{blueprint}」中的「開始遊戲」讀出起始位置",
                storiesUnread: "有故事無法讀取",
                unsettled: "路線分析未能完成所有故事"
            },
            finding: {
                sceneUnreachable: "沒有路徑能滿足通往「{scene}」的條件",
                optionUnreachable: "沒有路徑能滿足提供「{option}」的條件",
                conditionUnreachable: "沒有路徑能滿足條件「{condition}」",
                branchUnreachable: "沒有路徑能滿足進入該分支的條件",
                endingUnreachable: "「{name}」已寫入，但沒有路徑能滿足到達它的條件",
                endingUnreachableUnnamed: "該結局已寫入，但沒有路徑能滿足到達它的條件"
            },
            summary: {
                passed: "劇本指向的場景、選項與結局均可到達",
                failed: "無法到達：場景 {scenes} 個，選項 {options} 個，條件分支 {conditions} 個，結局 {endings} 個"
            }
        },
        reachableEndings: {
            title: "結局可達性",
            description: "故事的每一條路徑是否都能走到 /ending",
            skipped: {
                noEndings: "有入口的故事均未寫入 /ending",
                noEntryPoint: "沒有故事標明起始位置",
                undecidableEntry: "無法從「{blueprint}」中的「開始遊戲」讀出起始位置",
                storiesUnread: "有故事無法讀取"
            },
            finding: {
                pathRunsOut: "推進到此停止，未到達任何結局",
                optionRunsOut: "「{option}」走到頭也沒有到達任何結局",
                endingUnreached: "沒有路徑能到達「{name}」",
                endingUnreachedUnnamed: "沒有路徑可以到達該結局"
            },
            summary: {
                passed: "每條路徑都到達了結局。無人到達的結局：{unreached} / {endings}",
                failed: "走到頭的路徑：{errors} 條。無人到達的結局：{unreached} / {endings}"
            }
        }
    }
} satisfies LocaleNamespace<"test">;
