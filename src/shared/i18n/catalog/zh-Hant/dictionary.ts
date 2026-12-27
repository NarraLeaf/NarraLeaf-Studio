import type { LocaleNamespace } from "../types";

export const dictionary = {
    search: "搜尋詞條",
    termTaken: "已有詞條「{term}」",
    add: "新增詞條",
    newTerm: "新詞條",
    empty: "尚無詞條",
    noMatches: "無相符詞條",
    remove: "刪除詞條",
    removeConfirm: "刪除詞條「{term}」",
    addSelection: "將“{term}”加入詞典",
    field: {
        term: "詞條",
        reading: "讀音",
        variants: "異體寫法",
        note: "備註"
    },
    options: {
        suggestReadings: "建議讀音",
        checkVariants: "檢查異體寫法"
    },
    check: "檢查專案",
    checking: "{done}/{total}",
    checkClean: "未發現異體寫法",
    found: {
        other: "{count} 行"
    }
} satisfies LocaleNamespace<"dictionary">;
