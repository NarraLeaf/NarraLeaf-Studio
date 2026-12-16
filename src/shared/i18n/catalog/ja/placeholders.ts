import type { LocaleNamespace } from "../types";

export const placeholders = {
    // 読み込み時に登録される静的なパネル／エディタのモジュール名（各モジュールの index を参照）
    moduleTitles: {
        welcome: "ようこそ",
        project: "プロジェクト",
        properties: "プロパティ",
        characters: "キャラクター",
        story: "ストーリー",
        storyCommands: "カスタムコマンド",
        localization: "ローカライズ",
        voice: "ボイス",
        assets: "アセット",
        console: "コンソール",
        problems: "問題",
        agentLog: "エージェントログ",
        storyMotion: "ストーリーモーション",
        stageTimeline: "ステージタイムライン",
        dashboard: "ダッシュボード",
        search: "検索",
        keybindings: "キーボードショートカット",
        history: "履歴",
        notifications: "ワークスペース通知",
        plugins: "プラグイン",
        variables: "変数",
        dictionary: "辞書",
        storyComments: "コメント",
    },
} satisfies LocaleNamespace<"placeholders">;
