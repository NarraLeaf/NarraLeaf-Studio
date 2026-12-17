import type { LocaleNamespace } from "../types";

export const projectTrust = {
    window: "專案信任",
    title: "信任該專案",
    untrusted: "該專案並非由 Studio 建立。受信任前可以編輯，但無法執行、預覽、建置、測試或與伺服器同步",
    meaning: "信任後，該專案自帶的程式碼將在本機執行",
    later: "可在設定的「受信任的專案」中變更",
    confirm: "信任",
    cancel: "暫不",
    error: {
        load: "無法讀取該專案的資訊"
    }
} satisfies LocaleNamespace<"projectTrust">;
