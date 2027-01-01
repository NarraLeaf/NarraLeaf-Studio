import type { LocaleNamespace } from "../types";

export const build = {
    railAttention: {
        warning: "該部分有需要檢查的設定",
        error: "該部分有封鎖建置的問題"
    },
    dialog: {
        title: "建置發行包",
        start: "開始建置",
        runningTitle: "建置進行中",
        runningBody: "該專案已有建置正在執行，進度顯示在主控台",
        viewConsole: "查看主控台",
        cancelBuild: "取消建置",
        cancelBuildConfirm: "取消正在進行的建置",
        cancelBuildDetail: "已完成的部分會被捨棄，需要重新建置"
    },
    platform: {
        windows: "Windows",
        macos: "macOS",
        linux: "Linux",
        web: "Web",
        player: "NarraLeaf Player",
        android: "Android",
        ios: "iOS"
    },
    unavailable: {
        windows: "目前裝置無法為 Windows 平台建置",
        macos: "目前裝置無法為 macOS 平台建置",
        linux: "目前裝置無法為 Linux 平台建置",
        web: "任何裝置都可以為 Web 平台建置",
        player: "任何裝置都可以生成 Player 遊戲包",
        android: "任何裝置都可以為 Android 平台建置",
        ios: "任何裝置都可以為 iOS 平台建置"
    },
    formatUnavailable: {
        windows: "目前裝置無法使用",
        macos: "需要在 Mac 上建置",
        linux: "在 Windows 上無法使用",
        web: "目前裝置無法使用",
        player: "目前裝置無法使用",
        android: "目前裝置無法使用",
        ios: "目前裝置無法使用"
    },
    format: {
        zip: "便攜 ZIP",
        nsis: "安裝程式",
        dmg: "磁碟映像",
        appimage: "AppImage",
        dir: "資料夾",
        nlgame: "Player 遊戲包",
        apk: "APK",
        aab: "AAB",
        ipa: "IPA",
        "android-project": "Android 專案（Gradle）"
    },
    outputDir: "輸出目錄",
    chooseFolder: "選擇資料夾…",
    section: {
        variant: "變體",
        targets: "目標",
        identity: "標識",
        content: "內容與保護",
        plugins: "外掛",
        signing: "簽章",
        output: "輸出"
    },
    arch: {
        label: "架構",
        x64: "Intel / AMD（x64）",
        arm64: "ARM（arm64）",
        universal: "通用"
    },
    variant: {
        inherited: "來自專案",
        boundary: "劇情結束處",
        endsNever: "劇情播放至結尾",
        endsAt: {
            one: "在 {count} 個截中斷點處結束，其後的內容不包含在此建置中",
            other: "在 {count} 個截中斷點處結束，其後的內容不包含在此建置中"
        },
        variantRows: {
            one: "有 {count} 行讀取了變體，在不同建置中可能不同",
            other: "有 {count} 行讀取了變體，在不同建置中可能不同"
        },
        blocking: "封鎖本次建置",
        blockingNone: "沒有封鎖本次建置的問題"
    },
    identity: {
        variant: "變體",
        fromVariant: "來自該變體",
        version: "專案版本",
        productName: "產品名",
        productNameSource: "源自專案名",
        appId: "應用程式 ID",
        playerGameId: "Player 遊戲 ID",
        copyright: "版權",
        icons: "圖示",
        iconsHint: "點擊圖示可在「專案 ▸ 應用程式」中修改",
        iconUnset: "未設定",
        notSet: "未設定",
        editInProject: "在「專案 ▸ 應用程式」中編輯"
    },
    content: {
        protection: "資產保護",
        protectionOn: "桌面端建置會加密資產",
        protectionOff: "資產以明文隨包發佈",
        plugins: "隨包外掛",
        pluginsNone: "沒有外掛會隨遊戲發佈",
        pluginsRescanUnavailable: "目前視窗無法重新掃描外掛清單",
        locales: "隨包語言",
        localesNone: "尚未設定本機化，遊戲只發佈一種語言",
        localeSource: "{name}（源語言）",
        network: "網路策略",
        networkPolicyName: {
            off: "不聯網",
            allowlist: "白名單",
            any: "任意位址"
        },
        networkPolicy: {
            off: "打包出的遊戲會拒絕所有 HTTP 與 HTTPS 請求",
            allowlist: "打包後的遊戲僅能請求專案白名單中的位址",
            any: "打包出的遊戲可以通過 HTTP 或 HTTPS 請求任意位址"
        },
        mediaGap: {
            someSafari: {
                one: "{names} 在部分版本的 Safari 上無法播放（{platforms}）",
                other: "{count} 個檔案在部分版本的 Safari 上無法播放（{platforms}）：{names}"
            },
            never: {
                one: "{names} 在 {platforms} 上無法播放",
                other: "{count} 個檔案在 {platforms} 上無法播放：{names}"
            }
        },
        opaqueOverlay: {
            one: "{names} 在 Safari 上失去透明效果，會蓋住舞台（{platforms}）",
            other: "{count} 個疊層素材在 Safari 上失去透明效果，會蓋住舞台（{platforms}）：{names}"
        }
    },
    pluginConfig: {
        secretUnset: "未設定",
        secretSet: "已設定",
        secretHere: "已設定，本機可以讀取",
        secretElsewhere: "在其他裝置上設定，本機沒有它的值",
        secretEnter: "輸入新的值",
        clear: "清除",
        secretFailed: "無法在本機儲存該值"
    },
    patch: {
        title: "匯出修補程式",
        kindLabel: "匯出",
        kindPatch: "修補程式",
        dlcVariantHint: "在 專案 ▸ 應用程式 的 DLC 上設定",
        dlcOutputHint: "寫入上面路徑旁的 DLC 資料夾，檔案名為 {file}",
        baselineModeLabel: "本修補程式更新的建置",
        baselineModeVariant: "在本次匯出中建置",
        baselineModeArtifact: "已有的建置目錄",
        baselineModeVariantHint: "先建置下方的變體，修補程式只包含與它不同的內容",
        baselineModeArtifactHint: "修補程式只包含與該目錄不同的檔案",
        targetLabel: "安裝到的變體",
        targetHint: "修補程式只能在所針對變體的建置中開啟",
        artifactLabel: "建置目錄",
        artifactPlaceholder: "為空時包含整份遊戲",
        artifactReading: "正在讀取該建置…",
        artifactRead: "{product}，建置於 {date}",
        artifactReadVersioned: "{product} {version}，建置於 {date}",
        artifactVariantStated: "讀取自該建置目錄",
        artifactVariantUnknown: "該建置未標明變體，請在下方選擇",
        artifactNoKey: "該建置不含分發金鑰，遊戲會忽略為它匯出的修補程式",
        artifactVariantMismatch: "該建置是 {build}，而此 DLC 依附於 {variant}",
        artifactWholeGame: "修補程式將包含整份遊戲",
        contentLabel: "內容取自的變體",
        contentHint: "該變體的場景、條件分支與美術會進入修補程式",
        sameVariant: "內容與所更新的建置是同一個變體，修補程式不包含任何改動",
        sameProject: "所更新的建置由目前專案生成，修補程式不包含任何改動。為已發佈的建置匯出修補程式，請選擇「已有的建置目錄」",
        outputLabel: "儲存為",
        nameLabel: "名稱",
        namePlaceholder: "顯示在遊戲記錄中",
        layerLabel: "層級",
        layerHint: "兩個修補程式改動同一處時，層級更高的一方生效",
        browse: "瀏覽…",
        blocked: {
            output: "選擇檔案的儲存位置",
            reading: "正在讀取建置目錄",
            artifact: "該目錄中沒有本遊戲的建置",
            artifactAccess: "用「瀏覽」選擇該目錄後才能讀取",
            dlcBaseline: "選擇此 DLC 所附加的建置",
            dlcVariant: "該建置不是此 DLC 依附的變體"
        },
        exportAction: "匯出",
        busy: "已有建置正在執行",
        noKey: "本專案尚未建立分發金鑰。先建立，然後重新建置遊戲。只有在金鑰建立之後產出的建置才接受修補程式",
        noKeyAction: "開啟「專案」頁"
    },
    signing: {
        empty: "選擇可簽章的目標後，此處會列出對應平台",
        detached: "分離簽章",
        none: "不簽章",
        missing: "本機沒有這份憑證",
        import: "匯入…",
        editInProject: "在「專案 ▸ 設定」中管理",
        remove: "從本機移除",
        removeConfirm: "從本機移除 {label}",
        removeConfirmDetail: "它的金鑰材料會在本機刪除；使用它的專案在重新匯入之前都會以未簽章方式建置",
        removeAction: "移除",
        chooseFile: "選擇…",
        noFile: "未選取",
        expires: "{date} 到期",
        expired: "已於 {date} 過期",
        certUnsupported: "Studio 無法開啟此容器類型",
        certUnreadable: "無法讀取憑證",
        alias: "金鑰 {alias}",
        keyId: "金鑰 {keyId}",
        azure: "{account} / {profile}",
        importTitle: "為 {platform} 匯入",
        importAction: "匯入",
        aliasLocked: "填寫 keystore 密碼",
        aliasEmpty: "該 keystore 裡沒有簽章金鑰",
        keyPasswordSame: "與 keystore 密碼相同",
        macIdentityLoading: "正在讀取鑰匙串…",
        macIdentityEmpty: "本機鑰匙串中沒有程式碼簽章憑證。請在「鑰匙圈存取」中安裝，或改用憑證檔案匯入",
        macIdentityNotDeveloperId: "無法用於分發",
        notarized: "已設定 Apple 公證",
        notNotarized: "未公證，玩家首次開啟時會看到 Gatekeeper 警告",
        linuxIntegrity: "Linux 建置無論是否簽章都不做完整性驗證，持有建置的人可以改寫遊戲檔案並讀出打包的內容",
        fingerprint: "指紋 {fingerprint}",
        generateKey: "生成新金鑰…",
        generateKeyTitle: "儲存 Player 發行者私鑰",
        generateKeyHint: "Studio 先把私鑰儲存到你選的位置作為備份，再放進本機的憑證庫。請妥善保管這份檔案：玩家安裝過的遊戲會認定這把金鑰，換掉它，每台裝置在下次更新時都會看到警告",
        generateKeyNeedsLabel: "先填寫名稱",
        generateKeyInProject: "金鑰不能儲存在專案資料夾內：取得該專案的人可以用它以你的名義簽章。請選擇專案以外的位置",
        kind: {
            "windows-pfx": "憑證檔案",
            "windows-store": "Windows 憑證儲存",
            "windows-azure": "Azure Trusted Signing",
            "macos-keychain": "鑰匙串裡的憑證",
            "macos-apple": "憑證檔案",
            "android-keystore": "Release keystore",
            "ios-apple": "Apple 簽章身份",
            "linux-gpg": "GPG 金鑰",
            "player-ed25519": "Player 發行者金鑰"
        },
        field: {
            kind: "類型",
            label: "名稱",
            pfx: "憑證（.pfx / .p12）",
            keystore: "Keystore",
            appleCertificate: "憑證（.p12）",
            provisioningProfile: "描述檔案",
            password: "密碼",
            storePassword: "Keystore 密碼",
            keyPassword: "金鑰密碼",
            alias: "金鑰",
            subjectName: "主題名",
            sha1: "指紋",
            endpoint: "Endpoint",
            account: "帳號",
            profile: "憑證設定檔案",
            publisher: "發佈者",
            keyId: "Key ID",
            gpgPath: "gpg 路徑",
            macIdentity: "憑證",
            notaryKey: "公證金鑰（.p8）",
            notaryKeyId: "公證 Key ID",
            notaryIssuerId: "公證 Issuer ID",
            playerKey: "私鑰（.pem）"
        }
    },
    output: {
        artifacts: "產物",
        artifactsEmpty: "選擇目標後此處會列出產物",
        includeDlc: "同時建置該變體的 DLC",
        includeDlcDesktopOnly: "僅 Windows、macOS 與 Linux 建置會產出 DLC",
        includeDlcHint: {
            one: "{count} 個 DLC，輸出到安裝包旁的獨立資料夾中",
            other: "{count} 個 DLC，各自輸出到安裝包旁的獨立資料夾中"
        },
        openWhenDone: "建置完成後開啟輸出目錄"
    },
    size: {
        unknown: "體積未知",
        totalOne: "總體積：{size}，共 1 個產物",
        totalMany: "總體積：{size}，共 {count} 個產物"
    },
    mirror: {
        official: "官方源",
        change: "修改",
        downloadFailed: "建置所需的檔案下載失敗。目前網路連線 github.com 緩慢或無法連線時，可在 設定 › {section} 中為建置下載選擇鏡像，然後重新建置",
        certificateFailed: "無法驗證下載位址的憑證，本機的 Proxy、網路加速器或防毒軟體可能正在攔截 HTTPS。關閉這些軟體後重新建置，無需使用鏡像"
    },
    preflight: {
        "no-targets": "請至少選擇一個平台和格式",
        "unbuildable-platform": "目前裝置無法為 {platform} 平台建置",
        "unbuildable-format": "目前裝置無法為 {platform} 平台建置 {format} 格式",
        "version-invalid": "專案版本 {version} 不是合法的語義化版本號，建置會失敗",
        "version-missing": "未設定專案版本，將以 0.0.0 建置",
        "identifier-missing": "專案沒有識別碼，將使用應用程式 ID {appId}",
        "player-publisher-missing": "未填寫發行者 ID 與作者，遊戲 ID 將以 @narraleaf 開頭；在 NarraLeaf Player 中，識別碼相同的他人遊戲會與它互相覆蓋。請在「專案 ▸ 設定 ▸ NarraLeaf Player」中填寫發行者 ID",
        "variants-unreadable": "無法讀取專案的變體：{reason}",
        "icon-missing": "未設定應用程式圖示，將使用 NarraLeaf 圖示",
        "icon-unusable": "{platform} 圖示無法讀取，將使用 NarraLeaf 圖示",
        "icon-low-resolution": "{platform} 圖示小於 {minimum}×{minimum}，將放大後出片",
        "icon-stale": "{platform} 圖示尚未烘焙，請開啟 專案 ▸ 應用程式 生成",
        "cut-point-inert": "{scene}（{story}）中的截中斷點沒有從 {variant} 裡去掉任何內容，該建置仍會帶上整個劇本",
        "variant-ending-missing": "{variant} 會提前結束劇本，但沒有指定結束後顯示的頁面。請在 專案 ▸ 應用程式 ▸ 變體 中選擇",
        "variant-branch-uncut": "從 {scene}（{story}）出發的部分路線上沒有截中斷點，{variant} 會把這些路線整段發出去",
        "plugins-invalid": "外掛驗證失敗：\n{errors}",
        "plugin-config-missing": "建置 {platforms} 需要 {plugin} 的「{field}」，該值尚未填寫",
        "plugin-secret-unavailable": "{plugin} 的「{field}」在其他裝置上設定，本機沒有它的值。在此重新輸入即可建置 {platforms}",
        "build-dependency-unavailable": "{plugin} 在 {platform} 上需要建置依賴 {dependency}，本機沒有快取，也無法從 {url} 取得（{reason}）；自行下載並另存為 {path} 即可離線建置",
        "sidecar-target-missing": "{plugin} 沒有為 {platform} 提供 {sidecar} 程式，它所支撐的功能在這份產物裡不會生效",
        "sidecar-crossbuild-exec-bit": "{plugin} 的 {sidecar} 程式進入 {platform} 產物後將無法執行；請在 {targetPlatform} 機器上建置該目標",
        "web-unprotected": "資產保護對 Web 匯出不生效，其檔案以明文發佈",
        "player-unprotected": "資產保護對 Player 遊戲包不生效",
        "mobile-unprotected": "資產保護對 Android 與 iOS 包不生效",
        "distribution-key-missing": "尚未建立分發金鑰；本次建置產出的遊戲以後不接受修補程式",
        "progress-carry-unsupported": "{blueprints} 會在版本之間繼承進度，而 {platform} 建置不支援；兩個節點都會走失敗分支",
        "lossy-images": "圖像將以品質 {setting} 重新編碼，細節不可恢復",
        "lossy-audio": "音訊將以 {setting} kbit/s 重新編碼，細節不可恢復",
        "lossy-video": "影片將以 CRF {setting} 重新編碼，細節不可恢復",
        "mobile-template-missing": "移動端外殼範本無法使用：{reason}",
        "mobile-payload-too-large": "專案資產體積（{size}）超出移動端安裝包能容納的上限",
        "version-uncodable": "專案版本 {version} 無法編碼為 Android 版本號（主版本號最大 2099，次版本號與修訂號最大 999）",
        "appid-android-adjusted": "應用程式 ID {appId} 不是合法的 Android 包名，建置將使用 {applicationId}",
        "bundleid-ios-adjusted": "應用程式 ID {appId} 不是合法的 iOS Bundle ID，建置將使用 {bundleId}",
        unsigned: "未做程式碼簽章；玩家首次開啟時可能看到安全提示，遊戲檔案也不做完整性驗證，持有建置的人可以改寫檔案並讀出打包的內容",
        "unsigned-android": "使用本機偵錯簽章，可用於旁載入安裝；這樣簽出的 AAB 無法用作 Google Play 的上傳金鑰。選擇 release keystore 以發行身份簽章",
        "unsigned-ios": "這份 .ipa 未簽章，而 iOS 不允許安裝任何未簽章的應用程式；請選擇一份 Apple 簽章憑證；從鑰匙串匯出 .p12 時要連同簽發鏈一起匯出，否則簽章會失敗",
        "unsigned-player": "Player 遊戲包未簽章；玩家能安裝，但無法確認更新來自你，換了來源的包也不會觸發警告。請在「專案 ▸ 設定 ▸ 簽章」中生成或匯入 Player 發行者金鑰",
        "signing-credential-missing": "本機沒有本專案為 {platform} 指定的簽章憑證；請在此匯入，或清除該選擇以未簽章方式建置 {platform}",
        "signing-credential-expired": "{platform} 簽章憑證不在有效期內（{notBefore} 至 {notAfter}），簽章會失敗；請向簽發方續期並匯入新憑證",
        "signing-credential-expiring": "{platform} 簽章憑證將於 {notAfter} 到期；在此之前簽出的產物仍然有效，之後的建置需要續期後的憑證",
        "signing-secret-unavailable": "本機無法讀取 {platform} 簽章憑證的密碼；重新匯入一次即可重新儲存密碼",
        "signing-tool-missing": "為 {platform} 簽章需要 {tool}，本機沒有安裝；請安裝並確保它在 PATH 中，然後重新開啟本對話方塊",
        "signing-host-unsupported": "本機是 {host}，無法用所選憑證為 {platform} 簽章；請在 {platform} 機器上建置該目標",
        "signing-needs-network": "為 {platform} 簽章需要聯網；建置的其餘環節都可離線完成",
        "signing-macos-identity-missing": "本機鑰匙串裡沒有名為 {identity} 的憑證；請在「鑰匙圈存取」中安裝它，或在此改選其他憑證",
        "signing-macos-identity-unusable": "憑證 {identity} 無法用於簽章：它已過期、私鑰不在、或簽發鏈不完整；請在「鑰匙圈存取」中開啟它確認原因",
        "signing-macos-not-developer-id": "{identity} 不是「Developer ID Application」憑證；產物能在本機執行，在其他 Mac 上會被拒絕，也無法公證",
        "signing-android-not-play": "簽章後的 APK 適用於旁載入安裝，以及 itch.io 等接受 APK 的平台。Google Play 只接受 AAB 包，在 Android 目標下開啟 AAB 格式即可產出",
        "signing-ios-profile-mismatch": "應用程式 ID {bundleId} 不在描述檔案的覆寫範圍內，該描述檔案簽發給的是 {profileAppId}；請修改專案識別碼，或匯入與之相符的描述檔案",
        "cross-build-download": "跨平台建置 {platforms} 需要下載 Electron（首次下載，之後會快取）",
        "output-not-writable": "無法寫入 {outputDir}",
        "output-not-empty": "輸出目錄已有檔案，同名產物會被覆寫",
        "android-project-output-exists": "Android 工程目錄已存在：{outputDir}。請先移走或刪除它再建置，此目錄不會被覆寫",
    },
    webStaticNotice: "Web 建置是可部署到任意網頁伺服器的靜態站點；資產加密與 HTTP 限制對它不生效",
    playerTargetHint: "匯出為一個 .nlgame 檔案；玩家需先安裝 NarraLeaf Player，再用它開啟該檔案。遊戲包不含 DLC，資產加密與網路策略對它不生效",
    androidProjectHint: "「Android 專案（Gradle）」匯出可在 Android Studio 中編輯的原始碼專案。Studio 不負責編譯，也不需要本機 Android 工具鏈；首次 Gradle 建置需要 JDK 17、Android SDK 35，並連網下載相依項目",
    playerStaticNotice: "資產加密與網路策略對 Player 遊戲包不生效",
    toast: {
        submitted: "建置已開始，進度顯示在主控台",
        done: "建置完成",
        failed: "建置失敗",
        patchDone: "修補程式已匯出",
        patchFailed: "修補程式匯出失敗",
        openReport: "開啟報告"
    },
    report: {
        loadFailed: "無法讀取上次建置的記錄",
        title: "建置報告",
        empty: "沒有可報告的建置",
        outcome: {
            done: "成功",
            error: "失敗",
            cancelled: "中止"
        },
        kind: {
            build: "生產建置",
            patch: "修補程式匯出"
        },
        summary: "概覽",
        variant: "變體",
        platforms: "平台",
        duration: "耗時",
        artifacts: "產物",
        artifactsEmpty: "本次執行沒有產物",
        outputDir: "輸出目錄",
        durationSeconds: "{seconds} 秒",
        durationMinutes: "{minutes} 分 {seconds} 秒",
        compressionTitle: "壓縮",
        compressionSaved: "共節省 {size}",
        compressionImages: "已壓縮的圖像",
        compressionMedia: "已壓縮的音訊與影片",
        compressionMetadata: "已移除元資料的檔案",
        compressionKeptAtSize: "保持原尺寸的圖像",
        compressionKeptAtSizeHint: "按原始像素顯示",
        includedTitle: "已打包的資產",
        includedEmpty: "本次執行沒有打包任何資產",
        excludedTitle: "未打包的資產",
        excludedEmpty: "本次執行沒有排除任何資產",
        charactersTitle: "未打包的角色",
        wholeLibrary: "本次執行完整打包了資產庫",
        search: "搜尋資產",
        noMatches: "沒有資產相符該搜尋",
        showAll: "顯示全部 {count} 項",
        failure: "失敗原因"
    },
    cancelled: "已中止建置",
    invalidCommand: "{story} / {scene} 中有無效指令：{source}",
    invalidCommandSummary: {
        one: "建置已中止：有 {count} 條無效指令，詳見主控台",
        other: "建置已中止：有 {count} 條無效指令，詳見主控台"
    },
    appTagUnresolved: "{story} / {scene} 中 AppTag 沒有得出固定值：{source}",
    appTagUnresolvedSummary: {
        one: "建置已中止：有 {count} 處 AppTag 沒有得出固定值，詳見主控台",
        other: "建置已中止：有 {count} 處 AppTag 沒有得出固定值，詳見主控台"
    },
    appTagGraphUnresolved: "{blueprint} / {graph} 中的變體沒有得出固定值，將其與變體名比較，或直接使用其值",
    appTagGraphUnknownNode: "{blueprint} / {graph} 既判斷了變體，又使用了本次建置無法讀取的節點，將變體判斷移至不含該節點的圖中",
    appTagGraphFnHead: "{blueprint} / {graph} 中的變體判斷決定了某個函式是否存在，將該函式移出它決定的分支",
    appTagGraphSummary: {
        one: "建置已中止：有 {count} 處藍圖的變體判斷沒有得出固定值，詳見主控台",
        other: "建置已中止：有 {count} 處藍圖的變體判斷沒有得出固定值，詳見主控台"
    },
    cutPointNested: "{story} / {scene} 中 {variant} 的截中斷點位於條件或群組內部，將其移至場景頂層",
    cutPointNestedSummary: {
        one: "建置已中止：有 {count} 處截中斷點不在場景頂層，詳見主控台",
        other: "建置已中止：有 {count} 處截中斷點不在場景頂層，詳見主控台"
    },
    contentBlockedStartStory: "{location} 中的開始遊戲節點在執行時才確定場景。在檢查器中選定場景，或在 {variant} 變體中列出其可開始的場景",
    contentBlockedScript: "腳本 {location} 可以開始任意場景。在 {variant} 變體中列出其可開始的場景",
    contentBlockedPlugin: "{location} 外掛可以開始任意場景。在 {variant} 變體中列出其可開始的場景",
    contentBlockedSummary: {
        one: "建置已中止：有 {count} 處可以開始 {variant} 建置無法讀取的場景，詳見主控台",
        other: "建置已中止：有 {count} 處可以開始 {variant} 建置無法讀取的場景，詳見主控台"
    },
    contentStaleDeclaration: "{variant} 變體中為 {location} 列出的某個場景已不在本專案中",
    contentKept: {
        one: "{variant} 建置包含 {count} 個場景",
        other: "{variant} 建置包含 {count} 個場景"
    },
    contentDropped: "{story} 中的 {scene} 不包含在本次建置中",
    contentCoverageGap: "{location} 無法讀取，因此無法判斷 {variant} 建置應當去掉什麼",
    contentComputedPinSummary: {
        one: "建置已中止：{count} 處資產名稱在執行時拼出，詳見主控台",
        other: "建置已中止：{count} 處資產名稱在執行時拼出，詳見主控台"
    },
    contentUnloadedNodeSummary: {
        one: "建置已中止：{count} 處資產名稱來自未載入的節點類型，詳見主控台",
        other: "建置已中止：{count} 處資產名稱來自未載入的節點類型，詳見主控台"
    },
    scriptsNotCompiled: {
        one: "有 {count} 個腳本無法編譯",
        other: "有 {count} 個腳本無法編譯"
    },
    assetSet: {
        inCharacters: "角色",
        inInterface: "介面",
        inBlueprint: "藍圖",
        language: "語言「{name}」",
        variant: "變體「{name}」",
        unfilled: "資產集「{set}」（用於 {location}）沒有{value}的檔案",
        noLanguage: "資產集「{set}」（用於 {location}）沒有本專案語言的檔案",
        ambiguous: "資產集「{set}」（用於 {location}）有多個{value}的檔案",
        nested: "資產集「{set}」（用於 {location}）的某個取值下還有資產集。建置不解析嵌套的資產集",
        noValues: "資產集「{set}」（用於 {location}）沒有聲明變體",
        variantUnset: "資產集「{set}」（用於 {location}）按變體變化，{variant} 沒有指定所用的美術。請在 專案 ▸ 應用程式 ▸ 變體 中選擇"
    },
    contentCoverageWholeProject: "本專案",
    contentCoverageSummary: {
        one: "建置已中止：{variant} 建置會刪場景，但有 {count} 份文件無法讀取，詳見主控台",
        other: "建置已中止：{variant} 建置會刪場景，但有 {count} 份文件無法讀取，詳見主控台"
    },
    mediaNeedsConverting: "{asset} 無法播放，在資產面板中轉換",
    mediaNotPlayable: "{asset} 不含音訊或影片，取代或刪除該檔案",
    mediaSummary: {
        one: "建置已中止：有 {count} 個資產無法播放，詳見主控台",
        other: "建置已中止：有 {count} 個資產無法播放，詳見主控台"
    },
    networkNodeDisallowed: "{blueprint} 發起了網路請求，本專案不允許",
    pointerNodeUnsupported: "{blueprint} 會移動滑鼠游標，這在 {platforms} 上無效",
    screenshotNodeUnsupported: "{blueprint} 會儲存截圖，這在 {platforms} 上無效",
    networkSummary: {
        one: "建置已中止：{count} 個網路節點無法執行。在專案設定中修改網路策略，或刪除該節點",
        other: "建置已中止：{count} 個網路節點無法執行。在專案設定中修改網路策略，或刪除這些節點"
    },
    networkAddressNotAllowlisted: "{blueprint} 請求了 {url}，該位址不在本專案的網路請求白名單內",
    networkAllowlistSummary: {
        one: "建置已停止：{count} 個位址不在網路請求白名單內。在專案設定中新增該位址，或修改對應節點",
        other: "建置已停止：{count} 個位址不在網路請求白名單內。在專案設定中新增這些位址，或修改對應節點"
    },
    mediaUnchecked: {
        one: "有 {count} 個媒體檔案未經檢查，本機沒有可用的轉換工具",
        other: "有 {count} 個媒體檔案未經檢查，本機沒有可用的轉換工具"
    }
} satisfies LocaleNamespace<"build">;
