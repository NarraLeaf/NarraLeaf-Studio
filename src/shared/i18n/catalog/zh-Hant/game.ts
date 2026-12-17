import type { LocaleNamespace } from "../types";

export const game = {
    inputHints: {
        select: "選擇",
        confirm: "確認",
        back: "返回",
        advance: "繼續",
        stageControls: "選單"
    },
    storage: {
        scan: "待核對的寫入",
        restore: "查看待復查項",
        stop: "停止接收這一筆",
        pending: "正在處理這筆寫入，請稍後復查",
        unseen: "播放器尚未接收這筆寫入。停止接收後，即使它稍後到達也會被拒絕。已受理的寫入會繼續",
        unsupported: "此版本播放器不支援進一步核對，結果仍未知",
        readFailed: "目前資料讀取失敗，請稍後復查",
        ackFailed: "確認失敗，請再次復查",
        checkFailed: "暫時無法核對，請檢查連線後復查",
        firstComplete: "首次建立已完成",
        firstAborted: "首次建立已中止",
        historyUnknown: "此前寫入的結果未知",
        closed: "已停止接收這一筆。此前的結果未知",
        refused: "播放器拒絕了這筆請求",
        present: "目前有資料",
        missing: "目前沒有資料",
        storedNull: "目前儲存的值為 null",
        save: "存檔寫入未確認",
        delete: "存檔刪除未確認",
        set: "設定或進度修改未確認",
        remove: "設定或進度刪除未確認",
        unknown: "未知目標",
        verify: "請先核對存檔欄位或設定，再決定是否重試。若無法查看，請先檢查儲存空間和連線",
        check: "復查",
        checking: "正在核對這次請求並讀取目前資料…",
        checked: "已核對目前資料。請查看後再決定下一步",
        unknownResult: "結果仍未確認。為保護目前資料，此項暫時無法寫入或刪除",
        dismiss: "知道了"
    },
    saveLoad: {
        refused: "該存檔無法讀取。遊戲從目前位置繼續",
        refusedOtherStory: "該存檔來自另一個版本的故事。遊戲從目前位置繼續",
        notApplied: "讀取存檔：「{id}」未生效，執行中的遊戲保持不變。{detail}",
        putBack: "讀取存檔：「{id}」未生效，執行中的遊戲已恢復。{detail}",
        notRestored: "讀取存檔：「{id}」未生效，執行中的遊戲無法恢復。{detail}",
        otherStory: "讀取存檔：「{id}」來自另一個版本的故事",
        storyStarted: "讀取存檔：「{id}」寫在本專案的另一個故事裡，已啟動該故事來承接它",
        relaunchedRow: "讀取存檔：「{id}」來自另一次建置，已從該存檔記錄的行重新開始故事",
        relaunchedScene: "讀取存檔：「{id}」來自另一次建置，其記錄的行已不存在，已從該行所在場景的開頭重新開始故事",
        rowLaunchRelaunchedRow: "讀取存檔：「{id}」來自一次「從這一行開始播放」的執行，已從該存檔記錄的行重新開始故事",
        rowLaunchRelaunchedScene: "讀取存檔：「{id}」來自一次「從這一行開始播放」的執行，其記錄的行已不存在，已從該行所在場景的開頭重新開始故事",
        detail: {
            unreadable: "該存檔無法讀取。{error}",
            missing: "該 id 下沒有存檔",
            malformed: "儲存的內容不是存檔格式",
            unsupported: "該存檔的格式本次建置無法讀取",
            policy: "本專案不恢復來自其他建置的舊存檔",
            unanchored: "該存檔未記錄位置，無法據此重新開始故事",
            sceneGone: "該存檔記錄的場景不在本次建置中",
            relaunch: "無法從該存檔記錄的位置重新開始故事。{error}",
            storySwitch: "無法切換到該存檔所屬的故事。{error}",
            unresolvedScene: "該存檔所在的場景不在執行中的故事裡",
            unresolvedElement: "執行中的故事缺少該存檔要放上舞台的內容",
            unresolvedAction: "該存檔停留的故事行不在執行中的故事裡",
            savedAt: "{detail}存檔最後一行：{line}",
            engine: "{error}"
        }
    },
    run: {
        voicePlayFailed: "該行的配音無法播放",
        choiceVoicePlayFailed: "該選項的配音無法播放",
        savedVariableUndeclared: "“{node}”：執行中的故事未聲明該存檔變數",
        valueNotSerializable: "“{node}”：存檔變數只能儲存可寫入存檔檔案的值",
        variablesNotSerializable: "存檔變數與持久變數只能儲存可寫入存檔檔案的值",
        persistenceUnavailable: "此處無法使用持久變數",
        storyMissing: "“{node}”：指定的故事已不在本專案中",
        sceneMissing: "“{node}”：指定的場景已不在本專案中",
        noChoiceMenu: "“{node}”：目前沒有顯示選單",
        noChoiceAtIndex: "“{node}”：選單中沒有第 {index} 個選項",
        saveCaptureFailed: "“{node}”：無法為該存檔截取畫面，存檔已在沒有截圖的情況下寫入",
        relaunchUnavailable: "沒有可重新開始的執行中故事",
        storyNotRestartable: "無法重新開始原先執行的故事",
        saveStoryMissing: "該存檔所屬的故事不在本次建置中",
        storyCannotStart: "此處無法開始故事",
        noGameToResume: "沒有可供恢復的遊戲",
        resume: {
            relaunchRowGone: "本次執行起始的行已不存在，已從場景的第一行開始",
            sceneGone: "正在播放的場景已不存在，已從頭開始故事",
            storyGone: "正在播放的故事已不存在，已從頭開始遊戲",
            rowGoneBefore: "正在播放的行已不存在，已從它的上一行繼續",
            rowGoneSceneStart: "正在播放的行已不存在，已從場景開頭繼續"
        },
        language: {
            noRestart: "遊戲進行中切換了語言，但此處無法重新啟動遊戲。螢幕上的文字、對話記錄與正在播放的配音仍為原先的語言",
            restartFresh: "語言已切換，遊戲將重新啟動，不保留本次遊玩進度",
            saveFailed: "語言已切換，但無法儲存本次遊玩進度，因此未重新啟動遊戲：{error}",
            parked: "已為切換語言暫存本次遊玩進度，遊戲將重新啟動",
            restoring: "正在恢復為切換語言而暫存的遊玩進度",
            resumeFailed: "切換語言後無法恢復遊玩進度：{error}",
            resumeRefused: "為切換語言而暫存的遊玩進度未被接受，仍保留在儲存中",
            restored: "已恢復為切換語言而暫存的遊玩進度",
            returnFailed: "切換語言後遊戲無法回到開頭：{error}"
        }
    },
    crash: {
        title: "遊戲已停止運作",
        detail: "存檔不受影響。重新啟動會回到遊戲的標題畫面",
        restart: "重新啟動",
        showDetails: "詳細資訊",
        copyDetails: "複製詳細資料",
        copied: "已複製到剪貼簿",
        copyFailed: "複製失敗：{error}",
        saveReport: "儲存報告",
        reportSaved: "報告位於 {path}",
        reportFailed: "無法儲存報告：{error}",
        logAt: "記錄位於 {path}",
        bridgeUnavailable: "遊戲的執行時橋接未能載入"
    },
    session: {
        title: "遊戲已經開啟",
        detail: "它正在另一個瀏覽器索引標籤中執行。關閉該索引標籤，然後重新載入本頁",
        reload: "重新載入"
    },
    words: {
        option: "選項",
        unknownSpeaker: "未知"
    }
} satisfies LocaleNamespace<"game">;
