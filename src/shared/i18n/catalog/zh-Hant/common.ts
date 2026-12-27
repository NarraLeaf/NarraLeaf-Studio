import type { LocaleNamespace } from "../types";

export const common = {
    appName: "NarraLeaf Studio",
    ok: "確定",
    cancel: "取消",
    save: "儲存",
    reset: "重設",
    close: "關閉",
    loading: "載入中…",
    add: "新增",
    remove: "移除",
    delete: "刪除",
    rename: "重新命名",
    edit: "編輯",
    duplicate: "建立副本",
    copy: "複製",
    copied: "已複製",
    revealInFinder: "在 Finder 中開啟",
    revealInExplorer: "在檔案總管中開啟",
    revealInFileManager: "在檔案管理器中開啟",
    paste: "貼上",
    cut: "剪下",
    create: "建立",
    new: "新建",
    confirm: "確認",
    retry: "重試",
    continue: "繼續",
    apply: "套用",
    clear: "清除",
    yes: "是",
    no: "否",
    back: "返回",
    next: "下一步",
    done: "完成",
    search: "搜尋",
    refresh: "重新整理",
    more: "更多",
    none: "無",
    all: "全部",
    name: "名稱",
    description: "描述",
    actions: "操作",
    open: "開啟",
    import: "匯入",
    export: "匯出",
    library: {
        exportAll: "匯出全部",
        imported: {
            other: "已匯入 {count} 條"
        },
        unreadable: "該檔案不是匯出的庫檔案",
        wrongKind: "該檔案的內容類型不符",
        tooNew: "該檔案由更新版本的 Studio 匯出",
        empty: "該檔案中沒有本版本能讀取的內容",
        exportFailed: "無法寫入該檔案",
        importFailed: "無法讀取該檔案"
    },
    enable: "啟用",
    disable: "停用",
    show: "顯示",
    hide: "隱藏",
    undo: "復原",
    redo: "重做",
    moveUp: "上移",
    moveDown: "下移",
    expand: "展開",
    collapse: "摺疊",
    filter: "篩選",
    noMatchesFound: "未找到相符項",
    error: "錯誤",
    warning: "警告",
    untitled: "未命名",
    count: {
        errors: {
            other: "{count} 個錯誤"
        },
        warnings: {
            other: "{count} 個警告"
        },
        minorWarnings: {
            other: "{count} 個次要警告"
        },
        infos: {
            other: "{count} 個提示"
        }
    },
    flowCanvas: {
        nodeHelp: "按 Enter 或空格鍵選取節點，按 Delete 刪除，按 Esc 取消",
        movableNodeHelp: "按 Enter 或空格鍵選取節點，用方向鍵移動，按 Delete 刪除，按 Esc 取消",
        wireHelp: "按 Enter 或空格鍵選取連線，按 Delete 刪除，按 Esc 取消",
        nodeMoved: "所選節點已向{direction}移動，位置 x {x}，y {y}",
        up: "上",
        down: "下",
        left: "左",
        right: "右",
        overview: "概覽"
    },
    keys: {
        arrowUp: "上方向鍵",
        arrowDown: "下方向鍵",
        arrowLeft: "左方向鍵",
        arrowRight: "右方向鍵",
        space: "空格鍵",
        plus: "加號鍵",
        dpadUp: "十字鍵上",
        dpadDown: "十字鍵下",
        dpadLeft: "十字鍵左",
        dpadRight: "十字鍵右",
        leftStickUp: "左搖桿上",
        leftStickDown: "左搖桿下",
        leftStickLeft: "左搖桿左",
        leftStickRight: "左搖桿右"
    }
} satisfies LocaleNamespace<"common">;
