import type { LocaleNamespace } from "../types";

export const pluginPermission = {
    title: "外掛權限",
    window: {
        launcher: "啟動器",
        settings: "設定",
        workspace: "工作區",
        projectWizard: "專案精靈",
        devMode: "開發模式",
        pluginPermission: "外掛權限",
        studio: "Studio"
    },
    install: {
        type: "外掛安裝請求",
        title: "安裝外掛 {plugin}",
        body1: "同意安裝即向該外掛版本授予下列全部權限",
        body2: "請只安裝可信來源的外掛",
        source: "來源：{source}"
    },
    filesystem: {
        type: "檔案系統權限請求",
        title: "{plugin} 請求檔案存取",
        body1: "核准後，該外掛將能使用所申請的檔案系統權限",
        bodyPermanent: "選擇“僅允許一次”只會在目前 Studio 會話內授予該權限",
        bodySession: "本次請求僅在目前 Studio 會話內有效",
        permissionRecursive: "{mode}（{path} 及其子路徑）",
        permissionSingle: "{mode}（{path}）"
    },
    api: {
        type: "外掛 API 權限請求",
        title: "{plugin} 請求 {capability}",
        body1: "核准後，該外掛將能呼叫它申請的 Studio API",
        body2: "僅在該外掛確實需要此權限來完成目前操作時核准"
    },
    trust: {
        type: "外掛信任請求",
        title: "信任外掛 {plugin}",
        body1: "受信任的外掛，Studio 會直接啟用，不再詢問",
        body2: "請僅信任來源可辨識的外掛",
        permission: "信任此外掛身份"
    },
    generic: {
        type: "外掛權限請求",
        title: "{plugin} 請求一項 Studio 權限",
        body: "允許前請先審查該請求"
    },
    mode: {
        read: "讀取存取",
        write: "寫入存取",
        readwrite: "讀寫存取"
    },
    permissions: {
        section: {
            sidecar: "在玩家裝置上執行的程式",
            sidecarNote: "此外掛會在建置出的遊戲中附帶一個程式",
            buildDependency: "建置時下載",
            runtime: "遊戲內能力",
            externalLink: "從遊戲跳轉出去",
            externalLinkNote: "此外掛可以把玩家帶到這些位址，它們會在遊戲之外開啟",
            network: "遊戲會請求的資料",
            networkNote: "遊戲執行時，此外掛會從這些位址請求資料",
            studio: "Studio 權限",
            agentTools: "AI Agent"
        },
        sidecarPlatforms: "執行平台：{platforms}",
        platformWithArch: "{os}（{arch}）",
        archAppleSilicon: "Apple 芯片",
        archUniversal: "通用",
        agentToolsSummary: "{tools}（{writes}）",
        agentTools: {
            one: "向連線到 Studio 的 AI Agent 提供 {count} 個工具",
            other: "向連線到 Studio 的 AI Agent 提供 {count} 個工具"
        },
        agentToolsWrites: {
            one: "其中 {count} 個可修改專案",
            other: "其中 {count} 個可修改專案"
        },
        sidecarKind: {
            executable: "作為獨立的程式執行",
            node: "外掛自身的程式碼作為遊戲的一部分執行"
        },
        buildDependencyHosts: "下載來源：{hosts}",
        studioApi: "Studio API：{capability}",
        runtimeCapability: {
            store: "在玩家的存檔旁儲存自己的資料",
            events: "觀察遊戲進度（場景、對白、選項、存檔）",
            stateRead: "讀取劇情變數",
            stateWrite: "修改劇情變數",
            savesRead: "讀取玩家的存檔清單與存檔資訊",
            savesWrite: "覆寫玩家的存檔，並讀取存檔（會取代目前進度）",
            uiOverlay: "在遊戲畫面上疊加顯示內容",
            assets: "解析遊戲內建資產的位址",
            locale: "讀取遊戲語言與專案的本機化文案",
            menu: "提供遊戲視窗的選單列",
            storyCompile: "參與劇情的編譯，並在它沒有寫過的對白上附加動作",
            diagnostics: "讀取遊戲快取佔用了多少記憶體",
            processMemory: "讀取遊戲佔用了多少電腦記憶體"
        }
    },
    button: {
        dontAllow: "不允許",
        deny: "拒絕",
        allowOnce: "僅允許一次",
        allow: "允許",
        alwaysAllow: "始終允許",
        granting: "授權中…"
    },
    error: {
        load: "無法載入權限請求",
        grant: "無法授予權限"
    }
} satisfies LocaleNamespace<"pluginPermission">;
