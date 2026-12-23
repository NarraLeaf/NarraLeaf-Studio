import type { LocaleNamespace } from "../types";

export const refactor = {
    command: {
        renameScene: "重新命名場景並更新引用",
        renameSceneNeedsScene: "先開啟要重新命名的場景"
    },
    menu: {
        rename: "重新命名…",
        findReferences: "尋找所有引用",
        renameVariable: "重新命名變數“{name}”…",
        findVariableReferences: "尋找“{name}”的所有引用",
        renameLabel: "重新命名標籤…",
        renameScene: "重新命名並更新引用…"
    },
    dialog: {
        titleVariable: "重新命名變數",
        titleLabel: "重新命名標籤",
        titleScene: "重新命名場景",
        titleCharacter: "重新命名角色",
        newName: "新名稱",
        confirm: "重新命名",
        summary: {
            other: "將修改 {count} 處"
        },
        followers: {
            other: "另有 {count} 處按標識引用，自動跟隨"
        },
        followersTitle: "按標識引用的位置",
        failures: "以下運算式無法自動改寫，請手動修改後重新執行重新命名",
        reformatted: "已統一空格",
        required: "必定修改",
        applyFailed: "重新命名未能完成"
    },
    problem: {
        empty: "請輸入名稱",
        reserved: "該名稱為運算式語言保留字",
        taken: "該名稱已被使用"
    },
    slot: {
        declaration: "聲明",
        registry: "變數面板",
        assignTarget: "賦值目標",
        assignValue: "賦值運算式",
        inputTarget: "輸入結果",
        pageTarget: "頁面結果",
        condition: "條件",
        loopCondition: "迴圈條件",
        hiddenWhen: "隱藏條件",
        disabledWhen: "停用條件",
        text: "行內取值",
        label: "標籤",
        goto: "跳轉",
        sceneName: "場景名稱",
        characterName: "角色名稱",
        speaker: "說話人",
        blueprintNode: "藍圖節點"
    },
    site: {
        line: "第 {line} 行",
        blueprint: "藍圖 {name}",
        unnamedBlueprint: "未命名"
    },
    refs: {
        toggle: "引用",
        reads: "讀取位置",
        writes: "寫入位置",
        none: "暫無引用"
    },
    history: {
        rename: "將 {from} 重新命名為 {to}"
    }
} satisfies LocaleNamespace<"refactor">;
