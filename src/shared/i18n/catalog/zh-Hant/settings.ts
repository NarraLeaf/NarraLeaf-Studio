import type { LocaleNamespace } from "../types";

export const settings = {
    title: "設定",
    searchPlaceholder: "搜尋設定…",
    loading: "正在載入設定…",
    noResults: "沒有相符的設定",
    empty: "暫無可用設定",
    noneExposed: "該分區沒有可設定的設定",
    invalidValue: "輸入有效的值",
    persistFailed: "儲存設定失敗",
    resetToDefault: "恢復預設值",
    customColor: "自訂顏色…",
    actionDone: "已完成",
    source: {
        official: "官方源",
        noMirror: "不使用鏡像",
        chinaMirror: "中國鏡像",
        customPlaceholder: "自訂位址"
    },
    fontPicker: {
        searchPlaceholder: "搜尋字型…",
        presets: "預設",
        installed: "本機字型",
        sample: "AaBb 字型",
        noMatches: "沒有相符的字型",
        loading: "正在讀取本機已安裝的字型…",
        unavailable: "目前版本不支援列舉系統字型，可使用預設字型",
        denied: "無法讀取系統字型。將視窗置於前台後重試",
        failed: "讀取本機字型失敗：{message}",
        notInstalled: "未安裝"
    },
    groups: {
        update: "更新",
        story: "故事編輯器",
        spellcheck: "拼寫檢查",
        snapshots: "場景快照",
        textEditor: "文字編輯器",
        blueprint: "藍圖",
        editorTabs: "標籤與視窗",
        cacheAndLogs: "快取與記錄",
        reset: "還原"
    },
    categories: {
        general: {
            label: "常規",
            description: "應用程式預設項、語言與通知"
        },
        appearance: {
            label: "外觀",
            description: "介面主題、強調色與動效偏好"
        },
        editor: {
            label: "編輯器",
            description: "字型渲染、行號、自動換行與佈局預設值"
        },
        workspace: {
            label: "工作區",
            description: "啟動行為、工作區歷史與自動儲存"
        },
        performance: {
            label: "效能",
            description: "Studio 的本機資源佔用與等待策略"
        },
        shortcuts: {
            label: "快速鍵",
            description: "Studio 中各條命令綁定的按鍵"
        },
        versionControl: {
            label: "版本控制",
            description: "提交版本的記錄頻率，以及版本記錄所用的署名"
        },
        servers: {
            label: "NarraLeaf Team",
            description: "本安裝已登入的 NarraLeaf Team 伺服器，以及登入所用的帳號"
        },
        network: {
            label: "網路",
            description: "Studio 下載外掛、範本與建置工具的來源"
        },
        agent: {
            label: "Agent 接入",
            description: "允許 AI Agent 通過 MCP 連線 Studio，並編輯目前開啟的專案"
        },
        data: {
            label: "資料",
            description: "快取檔案、還原偏好設定，以及在裝置之間遷移"
        }
    },
    items: {
        language: {
            label: "語言",
            description: "Studio 介面的顯示語言"
        },
        developerMode: {
            label: "開發者選項",
            description: "右鍵選單中增加一組操作，用於複製所選物件的 ID；藍圖的新增節點選單顯示每個節點的類型 ID"
        },
        screenEffectThreads: {
            label: "螢幕效果的執行緒數",
            description: "編碼器執行時用多少個執行緒畫影格。自動模式根據本機設定選擇",
            options: {
                auto: "自動"
            }
        },
        screenEffectQuality: {
            label: "開發模式中的螢幕效果",
            description: "預覽與建置僅使用最終畫質。選擇草稿時，每條特效烘焙兩次：立即一次，首次執行時再一次",
            options: {
                draft: "草稿",
                final: "最終畫質"
            }
        },
        confirmQuit: {
            label: "在使用 ⌘Q 結束時二次確認",
            description: "需連按兩次 ⌘Q 結束"
        },
        themeMode: {
            label: "主題",
            description: "Studio 介面的配色主題",
            options: {
                auto: "跟隨系統",
                light: "亮色",
                dark: "暗色"
            }
        },
        windowIcon: {
            label: "應用程式圖示",
            description: "Studio 在任務欄與通知區域顯示的圖示。桌面與開始選單的快捷方式仍使用安裝時的圖示",
            descriptionMac: "Studio 執行時在 Dock 中顯示的圖示。Finder 與啟動台仍使用安裝時的圖示",
            options: {
                narra: "Narra",
                leafWhite: "白底葉子",
                leaf: "葉子"
            },
            unsupportedPlatform: "此選項不適用於此作業系統"
        },
        accentColor: {
            label: "強調色",
            description: "選取項、焦點框和主要按鈕所用的顏色",
            options: {
                teal: "葉青",
                sky: "天藍",
                indigo: "靛藍",
                rose: "玫瑰",
                slate: "石板"
            }
        },
        uiFontFamily: {
            label: "介面字型",
            description: "Studio 介面使用的字型，可從本機已安裝的字型中選擇"
        },
        tooltipDelay: {
            label: "提示延遲",
            description: "游標懸停後顯示提示的延遲。同一工具列內僅首條提示需要等待"
        },
        reduceMotion: {
            label: "減少動效",
            description: "關閉 Studio 介面中的動畫轉場，不影響遊戲本身的動畫"
        },
        zoomPercent: {
            label: "介面縮放",
            description: "Studio 介面的縮放比例（{min}%-{max}%）"
        },
        editorFontSize: {
            label: "故事編輯器字型大小",
            description: "場景編輯器中故事文字的字型大小（{min}-{max}）"
        },
        editorFontFamily: {
            label: "故事編輯器字型",
            description: "場景編輯器中故事文字使用的字型，可從本機已安裝的字型中選擇",
            options: {
                default: "預設",
                sansSerif: "無襯線",
                serif: "襯線",
                monospace: "等寬"
            }
        },
        maxActiveEditors: {
            label: "最大活動編輯器數",
            description: "同時保持載入並保留捲動位置與焦點的編輯器標籤數（{min}-{max}）；其餘標籤在重新開啟時重新載入"
        },
        blueprintDragConnectExecOutput: {
            label: "從執行輸出引腳拖曳建立節點",
            description: "拖到空白畫布後鬆開即可選擇節點，該節點接在此引腳之後"
        },
        blueprintDragConnectDataOutput: {
            label: "從資料輸出引腳拖曳建立節點",
            description: "拖到空白畫布後鬆開即可選擇節點，選單只列出接受該資料類型的節點"
        },
        blueprintDragConnectInput: {
            label: "從輸入引腳拖曳建立節點",
            description: "拖到空白畫布後鬆開即可選擇節點，該節點的輸出連到此引腳"
        },
        slashAtAlias: {
            label: "用「@」開啟動作建立",
            description: "以防中文輸入法的「/」與「、」衝突"
        },
        localizedCommands: {
            label: "指令跟隨介面語言",
            description: "關閉後，動作建立中的指令名、參數名與取值保持英文；無論顯示哪種語言，英文寫法始終可用"
        },
        hideParamNames: {
            label: "指令只顯示參數值",
            description: "更緊湊地顯示行內指令"
        },
        storyRowHighlight: {
            label: "高亮故事行",
            description: "給其中一類行加一層底色，使其與其餘行區分開",
            options: {
                none: "不高亮",
                script: "高亮對白行",
                command: "高亮指令行"
            }
        },
        characterListGrouping: {
            label: "角色清單",
            description: "選擇角色時，角色清單的排列方式",
            options: {
                grouped: "按群組顯示角色",
                all: "顯示所有角色"
            }
        },
        groupSubmenus: {
            label: "群組顯示為子選單",
            description: "候選選單中，角色群組與資產資料夾各收為一項，其中的內容在旁邊一列列出"
        },
        dictionaries: {
            label: "拼寫詞典"
        },
        spellcheckLanguage: {
            label: "拼寫檢查語言",
            description: "在故事正文中標出拼寫錯誤。譯文一律不檢查",
            noDictionary: "尚未安裝本專案所用語言的拼寫詞典",
            options: {
                followProject: "跟隨專案語言",
                off: "不檢查拼寫"
            }
        },
        detachedEditorOnClose: {
            label: "獨立編輯器關閉視窗後的行為",
            description: "在獨立視窗中開啟的編輯器，關窗後回到工作區或隨視窗一同關閉",
            options: {
                restoreTab: "回到工作區",
                close: "關閉編輯器"
            }
        },
        editorLineNumbers: {
            label: "顯示行號",
            description: "用於從資產庫開啟檔案的內建文字編輯器"
        },
        editorSoftWrap: {
            label: "長行自動換行",
            description: "內建文字編輯器將長行自動換行，而非橫向捲動"
        },
        recentProjectsLimit: {
            label: "保留的最近專案數",
            description: "主頁與「開啟最近的專案」選單各自保留的條數"
        },
        electronMirror: {
            label: "Electron 下載鏡像",
            description: "下載 Electron 所用的鏡像位址"
        },
        electronBuilderBinariesMirror: {
            label: "建置工具下載鏡像",
            description: "建置時下載安裝程式工具（NSIS、AppImage、程式碼簽章輔助程式）所用的鏡像位址"
        },
        zigMirror: {
            label: "編譯工具鏈下載鏡像",
            description: "建置時下載編譯工具鏈所用的鏡像位址"
        },
        downloadRewrites: {
            label: "下載位址取代"
        },
        useSystemProxy: {
            label: "使用系統 Proxy 設定",
            description: "Studio 的下載通過作業系統中設定的 Proxy 連線"
        },
        storeSource: {
            label: "商店下載源",
            description: "外掛商店、範本商店與拼寫詞典的下載伺服器。選擇自動時同時連線 GitHub 與 GitCode，使用先回應的一個",
            options: {
                auto: "自動",
                gitcode: "GitCode（中國大陸）",
                custom: "自訂"
            },
            customOnly: "商店下載源為「自訂」時使用"
        },
        pluginRegistryUrl: {
            label: "外掛註冊表位址",
            description: "外掛商店索引的來源位址"
        },
        uiTemplateRegistryUrl: {
            label: "介面範本註冊表位址",
            description: "範本商店索引的來源位址"
        },
        autoSnapshotEnabled: {
            label: "場景自動快照",
            description: "按固定間隔為有改動的場景儲存副本，可在「場景歷史」面板中查看"
        },
        autoSnapshotInterval: {
            label: "自動快照間隔",
            description: "自首次未記錄的改動起，經過該時長後儲存快照"
        },
        autoSnapshotKeep: {
            label: "保留的近期自動快照數",
            description: "按場景計算；更早的自動快照每天保留一份、保留兩周，手動快照不會被清理"
        },
        checkpointInterval: {
            label: "自動檢查點間隔",
            description: "相鄰檢查點的時間間隔，僅在確有改動時記錄；設為 0 表示關閉"
        },
        checkpointOnClose: {
            label: "關閉工作區時記錄檢查點",
            description: "關閉視窗時記錄一次，與上述間隔相互獨立"
        },
        quitCheckpointTimeout: {
            label: "結束時記錄檢查點的時限",
            description: "結束時為所有開啟的專案記錄檢查點，超出該時限的專案不記錄；設為 0 則結束時不記錄"
        },
        projectDefaultAuthor: {
            label: "新建專案的預設作者",
            description: "建立專案時預填作者，為空時作者欄留空；已有專案保持不變"
        },
        versionControlAuthor: {
            label: "作者名",
            description: "在未連線伺服器的專案上記錄，為空時記為 NarraLeaf Studio"
        },
        versionControlAuthorEmail: {
            label: "作者郵箱",
            description: "在未連線伺服器的專案上與作者名一起記錄，形如「作者名 <郵箱>」，為空時不記錄郵箱位址"
        },
        confirmBeforeClose: {
            label: "關閉工作區時彈出提示",
            description: "關閉工作區視窗時先詢問確認"
        },
        closeShowsLauncher: {
            label: "關閉工作區後顯示啟動器",
            description: "關閉此項時，關閉工作區視窗後不顯示啟動器，NarraLeaf Studio 在後台繼續執行"
        },
        reopenLastProject: {
            label: "啟動時開啟上次的專案",
            description: "開啟上次所在的專案，而不是停在啟動器"
        },
        maximizeOnOpen: {
            label: "工作區以最大化開啟",
            description: "工作區視窗開啟時鋪滿螢幕；在視窗內切換專案時，保留原視窗的位置和大小"
        },
        dashboardOnOpen: {
            label: "預設顯示專案儀表板",
            description: "對尚未單獨設定過的專案生效，各專案可自行覆寫"
        },
        clearAllStats: {
            label: "清空所有統計資料",
            description: "清除所有專案的寫作歷史、活躍時長和建置歷史；從專案內容統計得出的數字不受影響",
            action: "清空",
            confirm: "確認清空"
        },
        statusBarVisible: {
            label: "顯示狀態列",
            description: "工作區底部的狀態列"
        },
        menuBarMode: {
            label: "主選單",
            description: "標題列中「檔案」「幫助」以及各面板選單的位置",
            unsupportedPlatform: "在 macOS 上，這些選單位於系統選單列"
        },
        teamAvatarVisible: {
            label: "顯示 Team 頭像",
            description: "專案連線到 Team 伺服器時，在標題列顯示你的 Team 帳號頭像",
            noServer: "連線到 Team 伺服器後可用"
        },
        teamLatencyVisible: {
            label: "顯示 Team 伺服器延遲",
            description: "在狀態列的伺服器名稱旁顯示到 Team 伺服器的往返延遲"
        },
        titleBarSearchVisible: {
            label: "顯示標題列搜尋框",
            description: "標題列中間的搜尋框"
        },
        backgroundImage: {
            label: "自訂背景圖",
            description: "在工作區背後顯示指定的圖片",
            action: "設定…",
            needsWorkspace: "開啟工作區後才能設定背景圖"
        },
        keybindings: {
            label: "快速鍵"
        },
        agentAccess: {
            label: "MCP 端點"
        },
        agentFollow: {
            label: "跟隨 Agent 的修改",
            description: "Agent 每次修改時開啟對應的頁面、場景或藍圖，切到前台並標出改動"
        },
        projectTrust: {
            label: "受信任的專案",
            description: "非 Studio 建立的專案，以及它們是否可以執行"
        },
        cacheInventory: {
            label: "快取檔案"
        },
        openLogsFolder: {
            label: "Studio 的記錄檔",
            description: "Studio 執行期間寫下的記錄。在檔案管理器中開啟該資料夾",
            action: "開啟資料夾"
        },
        servers: {
            label: "伺服器"
        },
        teamMachineLabel: {
            label: "本機名稱",
            description: "會與帳號一同顯示給協作者。為空時使用主機名"
        },
        teamProjectsPlacement: {
            label: "團隊專案顯示位置",
            description: "Team 伺服器上的專案在啟動器中的顯示位置",
            options: {
                projects: "顯示在專案清單",
                team: "顯示在 Team 頁面"
            }
        },
        settingsTransfer: {
            label: "在裝置之間遷移設定"
        },
        resetWorkspaceLayout: {
            label: "還原工作區佈局",
            description: "把面板、側邊欄和已開啟的編輯器標籤恢復為初始狀態；專案內容不受影響",
            action: "還原",
            confirm: "還原佈局"
        },
        resetAllPreferences: {
            label: "全部恢復預設值",
            description: "把所有設定恢復為預設值；專案、專案歷史和統計資料不受影響",
            action: "恢復",
            confirm: "全部恢復"
        }
    },
    dictionaries: {
        loading: "正在載入…",
        remove: "移除",
        browse: "查看可用詞典",
        refresh: "重新取得",
        browsing: "正在載入…",
        download: "下載",
        update: "更新",
        downloading: "正在下載…",
        failed: "無法取得詞典清單。檢查設定中的網路策略",
        removeFailed: "無法刪除該詞典，請重試",
        installed: {
            title: "已安裝",
            emptyTitle: "尚未安裝詞典"
        },
        available: {
            title: "可下載",
            prompt: "尚未取得詞典清單",
            none: "可用詞典已全部安裝"
        }
    },
    servers: {
        empty: "尚未新增伺服器",
        openAdd: "新增伺服器",
        add: "新增",
        adding: "正在新增…",
        cancel: "取消",
        continue: "繼續",
        checking: "正在檢查…",
        done: "完成",
        signOut: "結束登入",
        usedBy: "使用此登入的專案：{projects}",
        unused: "尚無專案使用此登入",
        signOutBlocked: "請先關閉使用此伺服器的專案：{projects}",
        signOutConfirm: "確認結束",
        signOutWarning: "結束後，{projects} 將無法與該伺服器同步，需重新登入",
        signOutWarningUnused: "結束後需重新登入才能存取該伺服器",
        signOutFailed: "結束登入失敗，請重試",
        signIn: "登入",
        signingIn: "正在登入…",
        addressLabel: "伺服器位址",
        addressPlaceholder: "nlteam://studio.example.lan:54080",
        reached: "{address} 上的伺服器是 {name}",
        changeAddress: "變更位址",
        replaces: "本機已在該伺服器以 {name} 的身份登入，繼續登入將取代該帳號",
        tokenLabel: "存取權杖",
        tokenPlaceholder: "貼上存取權杖",
        hint: "存取權杖由伺服器管理員簽發",
        usernameLabel: "使用者名稱",
        passwordLabel: "密碼",
        useToken: "改用存取權杖",
        usePassword: "改用使用者名稱和密碼",
        useBrowser: "改用瀏覽器登入",
        useDevice: "改用裝置碼登入",
        otherMethods: "其他登入方式",
        browserCallback: {
            done: "我已完成登入",
            label: "回呼位址",
            hint: "如果瀏覽器沒有自動返回，請複製瀏覽器位址欄中的完整位址並貼上到此處",
            mismatch: "該位址不是本次登入的回呼位址",
            gone: "本次登入已結束，請重新登入"
        },
        browserLead: "將在瀏覽器中開啟 {name} 的登入頁，登入並授權後會自動返回此處",
        browserSignIn: "在瀏覽器中登入",
        browserWaiting: "請在瀏覽器中完成登入…",
        deviceLead: "適合瀏覽器無法回到 Studio 的情況（遠端桌面、其他裝置上的瀏覽器）。會顯示一個代碼，在 {name} 的頁面上輸入它並允許即可",
        deviceSignIn: "取得裝置碼",
        deviceWaiting: "等待在瀏覽器中確認…",
        deviceCode: "在 {url} 輸入此代碼：",
        deviceOpened: "已嘗試在瀏覽器中開啟該頁面；也可以在任何裝置上手動開啟",
        browserProblems: {
            denied: "已在瀏覽器中拒絕授權",
            timeout: "等待瀏覽器登入逾時，請重試",
            refused: "伺服器沒有接受這次登入，請重試",
            unreachable: "無法連線伺服器",
            unknown: "瀏覽器登入沒有完成"
        },
        signInRefused: "伺服器未接受該使用者名稱和密碼",
        signInUnavailable: "本機無法使用密碼登入",
        codeLabel: "驗證碼",
        codeLead: "該帳號還需要驗證器應用程式裡的 6 位驗證碼",
        signInBadCode: "驗證碼不對，請輸入驗證器裡目前顯示的那一個",
        signInNeedsEnrollment: "伺服器要求兩步驗證，請先在網頁主控台的“安全”裡設定好，再回來登入",
        noAccount: "{name} 不簽發帳號，無法新增。請向其管理員索取帳號",
        joined: {
            title: "已新增伺服器",
            signedInAs: "已以 {name} 的身份登入",
            projects: {
                other: "{count} 個專案"
            }
        },
        probe: {
            unreachable: "該位址沒有回應",
            notAServer: "該位址有回應，但不是 NarraLeaf Team 伺服器",
            notAnAddress: "這不是伺服器位址，伺服器位址以 nlteam:// 開頭",
            untrusted: "該位址的伺服器未被信任",
            failed: "無法檢查該位址"
        },
        problems: {
            scheme: "登入位址必須以 https:// 或 ucs-auth:// 開頭",
            token: "該文字不是此伺服器簽發的權杖",
            address: "該權杖未寫明登入位址",
            server: "該權杖未寫明對應的伺服器",
            certificate: "本機不信任該位址出示的憑證",
            unreachable: "該位址沒有回應",
            refused: "伺服器拒絕了該權杖，可能已過期或已被作廢",
            unknown: "無法新增該伺服器"
        }
    },
    agent: {
        loading: "正在讀取…",
        enable: "允許 Agent 連線",
        enableHint: "在本機提供 MCP 端點，供 Claude Code、opencode 等 AI Agent 使用",
        allowWrites: "允許 Agent 修改專案",
        allowWritesHint: "關閉時 Agent 只能讀取專案，所有修改操作都會被拒絕",
        fullAccess: "允許 Agent 完全存取",
        fullAccessHint: "Agent 可修改專案，並可不經詢問讀取任意資料夾，Studio 自身的資料夾、整個主資料夾和磁碟根目錄除外",
        enableSetByLaunch: "開發模式下由啟動參數 --agent 決定",
        port: "端點連接埠",
        portSetByLaunch: "開發模式下由啟動參數 --agent-port 決定",
        portHint: "修改後立即生效，此前設定的客戶端需重新複製連線設定",
        portInvalid: "連接埠須為 {min} 到 {max} 之間的整數",
        portInUse: "連接埠 {port} 已被其他程式佔用",
        portReserved: "連接埠 {port} 已被系統保留",
        endpoint: "端點位址",
        running: "執行中",
        portMoved: "端點已改用連接埠 {port}，此前設定的客戶端需重新複製連線設定",
        copyAddress: "複製位址",
        stopped: "未執行",
        failed: "無法啟動：{message}",
        token: "存取權杖",
        tokenHint: "每個請求都必須攜帶該權杖，複製的設定中已包含",
        copyToken: "複製權杖",
        regenerate: "重新生成存取權杖",
        regenerateHint: "使用目前權杖設定的客戶端將無法再連線",
        regenerateAction: "重新生成",
        copied: "已複製",
        importRoots: "允許 Agent 匯入的資料夾",
        importRootsHint: "專案資料夾內的檔案始終允許匯入，Agent 需要讀取其他資料夾時 Studio 會先徵得同意並將其新增到此處",
        importRootsEmpty: "暫無其他資料夾",
        addFolder: "新增資料夾…",
        removeFolder: "移除",
        pluginTools: "外掛工具",
        pluginToolsHint: "已啟用外掛向 Agent 提供的工具，在此關閉的外掛不會向 Agent 列出其工具，呼叫也會被拒絕",
        pluginToolsEmpty: "沒有已啟用的外掛提供 Agent 工具",
        pluginToolsCount: "{tools} 個工具，其中 {writes} 個可修改專案",
        pluginToolsAllow: "允許 {plugin} 的 Agent 工具",
        guide: {
            app: "Agent 應用程式",
            appHint: "下方的連線設定與 Agent Skill 適用於所選應用程式",
            other: "其他",
            connection: "連線設定",
            offHint: "開啟「允許 Agent 連線」後可用",
            runCommand: "在終端機中執行",
            mergeInto: "合併到 {file}",
            claudeDesktop: "合併到 claude_desktop_config.json（Claude 的 Settings ▸ Developer ▸ Edit Config），然後重新啟動 Claude",
            otherClient: "Streamable HTTP 傳輸，在客戶端的 MCP 設定中填寫該位址與請求頭",
            skill: "Agent Skill",
            skillFolder: "安裝到 {path}，已有的其他 Skill 保持不變",
            skillInstall: "安裝 Agent Skill",
            skillReinstall: "重新安裝",
            skillInstalled: "已安裝到 {path}",
            skillUpload: "儲存為 zip 檔案，在 Claude 的 Settings ▸ Capabilities ▸ Skills 中上傳",
            skillSave: "儲存 zip 檔案…",
            skillSaved: "已儲存到 {path}",
            skillServed: "其他應用程式通過 Studio 的 MCP 服務讀取同一份指南",
            skillExport: "匯出 Agent Skill…",
            skillExported: "已匯出到 {path}",
            copyFailed: "無法複製連線設定：{error}",
            installFailed: "無法安裝 Agent Skill：{error}",
            saveFailed: "無法儲存 Agent Skill：{error}",
            exportFailed: "無法匯出 Agent Skill：{error}"
        }
    },
    data: {
        projectTrust: {
            loading: "讀取中…",
            empty: "暫無專案",
            waiting: "等待處理",
            granted: "已信任",
            trust: "信任",
            revoke: "取消信任",
            delete: "從清單中移除",
            revokeConfirm: "確認取消信任",
            deleteConfirm: "確認移除",
            failed: "操作失敗，請重試",
            loadFailed: "無法讀取受信任專案清單",
            deleteCovered: "位於已信任的專案內，無法移除",
            reloadNote: "已開啟的專案在信任狀態變更時重新載入",
            origin: {
                package: "來自專案包",
                remote: "來自遠端源",
                opened: "從資料夾開啟",
                created: "由 Studio 建立",
                recent: "此前開啟過",
                commandLine: "來自命令行"
            }
        },
        cache: {
            measuring: "正在統計…",
            unavailable: "無法讀取",
            clear: "清理",
            clearAll: "全部清理",
            clearAllConfirm: "確認清理 {size}",
            clearFailed: "清理失敗，部分檔案可能正在使用",
            refresh: "重新統計",
            freed: "已釋放 {size}",
            buckets: {
                electronBuilder: {
                    label: "遊戲建置工具",
                    description: "建置時下載的 Electron 與安裝器工具"
                },
                buildDependencies: {
                    label: "外掛建置檔案",
                    description: "外掛為打包進遊戲而下載的壓縮檔"
                },
                toolchains: {
                    label: "編譯工具鏈",
                    description: "建置時下載的編譯器，下次需要時會重新下載"
                },
                puppetRuntimes: {
                    label: "模型執行時源檔案",
                    description: "建置角色模型執行時解壓縮的 SDK 包，下次建置時會重新解壓縮"
                },
                browser: {
                    label: "介面快取",
                    description: "介面為加快下次啟動而保留的資料"
                },
                pluginIcons: {
                    label: "外掛商店縮略圖",
                    description: "下次開啟商店會重新下載"
                },
                uiTemplatePosters: {
                    label: "範本商店封面",
                    description: "下次開啟商店時會重新下載"
                },
                spellcheckDictionaries: {
                    label: "拼寫詞典",
                    description: "為拼寫檢查下載的詞表。專案自身的詞條不在此處"
                },
                optimizedImages: {
                    label: "建置重編碼圖像",
                    description: "建置時重新編碼的圖像。下次建置會重新生成"
                },
                compressedMedia: {
                    label: "建置重編碼音影片",
                    description: "建置時重新編碼的音訊與影片。下次建置會重新生成"
                },
                psdImports: {
                    label: "PSD 匯入殘留",
                    description: "匯入 PSD 時寫下的分層圖片"
                },
                payloadReaders: {
                    label: "受保護建置的讀取器",
                    description: "匯出修補程式或 DLC 時從啟用資產保護的建置中複製的讀取器，下次匯出時會重新複製"
                },
                logs: {
                    label: "記錄",
                    description: "匯出診斷檔案時使用的記錄"
                }
            }
        }
    },
    transfer: {
        export: "匯出…",
        import: "匯入…",
        apply: "套用",
        exportHint: "將設定寫入一個純 JSON 檔案；工作區背景圖、提交版本的署名、最近專案、統計資料與視窗佈局僅保留在本機",
        exported: "已儲存到 {path}",
        imported: {
            other: "已套用 {count} 項設定"
        },
        exportFailed: "設定儲存失敗",
        importFailed: "無法讀取該檔案",
        planSummary: "{change} 項將變更，{same} 項已相同，{skipped} 項略過",
        skippedUnknown: "{key}：目前版本的 Studio 不支援此設定",
        skippedInvalid: "{key}：{reason}",
        skippedKept: "{key}：保留本機的設定",
        team: {
            hint: "已登入 Team 時，可以把這些設定備份到伺服器；換電腦後登入同一個帳號即可恢復",
            server: "Team 伺服器",
            backup: "備份到 Team",
            backupConfirmTitle: "備份到 {server}",
            backupConfirmMessage: "伺服器上該帳號已有的設定備份會被本機目前的設定取代",
            backupConfirmAction: "取代備份",
            restore: "從 Team 恢復…",
            backedUp: "已備份到 {server}",
            nothingKept: "{server} 上還沒有該帳號的設定備份",
            signedOut: "沒有登入該伺服器，或者登入已失效，請重新登入",
            forbidden: "管理員沒有為該帳號開啟設定同步",
            forbiddenUpload: "管理員設定為只能恢復，無法上傳新的設定",
            tooLarge: "設定檔案超過了伺服器允許的大小",
            unsupported: "該伺服器的版本還不支援儲存 Studio 設定",
            unreachable: "連線不上伺服器",
            failed: "伺服器拒絕了這次操作"
        }
    },
    network: {
        test: "測試",
        probing: "正在檢查…",
        probeAnswered: "該位址返回 {status}",
        probeNoAnswer: "沒有回應：{error}",
        probeFailed: "檢查未能執行",
        rewrites: {
            hint: "部分下載位址來自目錄檔案而非上述設定，例如外掛的安裝包；此處的規則取代這類位址的開頭部分",
            empty: "沒有取代規則，下載使用位址原文",
            add: "新增規則",
            remove: "刪除該規則",
            enabled: "啟用該規則",
            fromPlaceholder: "https://github.com/",
            toPlaceholder: "https://your-mirror.example/gh/"
        }
    }
} satisfies LocaleNamespace<"settings">;
