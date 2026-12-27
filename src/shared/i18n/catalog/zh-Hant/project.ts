import type { LocaleNamespace } from "../types";

export const project = {
    nav: {
        app: {
            title: "應用程式",
            description: "名稱、專案版本、圖示與外掛"
        },
        game: {
            title: "遊戲",
            description: "存檔、玩家預設值與音訊軌道"
        },
        design: {
            title: "設計",
            description: "顏色、字型，以及由它們上色的控制項"
        },
        project: {
            title: "專案",
            description: "分發金鑰、專案檢查規則，以及會中止建置的條件"
        },
        runtimes: {
            title: "執行時",
            description: "Live2D 與 Spine 的繪製執行時"
        },
        settings: {
            title: "設定",
            description: "安全、簽章、壓縮、載入、黑邊與移動端"
        }
    },
    group: {
        details: "詳細資料",
        appTags: "變體",
        dlc: "DLC",
        userData: "玩家檔案",
        icons: "圖示",
        window: "視窗",
        screenEffects: "螢幕效果",
        dependencies: "依賴",
        saving: "存檔",
        olderSaves: "舊存檔",
        language: "語言",
        dialogue: "對白",
        playerDefaults: "玩家預設值",
        audioTracks: "音訊軌道",
        brandColors: "顏色",
        brandControls: "控制項",
        typography: "字型",
        distribution: "分發金鑰",
        linting: "專案檢查",
        security: "安全",
        signing: "簽章",
        imageCompression: "圖像壓縮",
        audioCompression: "音訊壓縮",
        videoCompression: "影片壓縮",
        loading: "載入",
        crash: "當機",
        letterbox: "黑邊",
        mobile: "移動端",
        player: "NarraLeaf Player"
    },
    compressionMode: {
        auto: "自動",
        advanced: "進階"
    },
    distribution: {
        description: "隨專案儲存，參與建置的成員使用同一金鑰。建置僅接受由其自身金鑰生成的修補程式",
        absent: "尚未建立金鑰",
        rotatedAt: "上次更換於 {date}",
        createAction: "建立",
        replaceAction: "更換",
        replaceConfirm: "更換分發金鑰",
        replaceConfirmDetail: "已使用目前金鑰發佈的建置，不會接受此後生成的修補程式"
    },
    home: {
        untitledProject: "未命名專案"
    },
    subPage: {
        backAria: "返回專案概覽"
    },
    frozen: {
        live: "即時會話期間，專案自身的設定是唯讀的。此處還能編輯的，就是會話攜帶的那些",
        frozen: "專案被凍結期間，專案自身的設定是唯讀的"
    },
    writeFailed: {
        plain: "無法儲存專案檔案",
        withReason: "無法儲存專案檔案；{reason}"
    },
    details: {
        nameLabel: "應用程式名稱",
        namePlaceholder: "應用程式名稱",
        nameRequired: "應用程式名稱為必填項",
        identifierLabel: "識別碼",
        identifierHelper: "在專案建立時設定，用於打包",
        versionLabel: "專案版本",
        authorLabel: "作者",
        authorPlaceholder: "作者、組織或郵箱",
        websiteLabel: "網站",
        copyrightLabel: "版權",
        copyrightPlaceholder: "© 工作室名稱",
        copyrightTextLabel: "版權聲明",
        copyrightTextPlaceholder: "使用的字型、音樂與資產，及其版權歸屬…",
        copyrightTextHelper: "隨遊戲發佈為 COPYRIGHT.txt。為空時不生成該檔案",
        descriptionPlaceholder: "專案簡介…",
        required: "必填"
    },
    userData: {
        description: "發佈後的桌面版遊戲把玩家的存檔與進度存放在此處",
        windowsLinux: "Windows 和 Linux",
        windowsLinuxDescription: "Windows 與 Linux 版本把玩家檔案放在哪裡",
        macos: "macOS",
        macosDescription: "macOS 版本把玩家檔案放在哪裡",
        mode: {
            appRoot: "遊戲資料夾內",
            userData: "使用者資料夾內"
        },
        gameFolder: "<遊戲資料夾>",
        copy: "複製位置",
        copied: "位置已複製",
        copyFailed: "無法複製位置",
        platform: {
            windows: "Windows",
            macos: "macOS",
            linux: "Linux"
        },
        content: {
            saves: "存檔槽",
            persistence: "持久變數、已解鎖內容與外掛資料"
        }
    },
    appTags: {
        add: "新增變體",
        history: {
            add: "新增變體 {name}",
            rename: "把變體改名為 {name}",
            delete: "刪除變體 {name}",
            edit: "修改建置變體"
        },
        newTagName: "新變體",
        nameTitle: "名稱",
        fields: {
            displayName: "應用程式名稱",
            identifier: "識別碼",
            version: "專案版本"
        },
        restore: "恢復繼承",
        reachableTitle: "可以開始的場景",
        assetAxesTitle: "本版本使用的美術",
        assetAxisUnset: "與正式版相同",
        ending: {
            title: "劇本結束後顯示的頁面",
            none: "不顯示任何頁面",
            unset: "未選取",
            missing: "已刪除的頁面"
        },
        usedBy: {
            one: "被 {count} 處引用",
            other: "被 {count} 處引用"
        },
        delete: "刪除",
        deleteConfirm: "刪除「{name}」",
        deleteDetail: {
            one: "{count} 處引用將回退到 {name}",
            other: "{count} 處引用將回退到 {name}"
        },
        deleteDetailCuts: {
            one: "劇本中的 {count} 處截中斷點將保留，並不再生效",
            other: "劇本中的 {count} 處截中斷點將保留，並不再生效"
        }
    },
    dlc: {
        add: "新增 DLC",
        history: {
            add: "新增 DLC {name}",
            rename: "將 DLC 重新命名為 {name}",
            delete: "刪除 DLC {name}",
            edit: "編輯 DLC"
        },
        newDlcName: "新建 DLC",
        nameTitle: "名稱",
        idTitle: "ID",
        idFile: "產出檔案為 {file}",
        idChangeConfirm: "將 ID 改為“{id}”",
        idChangeDetail: "已發佈的檔案保留原檔案名。標記為原 ID 的故事將不再指向該 DLC",
        idChangeAction: "變更",
        attachTitle: "裝入",
        delete: "刪除",
        deleteConfirm: "刪除“{name}”",
        deleteDetail: {
            one: "{count} 個故事將回到基礎建置中",
            other: "{count} 個故事將回到基礎建置中"
        }
    },
    assets: {
        master: "選擇應用程式圖示",
        override: "覆寫",
        chooseOverride: "為該平台單獨選擇圖片",
        clearOverride: "此處改用應用程式圖示",
        inset: "內邊距",
        background: "底色",
        clearBackground: "保留透明",
        transparent: "無",
        icnsPreview: "ICNS 預覽",
        pickFailed: "無法開啟檔案選擇器",
        unsupported: "“{name}”無法用作圖示",
        readFailed: "無法讀取“{name}”",
        failed: "無法更新圖示",
        target: {
            macos: "macOS",
            windows: "Windows",
            linux: "Linux",
            android: "Android",
            ios: "iOS",
            web: "Web"
        }
    },
    game: {
        autoSaveTitle: "自動儲存",
        autoSaveDescription: "按間隔自動儲存進度。當機時最多損失一個間隔內的進度",
        autoSaveIntervalTitle: "儲存間隔",
        autoSaveIntervalDescription: "儲存進度的間隔；劇情沒有推進時不寫入",
        autoSaveIntervalUnit: "秒",
        autoSaveSlotsTitle: "保留數量",
        autoSaveSlotsDescription: "自動存檔在指定數量的槽位間輪轉，最舊的先被覆寫，與玩家自己的存檔槽相互獨立",
        saveCompatibleTitle: "其他專案版本的存檔",
        saveCompatibleDescription: "故事未變更，僅專案版本不同",
        saveIncompatibleTitle: "故事變更前的存檔",
        saveIncompatibleDescription: "存檔寫入之後故事已變更",
        saveResume: "恢復進度",
        saveDiscard: "不恢復進度",
        saveResumeScene: "回到中斷處",
        saveForce: "強制載入",
        languageInGameTitle: "遊戲進行中切換語言",
        languageInGameDescription: "在標題畫面切換時，三種設定都立即生效",
        languageResume: "重新啟動應用程式並回到原處",
        languageRestart: "重新啟動應用程式，不保留目前進度",
        languageNextLaunch: "下次啟動時套用",
        autoForwardPauseTitle: "自動下一頁時的停頓時長",
        autoForwardPauseDescription: "玩家開啟自動下一頁時，等待點擊的停頓改為持續這段時間，受遊戲速度影響",
        autoForwardPauseUnit: "毫秒"
    },
    preferences: {
        intro: "玩家未修改時使用此處的值；玩家可修改全部設定，修改結果將被保留",
        group: {
            dialogue: "對白",
            skipping: "略過",
            audio: "聲音"
        },
        unit: {
            percent: "%",
            ms: "毫秒",
            cps: "字/秒"
        },
        cps: {
            title: "文字速度",
            description: "每秒顯示的字數"
        },
        textRevealDuration: {
            title: "文字漸入",
            description: "逐字打出的文字從透明到完全顯示所用的時間。設為 0 則不漸入，打字速度較快時會自動縮短"
        },
        gameSpeed: {
            title: "遊戲速度",
            description: "同時作用於文字速度與自動下一頁的等待時間"
        },
        autoForward: {
            title: "自動下一頁",
            description: "一句顯示完之後自動進入下一句"
        },
        autoForwardDelay: {
            title: "自動下一頁等待時間",
            description: "一句顯示完之後到進入下一句之間的等待時間，受遊戲速度影響"
        },
        showDialog: {
            title: "顯示對話方塊",
            description: "關閉後遊戲以隱藏對話方塊的狀態啟動"
        },
        skip: {
            title: "允許略過",
            description: "關閉後略過鍵不起作用"
        },
        skipReadText: {
            title: "略過已讀文字",
            description: "開啟後，略過將在玩家未讀過的文字處停下"
        },
        skipDelay: {
            title: "略過延遲",
            description: "略過鍵按住多久之後開始連續略過"
        },
        skipInterval: {
            title: "略過間隔",
            description: "連續略過時每句之間的間隔，越大越慢"
        },
        globalVolume: {
            title: "總音量",
            description: "作用於全部音訊"
        },
        bgmVolume: {
            title: "音樂音量",
            description: "音樂音軌"
        },
        soundVolume: {
            title: "音效音量",
            description: "音效音軌"
        },
        voiceVolume: {
            title: "語音音量",
            description: "語音音軌"
        },
        voiceEndMode: {
            title: "語音隨句子結束時",
            description: "無論選擇哪一項，都不會有兩條語音同時播放",
            option: {
                stop: "立即停止",
                fade: "淡出",
                none: "繼續播放"
            }
        },
        voiceFadeDuration: {
            title: "語音淡出時長",
            description: "淡出持續多久，只在語音以淡出方式結束時生效"
        },
        muteOnWindowBlur: {
            title: "失去焦點時靜音",
            description: "遊戲視窗不在前台時靜音"
        }
    },
    audio: {
        add: "新建音軌",
        history: {
            add: "新建音軌 {name}",
            delete: "刪除音軌 {name}",
            edit: "修改音軌"
        },
        newTrackName: "新建音軌",
        nameTitle: "名稱",
        parentTitle: "匯入",
        parentMaster: "主輸出",
        volumeTitle: "音量",
        volumeUnit: "%",
        loopTitle: "預設迴圈",
        loopDescription: "在該音軌上播放的片段預設迴圈，除非播放它的動作另有指定",
        duplicate: "複製",
        delete: "刪除",
        usedBy: {
            other: "被 {count} 處引用"
        },
        deleteConfirm: "刪除「{name}」",
        deleteDetail: {
            other: "{count} 處引用將各自回退到預設音軌"
        },
        deleteChildren: {
            other: "其下的 {count} 條音軌將移到 {parent}"
        },
        builtinName: {
            bgm: "音樂",
            sound: "音效",
            voice: "語音"
        },
        slider: {
            bgm: "音樂音量",
            sound: "音效音量",
            voice: "語音音量",
            global: "總音量"
        }
    },
    settings: {
        preloadBehaviorTitle: "預載入行為",
        preloadBehavior: {
            auto: "自動",
            blocking: "阻塞"
        },
        preloadBehaviorNote: {
            blocking: "僅在預載入出現問題時使用"
        },
        preloadBehaviorDetail: {
            auto: "開場場景的首影格就緒後顯示遊戲，其餘圖像在後台繼續載入",
            blocking: "開場場景用到的全部圖像載入後再顯示遊戲"
        },
        crashPolicyTitle: "遊戲停止運作時",
        crashPolicyDescription: "三種方式都會將錯誤寫入遊戲記錄",
        crashPolicy: {
            details: "顯示錯誤內容",
            log: "只報告已停止",
            restart: "重新啟動遊戲"
        },
        networkPolicyTitle: "網路策略",
        networkPolicy: {
            off: "不允許聯網",
            allowlist: "僅白名單內的位址",
            any: "任意位址"
        },
        networkPolicyDetail: {
            off: "所有 HTTP 與 HTTPS 請求都會被拒絕",
            allowlist: "只有下方白名單中的位址可以被請求，其餘請求會被拒絕",
            any: "遊戲可以通過 HTTP 或 HTTPS 請求任意公網位址；區域網路位址仍會被拒絕，需要時請改用白名單列出"
        },
        networkPolicyWebHint: "Web 匯出通過 HTTP 提供，無法執行「不允許聯網」；白名單照常執行",
        networkAllowlist: {
            title: "網路請求白名單",
            description: "每行一個位址或主機模式",
            matchHint: "只寫主機表示該主機下的所有路徑；* 可以取代首個主機標籤（*.example.com），或出現在路徑末尾（/v1/*）；協定、主機與連接埠需完全一致",
            placeholder: "https://api.example.com/*",
            invalid: "填寫 http:// 或 https:// 位址；* 只能取代首個主機標籤，或出現在路徑末尾",
            add: "新增位址",
            remove: "移除位址",
            fromPlugins: "已安裝外掛聲明的位址",
            sidecarNote: "外掛附帶的程式在遊戲處理程式之外執行，不受該白名單約束"
        },
        encryptAssetsTitle: "加密資產",
        encryptAssetsDescription: "在桌面端的打包及預覽建置中加密資產、外掛程式碼與劇本資料，不影響開發模式",
        encryptAssetsWebHint: "Web、Player、Android 與 iOS 建置始終不加密資產",
        signingDescription: "為每個平台指定簽章憑證。憑證與密碼僅儲存在本機，專案中僅記錄所選憑證",
        imageModeTitle: "圖像壓縮方式",
        imageWebpQualityTitle: "WebP 品質",
        imageWebpQualityDescription: "傳給 WebP 編碼器的品質，取值 1 到 100",
        imageMaxDimensionTitle: "圖像最大邊長",
        imageMaxDimensionDescription: "長邊超過該像素數的背景與介面圖像會被縮小，角色立繪等按原始像素顯示的圖像保持原尺寸；填 0 則不縮小任何圖像",
        audioModeTitle: "音訊壓縮方式",
        audioBitrateKbpsTitle: "音訊碼率",
        audioBitrateKbpsDescription: "AAC 碼率，單位 kbit/s",
        audioSampleRateHzTitle: "最高採樣率",
        audioSampleRateHzDescription: "採樣率高於該值的音訊會被降到該值；填 0 保持原有採樣率",
        videoModeTitle: "影片壓縮方式",
        videoCrfTitle: "影片 CRF",
        videoCrfDescription: "VP9 的恆定品質參數，數值越低畫質越好、體積越大",
        videoMaxHeightTitle: "影片最大高度",
        videoMaxHeightDescription: "高度超過該像素數的影片會被縮小；填 0 保持原有尺寸",
        compressImagesTitle: "啟用圖像壓縮",
        compressImagesDescription: "將圖像重編碼為有損 WebP，對本專案建置的每一個包生效；體積明顯更小，損失的畫面細節無法恢復",
        imageQualityTitle: "圖像品質",
        imageQualityDescription: "壓縮圖像時使用的品質，取值 1 到 100",
        compressAudioTitle: "啟用音訊壓縮",
        compressAudioDescription: "將音訊重編碼為有損 AAC，對本專案建置的每一個包生效；體積明顯更小，損失的音質無法恢復",
        audioQualityTitle: "音訊品質",
        audioQualityDescription: "壓縮音訊時使用的品質，取值 1 到 100",
        compressVideoTitle: "啟用影片壓縮",
        compressVideoDescription: "將影片重編碼為有損 VP9，對本專案建置的每一個包生效；體積明顯更小，損失的畫面細節無法恢復",
        videoQualityTitle: "影片品質",
        videoQualityDescription: "壓縮影片時使用的品質，取值 1 到 100",
        orientationTitle: "螢幕方向",
        orientationDescription: "移動端建置啟動時鎖定的螢幕方向",
        playerDescription: "用於由 NarraLeaf Player 安裝的 .nlgame 檔案，其他建置不使用這些設定",
        publisherTitle: "發行者 ID",
        publisherDescription: "遊戲 ID 的前半段；留空時按作者名生成。發佈後修改會使它成為另一個遊戲，原有存檔不再可用",
        publisherMissing: "發行者 ID 與作者均未填寫時，識別碼相同的他人遊戲會在 NarraLeaf Player 中與本遊戲互相覆蓋",
        publisherPlaceholder: "my-studio",
        playerGameIdPreview: "遊戲 ID：{gameId}",
        playerWideTileTitle: "寬磁貼",
        playerWideTileDescription: "在 NarraLeaf Player 中按 2:1 顯示；留空時使用專案圖示",
        playerLargeTileTitle: "大磁貼",
        playerLargeTileDescription: "在 NarraLeaf Player 中按 4:3 顯示；留空時使用專案圖示",
        playerTileChoose: "選擇圖片",
        playerTileReplace: "更換圖片",
        playerTileRemove: "移除磁貼圖",
        quickStartTitle: "快速開始",
        quickStartDescription: "允許 NarraLeaf Player 略過標題頁，從「開始遊戲」指向的位置進入",
        orientation: {
            landscape: "橫屏",
            portrait: "竪屏",
            auto: "跟隨裝置"
        },
        letterboxColorTitle: "黑邊顏色",
        letterboxColorDescription: "螢幕比例與設計比例不同時，顯示在舞台周圍的顏色",
        letterboxImageTitle: "黑邊圖片",
        letterboxImageDescription: "疊加在黑邊顏色之上，中間部分被舞台遮擋",
        stageFitTitle: "螢幕最適",
        stageFitDescription: "對移動端建置與開發模式生效；桌面與 Web 始終留黑邊",
        stageFit: {
            contain: "留黑邊",
            cover: "填滿並裁切"
        },
        cropAnchorYTitle: "垂直保留",
        cropAnchorYDescription: "螢幕比舞台更寬時保留哪一部分",
        cropAnchorY: {
            top: "頂部",
            center: "置中",
            bottom: "底部"
        },
        cropAnchorXTitle: "水平保留",
        cropAnchorXDescription: "螢幕比舞台更窄時保留哪一部分",
        cropAnchorX: {
            left: "左側",
            center: "置中",
            right: "右側"
        }
    },
    window: {
        resizableTitle: "可調整視窗大小",
        resizableDescription: "玩家可以拖曳視窗改變大小。舞台在視窗內保持自身比例",
        rememberTitle: "記住視窗",
        rememberDescription: "遊戲按上次關閉時的大小、位置與顯示模式重新開啟",
        fullscreenTitle: "啟動時全螢幕",
        fullscreenDescription: "首次啟動時以全螢幕開啟"
    },
    screenEffects: {
        frameRateTitle: "天氣影格率",
        frameRateDescription: "作用於雪、雨、櫻花；匯入的素材保持原有影格率",
        frameRateOption: "{rate} fps"
    },
    dependencies: {
        rescan: "重新掃描",
        scanning: "正在掃描專案…",
        empty: "沒有外掛依賴",
        banner: {
            missing: {
                one: "本專案使用的 {count} 個外掛未安裝；請在外掛面板中安裝",
                other: "本專案使用的 {count} 個外掛未安裝；請在外掛面板中安裝"
            },
            held: {
                one: "{count} 個外掛已為本專案停用，已安裝的版本與本專案所依賴的版本不相容；點擊「重新掃描」以使用已安裝的版本",
                other: "{count} 個外掛已為本專案停用，已安裝的版本與本專案所依賴的版本不相容；點擊「重新掃描」以使用已安裝的版本"
            },
            needsAuthorization: {
                one: "本專案使用的 {count} 個外掛待授權；請在外掛面板中授權",
                other: "本專案使用的 {count} 個外掛待授權；請在外掛面板中授權"
            },
            disabled: {
                one: "本專案使用的 {count} 個外掛已停用；請在外掛面板中啟用",
                other: "本專案使用的 {count} 個外掛已停用；請在外掛面板中啟用"
            },
            failed: {
                one: "本專案使用的 {count} 個外掛載入失敗；錯誤資訊見外掛面板",
                other: "本專案使用的 {count} 個外掛載入失敗；錯誤資訊見外掛面板"
            },
            outdated: {
                one: "{count} 個外掛的版本低於本專案所依賴的版本",
                other: "{count} 個外掛的版本低於本專案所依賴的版本"
            },
            incompatible: {
                one: "{count} 個外掛的已安裝版本與本專案所依賴的版本不相容",
                other: "{count} 個外掛的已安裝版本與本專案所依賴的版本不相容"
            }
        },
        status: {
            ready: "就緒",
            outdated: "已過時",
            missing: "遺失",
            incompatible: "不相容",
            disabled: "已停用",
            suppressed: "已為本專案停用"
        },
        meta: {
            requires: "需要 {version}",
            installed: "已安裝 {version}",
            builtIn: "內建",
            dataOnly: "僅資料"
        },
        usage: {
            blueprintNode: {
                one: "{count} 個節點",
                other: "{count} 個節點"
            },
            widget: {
                one: "{count} 個控制項",
                other: "{count} 個控制項"
            },
            storage: {
                one: "{count} 個儲存",
                other: "{count} 個儲存"
            },
            storyAction: {
                one: "{count} 個動作",
                other: "{count} 個動作"
            },
            inlineTextEffect: {
                one: "{count} 種文字效果",
                other: "{count} 個行內文字效果"
            }
        }
    }
} satisfies LocaleNamespace<"project">;
