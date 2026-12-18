import type { LocaleNamespace } from "../types";

export const saveSchema = {
    title: "存檔欄位",
    open: "存檔欄位",
    field: {
        name: "名稱",
        type: "類型",
        default: "預設值",
        defaultPlaceholder: "預設值",
        add: "新增欄位",
        remove: "刪除欄位",
        removeArmed: "再次點擊以刪除該欄位",
        newName: "欄位"
    }
} satisfies LocaleNamespace<"saveSchema">;
