import type { LocaleNamespace } from "../types";

export const wizard = {
    appTitle: "新增專案",
    versionControlFailed: "專案已建立，但版本控制未能啟用：{error}",
    openCreatedProject: "開啟專案",
    cancelConfirm: {
        title: "放棄新增專案",
        message: "已填寫的內容不會保留",
        confirm: "放棄"
    },
    steps: {
        origin: "來源",
        project: "專案",
        stage: "舞台",
        review: "確認",
        source: "位址",
        clone: "複製",
        import: "匯入",
        template: "範本"
    },
    nav: {
        createProject: "建立專案",
        creating: "正在建立…",
        cloneProject: "開始複製",
        cloning: "正在複製…",
        pickTemplate: "選擇一個範本以繼續",
        importProject: "開始匯入",
        importing: "正在匯入…"
    },
    error: {
        closeError: "關閉錯誤提示",
        listSeparator: "；"
    },
    fields: {
        appId: "應用程式 ID",
        author: "作者",
        location: "位置",
        scriptLocale: "劇本語言",
        stageSize: "舞台尺寸",
        version: "專案版本",
        versionControl: "版本控制",
        website: "主頁"
    },
    origin: {
        create: {
            label: "新建專案",
            description: "從範本建立"
        },
        import: {
            label: "匯入 .nlspkg",
            description: "解包已匯出的專案檔案",
            next: "下一頁選擇 .nlspkg 檔案與解包位置"
        },
        clone: {
            label: "從伺服器複製",
            description: "複製 NarraLeaf Team 伺服器上的專案",
            next: "下一頁填寫專案位址與本機存放位置"
        }
    },
    template: {
        blank: {
            name: "空白",
            description: "只有專案結構"
        },
        parts: {
            label: "示例內容",
            helper: "未勾選的部分不會放進新專案；介面始終保留",
            all: "全部",
            none: "不含示例內容"
        }
    },
    project: {
        name: "專案名稱",
        namePlaceholder: "專案名稱",
        appIdPlaceholder: "應用程式識別碼",
        appIdHelper: "在玩家裝置上標識發佈的遊戲。小寫字母、數字與連字號，或 com.studio.game 這樣的反向域名；專案建立後不可變更",
        appIdRequired: "應用程式 ID 為必填項",
        appIdInUse: "本機專案「{name}」已使用該應用程式 ID",
        appIdInvalid: "應用程式 ID 只能包含小寫字母、數字和連字號；點號只用於分隔反向域名的各段，例如 com.studio.game",
        locationPlaceholder: "專案位置",
        browseLocation: "選擇資料夾",
        validatingDirectory: "正在檢查該資料夾…",
        directoryWillBeCreated: "建立專案時一併建立該資料夾",
        versionControlLoreHint: "在專案資料夾內建立版本歷史，建立時的狀態記為第一個版本。之後可以發送到 Team 伺服器",
        versionControlLore: "版本歷史（NarraLeaf Team）",
        versionControlUnavailablePlatform: "本機不支援版本控制，專案不帶版本控制建立",
        versionControlUnavailableInstallation: "目前安裝的 Studio 不含版本控制，專案不帶版本控制建立",
        moreDetails: "更多資訊",
        versionHelper: "缺少專案版本時無法建置",
        authorPlaceholder: "姓名、郵箱或組織",
        descriptionPlaceholder: "專案簡介"
    },
    stage: {
        sizePlaceholder: "選擇舞台尺寸",
        custom: "自訂…",
        customInvalid: "寬和高必須是 {min} 到 {max} 之間的整數",
        width: "寬",
        height: "高",
        orientationLandscape: "移動端建置鎖定橫屏",
        orientationPortrait: "移動端建置鎖定竪屏",
        scriptLocaleHelper: "劇本撰寫使用的語言；譯文在本機化面板新增"
    },
    import: {
        packageLabel: ".nlspkg 檔案",
        packagePlaceholder: "未選取檔案",
        choosePackage: "選擇檔案",
        locationPlaceholder: "未選取資料夾",
        chooseFolder: "選擇資料夾",
        working: "正在解包…",
        error: {
            failedTitle: "匯入失敗",
            generic: "無法解包該檔案",
            notAProjectTitle: "這不是 NarraLeaf Studio 專案",
            notAProject: "解包完成，但其中沒有 Studio 專案檔案；已解包的內容位於 {path}",
            notAPackage: "該檔案不是 NarraLeaf Studio 專案包",
            newerVersion: "該專案包由更新版本的 NarraLeaf Studio 建立；請更新 Studio 後再匯入",
            damaged: "專案包已損毀或不完整",
            packageMissing: "該專案包檔案已不存在",
            packageUnreadable: "Studio 沒有讀取該專案包檔案的權限",
            folderProtected: "所選資料夾位於 Studio 自身的儲存目錄中；請選擇其他資料夾",
            diskFull: "磁碟空間不足",
            leftBehind: "已解包的部分內容未能從該資料夾中刪除；請先清空該資料夾再重試"
        }
    },
    source: {
        addressLabel: "專案位址",
        addressHint: "該位址由搭建專案的人提供",
        addressInvalid: "專案位址末尾需要帶上專案名，例如 lore://studio.example.lan:41337/my-game",
        parsedServer: "伺服器",
        onServerLabel: "伺服器上的專案",
        onServerHint: "選擇，或在下方填寫專案位址",
        onServerEmpty: "該伺服器上暫無專案",
        onServerLoading: "正在讀取伺服器…",
        onServerNoToken: "Studio 無法存取該伺服器，請使用權杖重新新增",
        onServerRefused: "該伺服器拒絕已儲存的權杖，請使用新權杖重新新增",
        onServerUnreachable: "該伺服器沒有回應",
        onServerUnknown: "Studio 無法解析該伺服器的回應",
        onServerMadeBy: "由 {name} 建立",
        parsedName: "伺服器上的專案名",
        destinationHint: "必須是新建或空的資料夾"
    },
    clone: {
        subtitle: "該操作把整個專案複製到本機",
        working: "正在從伺服器複製專案…",
        error: {
            failedTitle: "複製失敗",
            generic: "無法從伺服器取得該專案",
            notAProjectTitle: "這不是 NarraLeaf Studio 專案",
            notAProject: "複製完成，但其中沒有 Studio 專案檔案；已複製的內容位於 {path}"
        }
    },
    review: {
        template: "範本",
        notSpecified: "未指定",
        server: "伺服器"
    },
    validation: {
        templateFailed: "無法將範本內容複製到專案中",
        nameRequired: "專案名稱為必填項",
        locationRequired: "專案位置為必填項",
        templateRequired: "專案範本為必填項",
        stageSizeRequired: "舞台尺寸為必填項",
        invalidPath: "無效路徑",
        notADirectory: "該路徑已存在，但不是目錄；換一個目錄，或新建一個",
        cannotWrite: "無法寫入該目錄；檢查權限，或換一個位置",
        notEmpty: "該目錄不為空；換一個空目錄，或新建一個",
        validationFailed: "目錄驗證失敗",
        failedToValidate: "驗證目錄失敗",
        selectFailed: "無法開啟資料夾選擇視窗，請重試",
        checkExistenceFailed: "檢查目錄是否存在失敗",
        checkIsDirFailed: "檢查路徑是否為目錄失敗",
        listContentsFailed: "列出目錄內容失敗",
        selectDirectoryFailed: "選擇目錄失敗",
        createFailed: "建立專案失敗",
        pickToGrantAccess: "無法存取該位置，請點擊右側按鈕選擇資料夾"
    }
} satisfies LocaleNamespace<"wizard">;
