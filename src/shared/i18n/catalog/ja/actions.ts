import type { LocaleNamespace } from "../types";

export const actions = {
    devMode: {
        tooltip: "開発モード",
    },
    preview: {
        tooltip: "プレビュー",
    },
    build: {
        tooltip: "プロジェクトをビルド",
    },
    run: {
        devMode: "開発モード",
        preview: "プレビュー",
        runDevMode: "開発モードで実行",
        runPreview: "プレビューを実行",
        switchMode: "実行モードを切り替え",
        menu: "実行とビルド",
        productionBuild: "製品ビルド…",
        // 「製品ビルド」の隣。どちらも何かを起動するのではなくファイルを作る、同じ種類のもの。
        exportPatch: "パッチを書き出す…",
        // 整理ダイアログを開く。Studio が項目ごとに行う整理をプロジェクト全体に一度で行う。
        cleanup: "プロジェクトを整理…",
        runAs: "実行するバリアント",
            runWithDlc: "DLC 付きで実行",
            dlcCount: "{active} / {total}",
        // 開発モードの実行をどの言語で表示するか。プレイヤーの保存した言語とシステム言語の代わりに使う。
        // プロジェクトに言語が二つ以上あるときだけ出る。
        language: "言語",
        languageDetail: "開発モードの実行時に使う言語",
        // 既定の項目。ゲームがプレイヤーのときと同じように言語を決める。
        languageAuto: "自動",
        languageRemoved: "「{name}」がプロジェクトから削除されたため、開発モードの言語を「自動」に戻した",
        languageMissingRun: "開発モードの言語「{code}」はこのプロジェクトの言語にない。実行メニューの「言語」で選び直す",
        // プレビューが保護されたビルドと同じ形で中身を持つかどうか。
        // アセット保護を入れているプロジェクトでだけ出て、初期はオフ。
        previewAsShipped: "配布どおりにプレビュー",
        previewAsShippedDetail: "プレイヤーが受け取る保護された形でプレビューを実行し、起動は遅くなる",
        // 同じ選択を実行ボタンに出すときの言い方。
        asShipped: "配布どおり",
        // 実行が残すセーブと永続データを消す。ゲーム自身がその状態を壊し、起動時にクラッシュするときのための操作。
        // 開発モードとプレビューは別々に持つので、サブメニューは片方だけをリセットする。
        resetData: "プレイヤーデータをリセット",
        // いま実行中のモードの行は無効。動いているプロセスの下でリセットすると、その次の書き込みと競合する。
        resetWhileRunning: "停止するとそのデータをリセットできる",
        resetDevModeConfirm: "開発モードのプレイヤーデータをリセットするか",
        resetPreviewConfirm: "プレビューのプレイヤーデータをリセットするか",
        resetDetail: "このプロジェクトのすべてのセーブと永続データが削除される",
        flushFailed: "インターフェースの最新の変更を保存できなかった。開発モードは最後に保存した版で動いている",
        resetDone: "プレイヤーデータをリセットした",
        resetFailed: "プレイヤーデータをリセットできなかった",
    },
    // 整理ダイアログ。各項目は Studio が項目ごとに行う操作を、プロジェクト全体に対して一度行う。
    cleanup: {
        title: "プロジェクトを整理",
        scanning: "プロジェクトを確認中",
        scanFailed: "プロジェクトを確認できなかった：{message}",
        task: {
            avatars: "アバターを自動で切り抜く",
            projectCache: "プロジェクトのキャッシュを消去",
            blueprintLayout: "すべてのブループリントを整列",
            danglingNodes: "未接続のブループリントノードを削除",
            orphanComments: "対象行のないコメントを削除",
            orphanTranslations: "対応する行のない翻訳を削除",
        },
        // アバターの行の下。切り抜き範囲が設定済みの差分も切り抜き直すかどうか。
        avatarsOverwrite: "既存の切り抜き範囲を置き換える",
        amount: {
            differentials: { other: "差分 {count} 件" },
            blueprints: { other: "ブループリント {count} 件" },
            nodes: { other: "ノード {count} 件" },
            comments: { other: "コメント {count} 件" },
            translations: { other: "翻訳 {count} 件" },
        },
        nothing: "対象なし",
        cacheBusy: "ビルドまたはプレビューで使用中",
        storyUnreadable: "ストーリー「{story}」を読み込めない",
        noUndo: "元に戻せない",
        run: "整理",
        failed: "整理を完了できなかった：{message}",
        done: {
            title: "プロジェクトを整理した：{summary}",
            nothing: "プロジェクトを整理した。変更が必要な項目はなかった",
            separator: "、",
            avatars: "アバター {count} 件を切り抜き",
            projectCache: "キャッシュ {size} を消去",
            blueprintLayout: "ブループリント {count} 件を整列",
            danglingNodes: "ノード {count} 件を削除",
            orphanComments: "コメント {count} 件を削除",
            orphanTranslations: "翻訳 {count} 件を削除",
        },
    },
    file: {
        label: "ファイル",
        new: {
            label: "新規ワークスペース",
            tooltip: "ワークスペースを新規作成",
        },
        open: {
            label: "ワークスペースを開く",
            tooltip: "既存のワークスペースを開く",
        },
        export: {
            label: "プロジェクトを書き出す",
            tooltip: "現在のプロジェクトをパッケージとして書き出す",
        },
        revealProject: {
            label: "プロジェクトの場所を開く",
            tooltip: "このプロジェクトのフォルダーをファイルマネージャーで表示する",
            failed: "プロジェクトフォルダーを開けない",
        },
        returnToLauncher: {
            label: "ランチャーに戻る",
            tooltip: "このプロジェクトを離れてランチャーに戻る",
        },
        close: {
            label: "ウインドウを閉じる",
            tooltip: "このウインドウを閉じる",
        },
    },
    help: {
        label: "ヘルプ",
        welcome: {
            label: "ようこそページを開く",
            tooltip: "ようこそ画面を開く",
        },
        tutorial: {
            label: "チュートリアルを開く",
            tooltip: "基本操作を順番に確認する",
        },
        about: {
            label: "このアプリについて",
            tooltip: "NarraLeaf Studio について",
        },
        exportLogs: {
            label: "ログを書き出す…",
            tooltip: "Studio のすべてのログを ZIP アーカイブとして保存する",
            done: "ログを {path} に保存した",
            failed: "ログを書き出せない",
        },
    },
    export: {
        chooseFolder: "書き出したプロジェクトパッケージを置くフォルダを選ぶ",
        failed: "プロジェクトを書き出せなかった",
        failedWithReason: "{headline}。{reason}",
        // 書き出しに失敗した理由。メインプロセスが返したコードから文言を選ぶ。読むのはプロジェクト、
        // 書くのは選んだフォルダで、各文はどちらか一方について述べる。
        reason: {
            folderProtected: "選んだフォルダは Studio 自身の保存領域の中にある。別のフォルダを選ぶ",
            folderReadOnly: "Studio に選んだフォルダへの書き込み権限がない",
            folderMissing: "選んだフォルダがもう存在しない",
            diskFull: "ディスクの空き容量が足りない",
            projectUnreadable: "Studio にプロジェクト内の一部のファイルの読み取り権限がない",
            projectFileBusy: "プロジェクト内のファイルが別のプログラムで使用中",
            projectChanged: "書き出し中にプロジェクト内のファイルが移動または削除された。もう一度書き出す",
        },
        success: {
            other: "ファイル {count} 件を含むプロジェクトパッケージを書き出した",
        },
    },
} satisfies LocaleNamespace<"actions">;
