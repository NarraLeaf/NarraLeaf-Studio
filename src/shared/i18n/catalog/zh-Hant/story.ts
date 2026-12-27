import type { LocaleNamespace } from "../types";

export const story = {
    defaultNames: {
        story: "未命名故事",
        chapter: "新章節",
        firstChapter: "第 1 章",
        scene: "新場景",
        firstScene: "場景 1"
    },
    panel: {
        storiesCount: "故事（{count}）",
        stories: "故事",
        newStory: "新建故事",
        emptyStories: "此專案中還沒有故事",
        storyActions: "故事操作",
        setDefault: "設為預設",
        dlc: {
            title: "所屬 DLC",
            base: "遊戲本體"
        },
        outline: "大綱",
        newChapter: "新建章節",
        newSceneInChapter: "在章節中新建場景",
        loadingStory: "正在載入故事…",
        chapterTitle: "{name}（{count}）",
        emptyScenes: "暫無場景",
        emptyChapters: "暫無章節",
        lineCount: {
            one: "{count} 行",
            other: "{count} 行"
        },
        sceneActions: "場景操作",
        chapterActions: "章節操作",
        outlineView: "大綱顯示",
        showCastAvatars: "顯示出場角色頭像",
        castLabel: "出場角色：{names}",
        setEntryScene: "設為入口場景",
        documentUnavailable: "故事文件無法使用",
        newStoryPlaceholder: "輸入故事名稱",
        newChapterPlaceholder: "輸入章節名稱",
        newSceneTitle: "新建場景",
        newScenePlaceholder: "輸入場景名稱",
        deleteStoryConfirm: "刪除故事“{name}”",
        deleteStoryDetail: "該故事文件會從專案中移除，之後可以復原",
        deleteChapterConfirm: "刪除章節“{name}”",
        deleteChapterDetail: {
            one: "章節裡的 {count} 個場景會一併刪除，之後可以復原",
            other: "章節裡的 {count} 個場景會一併刪除，之後可以復原"
        },
        deleteSceneConfirm: "刪除場景“{name}”",
        deleteSceneDetail: "該場景及其全部行會被移除，跳轉到它的行將失去目標；之後可以復原"
    },
    readFailed: {
        missing: "該故事已不在本專案中",
        named: "故事“{name}”無法讀取"
    },
    script: {
        importIntoStory: "將腳本匯入本故事…",
        exportScene: "匯出為腳本…",
        exportStory: "將故事匯出為腳本…",
        import: "匯入腳本…",
        exportTitle: "匯出為腳本",
        exportAction: "匯出",
        mode: {
            roundtrip: "可回導",
            roundtripDetail: "附帶場景資料，檔案可以再匯入回來",
            review: "純審閱",
            reviewDetail: "只有正文，無法匯入"
        },
        exported: "已匯出到 {path}",
        importTitle: "匯入腳本",
        importAction: "匯入",
        imported: {
            one: "已匯入 {count} 個場景",
            other: "已匯入 {count} 個場景"
        },
        nothingToImport: "此檔案不含任何場景",
        storyMismatch: "此檔案匯出自另一個故事",
        stale: "匯出之後該場景已被修改，匯入會覆寫這些改動",
        sceneMissing: "該場景已不在此故事中，將被略過",
        planFailed: "無法為匯入準備此腳本，未做任何改動",
        importFailed: "匯入在「{scene}」處中斷：共 {total} 個場景，已寫入 {applied} 個，其餘保持原樣",
        line: "第 {line} 行",
        stat: {
            unchanged: "未變 {count}",
            edited: "已改 {count}",
            added: "新增 {count}",
            removed: "刪除 {count}",
            cloned: "複製 {count}",
            moved: "移動 {count}"
        },
        parseError: {
            notAScript: "此檔案不是故事腳本",
            unsupportedVersion: "此腳本由更新版本的 Studio 寫出",
            dataMissing: "此腳本不含場景資料，無法匯入；純審閱匯出是唯讀的",
            dataCorrupt: "此腳本的場景資料已損毀，無法讀取",
            malformed: "無法讀取此腳本"
        },
        diag: {
            opaqueWithoutAnchor: "某個動作行遺失了標記，該動作無法還原",
            unknownAnchor: "某個標記指向此腳本中不存在的行",
            shapeMismatchAction: "某個動作行被改寫成了正文；動作被保留，改寫被捨棄",
            shapeMismatchText: "某個正文行被改寫成了動作行；正文被保留，改寫被捨棄",
            duplicateAnchor: "某一行被複製過；副本已獲得新的身份",
            unknownRun: "某個格式標記指向此腳本中不存在的格式",
            unplaceableLine: "此處無法放置新的一行",
            speakerUnresolved: "該行未綁定角色，說話人名稱保持原樣，正文的修改仍然生效"
        }
    },
    narralang: {
        exportScene: "匯出為 NarraLang…",
        exportStory: "將故事匯出為 NarraLang…",
        sceneMissing: "該場景已不在此故事中",
        reportTitle: "無法寫成腳本的行",
        reportSummary: {
            other: "有 {count} 行沒有對應的腳本寫法，檔案中不含它們的完整內容"
        },
        unresolvedRefNamed: "該行指向的 {what} 已不存在",
        detail: {
            asset: "資產",
            character: "角色",
            appearance: "外觀",
            motion: "故事動效",
            scene: "場景",
            variable: "變數",
            variant: "建置變體",
            camera: "鏡頭位置",
            displayable: "舞台物件",
            layer: "圖層"
        },
        reason: {
            blueprintAction: "該行由藍圖執行，藍圖沒有對應的腳本寫法",
            inputAction: "該行涉及玩家輸入或手柄振動，沒有對應的腳本寫法",
            pageAction: "該行在劇情上方開啟頁面並等待其關閉，沒有對應的腳本寫法",
            blueprintCondition: "該條件由藍圖判定",
            blueprintInterpolation: "正文中有一處取值由藍圖計算",
            inlineEvent: "正文中帶有逐字顯示過程中觸發的事件",
            inlineImage: "正文中帶有行內圖片，腳本沒有對應寫法",
            inlineEffectMultiline: "正文中的行內效果帶有換行，腳本無法寫在同一行內",
            invalidRow: "該行的指令無法解析，按原樣寫出",
            customTransform: "該動作逐影格設定，或帶有腳本未命名的屬性",
            customTransition: "該轉場帶有腳本未命名的屬性",
            effectProps: "該效果帶有腳本未命名的屬性",
            unresolvedRef: "該行指向的物件已不存在",
            endingPage: "該結局指定了自己的頁面，腳本不攜帶這一項",
            unknownPayload: "腳本不涵蓋此類行"
        },
        parse: {
            unknownStatement: "該行以關鍵詞開頭，但不符合該陳述式的寫法",
            unknownName: "該行提到的名稱在專案中不存在",
            unknownNameNamed: "該行提到的 {what} 在專案中不存在",
            ambiguousName: "有多個物件使用該名稱，無法判斷所指",
            ambiguousNameNamed: "有多個 {what} 使用該名稱，無法判斷所指",
            ambiguousStatement: "有多條陳述式都符合該行，無法區分",
            badWord: "該陳述式在此位置不接受該詞",
            missingValue: "該陳述式缺少必需的內容",
            conflictingValues: "該行用兩種寫法設定了同一件事",
            badIndent: "該行的縮進不是整數級，或略過了一級",
            danglingBranch: "該分支上方沒有可歸屬的條件",
            badTag: "該行含有未知的排版標記，或標記沒有閉合",
            badExpression: "該運算式無法求值",
            layerDeclaration: "腳本中無法聲明圖層；在場景的圖層中新增",
            retiredLead: "選項已不再使用“show if”或“enable if”；改寫為“hide if”或“disable if”，後接選項被隱藏或置灰時的條件"
        },
        view: {
            open: "以腳本形式閱讀",
            close: "回到行視圖",
            readOnly: "此場景包含無腳本形式的行，無法在此處寫回",
            gate: {
                other: "有 {count} 行沒有對應的腳本寫法，此場景今後無法在此處編輯"
            },
            unread: {
                other: "有 {count} 行無法解析，場景未改動"
            },
            renameElsewhere: "場景名未改動，重新命名在大綱中進行"
        }
    },
    paste: {
        pastePlain: "以純文字貼上",
        title: "貼上為行",
        action: "貼上",
        totalCounts: "對白 {dialogue} · 旁白 {narration} · {created}",
        newCharacterCount: {
            other: "新建角色 {count}"
        },
        lineCount: {
            other: "{count} 行"
        },
        moreRows: {
            other: "…還有 {count} 行"
        },
        noSpeakers: "沒有識別到說話人，全部作為旁白",
        targetFor: "{label} 對應誰",
        willBeCreated: "將會新建",
        separator: {
            none: "沒有說話人",
            colon: "名字: 正文",
            fullwidthColon: "名字：正文",
            dash: "名字 — 正文",
            lenticular: "【名字】正文",
            cornerBracket: "「名字」正文",
            tab: "名字 ⇥ 正文",
            regex: "自訂"
        },
        regexPlaceholder: "^(?<speaker>[^：]+)：\\s*(?<text>.+)$",
        problem: {
            invalidRegex: "該運算式尚不完整",
            missingGroups: "運算式需要同時含有 (?<speaker>…) 和 (?<text>…) 兩個命名群組"
        },
        presetNamePlaceholder: "為該分隔方式命名",
        savePreset: "儲存",
        forgetPreset: "刪除此預設",
        target: {
            tempSpeaker: "僅名稱",
            createCharacter: "新建角色",
            notASpeaker: "不是說話人",
            existing: "已有角色"
        },
        bulkConfirm: {
            other: "貼上 {count} 行"
        },
        bulkConfirmDetail: "這些行將插入到目前行下方，計為一次復原操作",
        scriptFile: "該檔案為故事腳本，使用「匯入腳本」匯入",
        sessionRowsOnly: "即時會話期間，從其他專案貼上的行只帶來行本身；離開會話後重新貼上，才能帶上譯文、配音與資產",
        translationsCarried: {
            other: "已帶入 {count} 條譯文"
        },
        translationsDropped: {
            other: "已略過 {count} 條譯文"
        }
    },
    crossProject: {
        pasted: {
            other: "已貼上 {count} 行"
        },
        pastedFrom: {
            other: "已從 {project} 貼上 {count} 行"
        },
        speakerNames: {
            other: "未關聯角色 {count} 行"
        },
        imported: {
            other: "已匯入 {count} 項資產"
        },
        unresolved: {
            other: "{count} 處引用未解析"
        }
    },
    flow: {
        tabTitle: "場景流程",
        tabTitleNamed: "場景流程：{name}",
        node: {
            blocks: {
                other: "{count} 個塊"
            }
        },
        badge: {
            entry: "入口場景",
            unreachable: "無法從入口場景到達",
            selfJump: {
                other: "{count} 處跳回本場景"
            },
            dangling: {
                other: "{count} 處跳轉沒有有效目標"
            }
        },
        branch: {
            forkChoice: "選擇",
            forkCondition: "條件",
            fallsThrough: "繼續",
            fallsThroughTitle: "此分支自身沒有跳轉，流程會繼續執行分叉之後的內容",
            ends: "結局",
            endsTitle: "故事在此分支結束：{names}",
            forkCount: {
                other: "{count} 個分支"
            },
            expand: "展開分支",
            collapse: "收合分支"
        },
        route: {
            title: "路線",
            show: "顯示路線",
            hide: "隱藏路線",
            count: {
                other: "{count} 條路線"
            },
            countTruncated: "{count}+ 條路線",
            truncated: "已達 {count} 條路線上限，下方的計數與統計僅覆寫已列出的路線",
            noEntryScene: "未設定入口場景，無法列出路線",
            noRoutes: "沒有路線",
            noDecisions: "沒有分支選擇",
            endingUnnamed: "未命名結局",
            stopsHere: "在此中斷",
            stopsHereTitle: "路徑在此終止，未到達任何結局：回到已經過的場景、某個分支沒有後續內容，或者該場景既沒有出口也沒有 /ending 行",
            diagnostics: {
                unreachableEndings: {
                    other: "{count} 個結局沒有路線到達"
                },
                deadBranches: {
                    other: "{count} 個分支不在任何路線上"
                }
            }
        },
        variable: {
            none: "不聚焦變數",
            hintArrival: "場景上的數值為到達時的取值",
            arrivalTitle: "到達該場景時的取值，不含該場景自身的改動",
            finalTitle: "該路線結束時的取值",
            rangeChip: "{name} {min}-{max}",
            valueChip: "{name} {value}",
            unknownChip: "{name} ?"
        },
        summary: {
            scenes: {
                other: "{count} 個場景"
            },
            jumps: {
                other: "{count} 條跳轉"
            },
            dangling: {
                other: "{count} 條中斷連線的跳轉"
            },
            unreachable: {
                other: "{count} 個不可達"
            }
        },
        hint: {
            openScene: "按兩下場景可開啟",
            connect: "在場景之間拖曳以寫入跳轉"
        },
        edge: {
            reveal: "查看這些跳轉",
            disconnect: "刪除連線",
            confirmRemove: {
                other: "刪除《{source}》→《{target}》的 {count} 條跳轉"
            },
            confirmRemoveDetail: {
                other: "這條連線對應的 {count} 條跳轉會從《{source}》中刪除，可在劇情編輯器裡復原"
            },
            confirmRemoveAction: "刪除跳轉"
        },
        action: {
            resetLayout: "重設佈局",
            resetLayoutConfirm: "重設場景流程的佈局",
            resetLayoutDetail: "手動擺放的位置會全部恢復為自動排列，無法復原",
            openFlow: "開啟場景流程"
        },
        empty: {
            noStory: "沒有可展示的故事",
            noScenes: "該故事還沒有場景"
        }
    },
    stage: {
        notOnStage: "不在舞台上",
        builtin: "內建",
        reserved: {
            camera: "鏡頭",
            background: "背景",
            backgroundLayer: "背景圖層",
            displayableLayer: "基準圖層"
        },
        defaultName: {
            text: "文字"
        },
        reservedHint: {
            background: "場景的背景圖片",
            backgroundLayer: "內建圖層，位於所有內容之後",
            displayableLayer: "內建的預設圖層"
        }
    },
    targetField: {
        label: "目標",
        notOnStageTitle: "未在此場景中提前建立。選擇已有的可顯示物件",
        placeholder: "選擇可顯示物件…",
        search: "搜尋舞台可顯示物件",
        noMatch: "無相符項",
        kind: {
            character: "角色",
            image: "圖片",
            text: "文字",
            layer: "圖層"
        }
    },
    layerField: {
        label: "圖層",
        defaultName: "基準圖層",
        notOnStageTitle: "本場景的圖層中沒有該圖層。選擇本場景的圖層",
        createNew: "新建圖層",
        backgroundName: "背景圖層",
        displayableHint: "預設圖層，距離固定為 1",
        backgroundHint: "無法比基準圖層更近",
        manage: "管理圖層…"
    },
    sceneLayers: {
        open: "場景圖層",
        unnamed: "未命名圖層",
        defaultName: "圖層 {index}",
        distance: "距離 {value}",
        distanceColumn: "距離",
        distanceTip: "以基準圖層為 1。數值越大越遠，鏡頭移動時位移越小；∞ 時保持不動",
        distanceInvalid: "輸入 0.5 到 100 之間的數值，或 ∞",
        levelKeepsBase: "基準圖層保持在 1，本層級的其他圖層一起移動",
        frontToBack: "從前到後",
        fixedTip: "基準圖層的距離固定為 1，其他圖層的距離以它為準",
        backgroundDragTip: "拖曳可調整圖層距離；背景圖層無法比基準圖層更近",
        dragTip: "拖曳可調整圖層距離",
        remove: "刪除圖層",
        inUseOne: "有 1 行使用該圖層",
        inUseMany: "有 {count} 行使用該圖層",
        nameTaken: "本場景已有同名圖層",
        nameReserved: "該名稱表示內建圖層",
        swayCaption: "鏡頭移動",
        framingCaption: "本行鏡頭",
        lookHint: "鏡頭跟隨滑鼠移動，滾輪推拉"
    },
    appearance: {
        noPoses: "該角色還沒有姿態",
        noAxes: "該角色還沒有分層軸",
        unchanged: "不改動",
        appearance: "外觀",
        default: "預設",
        preview: "預覽",
        previewLarger: "放大預覽",
        previewSmaller: "縮小預覽"
    },
    pause: {
        title: "暫停",
        clickToProceed: "點擊繼續",
        waitFor: "等待",
        seconds: "秒",
        clickHint: "等待玩家點擊後繼續",
        remove: "移除暫停"
    },
    textType: {
        emphasis: "著重號",
        emphasisNone: "無",
        emphasisDot: "行上實心點",
        emphasisCircle: "行上空心圈",
        emphasisSesame: "行上胡麻點",
        emphasisUnderDot: "行下實心點",
        emphasisSample: "文",
        size: "字型大小",
        sizeSmaller: "調小",
        sizeLarger: "調大",
        sizeUnit: "級",
        speed: "打字速度",
        speedUnit: "字/秒",
        speedPlaceholder: "整行"
    },
    textEffect: {
        effect: "效果",
        none: "無",
        unavailable: "{id}（未安裝）"
    },
    ruby: {
        title: "注音",
        placeholder: "讀音",
        remove: "移除注音"
    },
    spellcheck: {
        checking: "正在找取代建議…",
        noSuggestions: "沒有建議",
        addToDictionary: "加入專案詞典"
    },
    dictionary: {
        replaceWith: "取代為 {term}",
        applyReading: "新增注音 {reading}",
        openEntry: "在詞典中編輯"
    },
    interpolation: {
        title: "插入值",
        kindVariable: "變數",
        kindBlueprint: "藍圖",
        selectVariable: "選擇變數…",
        noVariables: "未聲明任何變數",
        storyValueTitle: "故事值"
    },
    richText: {
        collapse: "摺疊富文字工具",
        bold: "加粗",
        italic: "斜體",
        textColor: "文字顏色 {color}",
        clearTextColor: "清除文字顏色",
        moreColors: "從專案調色板選擇更多顏色",
        insertPause: "插入暫停（等待點擊）",
        insertValue: "插入內聯值",
        insertValueHint: "插入內聯值（變數或藍圖）",
        insertExpression: "插入表情切換",
        insertImage: "插入圖片",
        inlineImage: "行內圖片",
        imageTitle: "行內圖片",
        imageAlt: "替代文字",
        imageAltPlaceholder: "供朗讀使用，圖片無法載入時顯示",
        imageHeight: "高度",
        imageHeightUnit: "em",
        imageFallback: "圖片",
        imageReplace: "更換圖片",
        imageRemove: "移除圖片",
        selectImage: "選擇圖片",
        ruby: "注音",
        rubyHint: "注音（先選取要注音的文字）",
        type: "文字",
        typeHint: "文字（先選取要設定的文字）",
        effects: "效果",
        effectsHint: "效果（先選取要設定的文字）",
        tools: "富文字工具",
        pauseClick: "暫停（等待點擊）",
        pauseSeconds: "暫停 {seconds} 秒",
        insertedValue: "已插入的值：{name}",
        valueFallback: "值",
        expressionEvent: "表情切換",
        soundEvent: "音效",
        textEffect: "效果：{name}"
    },
    inlineEvent: {
        title: "行內事件",
        noCharacter: "該行沒有角色",
        sound: "音效",
        fade: "轉場時長",
        fadeSeconds: "秒",
        fadeInherited: "沿用前一個表情切換",
        fadeInherit: "改為沿用前一個",
        fadeHint: "0 為瞬間切換；之後未單獨設定的表情切換沿用此設定"
    },
    actionCreator: {
        starred: "已收藏",
        searchPlaceholder: "搜尋動作",
        noActions: "未找到動作",
        scopedTo: "{name} 可用的動作",
        addStarred: "新增到收藏",
        removeStarred: "從收藏中移除",
        starredEmpty: "收藏的指令列於「/」選單最前"
    },
    background: {
        missingImage: "圖片遺失",
        none: "無背景",
        unassigned: "未指定"
    },
    paramHint: {
        variableName: "變數名",
        variable: "變數",
        defaultValue: "初始值",
        valueType: "類型",
        description: "說明",
        expressionValue: "值或運算式",
        condition: "條件",
        amount: "數量",
        times: "次數",
        character: "角色",
        speaker: "說話人",
        form: "外觀",
        motion: "動作",
        skin: "皮膚",
        puppetParam: "參數",
        puppetParamValue: "數值",
        ruleImage: "規則圖",
        imageAsset: "圖片",
        imageOrColor: "圖片或顏色",
        videoAsset: "影片",
        vfxSource: "片段或天氣",
        audioAsset: "音訊",
        objectName: "名稱",
        content: "內容",
        target: "目標",
        lineText: "行文字",
        labelName: "標籤",
        endingName: "結局",
        quitPage: "頁面",
        rumblePreset: "振動樣式",
        rumbleLeft: "左馬達",
        rumbleRight: "右馬達",
        rumbleWait: "等待振動結束",
        rumbleDuration: "振動持續時間",
        inputLock: "鎖定 / 解鎖",
        inputAction: "輸入動作",
        inputTimeout: "時限",
        inputResult: "結果變數",
        holdDuration: "按住時長",
        mashCount: "按鍵次數",
        scene: "場景",
        track: "音軌",
        appTag: "變體",
        displayName: "顯示名",
        seekTime: "秒數",
        cameraLookStrength: "色調強度",
        duration: "動畫持續時間",
        transition: "轉場",
        reveal: "顯隱動畫",
        placement: "位置",
        mirrorState: "開 / 關",
        waitFor: "秒數或 click",
        waitForEnd: "等待播放結束",
        hideOnEnd: "播放結束後隱藏",
        fade: "淡入淡出",
        loop: "迴圈",
        returnable: "返回",
        vol: "音量",
        volume: "音量",
        rate: "速度",
        muted: "靜音",
        color: "顏色",
        hold: "保持",
        opacity: "不透明度",
        size: "字型大小",
        outline: "描邊寬度",
        outlineColor: "描邊顏色",
        xOffset: "橫向偏移像素",
        yOffset: "縱向偏移像素",
        zoom: "縮放",
        scale: "比例",
        scaleX: "橫向比例",
        scaleY: "縱向比例",
        rotation: "角度",
        filterBlur: "模糊像素",
        filterBrightness: "亮度",
        filterContrast: "對比度",
        filterGrayscale: "去色",
        filterSaturate: "飽和度",
        filterSepia: "褐色",
        filterHue: "色相角度",
        filterInvert: "反色",
        filterCss: "濾鏡程式碼",
        cameraLook: "色調",
        cameraLens: "鏡頭效果",
        shutter: "眼皮",
        shutterColor: "眼皮顏色",
        vignette: "暗角",
        vignetteColor: "暗角顏色",
        vignetteInner: "透明中心 %",
        vignetteOuter: "全暗邊緣 %",
        maskImage: "遮罩圖",
        clipPath: "裁切路徑",
        backdropFilter: "背景濾鏡",
        blendMode: "混合模式",
        storyMotion: "動效",
        easing: "緩動",
        delay: "延遲",
        repeat: "重複次數",
        repeatDelay: "重複間隔",
        repeatType: "重複方式",
        stopLoop: "停止迴圈",
        fromProps: "起始屬性",
        conceal: "退場"
    },

    /**
     * 參數以前的叫法，改名之後仍然接受；多個用空格隔開。繁體中文沒有改過名的參數。
     */
    paramHintAlias: {
        defaultValue: "",
        duration: "",
        rumbleDuration: "",
        fade: "",
        hold: "",
        holdDuration: "",
        delay: "",
        storyMotion: "",
    },
    enumValue: {
        tap: "輕觸",
        pulse: "脈衝",
        impact: "衝擊",
        quake: "轟鳴",
        alert: "警示",
        custom: "自訂",
        stop: "停止",
        lock: "鎖定",
        unlock: "解鎖",
        loop: "重新開始",
        reverse: "反向",
        mirror: "往返",
        snow: "雪",
        rain: "雨",
        sakura: "櫻花",
        fade: "淡變",
        dissolve: "溶解",
        "fade-in": "淡入",
        slide: "推移",
        "slide-left": "左滑",
        "slide-right": "右滑",
        "slide-up": "上滑",
        "slide-down": "下滑",
        circle: "圓形",
        wipe: "擦除",
        iris: "光圈",
        blur: "模糊",
        blinds: "百葉",
        "barn-door": "對開門",
        clock: "時鐘",
        fan: "風扇",
        dots: "圓點",
        black: "黑場",
        darkness: "壓暗",
        exposure: "曝光",
        rule: "規則圖",
        none: "無",
        scale: "比例",
        opacity: "不透明度",
        on: "開",
        off: "關",
        left: "左",
        center: "置中",
        right: "右",
        pan: "平移",
        zoom: "縮放",
        rotate: "旋轉",
        darken: "壓暗",
        look: "色調",
        motion: "運鏡",
        reset: "重設",
        memory: "回憶",
        monologue: "心理獨白",
        mono: "單色",
        moonlight: "月光",
        faint: "意識模糊",
        hangover: "宿醉",
        boolean: "布林",
        number: "數字",
        string: "字串",
        json: "JSON",
        normal: "normal",
        multiply: "multiply",
        screen: "screen",
        overlay: "overlay",
        lighten: "lighten",
        "color-dodge": "color-dodge",
        "color-burn": "color-burn",
        "hard-light": "hard-light",
        "soft-light": "soft-light",
        difference: "difference",
        exclusion: "exclusion",
        hue: "hue",
        saturation: "saturation",
        color: "color",
        luminosity: "luminosity",
        linear: "勻速",
        easeIn: "緩入",
        easeOut: "緩出",
        easeInOut: "緩入緩出",
        circIn: "圓緩入",
        circOut: "圓緩出",
        circInOut: "圓緩入緩出",
        backIn: "回彈入",
        backOut: "回彈出",
        backInOut: "回彈入出",
        anticipate: "預備",
        blink: "眨眼",
        slowBlink: "慢眨眼",
        vignettePulse: "暗角脈衝"
    },
    unit: {
        s: "秒"
    },
    view: {
        density: "閱讀密度",
        "density.compact": "緊湊",
        "density.standard": "標準",
        "density.comfortable": "舒適",
        filter: {
            title: "篩選行",
            dialogueOnly: "僅對白",
            clear: "清空篩選",
            sectionScript: "腳本",
            sectionStaging: "指令",
            sectionCast: "出場角色",
            facet: {
                dialogue: "對白",
                narration: "旁白",
                choice: "選項",
                note: "備註",
                character: "角色",
                stage: "舞台",
                camera: "鏡頭",
                scene: "場景",
                sound: "聲音",
                flow: "流程",
                data: "變數",
                utils: "工具",
                invalid: "無效行",
                empty: "空行"
            }
        }
    },
    diagnostics: {
        missingAsset: "該行指向的資產已不在專案中",
        unknownPuppetName: "該角色的模型中沒有此名稱"
    },
    find: {
        placeholder: "在場景中尋找",
        replacePlaceholder: "取代為",
        caseSensitive: "區分大小寫",
        wholeWord: "全詞相符",
        regex: "使用正規運算式",
        invalidPattern: "運算式無效",
        noMatches: "未找到相符結果",
        previous: "上一個",
        next: "下一個",
        replace: "取代",
        replaceAll: "全部取代",
        open: "尋找和取代",
        hidden: {
            other: "另有 {count} 處位於隱藏的行中，不會被尋找或取代"
        },
        replaced: {
            other: "已取代 {count} 處"
        }
    },
    commandManual: {
        open: "指令手冊",
        title: "指令手冊",
        searchPlaceholder: "搜尋指令",
        aliases: "別名",
        empty: "沒有相符的指令"
    },
    manual: {
        title: "指令",
        searchPlaceholder: "搜尋指令",
        empty: "沒有相符的指令",
        pick: "選擇一個指令以查看其說明",
        back: "全部指令",
        insert: "插入到場景",
        aliases: "也可以寫作",
        parameters: "參數",
        noParameters: "不接受參數",
        examples: "示例",
        required: "必填",
        optional: "可選",
        greedy: "消耗本行剩餘內容",
        appliesTo: "同時歸入",
        star: "收藏",
        unstar: "取消收藏",
        abbreviations: "我的縮寫",
        addAbbreviation: "新增縮寫",
        removeAbbreviation: "移除 {word}",
        abbreviationPlaceholder: "縮寫",
        abbreviationSpace: "縮寫無法包含空格",
        abbreviationCharacter: "無法使用引號、=、/、@ 或 #",
        abbreviationBuiltIn: "已是「{command}」的寫法",
        abbreviationTaken: "已是「{command}」的縮寫",
        abbreviationShadowed: "該寫法現屬於「{command}」，此縮寫不再生效",
        type: {
            image: "圖片資產",
            audio: "音訊資產",
            video: "影片資產",
            character: "角色",
            characterOrName: "角色，或任意名字",
            characterForm: "該角色的某個外觀",
            puppet: {
                motion: "執行時提供的動作名，迴圈播放（為空時恢復靜止）",
                expression: "執行時提供的表情名（為空時清除）",
                skin: "執行時提供的皮膚名（為空時恢復預設）",
                param: "模型中的數值參數 id"
            },
            scene: "場景",
            audioTrack: "音軌",
            label: "本場景內的標籤",
            appTag: "變體",
            surface: "頁面",
            inputAction: "輸入動作",
            variable: "變數",
            content: "新內容，類型隨目標而定",
            color: "顏色",
            literal: "任意值",
            constant: "常數值",
            text: "文字",
            expression: "運算式",
            expressionBoolean: "運算式，真或假",
            number: "數字",
            integer: "整數"
        },
        target: {
            character: "角色",
            image: "圖片",
            text: "文字",
            layer: "層",
            video: "影片",
            audio: "聲音",
            vfx: "特效"
        }
    },
    position: {
        label: "站位",
        left: "左",
        center: "中",
        right: "右"
    },
    rows: {
        expand: "展開",
        collapse: "摺疊",
        placeholderDialogue: "對白…",
        placeholderDialogueStart: "使用 {name} 開始對白，或使用 {trigger} 插入角色動作",
        placeholderDialogueContinue: "使用 {name} 繼續對白，或使用 {trigger} 插入角色動作",
        placeholderNarration: "旁白…",
        placeholderChoicePrompt: "選項提示…",
        placeholderChoiceText: "選項文字…",
        placeholderChoiceTextKeys: "選項文字，{body} 編寫選項內容，{end} 結束選單",
        placeholderNote: "備註…",
        placeholderText: "文字…",
        dragRow: "拖曳行",
        dragRows: {
            one: "拖曳 {count} 行",
            other: "拖曳 {count} 行"
        },
        insert: "在此行後插入空行",
        delete: "刪除此行",
        playFromRow: "從此行播放",
        playBranch: "試玩該分支",
        quoteInSidekick: "在側邊欄助手中引用",
        insertPlaceholder: "輸入旁白，{trigger} 插入指令，# 選擇角色…",
        insertPlaceholderNewOption: "輸入旁白，{trigger} 插入指令，{enter} 新建選項",
        insertPlaceholderExit: "輸入旁白，{trigger} 插入指令，{enter} 跳出{container}",
        insertPlaceholderCharacter: "為 {name} 選擇一個動作…",
        insertPlaceholderCommand: "輸入 {trigger} 選擇指令…",
        noCategoryActionFound: "未找到 {category} 動作",
        actionTypes: "動作類型",
        noCharacterFound: "未找到角色",
        noCandidates: "無相符項",
        setBackground: "設定背景",
        transform: "變換",
        draftReady: "該行現已完整，點擊後按 Enter 寫入",
        cutPoint: "其他變體沒有此行",
        cutPointTitle: "{name} 的劇情在此行結束；其他變體均不含此行",
        cutPointInactive: "變體已刪除",
        cutPointInactiveTitle: "這一行截斷的變體已被刪除，因此它不再截斷任何內容",
        problem: "{message}（{rule}）",
        tempSpeaker: "僅名稱",
        createCharacter: "建立角色「{name}」",
        createCharacterUnavailable: "即時會話期間無法使用，改選已有角色",
        voiceOutdated: "配音待更新，開啟配音表",
        voiceManage: "開啟配音表",
        voicePlay: "播放錄音",
        voiceStop: "停止播放"
    },
    sceneEditor: {
        defaultSceneName: "未命名場景",
        untitledScene: "未命名場景",
        changeBackgroundTitle: "更換預設背景",
        selectBackgroundTitle: "選擇預設背景",
        change: "更換",
        select: "選擇",
        sceneName: "場景名稱",
        noDescription: "暫無描述",
        defaultBackground: "預設背景",
        clearBackground: "清除背景",
        selectDefaultBackground: "選擇預設背景",
        tabInvalid: "無法開啟該場景",
        loadingScene: "正在載入故事場景…",
        notFound: "未找到故事或場景",
        addRow: "點擊或輸入以新增一行…",
        emptyHint: "該場景為空；在新行中輸入 {trigger} 選擇一條指令，或者輸入一段旁白",
        emptyExampleBg: "設定背景",
        emptyExampleShow: "讓角色登場",
        emptyExampleSay: "新增一句對白",
        emptyOpenManual: "開啟指令手冊",
        filteredEmpty: "沒有相符目前篩選條件的行",
        filteredEmptyClear: "顯示全部",
        snapshotsPanel: "場景快照"
    },
    timeline: {
        empty: "開啟故事場景以查看舞台時間軸",
        emptyScene: "該場景沒有會執行的行",
        showAllRows: "顯示完整行號",
        zoom: "縮放",
        resetZoom: "重設為 100%",
        row: "第 {index} 行",
        seconds: "{seconds} 秒",
        source: {
            voice: "配音",
            estimate: "估算",
            choice: "等待選擇",
            instant: "即時"
        },
        lane: {
            dialogue: "對白",
            background: "背景",
            camera: "鏡頭",
            music: "音樂"
        },
        chooseBranch: "選擇分支",
        untitledOption: "未命名選項"
    },
    preview: {
        label: "預覽",
        openPreview: "開啟即時預覽",
        closePreview: "關閉即時預覽",
        title: "即時預覽",
        dock: "停靠到場景編輯器",
        pip: "畫中畫",
        skipTyping: "略過打字動畫",
        viewStage: "畫面",
        viewLayers: "圖層",
        gizmo: {
            snap: "吸附到中線、三分線與安全區",
            hint: "拖曳以移動；拖曳角柄以縮放，按住 Shift 分別縮放兩軸，按住 Alt 以中心縮放，按住 {mod} 暫停吸附",
            readoutPosition: "x {x}  y {y}",
            readoutZoom: "縮放 {zoom}",
            readoutScaleXY: "縮放 {x} × {y}",
            blockedReadOnly: "目前場景為唯讀，無法在舞台上擺放",
            blockedOperation: "該行不設定物件位置，請在顯示或移動該物件的行上擺放",
            blockedMotion: "該行播放動作，變換由動作決定，請改為編輯動作",
            blockedText: "文字物件暫不支援在舞台上擺放，請在屬性編輯器中設定位置",
            blockedNotSprite: "圖層與背景不在舞台上擺放"
        },
        selectRow: "選擇故事行以預覽舞台狀態",
        failed: "預覽失敗",
        settleTimeout: "舞台未能在限定時間內完成佈置",
        gameUiBlueprintError: "遊戲介面藍圖出錯：{message}",
        previousSessionError: "上一次預覽：{message}",
        playFromHere: "從此行播放",
        restart: "重新播放",
        stop: "停止播放",
        mute: "靜音",
        unmute: "取消靜音",
        playing: "播放中",
        ended: "已播放到場景結尾",
        endedAtJump: "在場景跳轉處停止",
        diagnostics: {
            targetNotFound: "未找到預覽目標行，改為預覽場景開頭",
            targetUnreachable: "預覽目標從場景開頭走不到，改為預覽場景結尾",
            repeatedGroupOnce: "預覽把重複組只執行一次",
            sceneJumpIgnored: "預覽會忽略場景跳轉",
            choiceNotTaken: "預覽假定此前該選項的分支均未被選取",
            conditionUnresolved: "條件 `{expression}` 無法求值，預覽中按假處理",
            blueprintConditionFalse: "藍圖條件在預覽中按假處理",
            persistentConditionDefaults: "持久變數的條件在預覽中按預設值求值",
            videoSkipped: "預覽不播放影片",
            ambienceSkipped: "預覽不播放氛圍效果",
            storyActionSkipped: "預覽不模擬故事動作藍圖的效果",
            displayableNotFound: "“{target}”不在舞台上",
            displayableUnnamed: "（未命名）",
            persistentAssignmentSkipped: "預覽不會寫入持久變數",
            assignmentUnresolved: "運算式 `{expression}` 無法求值，預覽中略過此次賦值",
            blueprintCallEmpty: "藍圖 `{name}()` 不在預覽中執行，讀到空值",
            persistentReadEmpty: "持久變數在預覽中讀到空值",
            sceneVisitUntracked: "預覽不記錄場景造訪狀態，`visited({name})` 按假處理",
            choicePickUntracked: "預覽不記錄選項選擇狀態，`picked({name})` 按假處理",
            presetNotFoldable: "入場無法套用{preset}，改用單獨的變換行",
            animationNotFound: "該行播放的動效已不在本專案中",
            animationIdMissing: "該動效變換未指定動效"
        }
    },
    compile: {
        asset: {
            missing: "{owner}引用了本專案中已不存在的資產",
            unreadable: "{owner}引用的資產無法讀取",
            unreadableNamed: "{owner}引用的資產“{asset}”無法讀取",
            notAsset: "{owner}的值不是資產"
        },
        owner: {
            row: "該行",
            pose: "角色“{character}”的姿態“{pose}”",
            layer: "角色“{character}”的圖層“{layer}”",
            layerTag: "角色“{character}”的圖層“{layer}”在標籤“{tag}”下的圖片",
            avatar: "角色“{character}”的對白頭像",
            model: "角色“{character}”的模型",
            sceneBackground: "場景“{scene}”的背景",
            sceneMusic: "場景“{scene}”的音樂",
            voice: "該行的{language}配音",
            inlineSound: "該行文字中的音效",
            inlineImage: "該行文字中的圖片"
        },
        unnamed: "（未命名）",
        unnamedCharacter: "未命名角色",
        variable: {
            persistentCollision: "持久變數“{name}”同時在專案變數與故事行中聲明，對它的引用存在歧義",
            savedCollision: "存檔變數“{name}”同時在專案變數與故事行中聲明，對它的引用存在歧義",
            sceneMissingInText: "該行文字中顯示的場景變數已不再聲明，已略去該值",
            savedMissingInText: "該行文字中顯示的存檔變數已不再聲明，已略去該值",
            persistentMissingInText: "該行文字中顯示的持久變數已不再聲明，已略去該值",
            sceneMissingAssignment: "該行賦值的場景變數已不再聲明，已略過此次賦值",
            savedMissingAssignment: "該行賦值的存檔變數已不再聲明，已略過此次賦值",
            persistentMissingAssignment: "該行賦值的持久變數已不再聲明，已略過此次賦值",
            sceneMissingCondition: "該條件檢測的場景變數已不再聲明，按假處理",
            savedMissingCondition: "該條件檢測的存檔變數已不再聲明，按假處理",
            persistentMissingCondition: "該條件檢測的持久變數已不再聲明，按假處理",
            persistenceUnavailableInText: "此處無法讀取持久變數，已略去該值",
            persistenceUnavailableAssignment: "此處無法寫入持久變數，已略過此次賦值"
        },
        expression: {
            inTextUnresolved: "該行文字中的值 `{expression}` 無法求值，已略去",
            assignmentUnresolved: "運算式 `{expression}` 無法求值，已略過此次賦值",
            conditionUnresolved: "條件 `{expression}` 無法求值，按假處理",
            callNeedsBlueprints: "運算式呼叫了 `{name}()`，需要專案的藍圖，已略過該運算式"
        },
        blueprint: {
            textNeedsBlueprints: "該行文字中的藍圖值需要專案的藍圖，已略去",
            actionNeedsBlueprints: "該故事動作藍圖需要專案的藍圖，已略過該行",
            conditionNeedsBlueprints: "該藍圖條件需要專案的藍圖，按假處理",
            missing: "該行的故事動作藍圖已不在本專案中，已略過該行",
            asyncValue: "“{name}”在故事無法等待的位置求值，{file} 必須傳回值而不是 Promise",
            noDefaultExportSkipped: "{file} 沒有供“{name}”執行的預設匯出，已略過該行",
            noDefaultExportEmpty: "{file} 沒有供“{name}”執行的預設匯出，未求得任何值"
        },
        flow: {
            missingRow: "該場景引用的一行已不在故事中",
            unreachableRow: "該行既不在場景的根清單裡，也不在任何一行的子清單裡，因此不會被編譯。請把它加回場景或刪除它",
            pluginInjectionOutsideScene: "外掛的編譯步驟指向了不在該場景中的行",
            customCommandNotExpanded: "這行自訂指令沒有可播放的內容：指令已刪除、缺少參數，或呼叫了自身",
            optionOutsideMenu: "該選項不在選單之內",
            branchOutsideCondition: "該分支不在條件之內",
            jumpTargetMissing: "該跳轉前往的場景已不在本故事中",
            jumpTargetEmpty: "該跳轉未指定場景",
            previewHoldsAtJump: "預覽停在該跳轉之前，不離開場景",
            previewHoldsAtBreak: "預覽停在該跳出行；跳出只在所屬迴圈內生效",
            menuEmpty: "該選單沒有選項",
            conditionEmpty: "該條件沒有分支",
            labelUnnamed: "該標籤沒有名稱",
            labelDuplicate: "標籤“{name}”在該場景中重複聲明",
            gotoEmpty: "該行未指定要跳到的標籤",
            gotoMissing: "標籤“{name}”不在該場景中",
            breakOutsideLoop: "該跳出行不在重複組內，沒有可跳出的迴圈",
            repeatUntilUnusable: "該“重複直到”沒有可用的條件，已略過整組",
            sharedSceneVariables: "場景“{first}”與“{second}”的場景變數存放在同一名稱下，會相互覆寫",
            sharedSceneVariablesSameName: "兩個場景“{name}”的場景變數存放在同一名稱下，會相互覆寫"
        },
        notOnStage: {
            image: "圖片“{name}”不在舞台上；需要由此前的行建立",
            text: "文字“{name}”不在舞台上；需要由此前的行建立",
            layer: "本場景的圖層中沒有“{name}”",
            video: "影片“{name}”不在舞台上；需要由此前的行播放",
            ambience: "氛圍特效“{name}”不在舞台上；需要由此前的行建立",
            character: "角色“{name}”不在舞台上；需要由此前的行讓其登場",
            characterGone: "該行操作的角色已不在本專案中，因此不在舞台上",
            target: "“{name}”不在舞台上"
        },
        character: {
            missing: "該行的角色已不在本專案中",
            noPoses: "“{character}”沒有姿態，不會繪製任何內容",
            poseMissing: "該行選擇的姿態已不在“{character}”的姿態中",
            poseNoImage: "“{character}”的姿態“{pose}”沒有圖片",
            noImage: "“{character}”沒有可用的圖片",
            singleImage: "“{character}”以單張圖片在舞台上，此處無法切換其外觀標籤",
            noTagSelected: "該行對“{character}”的外觀切換未選取任何標籤，不會產生變化",
            noRuntimeMotion: "“{character}”不由執行時繪製，沒有可設定的動作",
            noRuntimeSkin: "“{character}”不由執行時繪製，沒有可設定的皮膚",
            noRuntimeParams: "“{character}”不由執行時繪製，沒有可設定的參數",
            puppetNoModel: "“{character}”沒有模型",
            puppetNoRuntime: "“{character}”未指定執行時，不會被繪製",
            inlineNoCharacter: "該行文字中的外觀切換未指定角色，已略過",
            inlineSingleImage: "已略過該行文字中對“{character}”的外觀切換：該角色以單張圖片在舞台上，無法切換外觀標籤",
            inlineNotOnStage: "已略過該行文字中對“{character}”的外觀切換：該角色不在舞台上。在該行之前讓其登場；以自訂舞台名稱登場的角色無法在文字中切換"
        },
        media: {
            backgroundEmpty: "該背景沒有圖片或顏色",
            imageNoSource: "圖片“{name}”沒有資產或顏色",
            videoNoAsset: "影片“{name}”沒有資產",
            soundNoAsset: "音效“{name}”沒有資產",
            soundNotPlaying: "音效“{name}”未在播放；需要由此前的音效行開始播放",
            musicNotPlaying: "該行之前沒有設定背景音樂；需要先執行背景音樂行",
            trackConflict: "“{name}”已在音軌“{existing}”上播放，該行的音軌“{requested}”被忽略。改用其他音效名稱，或在開始播放的行上設定音軌",
            removedTrack: "（已移除的音軌）",
            ambienceClipConflict: "氛圍特效“{name}”已在播放另一個素材，該行沿用第一個",
            ambienceNoClip: "氛圍特效“{name}”沒有素材",
            weatherUnavailable: "氛圍特效“{name}”需要生成天氣，此處無法生成",
            weatherFailed: "氛圍特效“{name}”的天氣無法生成",
            assetSetWithoutLanguage: "資產集未按語言解析，舞台可能顯示其他語言的成員"
        },
        camera: {
            noTransform: "該鏡頭行沒有變換",
            unknownLens: "鏡頭效果“{preset}”不是已知的效果",
            unknownLook: "鏡頭色調“{preset}”不是已知的色調"
        },
        transform: {
            loopNoReveal: "迴圈變換無法附帶揭示效果，已忽略該揭示",
            loopNotInterpolable: "迴圈變換只能對可插值的通道做動畫，該行其餘部分不會變化",
            loopEmpty: "該迴圈變換沒有可做動畫的內容",
            loopUnsupported: "目前引擎版本無法播放迴圈變換。將 narraleaf-react 更新到 0.32.0 或更高版本",
            filterConflict: "該變換多次設定 CSS 濾鏡通道，只有一個會生效",
            maskNoImage: "該遮罩效果沒有圖片",
            maskOnEntrance: "入場無法套用遮罩，改用單獨的變換行",
            revealTargetOnly: "{effect}只適用於舞台物件",
            ruleNoImage: "該規則圖轉場未指定規則圖，畫面直接切換",
            transitionUnavailable: "轉場“{kind}”無法使用，畫面直接切換。在該行上選擇一個轉場"
        },
        positionalElementNames: "目前引擎版本按位置命名舞台元素，修改故事後存檔無法正確恢復"
    },
    blueprintCard: {
        openAria: "開啟故事動作藍圖",
        createAria: "建立故事動作藍圖"
    },
    condition: {
        title: "條件",
        kindGraph: "圖",
        kindExpression: "運算式",
        expressionPlaceholder: "gold >= 100 && !met",
        expressionVariables: "可用變數：{names}",
        opIsTrue: "為真",
        opIsFalse: "為假",
        opEquals: "等於",
        opNotEquals: "不等於",
        opGreaterThan: "大於",
        opGreaterOrEqual: "大於或等於",
        opLessThan: "小於",
        opLessOrEqual: "小於或等於",
        opExists: "已設定",
        openGraphAria: "開啟條件圖",
        createGraphAria: "建立條件圖",
        valueTrue: "真",
        valueFalse: "假",
        valuePlaceholder: "值",
        clear: "清除條件",
        summarySet: "設定條件…",
        summaryGraph: "圖條件",
        summaryExpression: "運算式",
        fallbackVariable: "變數",
        fallbackPersistent: "持久"
    },
    container: {
        addOption: "新增選項",
        addAction: "新增動作",
        elseIf: "否則如果",
        elseBranch: "否則"
    },
    repeat: {
        times: "次",
        until: "直到"
    },
    bulkDelete: {
        confirm: "刪除選取的 {count} 行",
        detail: "此操作將移除選取的腳本行及其子項"
    },
    actionCategory: {
        all: "全部",
        character: "角色",
        stage: "舞台",
        image: "圖片",
        text: "文字",
        layer: "圖層",
        video: "影片",
        vfx: "氛圍特效",
        camera: "鏡頭",
        scene: "場景",
        sound: "聲音",
        data: "資料",
        flow: "流程",
        utils: "工具",
        custom: "自訂"
    },
    customCommandFallbackDetail: "自訂指令",
    customCommands: {
        title: "自訂指令",
        new: "新建指令",
        newName: "新指令",
        import: "匯入指令",
        importFile: "從檔案匯入",
        importClipboard: "從剪貼簿匯入",
        empty: "還沒有自訂指令",
        emptyHint: "把幾行指令儲存為一條自訂指令，在故事編輯器裡用 {trigger} 呼叫",
        search: "搜尋指令",
        noMatches: "沒有相符的指令",
        open: "開啟",
        copyAsText: "複製為文字",
        export: "匯出到檔案",
        delete: "刪除",
        deleteTitle: "刪除自訂指令",
        deleteMessage: "刪除「{name}」後，呼叫它的行將不再播放任何內容",
        missing: "這條自訂指令已被刪除",
        name: "名稱",
        description: "說明",
        descriptionPlaceholder: "在指令選單中顯示",
        noDescription: "暫無說明",
        nameProblem: {
            empty: "名稱無法為空",
            invalid: "名稱無法包含空格或 / @ # < > = 引號，也無法以數字開頭",
            taken: "專案中已有同名指令",
            builtin: "該名稱已是內建指令"
        },
        params: "參數",
        paramsEmpty: "在指令的值的位置寫 <參數名> 即可聲明參數，例如 xoffset=<力度>",
        paramDefault: "預設 {value}",
        paramRequired: "必填",
        clearDefault: "清除預設值",
        kind: {
            number: "數字",
            seconds: "秒數",
            boolean: "開關",
            enum: "選項",
            character: "角色",
            text: "文字",
            unknown: "未知"
        },
        rows: "指令",
        moveUp: "上移",
        moveDown: "下移",
        deleteRow: "刪除這一行",
        rowProblem: {
            incomplete: "這一行還不是完整的指令",
            notAllowed: "自訂指令中無法使用該指令",
            placement: "參數 {name} 必須單獨佔據一個值的位置",
            unsupported: "參數 {name} 所在的位置無法作為參數",
            noEffect: "參數 {name} 所在的位置無法按參數回放",
            mismatch: "參數 {name} 在其他行中是另一種類型",
            badName: "參數名 {name} 無法包含空格或特殊符號"
        },
        copied: "已複製到剪貼簿",
        copyFailed: "無法寫入剪貼簿",
        pasteFailed: "無法讀取剪貼簿",
        extractNothing: "沒有可儲存的指令",
        extractNothingDetail: "自訂指令只能包含舞台、聲音、等待和變數類指令",
        extractSkipped: {
            other: "已略過 {count} 行無法放進自訂指令的內容"
        }
    },
    pluginActionFallbackDetail: "外掛故事動作",
    pluginActionFailed: "無法新增“{name}”",
    pluginActionNoAnswer: "外掛沒有回應",
    command: {
        background: {
            label: "背景",
            detail: "設定場景背景圖片或顏色"
        },
        jump: {
            label: "跳轉",
            detail: "前往另一個場景，未帶「返回」時目前場景會被解除安裝"
        },
        wait: {
            label: "等待",
            detail: "等待數秒，或等待點擊"
        },
        nvl: {
            label: "NVL",
            detail: "區塊內台詞逐句累積在全螢幕面板上"
        },
        show: {
            label: "顯示",
            detail: "顯示角色、舞台物件，或資產庫中的圖片"
        },
        hide: {
            label: "隱藏",
            detail: "隱藏角色或舞台物件"
        },
        face: {
            label: "外觀",
            detail: "切換角色顯示的外觀：姿態、差分或表情"
        },
        motion: {
            label: "動作",
            detail: "設定由執行時繪製的角色迴圈播放的動作，直到另一行變更"
        },
        param: {
            label: "參數",
            detail: "設定由執行時繪製的角色模型上的一個數值參數"
        },
        skin: {
            label: "皮膚",
            detail: "設定由執行時繪製的角色所穿的皮膚"
        },
        rename: {
            label: "改名",
            detail: "改變角色說話時顯示的名字"
        },
        say: {
            label: "對白",
            detail: "寫一行對白"
        },
        image: {
            label: "圖片",
            detail: "在舞台上聲明圖片，由 /show 顯示"
        },
        text: {
            label: "文字",
            detail: "在舞台上聲明文字，由 /show 顯示"
        },
        vfx: {
            label: "氛圍特效",
            detail: "聲明全螢幕迴圈疊加（落花、雨雪、塵埃、光斑），由 /show 顯示"
        },
        layer: {
            label: "圖層",
            detail: "向本場景新增圖層"
        },
        swap: {
            label: "取代",
            detail: "取代物件的圖片或文字內容"
        },
        play: {
            label: "播放",
            detail: "播放資產庫中的影片，或再次播放影片"
        },
        front: {
            label: "置頂",
            detail: "將角色或舞台物件繪製在所在圖層的最前"
        },
        font: {
            label: "字型",
            detail: "修改文字字型大小或顏色"
        },
        bgm: {
            label: "背景音樂",
            detail: "設定背景音樂"
        },
        sound: {
            label: "音效",
            detail: "播放音效"
        },
        volume: {
            label: "音量",
            detail: "設定音量（預設 BGM）"
        },
        rate: {
            label: "倍速",
            detail: "設定播放速度（預設 BGM）"
        },
        stop: {
            label: "停止",
            detail: "停止聲音或影片（預設 BGM）"
        },
        pause: {
            label: "暫停",
            detail: "暫停聲音或影片（預設 BGM）"
        },
        resume: {
            label: "繼續",
            detail: "繼續播放聲音或影片（預設 BGM）"
        },
        mute: {
            label: "靜音",
            detail: "靜音（預設 BGM）"
        },
        unmute: {
            label: "取消靜音",
            detail: "取消靜音（預設 BGM）"
        },
        seek: {
            label: "跳轉進度",
            detail: "把影片跳到指定時間"
        },
        set: {
            label: "賦值",
            detail: "為變數賦值"
        },
        inc: {
            label: "增加",
            detail: "為數值變數加值"
        },
        dec: {
            label: "減少",
            detail: "為數值變數減值"
        },
        toggle: {
            label: "翻轉",
            detail: "翻轉真/假變數"
        },
        reset: {
            label: "重設",
            detail: "將物件恢復原樣：變數返回預設值，舞台物件恢復中性外觀"
        },
        declareLocal: {
            label: "場景變數",
            detail: "聲明僅本場景有效的變數"
        },
        if: {
            label: "條件",
            detail: "按條件分支",
            alias: "如果"
        },
        menu: {
            label: "選單",
            detail: "向玩家給出一組選項"
        },
        repeat: {
            label: "重複",
            detail: "按設定次數重複執行所含動作；按條件迴圈請用 /until"
        },
        until: {
            label: "直到",
            detail: "重複執行所含動作，直到條件成立；條件在每輪開始前檢查"
        },
        break: {
            label: "跳出",
            detail: "跳出本行所在的重複組"
        },
        parallel: {
            label: "並行",
            detail: "同時執行所含動作"
        },
        race: {
            label: "競速",
            detail: "全部執行，最先完成者結束"
        },
        sequence: {
            label: "順序",
            detail: "依次執行所含動作"
        },
        label: {
            label: "標籤",
            detail: "在本場景標記一個位置，供 /goto 跳轉"
        },
        goto: {
            label: "跳到標籤",
            detail: "把播放頭移到本場景的標籤，與 /jump 不同，場景不會重新啟動"
        },
        cut: {
            label: "截斷",
            detail: "讓某個變體的劇情在此行結束，其他變體中沒有這一行"
        },
        ending: {
            label: "結局",
            detail: "在此行結束劇情，並記錄玩家到達的結局"
        },
        quit: {
            label: "結束到頁面",
            detail: "在此行結束本次遊玩並顯示一個頁面，不記錄結局"
        },
        page: {
            label: "開啟頁面",
            detail: "在劇情上方開啟一個頁面，等它關閉後再繼續，可把頁面關閉時返回的結果寫入變數"
        },
        rumble: {
            label: "振動",
            detail: "使玩家的手柄振動，可選擇預設或分別設定兩側馬達"
        },
        input: {
            label: "輸入鎖定",
            detail: "鎖定或解除玩家輸入；鎖定期間點擊推進、推進鍵、自動播放與快進均無效，選項仍可選擇；須在下一句對白前解除"
        },
        waitInput: {
            label: "等待輸入",
            detail: "等待玩家執行一個輸入動作，可設定時限"
        },
        hold: {
            label: "長按",
            detail: "等待玩家按住一個輸入動作達到指定秒數"
        },
        mash: {
            label: "連按",
            detail: "等待玩家按下一個輸入動作達到指定次數"
        },
        blueprint: {
            label: "藍圖",
            detail: "執行故事動作藍圖"
        },
        transform: {
            label: "變換",
            detail: "移動、縮放、旋轉、遮罩、新增濾鏡或淡入淡出舞台上的任何物件，包括鏡頭"
        },
        note: {
            label: "備註",
            detail: "僅 Studio 可見的備註"
        }
    },
    containerHeader: {
        condition: "條件",
        if: "如果",
        elseIf: "否則如果",
        else: "否則",
        repeat: "重複",
        repeatUntil: "重複直到",
        parallel: "並行",
        race: "競速（最先完成者）",
        sequence: "依次執行",
        noWait: "不等待",
        nvl: "NVL",
        menu: "選單",
        option: "選項"
    },
    badge: {
        declare: {
            scene: "場景變數",
            saved: "存檔變數",
            persistent: "持久變數"
        },
        narration: "旁白",
        dialogue: "對白",
        choice: "選擇",
        choiceOption: "選項",
        background: "背景",
        character: "角色",
        audio: "音訊",
        variable: "變數",
        wait: "等待",
        image: "圖片",
        transform: "變換",
        displayable: "可顯示物件",
        text: "文字",
        layer: "圖層",
        video: "影片",
        vfx: "氛圍",
        nvl: "NVL",
        blueprint: "藍圖",
        plugin: "外掛",
        custom: "自訂指令",
        effect: "特效",
        camera: "鏡頭",
        control: "控制",
        label: "標籤",
        goto: "跳到標籤",
        break: "跳出",
        cut: "截中斷點",
        ending: "結局",
        quit: "結束到頁面",
        page: "頁面",
        rumble: "振動",
        input: "輸入",
        jump: "跳轉",
        note: "備註",
        invalid: "無效",
        empty: "空行"
    },
    emptyPlaceholder: {
        narration: "點擊輸入旁白",
        option: "點擊輸入選項文字",
        choice: "點擊輸入選擇提示",
        note: "點擊輸入備註",
        text: "點擊輸入文字",
        blank: "點擊輸入"
    },
    characterName: {
        unassigned: "未指定角色",
        unknown: "未知角色"
    },
    describe: {
        narration: "旁白",
        dialogue: "對白",
        choice: "選擇",
        option: "選項",
        setBackground: "設定背景 {value}",
        missingAsset: "資產遺失",
        unassigned: "未指定",
        characterFallback: "角色",
        charOp: {
            enter: "登場",
            move: "移動",
            exit: "退場",
            expression: "表情",
            setName: "改名",
            setMotion: "動作",
            setSkin: "皮膚",
            setParams: "參數"
        },
        waitDuration: "等待 {seconds} 秒",
        waitClick: "等待點擊",
        unnamed: "未命名",
        puppetNone: "無",
        targetFallback: "目標",
        image: "{operation} 圖片 {name}",
        text: "{operation} 文字 {name}",
        layer: "{operation} 圖層 {name}",
        layerZIndex: "圖層 {name} 層級改為 {z}",
        video: "{operation} 影片 {name}",
        vfx: "{operation} 氛圍特效 {name}",
        nvl: "NVL 塊",
        blueprint: "藍圖",
        blueprintNamed: "藍圖 {name}",
        pluginAction: "外掛動作",
        cameraOp: {
            transform: "鏡頭",
            look: "色調",
            motion: "運鏡",
            reset: "重設鏡頭"
        },
        condition: "條件",
        branch: "{branch}分支",
        label: "標籤 {name}",
        goto: "跳到 {name}",
        break: "跳出迴圈",
        cut: "{name} 在此結束",
        cutUnknown: "截中斷點",
        ending: "結局 {name}",
        quit: "結束到 {page}",
        page: "開啟 {page}",
        pageUnset: "開啟頁面",
        rumble: "振動：{shape}",
        rumbleStop: "停止振動",
        inputLock: "鎖定玩家輸入",
        inputUnlock: "解除輸入鎖定",
        inputActionNamed: "「{name}」",
        inputAnyAction: "任意輸入",
        inputActionUnknown: "輸入動作",
        inputActionNotFound: "未知輸入動作",
        inputWait: "等待{action}",
        inputHold: "按住{action} {seconds} 秒",
        inputMash: "連按{action} {count} 次",
        quitUnset: "結束到頁面",
        jump: "跳轉 {scene}",
        note: "備註",
        invalid: "無效指令",
        empty: "空行",
        sceneUnassigned: "未指定",
        sceneUnknown: "未知場景",
        variableFallback: "變數",
        savedVariable: "存檔變數",
        persistent: "持久"
    },
    quickParam: {
        waitLabel: "等待",
        jumpLabel: "跳轉到"
    },
    lens: {
        toLens: "時間線視圖",
        toList: "清單視圖"
    },
    rowMenu: {
        insertAbove: "在上方插入",
        insertBelow: "在下方插入",
        duplicate: "建立副本",
        copy: "複製",
        cut: "剪下",
        indent: "縮進",
        outdent: "取消縮進",
        disable: "停用",
        saveAsCommand: "儲存為自訂指令",
        enable: "啟用",
        bindSpeaker: {
            one: "關聯 {count} 行的說話人",
            other: "關聯 {count} 行的說話人"
        },
        playFromHere: "從此行播放",
        moveToScene: "移動到場景",
        splitScene: "在此分割場景…",
        mergeWithNext: "與下一個場景合併",
        mergeIntoPrevious: "合併到上一個場景",
        changeSpeaker: "變更說話人",
        speakerNameOnly: "{name}（僅名稱）",
        openInspector: "開啟屬性編輯器",
        editAsText: "以文字形式編輯",
        delete: "刪除"
    },
    history: {
        deleteScene: "刪除場景 {name}",
        deleteChapter: "刪除章節 {name}",
        renameChapter: "重新命名章節 {name}",
        deleteStory: "刪除故事 {name}",
        deleteAnimation: "刪除動效 {name}",
        moveScene: "移動場景 {name}",
        moveChapter: "移動章節 {name}"
    },
    structuralOps: {
        moveRows: {
            done: {
                other: "已將 {count} 行移動到 {scene}"
            },
            refused: "未完成：相關場景或行已發生變化"
        },
        splitScene: {
            title: "分割場景",
            description: "從此行到末尾的行歸入該場景",
            placeholder: "輸入場景名稱",
            namePattern: "{name} {index}",
            done: {
                other: "已將 {count} 行移動到 {scene}"
            },
            jumpAdded: "已新增跳轉",
            refused: "該行之後的行仍然依賴此前的內容",
            refusedDetail: "該行之後仍在使用：{names}"
        },
        mergeScenes: {
            confirm: "將“{merged}”合併到“{surviving}”？",
            detail: {
                other: "其中 {count} 行將移到 {surviving} 的末尾"
            },
            done: {
                other: "已將 {count} 行合併到 {scene}"
            },
            refused: "“{name}”仍被其他位置引用",
            refusedDetail: "引用位置：{referrers}",
            referrerJump: "{scene} · 第 {row} 行",
            referrerEntryScene: "故事的入口場景",
            noNeighbour: "沒有可合併的場景"
        },
        speaker: {
            done: {
                other: "已變更 {count} 行的說話人"
            }
        }
    },
    keybindings: {
        find: "尋找和取代",
        deleteRows: "刪除選取的故事行",
        deleteRowsConfirm: "刪除選取的故事行（多選時需確認）",
        foldRow: "摺疊選取的容器行",
        unfoldRow: "展開選取的容器行",
        undo: "復原故事場景編輯",
        redo: "重做故事場景編輯",
        editRow: "編輯目前行（或開啟其屬性編輯器）",
        editRowAsText: "以文字形式編輯目前行",
        closeInspector: "關閉屬性編輯器",
        insertRow: "在目前行下方插入新的故事行",
        indent: "增加選取故事行的縮進",
        outdent: "減少選取故事行的縮進",
        selectAll: "選取所有可見的故事行",
        duplicateRows: "建立選取故事行的副本",
        moveSelectionDown: "向下移動故事行選擇",
        moveSelectionUp: "向上移動故事行選擇",
        extendSelectionDown: "向下擴充故事行選擇",
        extendSelectionUp: "向上擴充故事行選擇",
        moveRowDown: "將選取的故事行下移",
        moveRowUp: "將選取的故事行上移",
        selectFirst: "選取第一行故事行",
        selectLast: "選取最後一行故事行",
        pageDown: "向下翻頁移動故事行選擇",
        pageUp: "向上翻頁移動故事行選擇"
    }
} satisfies LocaleNamespace<"story">;
