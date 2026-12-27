import type { LocaleNamespace } from "../types";

export const assets = {
    loading: "正在載入資產…",
    loadError: "載入資產失敗",
    searchPlaceholder: "搜尋資產…",
    searchTooltip: "搜尋資產",
    closeSearch: "關閉搜尋",
    clearSearch: "清除搜尋",
    backToParent: "返回上級群組",
    importRemote: "遠端匯入",
    noTags: "無標籤",
    preview: "預覽",
    unknownError: "未知錯誤",
    history: {
        deleteAsset: "刪除 {name}",
        deleteGroup: "刪除資料夾 {name}",
        deleteUnused: "刪除 {count} 個未使用的資產",
        replaceContent: "取代 {name}",
        convert: "轉換 {name}",
        restoreFailed: "無法恢復“{name}”"
    },
    delete: {
        inUseTitle: "這些資產仍在被使用",
        inUseMessage: "刪除後，以下位置將失去資產來源：",
        moreReferences: "…另有 {count} 處",
        unverifiedTitle: "無法檢查這些資產的使用情況",
        unverifiedMessage: "無法確定這些資產是否仍在使用；刪除後，正在使用它們的位置將失去資產來源",
        unverifiedComputed: "以下位置的資產名稱在執行時拼出：",
        unverifiedUnreadable: "以下位置無法讀取：",
        confirmTitle: {
            one: "刪除 {count} 項",
            other: "刪除 {count} 項"
        },
        confirmMessage: "所選群組內的全部內容也會一併刪除",
        action: "刪除",
        failedTitle: "刪除失敗"
    },
    rename: {
        failed: "無法重新命名 {name}"
    },
    createGroup: {
        failed: "無法建立群組"
    },
    paste: {
        failedTitle: "沒有任何內容被貼上",
        someFailedTitle: "部分內容未能貼上"
    },
    replace: {
        confirmTitle: "取代 {name} 的檔案內容",
        confirmAction: "取代",
        failedTitle: "取代資產內容失敗",
        remoteUnsupported: "遠端資產沒有可取代的本機檔案",
        notKept: "無法取代“{name}”",
        reason: {
            notKept: "無法儲存目前檔案的副本"
        }
    },
    types: {
        image: "圖片",
        audio: "音訊",
        video: "影片",
        json: "JSON 檔案",
        font: "字型",
        model: "模型",
        other: "其他"
    },
    categories: {
        image: "圖片",
        media: "媒體",
        data: "資料",
        font: "字型",
        model: "模型",
        other: "其他"
    },
    itemCount: {
        one: "{count} 項",
        other: "{count} 項"
    },
    unreadable: {
        category: "該類別無法讀取，檔案保持原樣",
        notSaved: "目前不儲存該類別的改動",
        notSavedDetail: "“{category}”類別無法讀取，沒有內容被覆寫"
    },
    reference: {
        missing: "該資產已不在本專案中",
        unreadable: "該資產無法讀取",
        unreadableNamed: "資產“{asset}”無法讀取",
        notAsset: "該值不是資產",
        withReason: "{headline}；{reason}",
        reason: {
            fileMissing: "其檔案已不在專案資料夾中",
            accessDenied: "Studio 沒有讀取其檔案的權限",
            undecodable: "其檔案已損毀，或不是 Studio 能開啟的格式",
            newerVersion: "其檔案由更新版本的 NarraLeaf Studio 儲存"
        }
    },
    overview: {
        loading: "正在讀取資產庫…",
        failed: "無法讀取資產庫",
        retry: "重試",
        section: {
            library: "資產庫",
            packaging: "打包",
            byCategory: "按類別",
            largest: "體積最大",
            unreferenced: "未被引用"
        },
        stat: {
            total: "總計",
            referenced: "已引用",
            unreferenced: "未被引用",
            actual: "實際",
            ifTrimmed: "若裁切",
            difference: "差額"
        },
        files: {
            other: "{count} 個檔案"
        },
        uses: {
            other: "{count} 處引用"
        },
        detail: {
            storage: "儲存",
            path: "路徑"
        }
    },
    view: {
        list: "清單視圖",
        icons: "圖示視圖",
        overview: "總覽",
        details: "詳細資訊視圖"
    },
    filter: {
        label: "篩選",
        category: "類別",
        usage: "引用",
        size: "體積",
        tags: "標籤",
        format: "格式"
    },
    actions: {
        copyTooltip: "複製選取的資產或群組",
        cutTooltip: "剪下選取的資產或群組",
        pasteTooltip: "貼上資產或群組",
        deleteTooltip: "刪除選取的資產或群組"
    },
    list: {
        emptyFiltered: "沒有符合目前篩選的資產"
    },
    browser: {
        results: {
            other: "{count} 個結果"
        },
        selected: {
            other: "已選 {count} 項"
        },
        location: "位置"
    },
    iconView: {
        updating: "正在更新…",
        assetCount: {
            one: "{count} 個資產",
            other: "{count} 個資產"
        },
        tagCount: {
            one: "+{count} 個標籤",
            other: "+{count} 個標籤"
        }
    },
    import: {
        unableTitle: "無法匯入",
        failedTitle: "匯入資產失敗",
        someFailedTitle: "部分資產匯入失敗",
        moveFailedTitle: "移動已匯入資產失敗",
        fileAccessFailed: "檔案存取授權失敗",
        filePathParsingFailed: "檔案路徑解析失敗",
        noMatchingFiles: "拖入的資料夾中沒有可匯入的檔案",
        moreFailures: "…還有 {count} 個",
        failedCount: {
            one: "{count} 個檔案失敗",
            other: "{count} 個檔案失敗"
        },
        retry: "重試",
        remoteTitle: "匯入遠端資產",
        remoteDescription: "貼上直鏈；檔案會立即下載並隨專案儲存",
        remoteInvalidUrl: "輸入有效的 URL",
        remoteUnsupportedScheme: "只能匯入 http 與 https 連結",
        remoteFailedTitle: "匯入遠端資產失敗"
    },
    mediaConvert: {
        title: "部分檔案需要轉換",
        titleRefusedOnly: "部分檔案無法匯入",
        intro: "轉換將在專案中生成新檔案，源檔案不受影響",
        convertingTitle: "正在轉換",
        convertingIntro: "轉換完成後自動匯入",
        group: {
            lossless: "可以轉換",
            losslessHint: "影片和音訊保持原樣",
            lossy: "可以轉換，但會損失一些品質",
            lossyHint: "影片和音訊會被重新編碼，耗時更長，品質有損失",
            refused: "無法匯入"
        },
        becomes: "轉換為 .{ext}",
        refusal: {
            notMedia: "該檔案不是音訊或影片檔案",
            noStreams: "該檔案不含音訊或影片流"
        },
        state: {
            waiting: "等待中",
            done: "完成",
            failed: "轉換失敗",
            stopped: "已停止",
            unavailable: "本機沒有可用的轉換工具"
        },
        convertAction: "轉換並匯入",
        skipAction: "略過這些檔案",
        importAnywayAction: "不轉換直接匯入",
        stopAction: "停止轉換",
        failedError: "該檔案無法轉換"
    },
    support: {
        needsConverting: "需要轉換",
        needsConvertingHint: "該檔案在遊戲中無法播放，轉換之後即可播放",
        needsConvertingRemoteHint: "該檔案在遊戲中無法播放，以連結方式儲存的檔案無法轉換；在 Studio 之外完成轉換後作為檔案新增",
        notPlayable: "無法播放",
        notPlayableHint: "該檔案不含音訊也不含影片，沒有可轉換的內容",
        menuConvert: "轉換檔案…",
        convertTitle: "轉換檔案",
        convertIntro: "轉換後的檔案會取代目前檔案，所有引用同步更新",
        convertAction: "轉換",
        replacing: "正在寫入檔案"
    },
    modelImport: {
        title: "匯入模型",
        familyStep: "選擇模型類型",
        familyNoRuntime: "此處不安裝執行時；繪製所用的執行時在角色上設定",
        family: {
            live2d: "Live2D Cubism",
            live2dHint: "含有 .model3.json 的資料夾（Cubism 3 及以後）",
            spine: "Spine",
            spineHint: "含有 .skel 或 .json 骨架、並與 .atlas 放在一起的資料夾"
        },
        folderStep: "選擇資料夾",
        folderHint: "可以是單個模型的資料夾，也可以是包含多個模型的資料夾，其中的內容會被整體搜尋",
        chooseFolder: "選擇資料夾…",
        changeFolder: "變更…",
        rescan: "重新掃描",
        scanning: "正在掃描…",
        foundCount: {
            one: "找到 {count} 個模型",
            other: "找到 {count} 個模型"
        },
        noneFound: "該資料夾中沒有 {family} 模型",
        noneFoundHint: "確認上方所選的類型，並確認該資料夾是否為匯出工具生成的資料夾",
        entry: "入口檔案",
        fileSummary: {
            other: "{count} 個檔案 · {size}"
        },
        selectAll: "全選",
        selectNone: "全部取消選取",
        importAction: "匯入",
        importCount: {
            one: "匯入 {count} 個模型",
            other: "匯入 {count} 個模型"
        },
        blockedHint: "標為紅色的模型預設不勾選；勾選後按目前狀態匯入",
        problemCount: {
            one: "{count} 個問題",
            other: "{count} 個問題"
        },
        problem: {
            missing: "缺少{role}：{path}",
            unusableReference: "{role}“{raw}”位於該資料夾之外，不會隨它一起複製",
            manifestUnreadable: "無法讀取 {path}",
            atlasMissing: "骨架同級目錄沒有圖集，應當存在 {path}",
            atlasEmpty: "{path} 沒有指明任何圖片",
            nestedModel: "其中還包含另一個模型 {path}，會隨該資料夾一併匯入",
            cubism2: "{path} 為 Cubism 2 模型；Live2D Cubism 執行時只繪製 Cubism 3 及以後的模型"
        },
        role: {
            moc: "模型檔案",
            texture: "貼圖",
            physics: "物理檔案",
            pose: "姿態檔案",
            displayInfo: "顯示資訊檔案",
            userData: "使用者資料檔案",
            expression: "表情",
            motion: "動作",
            sound: "音訊",
            skeleton: "骨架",
            atlas: "圖集",
            page: "圖集圖片"
        },
        failedTitle: "無法掃描該資料夾",
        unreadable: "無法讀取該資料夾",
        tooManyFiles: "該資料夾包含 {count} 個檔案，數量過多，無法逐個核對；選擇模型所在層級的目錄"
    },
    sets: {
        itemType: "資產集",
        axisWord: {
            language: "語言",
            variant: "變體"
        },
        axisKind: {
            locale: "語言",
            release: "變體"
        },
        deletedVariant: "已刪除的取值",
        variantCount: {
            one: "{count} 個取值",
            other: "{count} 個取值"
        },
        variantsResolved: "{total} 個取值中的 {resolved} 個",
        unfinished: "尚未聲明取值",
        inUseTitle: "{name} 仍被引用",
        inUseMessage: "以下位置指向它，之後將無法解析：",
        deleteConfirmMessage: "該資產集內的全部檔案也會一併刪除",
        picker: {
            section: "資產集"
        },
        menu: {
            create: "用所選檔案新建資產集",
            createSub: "用所選檔案在此新建資產集",
            createHere: "新建資產集",
            dissolve: "解散資產集"
        },
        create: {
            title: "新建資產集",
            subTitle: "在該取值下新建資產集",
            no: {
                locale: "本專案只聲明了一種語言",
                release: "本專案沒有變體"
            },
            type: "檔案類型",
            axis: "按什麼變化"
        },
        inspector: {
            axes: "按什麼變化",
            filter: "成員共同帶有",
            residencyBlocked: "按變體變化的資產集無法位於按語言變化的資產集之下",
            fallback: "備援取值",
            fallbackMissing: "該取值沒有檔案，整個資產集都無法解析",
            variants: "取值",
            variantInherited: "備援",
            variantMissing: "無檔案",
            variantAmbiguous: "{count} 個檔案",
            noVariants: "本專案沒有可供該資產集變化的取值"
        },
        history: {
            edit: "編輯資產集",
            add: "新建資產集 {name}",
            rename: "重新命名資產集 {name}",
            delete: "刪除資產集 {name}",
            dissolve: "解散資產集 {name}",
            move: "移動資產集 {name}"
        }
    },
    menu: {
        newGroup: "新建群組",
        newSubGroup: "新建子群組",
        newTextFile: "新建文字檔案",
        importAssets: "匯入資產…",
        cancelTransfer: "取消匯入",
        replaceContent: "取代檔案…",
        copyCount: {
            one: "複製 {count} 項",
            other: "複製 {count} 項"
        },
        cutCount: {
            one: "剪下 {count} 項",
            other: "剪下 {count} 項"
        },
        deleteCount: {
            one: "刪除 {count} 項",
            other: "刪除 {count} 項"
        },
        export: "匯出…",
        exportCount: {
            one: "匯出 {count} 項…",
            other: "匯出 {count} 項…"
        }
    },
    export: {
        empty: "沒有可匯出的檔案",
        success: {
            one: "已匯出 {count} 個檔案",
            other: "已匯出 {count} 個檔案"
        },
        partialCounts: "已匯出 {exported}，{failed} 個未能匯出",
        fileCount: {
            other: "{count} 個檔案"
        },
        partialTitle: "部分檔案未能匯出",
        failed: "匯出失敗：{error}",
        reason: {
            permissionDenied: "存取被拒絕",
            sourceMissing: "專案資料夾中缺少該檔案",
            diskFull: "磁碟已滿",
            copyFailed: "無法複製該檔案"
        }
    },
    selector: {
        selectType: "選擇{type}",
        importFromDisk: "從磁碟匯入",
        noAssets: "沒有符合目前篩選的資產",
        selectedCount: "已選 {count} 項",
        choose: "選擇"
    },
    cropper: {
        title: "裁切圖片",
        reload: "重新載入",
        loadError: "無法載入圖片",
        selection: "選區：{width}×{height}",
        waiting: "等待選擇選區…"
    },
    magicTag: {
        title: "建立標籤",
        detectedDelimiters: "檢測到的分隔符",
        regexPattern: "正規運算式",
        captureGroups: "捕獲組：{groups}",
        categoryMapping: "標籤類別映射",
        exampleFilename: "示例檔案名：{filename}",
        categoryPlaceholder: "標籤類別（例如：char、emo）",
        moreFiles: {
            other: "…還有 {count} 個檔案"
        },
        tagCounts: "將為 {files}共新增 {tags}",
        tagCount: {
            other: "{count} 個標籤"
        },
        fileCount: {
            other: "{count} 個檔案"
        },
        applying: "正在套用…",
        applyTags: "套用標籤",
        parseFailedTitle: "魔法標籤解析失敗",
        applyFailedTitle: "套用標籤失敗"
    },
    audio: {
        play: "播放",
        pause: "暫停",
        mute: "靜音",
        unmute: "取消靜音",
        analyzing: "正在分析波形…",
        seek: "跳轉",
        volume: "音量",
        playback: "播放控制",
        loading: "正在載入音訊…",
        loadError: "載入音訊失敗",
        channelCount: {
            one: "{count} 聲道",
            other: "{count} 聲道"
        },
        editor: {
            toStart: "回到開頭",
            loop: "迴圈",
            zoomIn: "放大",
            zoomOut: "縮小",
            zoomFit: "顯示全部",
            zoomSelection: "縮放到選區",
            markIn: "在播放頭設定入點",
            markLoop: "在播放頭設定迴圈點",
            markOut: "在播放頭設定出點",
            channels: "{count} 聲道",
            seam: "迴圈接縫",
            auditionSeam: "試聽接縫",
            auditionSeamTip: "播放接縫前後各 {seconds} 秒",
            clearMarkers: "清除全部標記",
            gain: "增益",
            gainTip: "降低該音訊在遊戲中的音量，無法調高",
            align: "對齊響度",
            alignTip: "按測得的響度設定增益，使所有已對齊的音訊響度一致；本就更輕的音訊保持原音量",
            seamEnd: {
                out: "出點",
                clipEnd: "音訊結尾"
            },
            seamStart: {
                loop: "迴圈點",
                in: "入點",
                clipStart: "音訊開頭"
            },
            levels: "電平",
            peak: "峰值",
            loudness: "響度",
            leadingSilence: "開頭靜音",
            trailingSilence: "結尾靜音",
            clipping: "削波",
            clippingNone: "無",
            clippingCount: {
                one: "{count} 處",
                other: "{count} 處"
            },
            seconds: "{value} 秒"
        },
        keybindings: {
            playPause: "播放 / 暫停",
            toStart: "回到開頭",
            toEnd: "跳到結尾",
            nudgeBack: "播放頭上一頁",
            nudgeForward: "播放頭下一頁",
            nudgeBackCoarse: "播放頭上一頁一秒",
            nudgeForwardCoarse: "播放頭下一頁一秒",
            loop: "切換迴圈",
            markIn: "設定入點",
            markLoop: "設定迴圈點",
            markOut: "設定出點",
            goToIn: "跳到入點",
            goToLoop: "跳到迴圈點",
            goToOut: "跳到出點",
            clearIn: "清除入點",
            clearLoop: "清除迴圈點",
            clearOut: "清除出點",
            clearMarkers: "清除全部標記",
            undo: "復原標記改動",
            redo: "重做標記改動",
            selectAll: "選取整段",
            clearSelection: "清除選區",
            zoomIn: "放大",
            zoomOut: "縮小",
            zoomFit: "顯示全部",
            auditionSeam: "試聽迴圈接縫"
        }
    },
    video: {
        loading: "正在載入影片…",
        loadError: "載入影片失敗",
        editor: {
            previousFrame: "上一影格",
            nextFrame: "下一影格",
            speed: "播放速度",
            zoom: "縮放",
            zoomFit: "最適視窗",
            saveFrame: "將目前影格存為圖片",
            frameSaved: "目前影格已存為 {name}",
            frameSaveFailed: "無法儲存目前影格",
            open: "開啟",
            frame: "第 {frame} / {total} 影格",
            transparent: "透明通道"
        },
        keybindings: {
            playPause: "播放 / 暫停",
            auditionSeam: "預覽迴圈接縫",
            toStart: "回到開頭",
            toEnd: "跳到結尾",
            previousFrame: "上一影格",
            nextFrame: "下一影格",
            backSecond: "上一頁一秒",
            forwardSecond: "下一頁一秒",
            loop: "切換迴圈",
            selectAll: "選取整段",
            clearSelection: "清除選區",
            zoomIn: "放大時間線",
            zoomOut: "縮小時間線",
            zoomFit: "時間線顯示全部"
        }
    },
    image: {
        loading: "正在載入圖片…",
        loadError: "載入圖片失敗",
        zoomIn: "放大",
        zoomOut: "縮小",
        resetView: "重設視圖",
        keybindings: {
            zoomIn: "放大圖片",
            zoomOut: "縮小圖片",
            resetView: "重設圖片視圖"
        }
    },
    shortcuts: {
        copy: "複製選取的資產",
        cut: "剪下選取的資產",
        paste: "貼上資產",
        delete: "刪除選取的資產或群組",
        deleteBackspace: "刪除選取的資產或群組（退格鍵）",
        rename: "重新命名選取的資產或群組"
    },
    previewEditor: {
        loadFailed: "資產載入失敗"
    },
    fontPreview: {
        sampleText: "The quick brown fox jumps over the lazy dog - 敏捷的棕色狐狸略過懶狗 0123456789",
        typePlaceholder: "輸入文字以預覽效果…"
    },
    jsonPreview: {
        invalid: "此檔案不是合法的 JSON，顯示原始內容",
        truncated: "檔案過大無法格式化，僅顯示開頭部分"
    },
    textEditor: {
        loadFailed: "無法讀取此檔案",
        saveFailed: "無法儲存此檔案",
        unsavedHeld: "「{name}」的修改沒能儲存，已暫存，重新開啟該檔案即可找回",
        caret: "行 {line}，列 {column}",
        selected: "（已選 {count} 個字元）",
        selectedInRanges: "（已選 {count} 個字元，共 {ranges} 處）",
        selectionLabel: "游標位置與選取範圍",
        reopenWithEncoding: "以編碼重新開啟",
        saveWithEncoding: "以編碼儲存",
        selectEncoding: "選擇檔案編碼",
        selectLineEnding: "選擇行尾符號",
        lineEndingLabel: "行尾：{ending}",
        encodingLabel: "編碼：{encoding}",
        actionFailed: "該操作執行失敗"
    },
    live: {
        transferring: "該資產已傳輸 {percent}%",
        refusedTitle: "未匯入到會話",
        refusedQuotaOne: "{name} 超過該專案可同時傳輸的容量，待傳輸中的檔案到達後再匯入",
        refusedQuotaMany: "{count} 個檔案超過該專案可同時傳輸的容量，待傳輸中的檔案到達後再匯入",
        refusedOne: "{name} 無法發送到伺服器",
        refusedMany: "{count} 個檔案無法發送到伺服器",
        replaceRefused: "該檔案無法發送到伺服器",
        replaceRefusedQuota: "該檔案超過該專案可同時傳輸的容量"
    },
    newTextFile: {
        title: "新增文字檔案",
        prompt: "為檔案命名。帶擴充名則原樣保留；不帶時使用 .txt",
        placeholder: "notes.txt",
        defaultName: "文字檔案",
        empty: "輸入檔案名",
        illegalChars: "檔案名無法包含 \\ / : * ? \" < > |",
        failedTitle: "無法建立檔案"
    }
} satisfies LocaleNamespace<"assets">;
