import type { LocaleNamespace } from "../types";

export const dialogs = {
    window: {
        minimize: "最小化",
        maximize: "最大化",
        restore: "還原",
        appIcon: "應用程式圖示"
    },
    modal: {
        close: "關閉對話方塊",
        confirmTitle: "確認操作",
        alertTitle: "提示"
    },
    select: {
        placeholder: "選擇…",
        searchPlaceholder: "搜尋或選擇…"
    },
    input: {
        required: "此項為必填",
        maxLength: "最多允許 {max} 個字元",
        editValue: "編輯值"
    },
    createGroup: {
        title: "建立群組",
        prompt: "輸入{type}群組的名稱",
        promptIn: "輸入「{parent}」中群組的名稱",
        placeholder: "輸入群組名稱…",
        empty: "群組名稱無法為空"
    },
    rename: {
        title: "重新命名{type}",
        prompt: "輸入新的{type}名稱",
        placeholder: "輸入新名稱…",
        empty: "{type}名稱無法為空",
        sameName: "新名稱無法與目前名稱相同"
    },
    password: {
        placeholder: "輸入密碼…"
    },
    email: {
        placeholder: "輸入郵箱位址…",
        invalid: "輸入有效的郵箱位址"
    },
    service: {
        alertTitle: "提示"
    },
    noun: {
        item: "項目",
        layer: "圖層",
        pose: "姿態",
        axis: "差分軸",
        tag: "標籤",
        character: "角色",
        group: "群組",
        story: "故事",
        scene: "場景",
        chapter: "章節",
        component: "元件",
        inputAction: "輸入意圖",
        asset: "資產",
        page: "頁面",
        entryPage: "入口頁面",
        gameUi: "遊戲介面",
        image: "圖片",
        audio: "音訊",
        video: "影片",
        json: "JSON",
        blueprint: "藍圖",
        font: "字型",
        model: "模型",
        other: "其他",
        media: "媒體",
        data: "資料"
    },
    file: {
        button: {
            select: "選擇",
            open: "開啟",
            save: "儲存",
            export: "匯出",
            exportHere: "匯出到此處",
            import: "匯入",
            install: "安裝"
        },
        title: {
            selectFile: "選擇檔案",
            selectFolder: "選擇資料夾",
            saveFile: "儲存檔案",
            selectIcon: "選擇圖示",
            chooseBackgroundImage: "選擇背景圖片",
            exportLogs: "儲存 Studio 記錄",
            exportSettings: "儲存 Studio 設定",
            importSettings: "選擇設定檔案",
            exportAssets: "選擇匯出檔案的存放資料夾",
            exportAsset: "儲存檔案",
            selectProjectFolder: "選擇專案資料夾",
            selectProjectLocation: "選擇專案的建立位置",
            exportProjectPackage: "選擇專案包的存放資料夾",
            selectProjectPackage: "選擇專案包",
            importPsd: "選擇 PSD 檔案",
            installPlugin: "選擇外掛包",
            selectBuildOutput: "選擇建置輸出資料夾",
            savePatch: "儲存修補程式",
            selectPatchBaseline: "選擇本修補程式更新的建置"
        },
        filter: {
            all: "所有檔案",
            supported: "支援的檔案",
            images: "圖片",
            log: "記錄",
            zip: "ZIP 壓縮檔",
            text: "文字",
            json: "JSON",
            patch: "修補程式",
            projectPackage: "NarraLeaf Studio 專案包",
            photoshop: "Photoshop 文件"
        }
    }
} satisfies LocaleNamespace<"dialogs">;
