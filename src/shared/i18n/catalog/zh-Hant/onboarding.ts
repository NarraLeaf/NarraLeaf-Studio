import type { LocaleNamespace } from "../types";

export const onboarding = {
    windowTitle: "歡迎使用 {name}",
    progress: "進度 {current}/{total}",
    saveFailed: "設定未能儲存，請重試",
    steps: {
        welcome: "歡迎",
        language: "語言",
        appearance: "外觀",
        zoom: "縮放",
        identity: "作者",
        team: "團隊",
        story: "故事編輯器",
        agent: "Agent 接入",
        done: "完成"
    },
    welcome: {
        title: "歡迎",
        expectation: "介面、故事編輯器與 Agent 接入的七項設定。每一項選取即刻生效，均可在設定中修改",
        haveSettings: "來自其他安裝的設定"
    },
    language: {
        title: "語言",
        expectation: "Studio 介面使用的語言",
        matchedToDevice: "已相符本機語言"
    },
    appearance: {
        title: "外觀",
        expectation: "介面的主題與強調色"
    },
    zoom: {
        title: "介面縮放",
        expectation: "Studio 介面繪製的大小。本視窗跟隨該設定",
        custom: "自訂",
        surface: "預覽的介面"
    },
    identity: {
        title: "作者",
        expectation: "用於標記版本提交的作者名，並作為新建專案的預設作者",
        unsigned: "為空時，版本作者記為 {name}"
    },
    team: {
        title: "團隊伺服器",
        expectation: "共享專案的存放位置。伺服器不是必需的",
        connect: "連線伺服器",
        connected: "已登入",
        none: "專案儲存在本機"
    },
    story: {
        title: "故事編輯器",
        expectation: "場景編輯器的閱讀與輸入方式"
    },
    agent: {
        title: "Agent 接入",
        expectation: "AI Agent 通過 MCP 連線 Studio，編輯目前開啟的專案。Agent 不是必需的",
        toggleFailed: "無法變更 Agent 接入：{error}"
    },
    import: {
        action: "匯入設定檔案…",
        leaves: "套用這份設定將結束設定流程並開啟 Studio"
    },
    done: {
        title: "設定完成",
        expectation: "此處問到的每一項都在設定中。按 F1 查看游標所在處的說明",
        docs: "開啟說明文件",
        bilibili: "關注我們的嗶哩嗶哩帳號",
        youtube: "關注我們的 YouTube 帳號"
    },
    skipConfirm: {
        title: "略過設定",
        message: "Studio 將以預設設定啟動。設定流程不再出現，其中的每一項都在設定中"
    },
    nav: {
        skip: "略過設定",
        finish: "開啟 Studio"
    },
    sample: {
        projectName: "Afterlight",
        storyName: "第一章",
        scene: "天台，傍晚",
        speaker: "Narra",
        line: "鈴聲是十分鐘前響的",
        lineContinued: "上面沒有別人",
        narration: "身後通往樓梯間的門一直開著",
        background: "天台",
        placement: "置中",
        transition: "淡入淡出",
        versions: {
            latest: "天台一場，初稿",
            checkpoint: "檢查點",
            earlier: "開篇"
        },
        dashboard: {
            lastActive: "剛剛",
            trackedSince: "本週"
        },
        console: {
            start: "正在建置預覽…",
            assets: "86 個資產，12 個場景",
            warning: "場景「天台，傍晚」中有一個角色缺少立繪",
            done: "預覽就緒，用時 3.4 秒"
        }
    }
} satisfies LocaleNamespace<"onboarding">;
