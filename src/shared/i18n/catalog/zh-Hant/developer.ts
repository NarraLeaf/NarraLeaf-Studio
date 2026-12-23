import type { LocaleNamespace } from "../types";

export const developer = {
    copyId: {
        surface: "複製 {label} ID",
        element: "複製元素 ID",
        asset: "複製資產 ID",
        assetGroup: "複製群組 ID",
        character: "複製角色 ID",
        characterGroup: "複製群組 ID",
        story: "複製故事 ID",
        chapter: "複製章節 ID",
        scene: "複製場景 ID",
        storyRow: "複製行 ID"
    },
    copied: "已複製 ID",
    copyFailed: "無法複製 ID"
} satisfies LocaleNamespace<"developer">;
