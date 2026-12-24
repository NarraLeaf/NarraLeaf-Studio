import type { LocaleNamespace } from "../types";

/** `update` 日本語。ソフトウェア更新：設定パネル、ランチャーのバージョン横の 1 行、ワークスペースの通知、終了時のネイティブダイアログ。 */
export const update = {
    title: "更新",
    status: {
        idle: "NarraLeaf Studio は最新版",
        checking: "更新を確認中…",
        available: "バージョン {version} が公開されている",
        downloading: "バージョン {version} をダウンロード中…",
        preparing: "バージョン {version} を準備中…",
        ready: "バージョン {version} はインストールできる",
        readyFast: "バージョン {version} の準備完了",
        error: "更新を確認できなかった",
        failed: "バージョン {version} をダウンロードできなかった",
        manual: "バージョン {version} をダウンロードできる",
    },
    errors: {
        connection: "ダウンロードサーバーに接続できなかった（{reason}）",
        unsigned: "{host} の更新には署名がないため、ダウンロードしなかった",
        badSignature: "{host} の更新は署名が無効なため、ダウンロードしなかった",
        noVerificationKey: "このビルドには更新を検証する鍵がないため、何もダウンロードしなかった",
    },
    versions: "使用中 {current}",
    readyHint: "Studio の終了時にも適用される",
    retryAt: "{time} に自動で再試行する",
    indicator: {
        label: "ソフトウェア更新",
    },
    actions: {
        check: "更新を確認",
        download: "更新をダウンロード",
        retry: "再試行",
        install: "再起動してインストール",
        restart: "再起動して更新",
        cancel: "更新を中止",
        releaseNotes: "リリースノート",
        openDownloadPage: "ダウンロードページを開く",
    },
    unsupported: {
        macos: "この Studio は自身で更新をインストールできない。新しいバージョンをダウンロードしてアプリを一度置き換えると、以降の更新は自動でインストールされる",
        macosLocation: "現在の場所では Studio 自身を置き換えられない。NarraLeaf Studio を「アプリケーション」フォルダに移動してから開き直す",
        linuxAppImage: "書き込み可能なフォルダーの AppImage から Studio を起動した場合だけ、更新を自動でインストールできる。AppImage を書き込み可能なフォルダーへ移動して開き直すか、リリースページから新しいバージョンをダウンロードする",
        development: "開発ビルドは自身を更新できない",
        platform: "このビルドは自身で更新をインストールできない。リリースページから新しいバージョンをダウンロードする",
    },
    setting: {
        checkOnLaunch: {
            label: "更新を自動で確認",
            description: "Studio の起動直後と、起動中は数時間ごとに新しいバージョンを問い合わせる",
        },
        autoDownload: {
            label: "更新を自動でダウンロード",
            description: "新しいバージョンをバックグラウンドでダウンロードして準備する。Studio を再起動すると適用される",
        },
        source: {
            label: "更新のダウンロード元",
            description: "新しいバージョンのダウンロード元。自動では GitHub と GitCode の速度を比べ、速い方を使う",
            options: {
                auto: "自動",
                gitcode: "GitCode（中国本土）",
            },
        },
    },
    notification: {
        message: "NarraLeaf Studio {version} が公開されている",
        detail: "使用中は {current}",
        action: "更新を見る",
        readyMessage: "NarraLeaf Studio {version} の準備完了",
        readyDetail: "再起動すると更新が完了する",
    },
    launcher: {
        available: "{version} に更新",
        progress: "{version} に更新中…",
        ready: "再起動して {version} に更新",
    },
    quitPrompt: {
        title: "更新の実行中",
        message: "NarraLeaf Studio が更新をダウンロードしている",
        detail: "今終了すると、ダウンロード済みの部分は破棄される",
        keepDownloading: "ダウンロードを続ける",
        quitAnyway: "終了する",
    },
} satisfies LocaleNamespace<"update">;
