import type { LocaleNamespace } from "../types";

export const storyComments = {
    suggest: "建議修改",
    suggestClear: "不提建議",
    suggestPlaceholder: "這一行改成…",
    suggestedText: "建議改為",
    applySuggestion: "採納",
    suggestionApplied: "已採納",
    suggestionUnavailable: "這一行不是文字行，無法直接採納",
    add: "新增註解",
    open: "開啟註解",
    count: {
        other: "{count} 條註解"
    },
    placeholder: {
        new: "輸入註解",
        reply: "回覆"
    },
    submit: "發表",
    reply: "回覆",
    edit: "編輯",
    save: "儲存",
    cancel: "取消",
    edited: "已編輯",
    resolve: "標為已解決",
    reopen: "重新開啟",
    resolved: "已解決",
    resolvedBy: "由 {name} 標為已解決",
    todo: "待辦",
    markTodo: "標為待辦",
    clearTodo: "取消待辦",
    deleteComment: "刪除註解",
    deleteThread: "刪除註解執行緒",
    unnamedAuthor: "未署名",
    authorHint: "註解署名取自設定中版本控制的作者名稱",
    signedAs: "署名：{name}",
    picture: "圖片",
    openPicture: "檢視大圖",
    pictureUnavailable: "無法讀取圖片",
    orphan: "未找到對應的行",
    orphanGroup: "未找到對應的行",
    unknownScene: "未知場景",
    unknownStory: "未知故事",
    filter: {
        open: "未解決",
        resolved: "已解決",
        todo: "待辦",
        all: "全部",
        allAuthors: "全部作者",
        author: "作者"
    },
    search: "搜尋註解",
    empty: "暫無註解",
    noMatches: "沒有相符的註解",
    history: {
        create: "新增註解",
        reply: "回覆註解",
        edit: "編輯註解",
        deleteComment: "刪除註解",
        deleteThread: "刪除註解執行緒",
        deleteOrphans: "刪除失效註解",
        resolve: "將註解標為已解決",
        reopen: "重新開啟註解",
        markTodo: "將註解標為待辦",
        clearTodo: "取消註解待辦",
        reanchor: "將註解移到其他行"
    }
} satisfies LocaleNamespace<"storyComments">;
