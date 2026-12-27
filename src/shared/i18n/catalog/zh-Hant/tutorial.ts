import type { LocaleNamespace } from "../types";

/** `tutorial` - the optional guided tour, offered after first-run setup and replayable from Help. */
export const tutorial = {
    offer: {
        title: "新手引導",
        description: "透過可略過的分章節引導，使用「骨架」範本建立範例專案，並快速熟悉 Studio 的主要功能",
        start: "開始引導",
        skip: "略過",
    },
    overlay: {
        progress: "第 {current} 步，共 {total} 步",
        exit: "退出引導",
        back: "上一步",
        next: "下一步",
        finish: "完成",
    },
    chapterProgress: "第{current}部分 {name}",
    chapterComplete: {
        title: "已完成此部分",
        next: "接下來開始{chapter}",
        startNext: "開始下一部分",
    },
    chapters: {
        creatingProject: "建立專案",
        workspaceOverview: "工作區概覽",
        storyEditor: "體驗故事編輯器",
        characters: "體驗角色面板",
        uiEditor: "體驗介面編輯器",
        blueprint: "體驗藍圖編輯",
        localizationAndVoice: "體驗在地化與配音表",
        productionBuild: "體驗正式建置",
    },
    launcher: {
        addProject: {
            title: "新增專案",
            description: "點選「新增專案」，使用「骨架」範本建立引導專案",
            action: "開始建立",
        },
    },
    wizard: {
        template: {
            title: "骨架範本",
            description: "本次引導已鎖定「骨架」範本，它會提供後續章節需要的短故事、角色、標題頁和開始按鈕藍圖",
        },
        project: {
            title: "專案資訊",
            description: "填寫專案名稱、應用程式 ID 和儲存位置，版本控制會保持啟用以便最後還原專案",
        },
        stage: {
            title: "舞台與語言",
            description: "選擇舞台尺寸和劇本語言",
        },
        review: {
            title: "檢查並建立",
            description: "檢查專案設定，然後點選「建立專案」進入工作區",
        },
        waiting: "正在建立專案…",
    },
    workspace: {
        overview: {
            title: "工作區概覽",
            description: "故事面板、場景編輯器與執行控制項是專案工作區的主要工具",
        },
        storyPanel: {
            title: "故事面板",
            description: "左側的故事面板列出故事、章節和場景，下一步會開啟入口場景",
        },
        scene: {
            title: "場景編輯器",
            description: "場景編輯器由多行組成，每一行可以是對白、旁白或指令",
        },
        commands: {
            title: "指令",
            description: "在場景行輸入 / 或 @ 調出指令選單，可新增背景、音樂、角色動作、跳轉和其他指令",
        },
        manual: {
            title: "指令手冊",
            description: "右側的指令手冊可搜尋並查看每個指令的參數和用法",
        },
        run: {
            title: "執行專案",
            description: "點選執行按鈕啟動開發模式預覽",
        },
    },
    story: {
        addRow: {
            title: "寫下第一行",
            description: "點選場景編輯器末尾的「新增行」",
        },
        typeRow: {
            title: "輸入一行文字",
            description: "在高亮的新行中輸入任意一句話，然後按 Enter 寫入故事",
        },
    },
    characters: {
        add: {
            title: "建立角色",
            description: "在角色面板中點選新增角色按鈕",
        },
        name: {
            title: "填寫角色名稱",
            description: "輸入任意名稱並點選「建立」，類型保持為預設即可",
        },
        open: {
            title: "開啟角色",
            description: "在角色列表中點選剛建立的角色，開啟角色編輯器",
        },
        poseAdd: {
            title: "新增姿勢",
            description: "在角色編輯器的姿勢區域點選加號",
        },
        changeImage: {
            title: "選擇姿勢圖片",
            description: "點選姿勢列上的更換圖片按鈕",
        },
        group: {
            title: "展開角色圖片",
            description: "在圖片選擇器中展開角色圖片分組",
        },
        pickAsset: {
            title: "選擇 Narra 立繪",
            description: "點選 Narra 圖片，將它設為新角色的立繪",
        },
    },
    ui: {
        surfaces: {
            title: "介面頁面",
            description: "介面面板列出專案中的所有頁面，引導已為你開啟標題頁面且不會修改內容",
        },
        editor: {
            title: "介面編輯器",
            description: "圖層大綱、工具列、畫布和屬性面板共同用於編輯頁面與遊戲介面",
        },
        canvas: {
            title: "設計畫布",
            description: "在畫布上可以選擇元素並查看版面與互動屬性，本章僅作講解",
        },
    },
    blueprint: {
        selectStart: {
            title: "選擇開始按鈕",
            description: "在 UI 大綱中點擊「開始」元素",
        },
        interaction: {
            title: "開啟互動",
            description: "在右側屬性面板中切換到「互動」頁籤",
        },
        entry: {
            title: "開啟控制項藍圖",
            description: "點選藍圖入口，開啟開始按鈕的控制項藍圖",
        },
        cleared: {
            title: "藍圖已清空",
            description: "引導已清空這個藍圖原有的節點，接下來會新增「滑鼠點擊」和「開始遊戲」兩個節點",
        },
        addClick: {
            title: "新增滑鼠點擊",
            description: "點選藍圖工具列中的加號按鈕",
        },
        searchClick: {
            title: "尋找滑鼠點擊",
            description: "搜尋「滑鼠點擊」，如果它已經顯示也可以直接選擇",
        },
        pickClick: {
            title: "選擇滑鼠點擊",
            description: "點選「滑鼠點擊」節點項目",
        },
        placeClick: {
            title: "放置滑鼠點擊",
            description: "在畫布中間移動預覽節點，再點擊畫布空白處完成放置",
        },
        addStart: {
            title: "新增開始遊戲",
            description: "再次點選藍圖工具列中的加號按鈕",
        },
        searchStart: {
            title: "尋找開始遊戲",
            description: "搜尋「開始遊戲」，如果它已經顯示也可以直接選擇",
        },
        pickStart: {
            title: "選擇開始遊戲",
            description: "點選「開始遊戲」節點項目",
        },
        placeStart: {
            title: "放置開始遊戲",
            description: "在畫布中間移動預覽節點，再點擊畫布空白處完成放置",
        },
        connect: {
            title: "連接兩個節點",
            description: "從「滑鼠點擊」的 then 輸出引腳拖線到「開始遊戲」的 in 輸入引腳",
        },
        startStory: {
            title: "選擇故事",
            description: "在「開始遊戲」節點中點選「故事」下拉選單，選擇一個故事",
        },
        startScene: {
            title: "選擇場景",
            description: "故事選好後，在「場景」下拉選單中選擇一個起始場景",
        },
    },
    localization: {
        panel: {
            title: "在地化",
            description: "在地化面板列出來源語言和目標語言，用於管理遊戲翻譯",
        },
        table: {
            title: "翻譯表",
            description: "每種語言都有獨立的翻譯表，可翻譯故事台詞和介面文字",
        },
        voice: {
            title: "配音面板",
            description: "配音面板用於管理配音語言和錄音覆蓋情況",
        },
        voiceTable: {
            title: "配音表",
            description: "這是範例配音語言的配音表，可查看每句台詞的錄音狀態和音訊檔案",
        },
    },
    build: {
        notice: "本引導不會啟動建置，也不會產生輸出；點選「開始建置」結束引導",
        overview: {
            title: "正式建置",
            description: "查看輸出設定即可，本章不會真正建置或寫入輸出",
        },
        commit: {
            title: "結束引導",
            description: "點選「開始建置」結束引導，不會啟動建置或產生輸出",
        },
    },
    completion: {
        title: "引導完成",
        description: "可在部分功能上按 F1 取得說明，也可以查閱官方文件",
        replayHint: "之後可隨時在「說明 > 新手引導」中重新開始",
        restoreQuestion: "是否將專案還原到開始引導前的樣子？",
        docs: "開啟官方文件",
        keep: "保留專案",
        restore: "還原到開始前",
        restoring: "正在還原專案…",
        restoreFailed: "無法自動還原專案，可以在版本歷史中手動還原",
    },
} satisfies LocaleNamespace<"tutorial">;
