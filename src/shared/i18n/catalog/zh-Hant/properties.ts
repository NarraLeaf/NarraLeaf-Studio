import type { LocaleNamespace } from "../types";

export const properties = {
    saving: "正在儲存…",
    saveFailed: "修改未能儲存",
    nameRequired: "名稱無法為空",
    preview: "預覽",
    select: "選擇",
    panel: {
        title: "屬性",
        empty: "選擇一個元素以調整其屬性",
        motionKeyframe: "動效關鍵影格",
        storyMotion: "故事動效",
        scene: "場景",
        component: "元件",
        character: "角色",
        elements: {
            one: "{count} 個元素",
            other: "{count} 個元素",
        },
    },
    scene: {
        title: "介面屬性",
        interface: "介面",
        type: "類型",
        slot: "插槽",
        typeGameUi: "遊戲介面",
        typePage: "頁面",
        backgroundColor: "背景顏色",
        backgroundImage: "背景圖片",
        animation: "動畫",
        logic: "邏輯",
        navigation: {
            title: "介面屬性",
            defaultFocus: "起始焦點",
            defaultFocusAuto: "自動",
            autoFocus: "開啟時聚焦",
            autoFocusTip: "介面開啟時是否將焦點放在控制項上。預設僅在玩家最近使用鍵盤或手柄時聚焦",
            autoFocusDevice: "使用鍵盤或手柄時",
            autoFocusAlways: "始終",
            autoFocusNever: "從不",
            wrap: "邊緣迴圈"
        },
        input: {
            title: "介面屬性",
            actions: "回應的意圖",
            answersNone: "該介面不回應任何意圖",
            addActions: "新增意圖",
            addTitle: "新增意圖",
            addEmpty: "本專案的意圖該介面都已回應",
            addConfirm: "新增",
            addCreate: "建立意圖",
            removeAction: "不再回應 {name}",
            answer: "回應 {name}",
            reveal: "在輸入意圖中顯示 {name}",
            bubble: "觸發後",
            bubbleStop: "攔截冒泡",
            bubbleContinue: "繼續冒泡"
        }
    },
    diagnostics: {
        title: "靜態檢查",
        selectOnCanvas: "→ 在畫布中選取",
        help: "圖結構與綁定問題在藍圖編輯器中查看；即時執行軌跡僅在開發模式中顯示"
    },
    layout: {
        title: "佈局",
        size: "尺寸",
        position: "位置",
        rotation: "旋轉",
        width: "寬度",
        height: "高度",
        lockAspect: "鎖定縱橫比",
        unlockAspect: "解鎖縱橫比",
        resetRotation: "重設旋轉",
        hideInGame: "在遊戲中隱藏",
        showInGame: "在遊戲中顯示",
        mixed: "混合",
        opacity: "不透明度",
        animation: "動畫",
        uiElement: "介面元素",
        linkedComponent: "關聯元件",
        fixed: "固定",
        hug: "適應內容",
        fill: "填滿容器",
        sizingMode: "尺寸模式",
        positioning: "定位方式",
        positioningTip: "自動佈局會讓此圖層參與父級排列；絕對定位會脫離排列並改由 X、Y 定位",
        positioningAuto: "自動佈局",
        positioningAbsolute: "絕對定位",
    },
    navigation: {
        title: "導航",
        focusable: "可聚焦",
        focusableTip: "鍵盤與手柄導航能否移動到該元素。控制項預設可以，設為從不時其內部元素一併排除",
        focusableAuto: "自動",
        focusableAlways: "始終",
        focusableNever: "從不",
        preferredOnEntry: "設為起始焦點",
        preferredOnEntryTip: "介面開啟時焦點從該元素開始，介面的起始焦點另行指定時除外",
        region: "導航群組",
        regionTip: "按下方向時，只要群組內在該方向上還有控制項，焦點就留在群組內",
        wrap: "邊緣迴圈",
        rememberLast: "記住上次焦點",
        up: "上",
        down: "下",
        left: "左",
        right: "右",
        byLayout: "按佈局",
        neighborsTip: "焦點離開該元素時各方向的去處。按佈局即該方向上最近的控制項",
        numbered: "{name} {index}"
    },
    interactionSound: {
        title: "音效",
        hover: "懸停",
        hoverTip: "游標移入元素時播放，預設在音效音軌上，可在播放選項中更換。帶懸停音效的元素相互嵌套時，只播放最內層元素的音效",
        click: "點擊",
        clickTip: "點擊元素時播放，預設在音效音軌上，可在播放選項中更換。帶點擊音效的元素相互嵌套時，只播放最內層元素的音效",
        none: "未選取音效",
        options: "播放選項",
        summary: "音量 {volume} · {track}",
        volume: "音量",
        track: "音軌",
        chooseHover: "選擇懸停音效",
        chooseClick: "選擇點擊音效",
        missing: "音效遺失"
    },
    music: {
        title: "音樂",
        none: "未選取音樂",
        keep: "保持目前音樂",
        silent: "無音樂",
        choose: "選擇",
        choosePage: "選擇頁面音樂",
        chooseScene: "選擇場景音樂",
        missing: "音樂遺失",
        loop: "迴圈",
        fade: "淡入淡出",
        loops: "迴圈",
        loopRegion: "迴圈 {from}s 至 {to}s",
        loopToEnd: "迴圈 {from}s 至結尾",
        introLoopRegion: "從 {start}s 播放，迴圈 {from}s 至 {to}s",
        introLoopToEnd: "從 {start}s 播放，迴圈 {from}s 至結尾",
        once: "播放一次",
        onceFrom: "從 {from}s 播放一次",
        onceRegion: "播放一次 {from}s 至 {to}s",
        fadeSummary: "淡入淡出 {seconds}s"
    },
    linkedComponent: {
        missing: "元件遺失",
        info: "關聯實例，解除關聯前僅可修改參數與位置、大小和旋轉",
        reveal: "在元件庫中顯示",
        open: "開啟元件",
    },
    componentParams: {
        title: "參數",
        none: "暫無參數",
        add: "新增參數",
        remove: "移除參數",
        namePlaceholder: "名稱",
        defaultPlaceholder: "預設值",
        type: "類型",
        trackMissing: "遺失的音軌",
        trackNone: "未選取音軌",
        bindLabel: "參數",
        bindNone: "不綁定參數",
        bindMissing: "遺失的參數"
    },
    pageParams: {
        title: "參數",
        none: "暫無參數",
        hint: "由開啟該頁面的節點或頁面控制項傳入。文字參數可直接綁定到文字，其他參數用「取得頁面參數」讀取",
        rowShape: "行結構",
        anyShape: "不指定",
        bindLabel: "頁面參數",
        bindNone: "不綁定參數",
        bindMissing: "遺失的參數",
        add: "新增參數",
        remove: "移除 {name}",
        namePlaceholder: "名稱",
        default: "預設值",
        type: "類型"
    },
    binding: {
        notReady: "該控制項的藍圖尚未就緒",
        bindToField: "綁定到欄位…",
        bindProperty: "綁定屬性",
        closePicker: "關閉綁定選擇器",
        searchFields: "搜尋欄位…",
        noMatches: "沒有相符的欄位",
        newField: "新建欄位",
        createAndBind: "建立並綁定",
        openField: "開啟欄位",
        removeBinding: "移除綁定",
        removeBroken: "移除失效綁定",
        fieldLabel: "欄位",
        fieldMissing: "欄位遺失",
        scopePage: "頁面",
        scopeApp: "應用程式",
        scopeItem: "項目",
        scopeKey: "{scope} 鍵"
    },
    events: {
        title: "事件"
    },
    blueprintEntry: {
        gameUiLogic: "遊戲介面邏輯",
        pageLogic: "頁面邏輯",
        interfaceFallback: "介面",
        title: "{logic} - {name}",
        open: "開啟介面藍圖",
        noBlueprint: "此介面沒有藍圖",
        brokenBindings: {
            one: "{count} 個失效綁定",
            other: "{count} 個失效綁定"
        }
    },
    color: {
        hue: "色相",
        opacity: "不透明度"
    },
    fontAsset: {
        fallbackName: "字型",
        projectDefault: "專案預設字型",
        projectSection: "專案",
        choose: "選擇字型",
        select: "選擇字型"
    },
    imageFill: {
        title: "圖片填滿",
        imageSelected: "已選擇圖片",
        noImage: "無圖片",
        close: "關閉圖片填滿編輯器",
        modeLabel: "模式",
        selectMode: "選擇模式",
        previewAlt: "填滿預覽",
        selectImage: "選擇圖片",
        selectHint: "點擊開啟資產瀏覽器",
        changeImage: "更換圖片",
        openEditor: "點擊開啟編輯器",
        selectFillImage: "選擇填滿圖片",
        mode: {
            cover: "覆寫",
            contain: "包含",
            stretch: "延展",
            crop: "裁切",
            tile: "平鋪",
            nineSlice: "九宮格"
        },
        slice: {
            label: "切分",
            top: "上",
            right: "右",
            bottom: "下",
            left: "左"
        }
    },
    menu: {
        open: "開啟選單"
    },
    palette: {
        base: "基礎",
        common: "常用",
        recent: "最近使用",
        custom: "自訂"
    },
    references: {
        label: "引用位置",
        building: "正在掃描專案…",
        none: "未找到任何引用",
        unknown: "無法確定使用情況",
        unknownDetail: "{location} 無法讀取",
        unknownComputed: "{location} 的資產名稱在執行時拼出",
        defaultFonts: "預設字型",
        count: {
            one: "{count} 處引用",
            other: "{count} 處引用"
        },
        dormant: "未生效",
        dormantHint: "已儲存在控制項上，但目前不顯示，因為填滿方式設為純色；刪除該資產會清空該欄位",
        kind: {
            story: "劇情",
            blueprint: "藍圖",
            uiElement: "介面元素",
            character: "角色",
            voice: "配音",
            design: "設計",
            projectSettings: "設定",
            plugin: "外掛"
        }
    },
    tags: {
        label: "標籤",
        addPlaceholder: "新增標籤…",
        add: "新增標籤",
        remove: "移除標籤",
        removeAria: "移除標籤 {tag}"
    },
    thumbnail: {
        alt: "縮略圖",
        selectTitle: "選擇縮略圖",
        cropTitle: "裁切縮略圖",
        error: {
            workspaceNotReady: "工作區尚未就緒",
            selectImage: "選擇圖片資產",
            loadAsset: "載入資產失敗",
            deleteFailed: "刪除縮略圖失敗",
            saveFailed: "儲存縮略圖失敗",
            saveFailedWithReason: "儲存縮略圖失敗；{reason}",
            unknown: "未知錯誤"
        }
    },
    asset: {
        namePlaceholder: "資產名稱",
        descriptionPlaceholder: "輸入描述…",
        info: {
            dimensions: "尺寸",
            animation: "動畫",
            animationLoops: "{frames} 影格，無限迴圈",
            animationPlays: "{frames} 影格，播放 {plays} 次",
            format: "格式",
            size: "大小",
            hash: "雜湊",
            duration: "時長",
            sampleRate: "採樣率",
            channels: "聲道",
            family: "字型族",
            style: "樣式",
            weight: "字重",
            schema: "架構",
            mimeType: "MIME 類型",
            extension: "擴充名",
            frameRate: "影格率"
        },
        remote: {
            url: "來源",
            fetched: "取回時間",
            neverFetched: "尚未下載",
            refresh: "檢查更新",
            refreshFailedTitle: "無法檢查來源"
        },
        local: {
            origin: "專案內儲存的是本機上某個檔案的副本；Studio 不跟蹤該檔案，它變化後用「取代檔案」重新匯入"
        },
        image: {
            title: "圖片屬性",
            info: "圖片資訊"
        },
        audio: {
            title: "音訊屬性",
            info: "音訊資訊",
            preview: "音訊概覽",
            channelCount: {
                one: "{count} 個聲道",
                other: "{count} 個聲道"
            }
        },
        video: {
            title: "影片屬性",
            info: "影片資訊",
            preview: "影片概覽"
        },
        font: {
            title: "字型屬性",
            info: "字型資訊",
            preview: "字型預覽",
            sampleText: "示例文字"
        },
        json: {
            title: "JSON 屬性",
            info: "JSON 資訊",
            preview: "JSON 結構",
            schemaValue: "架構：{schema}",
            noSchema: "無架構"
        },
        model: {
            title: "模型屬性",
            info: "模型資訊",
            entry: "入口檔案",
            entryAuto: "自動識別：{entry}",
            entryUnresolvedNone: "未能識別入口檔案，手動選擇",
            entryUnresolvedAmbiguous: "有多個檔案可能是入口，手動選擇",
            files: "檔案",
            fileCount: {
                one: "{count} 個檔案",
                other: "{count} 個檔案"
            },
            browse: "包內檔案"
        },
        other: {
            title: "檔案屬性",
            info: "檔案資訊",
            preview: "檔案概覽",
            fileSuffix: "{ext} 檔案",
            unknownType: "未知類型",
            unknown: "未知"
        }
    }
} satisfies LocaleNamespace<"properties">;
