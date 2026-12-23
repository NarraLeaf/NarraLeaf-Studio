import type { LocaleNamespace } from "../types";

export const serverSession = {
    window: "伺服器登入",
    title: "在該專案中使用此登入",
    signedInAs: "已登入為 {name}",
    unused: "該專案尚未使用過此登入",
    meaning: "使用後，該專案以 {name} 的身份上傳和取得版本",
    later: "可在該專案的 NarraLeaf Team 中變更",
    confirm: "使用",
    cancel: "不使用",
    error: {
        load: "無法讀取登入資訊"
    }
} satisfies LocaleNamespace<"serverSession">;
