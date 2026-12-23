import type { LocaleNamespace } from "../types";

export const launcher = {
    nav: {
        projects: "專案",
        servers: "NarraLeaf Team",
        plugins: "外掛",
        learning: "學習",
        settings: "設定"
    },
    projects: {
        title: "專案",
        addProject: "新增專案",
        openProject: "開啟專案",
        recentTitle: "最近專案",
        openFolder: "開啟資料夾",
        openNamed: "開啟 {name}",
        search: {
            placeholder: "搜尋專案",
            clear: "清除搜尋",
            empty: "沒有相符“{query}”的專案"
        },
        empty: {
            title: "歡迎使用 NarraLeaf Studio",
            subtitle: "開啟過的專案會顯示在此處",
            openFolder: "開啟…"
        },
        errorReveal: "開啟專案資料夾失敗",
        removeFromRecent: "從最近清單中移除",
        removeConfirm: {
            title: "從最近清單中移除",
            message: "{name} 將不再出現在此清單中，磁碟上的檔案不會被刪除",
            confirm: "移除"
        },
        removeProject: "移除此專案",
        removeProjectConfirm: {
            title: "刪除專案",
            message: "{name} 的專案資料夾將被移到{trash}，可從中恢復",
            confirm: "刪除"
        },
        trashMac: "垃圾桶",
        trashOther: "資源回收筒",
        errorProjectOpen: "請先關閉正在使用此專案的視窗",
        errorRemoveProject: "刪除專案失敗",
        moreActions: "更多操作",
        moreActionsNamed: "{name} 的更多操作",
        removeNamedFromRecent: "將 {name} 從最近專案中移除",
        errorCreate: "新增專案失敗",
        errorOpenFolder: "開啟資料夾失敗",
        missing: {
            reasonFolderMissing: "此專案資料夾已被刪除或移動",
            reasonNotAProject: "此資料夾已不是 NarraLeaf 專案",
            dialogTitle: "找不到此專案",
            note: "移除只會更新此清單，不會刪除磁碟上的任何檔案",
            relocate: "重新定位…",
            remove: "從清單移除",
            errorNotAProject: "所選資料夾不是 NarraLeaf 專案"
        },
        team: {
            label: "團隊專案",
            on: "{server} 上的團隊專案",
            signedOut: "未登入 {server}",
            listFailed: "無法讀取團隊專案：{reason}",
            gate: {
                title: "未登入 {server}",
                message: "該專案儲存在伺服器上。不登入時仍可開啟，修改僅儲存在本機",
                note: "轉為個人專案會保留全部內容與版本歷史，此後不再與伺服器同步",
                openAnyway: "不登入，直接開啟",
                signIn: "登入",
                detach: "轉為個人專案",
            },
            detachConfirm: {
                title: "轉為個人專案",
                message: "{name} 將不再與 {server} 同步，內容與版本歷史保留在本機",
                confirm: "轉為個人專案"
            },
            errorDetach: "轉為個人專案失敗",
            uncloned: "{server} 上尚未複製的專案",
            notCloned: "未複製",
            details: "查看詳細資料",
            detailsTitle: "專案詳細資料",
            newOn: "在 {server} 上新建團隊專案",
            upload: {
                action: "上傳到 {server}…",
                title: "上傳到 {server}",
                message: "{name} 將成為 {server} 上的團隊專案。內容與版本歷史會一併上傳，本機的專案資料夾繼續使用",
                note: "上傳後可在網頁控制台中新增成員",
                confirm: "上傳",
                busy: "正在上傳…",
                failed: "未能上傳專案",
                taken: "伺服器上已有應用程式 ID 相同的專案",
            },
            clone: {
                action: "複製",
                hint: "複製 {name}",
                title: "複製團隊專案",
                message: "{name} 尚未複製到本機。是否從 {server} 複製該專案？下一步可選擇副本的存放位置",
                confirm: "複製"
            }
        }
    },
    servers: {
        manage: "新增伺服器",
        empty: {
            title: "NarraLeaf Team",
            description: "多人可透過 Team 伺服器同時編輯同一個專案。伺服器由團隊自行部署，位址和帳號由其管理員提供",
            action: "新增伺服器",
            guide: "部署伺服器",
        },
        choose: "選擇一台伺服器",
        switch: "切換伺服器",
        newProject: "新建專案",
        loading: "正在讀取專案清單",
        noProjects: "該伺服器上暫無專案",
        linkNotFound: "{server} 上沒有連結中的專案，或目前帳號無權檢視",
        linkEmpty: "{name} 在伺服器上尚無內容",
        tabs: {
            projects: "專案",
            todos: "我的待辦",
            active: "活躍專案"
        },
        open: "開啟",
        get: "複製",
        here: "已在本機",
        todos: {
            loading: "正在讀取待辦",
            problem: "暫時無法讀取待辦",
            empty: "暫無待辦",
            noProject: "未關聯專案",
            cloneHint: "複製 {name}",
            due: "{date} 截止",
            status: {
                open: "待處理",
                doing: "進行中"
            }
        },
        active: {
            empty: "近 7 天暫無活躍專案",
            online: "{names} 正在使用",
            notHere: "未複製"
        },
        nothingSent: "尚未發送內容",
        lastVersion: "上一個版本 {date}",
        lastVersionBy: "上一個版本 {date}，由 {name} 記錄",
        problem: {
            noToken: "本機無法存取該伺服器，請使用權杖重新新增",
            refused: "該伺服器拒絕本機登入的帳號",
            unreachable: "該伺服器沒有回應",
            nameTaken: "該伺服器上已有同名專案",
            alreadyPublished: "本專案已以其他名稱存在於該伺服器",
            unknown: "無法讀取該伺服器"
        },
        unsent: {
            title: "專案未發送",
            message: "{name} 已在本機建立，未發送到 {server}",
            open: "開啟專案",
            close: "關閉"
        },
        detail: {
            back: "全部專案",
            loading: "正在讀取該專案",
            more: "更多操作",
            moreNamed: "{name} 的更多操作",
            createdBy: "建立者",
            created: "建立於",
            lastVersion: "上一個版本",
            stage: "舞台",
            scenes: "場景",
            assets: "資產",
            unread: "伺服器尚未讀取該專案",
            empty: "該專案尚未收到任何內容",
            versions: "最近的版本",
            noVersions: "沒有記錄任何版本",
            versionsUnavailable: "該專案的版本暫無法使用",
            olderVersions: "更早的版本不在此顯示"
        },
        forget: {
            action: "從該伺服器移除",
            title: "從該伺服器移除",
            message: "{name} 將不再出現在 {server} 的專案清單中，存放庫及其中的所有版本仍保留在伺服器上",
            confirm: "移除",
            cancel: "取消",
            failed: "專案未能移除"
        },
        people: {
            title: "成員",
            loading: "正在讀取成員清單",
            none: "該伺服器上暫無帳號",
            operator: "管理員",
            disabled: "已停用",
            serviceAccount: "服務帳號",
            noAddress: "該帳號未設定郵箱位址"
        }
    },
    recentCount: {
        other: "{count} 個最近專案"
    }
} satisfies LocaleNamespace<"launcher">;
