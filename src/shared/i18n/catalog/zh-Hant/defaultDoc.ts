import type { LocaleNamespace } from "../types";

export const defaultDoc = {
    rootName: "根節點",
    componentName: "元件",
    pageName: "頁面",
    nameCopy: "{name} 副本",
    speaker: "說話人",
    dialog: {
        interactionLayer: "對白互動圖層",
        panel: "對白面板",
        content: "對白內容",
        avatar: "說話人頭像",
        nametag: "名牌",
        sentence: "句子",
        sentenceText: "目前對白將顯示在此處",
        nextEvent: "對白下一步",
        updateNametagEvent: "更新名牌",
        updateAvatarEvent: "更新說話人頭像"
    },
    notification: {
        list: "通知清單",
        item: "通知項目",
        message: "通知訊息",
        messageText: "通知訊息",
        anotherMessage: "另一條訊息"
    },
    choice: {
        list: "選項清單",
        item: "選項項目",
        text: "選項文字",
        itemText: "選項",
        selectEvent: "選擇選項",
        previewA: "選項 A",
        previewB: "選項 B",
        previewC: "選項 C"
    },
    nvl: {
        interactionLayer: "NVL 互動圖層",
        panel: "NVL 面板",
        list: "NVL 清單",
        nametag: "NVL 名牌",
        texts: "NVL 文字",
        entryText: "對白項目文字將顯示在此處",
        nextEvent: "NVL 下一步"
    }
} satisfies LocaleNamespace<"defaultDoc">;
