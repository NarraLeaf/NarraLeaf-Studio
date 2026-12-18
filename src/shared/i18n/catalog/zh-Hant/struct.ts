import type { LocaleNamespace } from "../types";

export const struct = {
    field: {
        name: "名稱",
        type: "類型",
        add: "新增欄位",
        remove: "刪除欄位",
        newName: "欄位",
        none: "沒有欄位",
        engineOwned: "該清單的欄位由引擎提供",
        pluginOwned: "該清單的欄位由外掛提供",
        picker: "欄位",
        visiblePicker: "顯示欄位",
        pickerEmpty: "不綁定欄位"
    },
    shape: {
        label: "結構",
        custom: "自訂"
    },
    row: {
        add: "新增一行",
        remove: "刪除該行",
        duplicate: "複製該行",
        moveUp: "上移",
        moveDown: "下移",
        none: "沒有內容",
        number: "#"
    },
    image: {
        select: "選擇圖片",
        selectTitle: "選擇圖片",
        clear: "清除圖片"
    }
} satisfies LocaleNamespace<"struct">;
