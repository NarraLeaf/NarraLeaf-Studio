import type { LocaleNamespace } from "../types";

export const documents = {
    tooNew: {
        message: "{subject} 由更新版本的 NarraLeaf Studio 寫入（{kind}格式 v{version}），目前建置最高讀到 v{supported}",
        kind: {
            story: "故事",
            storyIndex: "故事庫",
            storyAnimation: "動畫",
            uiDocument: "頁面",
            uiGraphs: "頁面藍圖",
            blueprints: "藍圖",
            variables: "變數",
            saveSchema: "存檔結構",
            storyCommands: "自訂指令",
            localization: "翻譯",
            localizationKeys: "翻譯鍵",
            voice: "配音",
            brand: "設計",
            appTags: "變體",
            dlc: "DLC",
            assetSets: "資產集",
            audioTracks: "音軌",
            characters: "角色"
        }
    }
} satisfies LocaleNamespace<"documents">;
