/**
 * The plugin's own message bundle: the names the dialogue toolbar's effects panel shows.
 *
 * Nothing here reaches a player. The effect changes how the author's text moves, never what it says.
 *
 * Comments in English per project convention.
 */

export const TEXT_EFFECTS_MESSAGES = {
    messages: {
        en: {
            shake: "Shake",
            wave: "Wave",
            pulse: "Pulse",
            size: "Dynamic size",
            tip: "Tooltip",
            intensity: "Intensity",
            speed: "Speed",
            amount: "Amount",
            title: "Title",
            body: "Body",
        },
        zh: {
            shake: "抖动",
            wave: "波浪",
            pulse: "脉动",
            size: "动态字号",
            tip: "词条提示",
            intensity: "强度",
            speed: "速度",
            amount: "幅度",
            title: "标题",
            body: "内容",
        },
        ja: {
            shake: "揺れ",
            wave: "波",
            pulse: "脈動",
            size: "サイズ変化",
            tip: "用語ヒント",
            intensity: "強さ",
            speed: "速さ",
            amount: "幅",
            title: "タイトル",
            body: "本文",
        },
        "zh-Hant": {
            shake: "抖動",
            wave: "波浪",
            pulse: "脈動",
            size: "動態字型大小",
            tip: "詞條提示",
            intensity: "強度",
            speed: "速度",
            amount: "幅度",
            title: "標題",
            body: "內容",
        },
    },
} as const;
