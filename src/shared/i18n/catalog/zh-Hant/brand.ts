import type { LocaleNamespace } from "../types";

export const brand = {
    presetName: {
        primary: "主色",
        secondary: "輔色",
        background: "背景色",
        foreground: "前景色",
        "button-primary": "按鈕填滿",
        "button-secondary": "按鈕懸停填滿",
        "button-border": "按鈕邊框",
        "button-text": "按鈕文字",
        "button-shadow": "按鈕陰影",
        "container-background": "容器背景",
        "container-border": "容器邊框",
        "container-shadow": "容器陰影",
        "text-primary": "文字",
        "text-muted": "次要文字",
        "textInput-background": "文字輸入框背景",
        "textInput-border": "文字輸入框邊框",
        "textInput-text": "文字輸入框文字"
    },
    picker: {
        section: "專案配色"
    },
    group: {
        button: "按鈕",
        container: "容器",
        text: "文字",
        textInput: "文字輸入框"
    },
    fonts: {
        description: "文字使用其中第一個含有該字元的字型",
        add: "新增字型",
        remove: "移除 {name}",
        moveUp: "上移 {name}",
        moveDown: "下移 {name}",
        missing: "字型遺失",
        locales: {
            edit: "{name} 的語言",
            title: "語言",
            all: "所有語言"
        },
        preview: "預覽語言",
        excluded: "{language} 不使用",
        builtin: {
            group: "內建字型",
            systemUi: "系統介面字型",
            sansSerif: "無襯線（通用）",
            serif: "襯線（通用）",
            monospace: "等寬（通用）",
            kind: {
                system: "系統字型",
                sansSerif: "無襯線",
                serif: "襯線",
                monospace: "等寬"
            }
        }
    },
    panel: {
        add: "新建顏色",
        newColorName: "新建顏色",
        nameLabel: "名稱",
        editColor: "編輯 {name}",
        deleteColor: "刪除 {name}",
        delete: "刪除",
        deleteConfirm: "刪除「{name}」",
        deleteUnused: "沒有位置使用該顏色",
        deleteDetail: {
            other: "{count} 處使用它的地方將各自回退到自身的預設顏色"
        }
    }
} satisfies LocaleNamespace<"brand">;
