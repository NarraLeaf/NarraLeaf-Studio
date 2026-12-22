import type { LocaleNamespace } from "../types";

export const storyInspector = {
    textId: "單元 ID",
    advanced: "進階",
    advancedParams: "進階參數",
    noVariablesDeclared: "尚未聲明變數",
    unassigned: "未指定",
    editBehaviours: "編輯角色行為",
    section: {
        conditions: "條件",
        appearance: "外觀",
        blueprint: "藍圖",
        effect: "效果",
        transform: "變換",
        transition: "轉場",
        voice: "配音",
        camera: "鏡頭 · 跨場景保留",
        vfx: "氛圍特效 · 全螢幕疊加"
    },
    voice: {
        voiced: "已配音",
        none: "未配音",
        stale: "待更新",
        openTable: "開啟配音表"
    },
    field: {
        characterBehaviours: "觸發角色行為",
        operation: "操作",
        value: "值",
        valueJson: "值（JSON）",
        scope: "範圍",
        variable: "變數",
        mode: "模式",
        duration: "時長（秒）",
        hold: "保持（秒）",
        easing: "緩動",
        color: "顏色",
        opacity: "不透明度",
        center: "中心",
        fromRadius: "起始半徑",
        toRadius: "結束半徑",
        direction: "方向",
        reverse: "反向",
        feather: "羽化（%）",
        orientation: "朝向",
        slats: "百葉數",
        slatDelay: "百葉延遲",
        axis: "軸向",
        blades: "扇葉數",
        fromAngle: "起始角度（°）",
        rows: "行數",
        cols: "列數",
        rule: "規則圖",
        inverted: "從亮部開始",
        stagger: "錯位",
        shape: "形狀",
        pattern: "樣式",
        uncover: "揭開方式",
        kind: "類型",
        effect: "效果",
        character: "角色",
        layer: "圖層",
        muted: "靜音"
    },
    motionTarget: {
        image: "圖片",
        text: "文字",
        layer: "圖層",
        character: "角色",
        displayable: "可顯示物件",
        camera: "舞台鏡頭"
    },
    variableScope: {
        scene: "場景",
        saved: "存檔",
        persistent: "持久"
    },
    transformCard: {
        menu: "更多操作",
        savePreset: "存為預設",
        clearChannels: "清除所有通道",
        managePresets: "管理預設",
        projectLabel: "專案",
        saveTitle: "存為預設",
        nameLabel: "名稱",
        namePlaceholder: "預設名稱",
        replace: "覆寫",
        nameTaken: "該名稱已被另一個預設使用",
        manageTitle: "變換預設",
        empty: "本專案沒有儲存的預設",
        rename: "重新命名",
        delete: "刪除",
        noChannels: "沒有可儲存的通道"
    },
    transformPreset: {
        left: "左",
        center: "置中",
        right: "右",
        fadeIn: "淡入",
        fadeOut: "淡出",
        slideLeft: "向左滑動",
        slideRight: "向右滑動",
        slideUp: "向上滑動",
        slideDown: "向下滑動",
        zoom: "縮放",
        scale: "比例",
        rotate: "旋轉",
        opacity: "不透明度",
        darken: "變暗",
        flip: "水平翻轉",
        circleReveal: "圓形展開",
        circleClose: "圓形收攏",
        slideReveal: "滑動揭示",
        custom: "自訂"
    },
    easing: {
        default: "預設",
        linear: "線性",
        easeIn: "緩入",
        easeOut: "緩出",
        easeInOut: "緩入緩出",
        circIn: "圓弧緩入",
        circOut: "圓弧緩出",
        circInOut: "圓弧緩入緩出",
        backIn: "回彈緩入",
        backOut: "回彈緩出",
        backInOut: "回彈緩入緩出",
        anticipate: "預備",
        custom: "自訂曲線"
    },
    curve: {
        startHandle: "起始控制柄",
        endHandle: "結束控制柄",
        reset: "重設曲線",
        value: "曲線數值"
    },
    transition: {
        dissolve: "溶解",
        blurDissolve: "模糊溶解",
        fadeIn: "淡入",
        maskCircle: "圓形遮罩",
        softIris: "柔和光圈",
        softWipe: "柔和擦除",
        blinds: "百葉",
        barnDoor: "對開門",
        clock: "時鐘",
        fan: "扇形",
        dots: "圓點",
        slide: "推移",
        throughColor: "過色",
        darkness: "壓暗",
        exposure: "曝光",
        ruleReveal: "規則圖",
        exposureEv: "曝光量（EV）",
        exposureLift: "暗部提亮（0-1）",
        startX: "起始 X",
        startY: "起始 Y",
        blurPx: "模糊（像素）",
        darknessFrom: "起始暗度（0-1）",
        darknessTo: "結束暗度（0-1）"
    },
    transitionHint: {
        dissolve: "從上一張圖片漸隱轉場到新圖片",
        blurDissolve: "漸隱的同時模糊，適合閃回與夢境",
        fadeIn: "新圖片從起始偏移位置淡入",
        maskCircle: "一個硬邊圓形在畫面上張開",
        softIris: "同樣的圓形，邊緣帶羽化",
        softWipe: "同樣的掃過，邊緣是柔和漸層",
        blinds: "葉片逐漸展開露出新圖片",
        barnDoor: "兩條柔邊從兩側向中心合攏",
        clock: "一條放射狀邊緣繞中心掃過一整圈",
        fan: "多片扇葉繞中心並行掃過",
        dots: "網格中的圓點逐漸擴大直至連成一片",
        slide: "新圖片從一側滑入，同時舊圖片向外滑出",
        darkness: "在起始暗度上換圖，再動到結束暗度；1 → 0 是從黑場中浮現。亮度只在轉場期間有效",
        throughColor: "用純色蓋住畫面，停留一段時間再顯露新圖片；淡入黑／白、光圈至黑場、閃白（不保持）都用它",
        exposure: "畫面按曝光燒到白，高光先到、暗部最後，再從白裡落回新畫面；暗部提亮為 0 時黑色不會變白",
        ruleReveal: "按一張灰度圖指定的順序換畫面：暗的地方先換，亮的地方最後換"
    },
    wipeDirection: {
        left: "左",
        right: "右",
        top: "上",
        bottom: "下"
    },
    blindsOrientation: {
        horizontal: "水平",
        vertical: "垂直"
    },
    clockDirection: {
        clockwise: "順時針",
        counterclockwise: "逆時針"
    },
    irisShape: {
        circle: "圓形",
        ellipse: "橢圓"
    },
    throughColorPattern: {
        plain: "純色（淡化）",
        linear: "柔和邊緣",
        blinds: "百葉",
        iris: "光圈"
    },
    throughColorUncover: {
        retreat: "原路退回",
        continue: "繼續下一頁"
    },
    imageOperation: {
        create: "建立／更新",
        setSource: "設定來源"
    },
    vfxOperation: {
        pause: "凍結",
        resume: "繼續",
        setRate: "設定速度"
    },
    vfxBlend: {
        normal: "正常（不透明素材）",
        screen: "濾色（黑底輝光素材）",
        multiply: "正片疊底（白底陰影素材）",
        lighten: "變亮",
        colorDodge: "顏色減淡",
        overlay: "疊加"
    },
    vfxFit: {
        cover: "覆寫",
        contain: "包含",
        fill: "延展"
    },
    vfx: {
        name: "特效名稱",
        source: "來源",
        sourceClip: "素材",
        clip: "迴圈素材",
        blendMode: "混合模式",
        opacity: "不透明度（0-1）",
        fit: "最適",
        zIndex: "層級",
        loop: "迴圈",
        rate: "速度（1 = 正常）",
        showOpacity: "不透明度（本次）",
        showRate: "速度（本次）",
        fade: "淡入淡出（秒）"
    },
    weather: {
        density: "數量",
        sizeNear: "近景大小",
        sizeFar: "遠景大小",
        sway: "飄擺",
        streak: "拖影",
        wind: "風向（度）",
        fallSpeed: "落速",
        flutter: "翻飛",
        solidity: "濃度",
        depthSpread: "景深差"
    },
    cameraOperation: {
        reset: "重設鏡頭"
    },
    cameraResetHint: "重設機位、色調與鏡頭效果",
    cameraLook: {
        memory: "回憶",
        monologue: "心理獨白",
        mono: "單色",
        moonlight: "月光",
        faint: "意識模糊",
        hangover: "宿醉"
    },
    cameraLens: {
        blink: "眨眼",
        slowBlink: "慢眨眼",
        vignettePulse: "暗角脈衝"
    },
    cameraLookHint: {
        channel: "後新增的色調會覆寫舞台壓暗。重設鏡頭會清除色調",
        monologue: "只降低整個舞台的飽和度與亮度。要壓暗四周，請另加一行暗角",
        hangover: "畫面會先搖晃兩次，再落到最終色調。這一行會等搖晃結束，時長決定搖晃的快慢"
    },
    transformChannel: {
        reveal: "揭示",
        search: "搜尋效果",
        noMatch: "沒有相符的效果",
        inherit: "繼承",
        maskSettings: "遮罩設定",
        maskSize: "尺寸",
        maskPosition: "位置",
        maskRepeat: "重複",
        maskMode: "模式",
        clipShape: {
            inset: "矩形",
            circle: "圓形",
            ellipse: "橢圓",
            raw: "自訂路徑"
        },
        clipParam: {
            top: "上 %",
            right: "右 %",
            bottom: "下 %",
            left: "左 %",
            radius: "半徑 %",
            radiusX: "橫向半徑 %",
            radiusY: "縱向半徑 %",
            x: "中心 X %",
            y: "中心 Y %"
        },
        restore: "還原{channel}",
        restored: "已還原",
        add: "新增",
        remove: "移除",
        xAlign: "X",
        yAlign: "Y"
    },
    transformChannelGroup: {
        geometry: "位置與縮放",
        filter: "濾鏡",
        look: "色調",
        lens: "鏡頭",
        composite: "合成",
        text: "文字",
        timing: "時序"
    },
    displayableOperation: {
        transform: "變換",
        loop: "迴圈",
        stopLoop: "停止迴圈",
        bringToFront: "置頂",
        mask: "遮罩",
        clearMask: "清除遮罩",
        clip: "裁切路徑",
        clearClip: "清除裁切",
        filter: "濾鏡",
        clearFilter: "清除濾鏡",
        backdrop: "毛玻璃",
        blend: "混合模式",
        darken: "變暗",
        circleReveal: "圓形展開",
        circleClose: "圓形收攏",
        wipe: "滑動揭示"
    },
    displayableEffectHint: {
        mask: "將圖像資產用作 CSS 遮罩",
        clearMask: "移除目前遮罩",
        clip: "套用 CSS 裁切（clip-path）",
        clearClip: "移除目前裁切路徑",
        filter: "套用 CSS 濾鏡（例如 blur(4px) grayscale(1)）",
        clearFilter: "移除目前濾鏡",
        backdrop: "用 CSS backdrop-filter 虛化背後透出的內容（例如 blur(8px)）",
        blend: "通過 mix-blend-mode 與背後的畫面混合",
        darken: "淡入淡出一個暗色疊加層，數值範圍為 0~1（僅適用於圖片/角色類目標）",
        circleReveal: "通過動畫遮罩實現圓形展開",
        circleClose: "通過動畫遮罩實現圓形收攏",
        wipe: "通過動畫裁切路徑（clip-path）實現硬邊方向性顯現效果（無羽化）"
    },
    textOperation: {
        create: "建立／更新",
        setText: "設定文字",
        setFontSize: "設定字型大小",
        setFontColor: "設定字型顏色",
        setFont: "設定字型"
    },
    layerOperation: {
        setZIndex: "設定層級"
    },
    videoOperation: {
        play: "播放",
        pause: "暫停",
        resume: "繼續",
        stop: "停止",
        seek: "跳到"
    },
    audioOperation: {
        setBgm: "設定背景音樂",
        playSound: "播放音效",
        stopSound: "停止音效",
        pauseSound: "暫停音效",
        resumeSound: "恢復音效",
        setVolume: "設定音量",
        setRate: "設定倍速",
        muteSound: "靜音／取消靜音",
        seekSound: "跳轉位置"
    },
    waitMode: {
        duration: "時長",
        click: "點擊"
    },
    branch: {
        if: "如果",
        elseIf: "否則如果",
        else: "否則"
    },
    narration: {
        editHint: "點擊該行以編輯旁白文字"
    },
    choice: {
        prompt: "提示語"
    },
    choiceOption: {
        optionText: "選項文字",
        hiddenWhen: "隱藏條件",
        disabledWhen: "停用條件",
        hint: "保持某個條件為空即可始終顯示／啟用該選項"
    },
    jump: {
        targetScene: "目標場景",
        returnable: "目標場景結束後返回"
    },
    setVariable: {
        missingScene: "場景遺失"
    },
    note: {
        label: "備註"
    },
    blueprint: {
        storyActionTitle: "故事動作",
        name: "藍圖名稱"
    },
    plugin: {
        missingOption: "{value}（遺失）"
    },
    audio: {
        track: "音軌",
        trackDefault: "預設（{name}）",
        soundName: "音效名稱",
        bgmAsset: "背景音樂資產",
        soundAsset: "音效資產",
        fade: "淡入淡出（秒）",
        seekTime: "跳轉到（秒）",
        volume: "音量",
        rate: "倍速",
        loop: "迴圈",
        waitForEnd: "等待播放結束"
    },
    image: {
        imageName: "圖片名稱",
        imageAsset: "圖片資產",
        autoFit: "自動最適"
    },
    text: {
        textName: "文字名稱",
        fontSize: "字型大小",
        fontColor: "字型顏色",
        outlineWidth: "描邊寬度",
        outlineColor: "描邊顏色",
        text: "文字"
    },
    layer: {
        zIndex: "層級",
        zIndexRowHint: "圖層的初始層級由場景的圖層順序決定"
    },
    video: {
        videoName: "影片名稱",
        videoAsset: "影片資產",
        seekTime: "跳轉到（秒）",
        hideOnEnd: "播放結束後隱藏",
        leave: "退場",
        waitForEnd: "等待播放結束",
        skipHint: "玩家可點擊或按略過鍵提前結束影片"
    },
    input: {
        shape: "振動樣式",
        leftMotor: "左馬達（0-1）",
        rightMotor: "右馬達（0-1）",
        waitForRumble: "等待振動結束",
        state: "狀態",
        action: "輸入動作",
        anyAction: "任意輸入動作",
        holdSeconds: "按住時長（秒）",
        pressCount: "按鍵次數",
        timeout: "時限（秒）",
        result: "結果變數",
        noResult: "無"
    },
    nvl: {
        hint: "子行在 NVL 模式下執行；下方的變換在 NVL 圖層進入時播放",
        motionLabel: "NVL 進入動畫"
    },
    character: {
        objectName: "後續稱呼為",
        displayName: "顯示為",
        chooseHint: "先選擇一個角色，再選擇其外觀",
        overrideImage: "覆寫圖片",
        puppetMotion: "動作",
        puppetExpression: "表情",
        puppetSkin: "皮膚",
        puppetNone: "無",
        puppetSkinDefault: "模型預設",
        puppetParams: "參數",
        puppetParamId: "參數",
        puppetParamValue: "數值",
        puppetParamAdd: "新增參數",
        puppetParamRemove: "移除參數",
        puppetNoParams: "該行尚未設定任何參數",
        notPuppetHint: "該角色由 Studio 繪製，沒有可設定的執行時狀態"
    },
    asset: {
        missing: "資產遺失",
        none: "無資產",
        clear: "清除資產",
        selectTitle: "選擇{label}",
        change: "更換"
    },
    displayableEffect: {
        maskImage: "遮罩圖片",
        clipPath: "裁切路徑",
        cssFilter: "CSS 濾鏡",
        backdropFilter: "CSS 毛玻璃（backdrop-filter）",
        blendMode: "混合模式",
        darkness: "暗度（0-1）"
    },
    transform: {
        presetMode: "預設",
        motionMode: "動效",
        preset: "預設",
        zoom: "縮放",
        xOffset: "X 偏移",
        yOffset: "Y 偏移",
        params: "參數",
        fromCharacter: "來自角色"
    },
    background: {
        image: "圖片",
        color: "顏色",
        missing: "圖片遺失",
        none: "無圖片",
        change: "更換",
        select: "選擇",
        clearImage: "清除圖片",
        selectImageTitle: "選擇背景圖片"
    },
    control: {
        labelName: "標籤名稱",
        gotoTarget: "跳到標籤",
        noLabels: "本場景沒有標籤",
        conditionContainer: "條件容器，在其下新增條件分支作為子項",
        control: "控制",
        sequence: "順序",
        parallel: "並行",
        race: "競速",
        repeat: "重複",
        rowsAfter: "後續行",
        rowsAfterWait: "組完成後開始",
        rowsAfterStart: "與組同時開始",
        times: "次數",
        loopKind: "迴圈方式",
        loopKindTimes: "按次數",
        loopKindUntil: "直到條件成立",
        until: "何時停止",
        untilHint: "條件為假時重複執行，條件成立時停止；條件在每輪開始前檢查，因此初始即成立的條件會使整組一次都不執行",
        breakHint: "跳出本行所在的重複組；不在重複組裡時它什麼也不做",
        cutVariant: "變體",
        cutHint: "該變體的劇情在此行結束，其後的內容不進入該變體；其餘變體不受影響，也沒有這一行",
        cutMissingVariant: "已刪除的變體，現按{name}讀取",
        cutNoVariants: "沒有變體",
        endingName: "結局名稱",
        endingPage: "結束後顯示的頁面",
        endingPageInherit: "與專案設定相同",
        endingPageNone: "不顯示任何頁面",
        quitPage: "結束後顯示的頁面",
        quitPageUnset: "未設定",
        quitHint: "本次遊玩在此行結束，隨後顯示該頁面，不記錄結局",
        pagePage: "頁面",
        pageHint: "頁面在劇情上方開啟，劇情會等到頁面用「關閉本疊加頁面」關閉自己後再繼續。關閉時返回的結果按變數類型寫入結果變數；沒有返回結果時變數保持原值",
        branch: "分支",
        elseHint: "之前的分支均不相符時執行此分支"
    },
    condition: {
        brokenExpression: "該運算式無法解析，它引用的變數可能已被重新命名或刪除；修復之前該分支恆為假",
        clear: "清除條件",
        discardGraph: "切換後將刪除該條件的藍圖",
        discardGraphDetail: "該藍圖不在場景的復原記錄中，刪除後無法恢復"
    },
    declaration: {
        name: "名稱",
        type: "類型",
        default: "預設值",
        description: "描述"
    }
} satisfies LocaleNamespace<"storyInspector">;
