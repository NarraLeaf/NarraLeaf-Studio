import type { LocaleNamespace } from "../types";

export const uiEditor = {
    surfaceKind: {
        page: "頁面",
        gameUi: "遊戲介面",
        mainPage: "入口頁面",
        pageDescription: "頁面是完整的螢幕，例如標題、設定、存檔、記錄或畫廊",
        gameUiDescription: "遊戲介面屬於進行中的遊戲，例如對白、選項、HUD、快捷選單和通知"
    },
    ownerLabel: {
        globalMain: "應用程式邏輯",
        surfaceMain: "頁面邏輯",
        widgetMain: "控制項邏輯",
        widgetValue: "控制項取值",
        storyAction: "故事動作"
    },
    stageSlot: {
        onStage: "舞台",
        dialog: "對白",
        notification: "通知",
        choice: "選項",
        nvl: "NVL"
    },
    stageSlotDescription: {
        onStage: "遊戲執行期間始終可用",
        dialog: "主要的對話或旁白介面",
        notification: "執行時的簡短訊息與提示",
        choice: "玩家的選項選單與決策提示",
        nvl: "全螢幕小說模式的對白歷史"
    },
    panel: {
        interfaces: "介面",
        interfaceType: "介面類型",
        createPage: "新建頁面",
        createGameUi: "新建遊戲介面",
        globalSubtitle: "全域",
        blueprintType: "藍圖",
        openGlobalBlueprint: "開啟應用程式邏輯",
        globalBlueprintUnavailable: "應用程式邏輯無法使用",
        openSurface: "開啟{label}",
        renameSurface: "重新命名{label}",
        duplicateSurface: "建立{label}副本",
        copySurface: "複製{label}",
        pasteSurface: "貼上介面",
        setEntryPage: "設為入口頁面",
        deleteSurface: "刪除{label}",
        surfaceActions: "{label}操作",
        deleteConfirm: "刪除{label}「{name}」",
        deleteDetail: "其中的元素和藍圖會一起刪除，可以復原",
        duplicateFailed: "無法複製頁面",
        pageValidationHint: "建立前檢查頁面名稱和尺寸",
        gameUiSlotHint: "建立前選擇可用的遊戲介面位置",
        allSlotsUsed: "所有遊戲介面位置均已有介面。從清單中開啟已有的遊戲介面",
        starterTitlePage: {
            title: "新建標題頁",
            description: "帶有可用的「開始」「繼續」按鈕，取代空白的入口頁面"
        }
    },
    naming: {
        page: "頁面 {index}",
        gameUi: "{slot} UI",
        component: "元件 {index}",
        inputAction: "意圖 {index}"
    },
    history: {
        moveSurface: "移動介面 {name}",
        deleteSurface: "刪除介面 {name}",
        setEntryPage: "設定入口頁面 {name}",
        setRootElement: "設定根元素 {name}",
        wrapRoot: "用容器包裹 {name}",
        createComponent: "新建元件 {name}",
        duplicateComponent: "建立元件 {name} 的副本",
        duplicateComponents: "建立 {count} 個元件的副本",
        deleteComponent: "刪除元件 {name}",
        deleteComponents: "刪除 {count} 個元件",
        importSurface: "新增介面 {name}",
        importSurfaces: "新增 {count} 個介面",
        importComponent: "新增元件 {name}",
        importComponents: "新增 {count} 個元件",
        teamUndoRefused: "無法復原",
        teamRedoRefused: "無法重做",
        teamStepChanged: "該步驟之後相關元素已被修改，繼續操作將覆寫這些修改",
        teamStepPending: "該修改尚待伺服器確認，請稍後再試",
        teamStepOffline: "該步驟記錄於離線期間，團隊專案聯網後無法復原"
    },
    inputActions: {
        title: "輸入意圖",
        create: "新建意圖",
        createTitle: "新建輸入意圖",
        preset: "預設",
        presets: {
            advance: "推進",
            back: "返回",
            backlog: "記錄",
            hideInterface: "收合介面",
            menu: "選單",
            blank: "空白"
        },
        rename: "重新命名…",
        delete: "刪除意圖",
        deleteConfirm: "刪除 {name}？",
        deleteDetail: {
            other: "有 {count} 個介面回應該意圖，刪除後不再回應"
        },
        actionOptions: "意圖選項",
        empty: "本專案沒有輸入意圖",
        noMatches: "無相符項",
        answered: {
            other: "{count} 個介面"
        },
        navigationTitle: "焦點導航",
        navigation: {
            up: "向上",
            down: "向下",
            left: "向左",
            right: "向右",
            next: "下一個控制項",
            previous: "上一個控制項",
            confirm: "確認",
            cancel: "返回",
            menu: "快捷選單"
        },
        navigationNone: "無",
        navigationTag: "焦點導航：{slot}",
        fillNavigationSlots: "為空槽位新建意圖",
        noBindings: "未綁定",
        addBinding: "新增綁定",
        removeBinding: "移除 {binding}",
        device: {
            mouse: "滑鼠",
            trackpad: "觸控板",
            touch: "觸控螢幕",
            key: "鍵盤",
            gamepad: "手柄"
        },
        gesture: {
            click: "按一下",
            doubleClick: "按兩下",
            rightClick: "右鍵按一下",
            middleClick: "中鍵按一下",
            wheelUp: "向上捲動",
            wheelDown: "向下捲動",
            wheelLeft: "向左捲動",
            wheelRight: "向右捲動",
            longPress: "長按"
        },
        menu: {
            mouseClick: "滑鼠按一下",
            mouseDoubleClick: "滑鼠按兩下",
            mouseRightClick: "滑鼠右鍵按一下",
            mouseMiddleClick: "滑鼠中鍵按一下",
            mouseWheelUp: "滾輪向上",
            mouseWheelDown: "滾輪向下",
            trackpadSlideLeft: "向左滑動",
            trackpadSlideRight: "向右滑動",
            touchTap: "輕觸",
            touchLongPress: "長按",
            touchSlideUp: "手指上滑",
            touchSlideDown: "手指下滑",
            touchSlideLeft: "手指左滑",
            touchSlideRight: "手指右滑"
        }
    },
    createDialog: {
        slotIntro: "選擇該遊戲介面在遊玩期間所屬的位置",
        slotAlreadyCreated: "已建立，從清單中開啟現有的遊戲介面",
        resolutionNote: "遊戲介面使用專案解析度：{width}×{height}",
        nameRequired: "名稱無法為空",
        width: "寬度",
        height: "高度",
        positiveIntegerError: "輸入正整數"
    },
    componentLibrary: {
        title: "元件庫",
        createComponent: "新建元件",
        createComponentTitle: "新建元件",
        rename: "重新命名",
        duplicateSelected: "複製所選",
        deleteSelected: "刪除所選",
        selectedCount: "已選擇 {count} 項",
        emptyCreate: "建立元件，或從畫布中新增已選取的元素",
        noMatches: "無相符項",
        selectComponent: "選擇 {name}",
        componentActions: "元件操作",
        deleteReferencedTitle: "刪除被引用的元件",
        deleteReferencedDetail: {
            one: "{count} 個關聯實例在解除關聯或取代之前將顯示為遺失",
            other: "{count} 個關聯實例在解除關聯或取代之前將顯示為遺失"
        },
        refs: {
            other: "{count} 處引用"
        }
    },
    canvas: {
        unknownWidget: "未知控制項",
        widgetRenderFailed: "控制項繪製失敗",
        componentMissing: "缺少元件",
        componentLoopBlocked: "已封鎖元件迴圈",
        componentRootMissing: "缺少元件根元素",
        wordsFromRowField: "此文字來自清單行欄位“{field}”",
        wordsFromBlueprintValue: "此文字由藍圖值“{name}”決定",
        wordsFromComponentParam: "此文字來自元件參數“{param}”，在各放置處設定",
        wordsFromPageParam: "此文字來自頁面參數“{param}”，由開啟頁面時傳入"
    },
    editor: {
        componentNotFound: "未找到元件",
        interfaceNotFound: "未找到介面",
        outlineTitle: "UI 大綱",
        expandOutline: "展開大綱面板",
        collapseOutline: "摺疊大綱面板",
        loadingServices: "正在載入編輯器服務…",
        detach: "在獨立視窗中開啟",
        selectTool: "選擇工具",
        panTool: "平移畫布",
        openInDevMode: "在開發模式中開啟此介面",
        showInLivePreview: "在即時預覽中查看此介面",
        livePreviewShowsNoNotifications: "即時預覽不顯示通知",
        livePreviewNoRow: "故事中沒有顯示此介面的行",
        componentDefinitionHint: "元件以定義形式編輯",
        bindElement: "綁定元素",
        bindSelectHint: "在目前介面上選擇一個元素",
        staticChecks: "靜態檢查（僅編輯器）：",
        devModeHint: "開啟開發模式以查看實際執行、節點追蹤及 Host API 呼叫",
        layerFallback: "圖層",
        openComponent: "開啟元件",
        unlinkComponent: "解除元件關聯",
        openComponentNamed: "開啟元件 {name}",
        openPageNamed: "開啟頁面 {name}"
    },
    zoom: {
        label: "縮放",
        actualSize: "實際尺寸",
        fitArea: "最適編輯區",
        fillArea: "充滿編輯區",
        fitWidth: "最適寬度",
        custom: "自訂"
    },
    snap: {
        label: "智慧吸附",
        tip: "智慧吸附至參考線與相鄰元素（按住 Alt 可暫存停用）",
        settings: "吸附設定",
        targets: "吸附目標",
        canvasLayout: "畫布佈局（邊緣與中心）",
        elementBorders: "元素邊框（邊到邊）",
        elementLayout: "元素佈局（中心）",
        grid: "網格",
        gridStyle: "網格樣式",
        gridLines: "網格線",
        gridDots: "格點",
        gridSize: "網格間距"
    },
    contextMenu: {
        pasteIntoContainer: "貼上到容器內",
        pasteHere: "貼上到此處",
        insert: "插入",
        insertChild: "插入子元素",
        selectAll: "全選",
        selectLayer: "選擇圖層",
        expandAll: "全部展開",
        collapseAll: "全部摺疊",
        rename: "重新命名",
        showSelected: "顯示所選",
        hideSelected: "隱藏所選",
        showInGame: "在遊戲中顯示",
        hideInGame: "在遊戲中隱藏",
        addToComponentLibrary: "新增到元件庫",
        setAsRoot: "設為根元素",
        wrapRootInContainer: "用容器包裹",
        setAsRootNotContainer: "根元素為容器時可用",
        setAsRootNotAlone: "根容器中只有該元素時可用",
        setAsRootNotFree: "根容器的子級佈局為「自由」時可用",
        addedToComponentLibrary: "已將「{name}」新增到元件庫",
        cannotHoldChildren: "{name}無法包含子元素",
        linkedInstanceContents: "關聯實例的內容在其元件中編輯",
        addAutoLayout: "新增自動佈局",
        group: "編組",
        ungroup: "取消編組",
        addState: "新增狀態",
        arrange: {
            label: "排列",
            bringToFront: "置於頂層",
            sendToBack: "置於底層",
            bringForward: "上移一層",
            sendBackward: "下移一層"
        }
    },
    align: {
        label: "對齊",
        distribute: "分佈",
        left: "靠左對齊",
        horizontalCenter: "水平置中",
        right: "靠右對齊",
        top: "頂端對齊",
        verticalCenter: "垂直置中",
        bottom: "底端對齊",
        distributeHorizontal: "水平等距",
        distributeVertical: "垂直等距"
    },
    preview: {
        label: "螢幕預覽",
        aspect: "螢幕比例",
        safeArea: "安全區",
        off: "關閉",
        noOverlap: "無遮擋",
        inset: {
            top: "上",
            right: "右",
            bottom: "下",
            left: "左"
        }
    },
    reference: {
        label: "遊戲介面參考",
        heading: "其他遊戲介面",
        none: "本專案沒有其他遊戲介面",
        sizeDiffers: "尺寸不同：{name} {width}×{height}"
    },
    crossProject: {
        pasted: {
            one: "已貼上 {count} 個元素",
            other: "已貼上 {count} 個元素"
        },
        pastedFrom: {
            one: "已從 {project} 貼上 {count} 個元素",
            other: "已從 {project} 貼上 {count} 個元素"
        },
        imported: {
            one: "已匯入 {count} 項資產",
            other: "已匯入 {count} 項資產"
        },
        unresolved: {
            one: "{count} 處引用未解析",
            other: "{count} 處引用未解析"
        },
        surfacePasted: {
            one: "已貼上 {count} 個介面",
            other: "已貼上 {count} 個介面"
        },
        surfacePastedFrom: {
            one: "已從 {project} 貼上 {count} 個介面",
            other: "已從 {project} 貼上 {count} 個介面"
        },
        slotTaken: "{slot} 槽位已有一個遊戲介面",
        surfaceNotAdded: "無法貼上該介面"
    },
    designImport: {
        open: "匯入設計稿",
        pickerTitle: "選擇設計稿或圖片",
        title: "匯入 Figma 設計稿",
        titlePsd: "匯入 PSD",
        titleImages: "匯入圖片",
        documents: "文件",
        images: "圖片",
        imagesPageName: "匯入的圖片",
        frames: "畫框",
        size: "{width} × {height}",
        import: "匯入",
        importing: "正在匯入…",
        importingProgress: "正在匯入圖片 {done}/{total}…",
        willAdd: {
            other: "將新增 {count} 個頁面"
        },
        willAddGameUi: {
            other: "將匯入 {count} 個遊戲介面"
        },
        willReplace: "將取代專案中現有的遊戲介面：{names}",
        target: {
            label: "匯入為",
            gameUi: "遊戲介面",
            page: "頁面"
        },
        gameUiReplaced: {
            other: "{slot}遊戲介面已取代「{name}」，{count} 處部件已接好功能"
        },
        gameUiAdded: {
            other: "已新增{slot}遊戲介面，{count} 處部件已接好功能"
        },
        historyReplace: "從設計稿匯入遊戲介面",
        added: {
            other: "已新增 {count} 個頁面"
        },
        buttons: {
            other: "已將 {count} 組狀態圖層合成為按鈕"
        },
        reportTitle: "匯入時的簡化",
        noNotes: "所有圖層均按設計匯入",
        imagesSkipped: {
            other: "有 {count} 張圖片未能寫入資產"
        },
        error: {
            mixed: "請選擇一個 Figma 匯出檔案、一個 PSD，或任意數量的圖片",
            psdRead: "無法讀取該 PSD",
            imageRead: "無法讀取“{name}”",
            bake: "無法繪製 PSD 圖層",
            read: "無法讀取該檔案",
            notExport: "該檔案不是 NarraLeaf Figma 匯出檔案",
            tooNew: "該檔案由更新版本的外掛匯出，請先更新 Studio",
            noFrames: "該檔案不包含畫框",
            apply: "無法匯入該設計稿"
        },
        note: {
            rasterized: {
                other: "{count} 個圖層已轉為圖片"
            },
            multipleFills: {
                other: "{count} 個圖層有多層填滿，僅保留最上層"
            },
            missingFont: {
                other: "{count} 種字型沒有對應的字型資產，已使用預設字型"
            },
            letterSpacing: {
                other: "{count} 個文字圖層的字間距未匯入"
            },
            mixedTextStyles: {
                other: "{count} 個文字圖層含多種樣式，已統一為首段樣式"
            },
            justifiedText: {
                other: "{count} 個兩端對齊的文字圖層已改為靠左對齊"
            },
            blendMode: {
                other: "{count} 個圖層的混合模式未匯入"
            },
            paintSimplified: {
                other: "{count} 處描邊或文字的漸層、圖片填滿已改為純色"
            },
            autoLayoutFlattened: {
                other: "{count} 個自動佈局畫框已改為固定位置"
            },
            missingImage: {
                other: "檔案中缺少 {count} 張圖片"
            },
            aspectMismatch: {
                other: "{count} 個畫框的寬高比與專案不同，已置中放置"
            },
            blendMerged: {
                other: "{count} 個使用混合模式的圖層已合併到下方圖層"
            },
            clipBaseDropped: {
                other: "{count} 個剪貼圖層的基底圖層已隱藏，未匯入"
            },
            layerStyles: {
                other: "{count} 個圖層的圖層樣式（投影、描邊等）未匯入"
            },
            imageCentered: {
                other: "{count} 張圖片與畫布尺寸不同，已置中放置"
            },
            buttonNotRecognized: {
                other: "{count} 組按鈕狀態圖層中含有其他圖層，未合成按鈕，已按原樣匯入"
            },
            gameUiArtSkipped: {
                other: "{count} 個圖層不屬於任何遊戲介面（如背景、立繪），未匯入"
            },
            gameUiSlotTwice: {
                other: "{count} 個編組對應的遊戲介面槽位已由其他編組佔用，未匯入"
            },
            dialogLineGuessed: {
                other: "{count} 個對話方塊中沒有命名為台詞的文字，已將最大的文字作為台詞"
            },
            dialogNameGuessed: {
                other: "沒有命名為名字的文字，已將台詞上方的 {count} 個文字作為說話人名字"
            },
            dialogNoLine: {
                other: "{count} 個對話方塊中沒有可作為台詞的文字，請為其新增「句子」控制項"
            },
            listNotRecognized: {
                other: "{count} 個選項或通知編組中沒有帶文字的選項，已按原樣匯入"
            },
            quickMenuPageMissing: {
                other: "{count} 個快捷選單按鈕要開啟的頁面在專案中不存在，未接功能"
            },
            hiddenSkipped: {
                other: "{count} 個隱藏圖層未匯入"
            }
        }
    },
    templateStore: {
        open: "從範本開始",
        title: "介面範本",
        search: "搜尋範本",
        add: "加入專案",
        retry: "重試",
        empty: "暫無可用範本",
        emptyFiltered: "沒有相符的範本",
        applied: "已新增「{name}」",
        slotTaken: "該位置已被佔用",
        slotOccupied: "槽位已佔用",
        openDetail: "查看該範本",
        target: "將新增",
        noDescription: "暫無說明",
        detailBack: "返回清單",
        publisher: "作者",
        version: "版本",
        themesTitle: "主題",
        themesBack: "全部主題",
        themeOpen: "查看介面",
        searchThemes: "搜尋主題",
        themeScreens: {
            one: "{count} 個主題介面",
            other: "{count} 個主題介面"
        },
        assetsSkipped: {
            one: "有 {count} 個資產匯入失敗",
            other: "有 {count} 個資產匯入失敗"
        },
        componentsAdded: {
            one: "已向元件庫新增 {count} 個元件",
            other: "已向元件庫新增 {count} 個元件"
        },
        placement: {
            page: "一個新頁面",
            gameUi: "遊戲介面· {slot}"
        },
        error: {
            load: "無法載入範本商店",
            offline: "範本商店無法使用",
            apply: "無法套用該範本"
        }
    },
    pageOverview: {
        title: "頁面總覽",
        open: "開啟頁面總覽",
        cardMeta: {
            other: "{count} 個頁面"
        },
        openForPage: "在頁面總覽中查看{label}",
        pages: "頁面",
        modeLabel: "顯示",
        mode: {
            current: "目前頁面",
            all: "全部頁面"
        },
        showJumps: "跳轉連線",
        showOwnership: "所屬連線",
        showAllElements: "全部元素",
        collapseAll: "全部摺疊",
        arrange: "重新排列",
        arrangeTip: "把所有節點放回自動排列的位置",
        noPages: "專案裡還沒有頁面",
        noGroups: "該頁面上沒有玩家可以操作的元素",
        elements: {
            other: "{count} 個元素"
        },
        hidden: {
            other: "另有 {count} 個非互動元素未顯示"
        },
        dragHint: "在預覽裡拖曳元素可以移動它",
        placedByParent: "{name}由所在容器排列，請在畫布上調整",
        pageEvents: "頁面事件",
        group: {
            expand: "展開{name}",
            collapse: "摺疊{name}",
            logic: "邏輯",
            properties: "屬性",
            noLogic: "還沒有邏輯",
            addLogic: "新增邏輯",
            editInBlueprint: "在藍圖中編輯",
            moreProperties: "更多屬性",
            target: "跳轉到",
            targetTip: "修改跳轉到哪個頁面，其他邏輯請在藍圖中編輯",
            scriptLayer: "腳本層裡的跳轉不在此處顯示",
            component: "元件實例，內部元素請在元件中編輯"
        },
        exit: {
            goPage: "開啟{target}",
            replacePage: "切換到{target}",
            showLayer: "疊加顯示{target}",
            showConfirm: "彈出{target}詢問",
            startGame: "開始{target}",
            quitGame: "結束遊戲到{target}",
            goBack: "返回上一頁",
            closeLayer: "關閉目前圖層",
            quitApp: "結束遊戲",
            callFunction: "呼叫{target}"
        },
        target: {
            pageKind: "頁面",
            storyKind: "劇情",
            dynamicKind: "動態跳轉",
            endKind: "結束",
            unsetKind: "未設定",
            functionKind: "函式",
            dynamic: "執行時決定",
            dynamicSub: "目標由連線傳入",
            unset: "未選取目標",
            unsetSub: "請在藍圖中選擇",
            stackRoot: "起始頁面",
            stackRootSub: "清空頁面棧",
            back: "上一頁",
            closeLayer: "關閉圖層",
            quitApp: "結束遊戲",
            missingPage: "已刪除的頁面",
            unknownStory: "未知劇情",
            unnamedFunction: "未命名函式",
            functionSub: "去向由函式決定",
            jumpToPage: "查看該頁面"
        }
    }
} satisfies LocaleNamespace<"uiEditor">;
