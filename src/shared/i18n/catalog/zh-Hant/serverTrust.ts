import type { LocaleNamespace } from "../types";

export const serverTrust = {
    window: "伺服器信任",
    title: "信任該伺服器",
    issuedBy: "頒發者：{subject}",
    fingerprint: "指紋",
    meaning: "信任後，該頒發機構簽發的憑證將被本帳號接受",
    confirm: "信任",
    cancel: "取消",
    working: "信任中…",
    error: {
        load: "無法讀取該伺服器的資訊",
        trust: "未能信任該頒發機構"
    }
} satisfies LocaleNamespace<"serverTrust">;
