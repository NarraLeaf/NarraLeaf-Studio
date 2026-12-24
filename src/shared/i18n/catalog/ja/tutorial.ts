import type { LocaleNamespace } from "../types";

/** `tutorial` - the optional guided tour, offered after first-run setup and replayable from Help. */
export const tutorial = {
    offer: {
        title: "チュートリアル",
        description: "スキップできる章立てのガイドで、「スケルトン」テンプレートからサンプルプロジェクトを作成し、Studio の主な機能を確認する",
        start: "チュートリアルを開始",
        skip: "スキップ",
    },
    overlay: {
        progress: "ステップ {current} / {total}",
        exit: "チュートリアルを終了",
        back: "戻る",
        next: "次へ",
        finish: "完了",
    },
    chapterProgress: "第{current}部 {name}",
    chapterComplete: {
        title: "このパートは完了しました",
        next: "次は{chapter}を始めます",
        startNext: "次のパートを開始",
    },
    chapters: {
        creatingProject: "プロジェクトを作成",
        workspaceOverview: "ワークスペースの概要",
        storyEditor: "ストーリーエディタを試す",
        characters: "キャラクターパネルを試す",
        uiEditor: "インターフェースエディタを試す",
        blueprint: "ブループリント編集を試す",
        localizationAndVoice: "ローカライズとボイス表を試す",
        productionBuild: "本番ビルドを試す",
    },
    launcher: {
        addProject: {
            title: "プロジェクトを追加",
            description: "「プロジェクトを追加」を押し、「スケルトン」テンプレートでチュートリアル用プロジェクトを作成する",
            action: "作成を開始",
        },
    },
    wizard: {
        template: {
            title: "スケルトンテンプレート",
            description: "このチュートリアルでは「スケルトン」テンプレートに固定されている。後の章で使う短いストーリー、キャラクター、タイトルページ、開始ボタンのブループリントが含まれる",
        },
        project: {
            title: "プロジェクト情報",
            description: "プロジェクト名、アプリ ID、保存先を入力する。最後にプロジェクトを復元できるよう、バージョン管理は有効のままになる",
        },
        stage: {
            title: "ステージと言語",
            description: "ステージの大きさと脚本の言語を選ぶ",
        },
        review: {
            title: "確認して作成",
            description: "プロジェクト設定を確認し、「プロジェクトを作成」を選んでワークスペースへ進む",
        },
        waiting: "プロジェクトを作成している…",
    },
    workspace: {
        overview: {
            title: "ワークスペースの概要",
            description: "ストーリーパネル、シーンエディタ、実行コントロールがプロジェクトワークスペースの主な操作場所になる",
        },
        storyPanel: {
            title: "ストーリーパネル",
            description: "左側のストーリーパネルにはストーリー、チャプター、シーンが並ぶ。次に開始シーンを開く",
        },
        scene: {
            title: "シーンエディタ",
            description: "シーンは行の並び。各行は台詞、地の文、コマンドのいずれかになる",
        },
        commands: {
            title: "コマンド",
            description: "シーンの行で / または @ を入力するとコマンドメニューが開き、背景、音楽、キャラクターの動作、ジャンプなどを追加できる",
        },
        manual: {
            title: "コマンドの手引き",
            description: "右側のコマンドの手引きでは、コマンドを検索してパラメータと使い方を確認できる",
        },
        run: {
            title: "プロジェクトを実行",
            description: "実行ボタンを押すと、開発モードでプロジェクトのプレビューが始まる",
        },
    },
    story: {
        addRow: {
            title: "最初の一行を書く",
            description: "シーンエディタの末尾にある「行を追加」を押す",
        },
        typeRow: {
            title: "一行入力する",
            description: "ハイライトされた行に任意の文章を入力し、Enter を押してストーリーに追加する",
        },
    },
    characters: {
        add: {
            title: "キャラクターを作成",
            description: "キャラクターパネルでキャラクター追加ボタンを押す",
        },
        name: {
            title: "キャラクター名を入力",
            description: "任意の名前を入力して「作成」を押す。種類はプリセットのままでよい",
        },
        open: {
            title: "キャラクターを開く",
            description: "一覧で作成したキャラクターを押し、キャラクターエディタを開く",
        },
        poseAdd: {
            title: "ポーズを追加",
            description: "キャラクターエディタのポーズ欄でプラスボタンを押す",
        },
        changeImage: {
            title: "ポーズ画像を選ぶ",
            description: "ポーズ行の画像を変更ボタンを押す",
        },
        group: {
            title: "キャラクター画像を開く",
            description: "画像セレクターでキャラクター画像のフォルダーを開く",
        },
        pickAsset: {
            title: "Narra の立ち絵を選ぶ",
            description: "Narra の画像を押し、新しいキャラクターの立ち絵に設定する",
        },
    },
    ui: {
        surfaces: {
            title: "インターフェースページ",
            description: "UI パネルにはプロジェクトの全ページが並ぶ。この章では内容を変更せずにタイトルページを開いている",
        },
        editor: {
            title: "インターフェースエディタ",
            description: "アウトライン、ツールバー、キャンバス、プロパティパネルを使ってページやゲーム UI を編集する",
        },
        canvas: {
            title: "デザインキャンバス",
            description: "キャンバス上の要素を選ぶと、レイアウトやインタラクション設定を確認できる。この章は説明のみ",
        },
    },
    blueprint: {
        selectStart: {
            title: "開始ボタンを選ぶ",
            description: "UI アウトラインで「開始」要素をクリックする",
        },
        interaction: {
            title: "インタラクションを開く",
            description: "右側のプロパティパネルで「インタラクション」タブに切り替える",
        },
        entry: {
            title: "コントロールブループリントを開く",
            description: "ブループリントの入口を押し、開始ボタンのウィジェットブループリントを開く",
        },
        cleared: {
            title: "ブループリントの準備完了",
            description: "このブループリントにあったノードはガイドで削除済み。次に「マウスクリック」と「ゲーム開始」のノードを追加する",
        },
        addClick: {
            title: "マウスクリックを追加",
            description: "ブループリントのツールバーにあるプラスボタンを押す",
        },
        searchClick: {
            title: "マウスクリックを探す",
            description: "「マウスクリック」を検索する。すでに表示されている場合はそのまま選んでよい",
        },
        pickClick: {
            title: "マウスクリックを選ぶ",
            description: "「マウスクリック」の項目を押す",
        },
        placeClick: {
            title: "マウスクリックを配置",
            description: "プレビューをキャンバス中央へ移動し、空白をクリックして配置する",
        },
        addStart: {
            title: "ゲーム開始を追加",
            description: "もう一度ツールバーのプラスボタンを押す",
        },
        searchStart: {
            title: "ゲーム開始を探す",
            description: "「ゲーム開始」を検索する。すでに表示されている場合はそのまま選んでよい",
        },
        pickStart: {
            title: "ゲーム開始を選ぶ",
            description: "「ゲーム開始」の項目を押す",
        },
        placeStart: {
            title: "ゲーム開始を配置",
            description: "プレビューをキャンバス中央へ移動し、空白をクリックして配置する",
        },
        connect: {
            title: "2 つのノードをつなぐ",
            description: "「マウスクリック」の then 出力ピンから「ゲーム開始」の in 入力ピンへ線をドラッグする",
        },
        startStory: {
            title: "ストーリーを選ぶ",
            description: "「ゲームを始める」ノードの「ストーリー」ドロップダウンからストーリーを選ぶ",
        },
        startScene: {
            title: "シーンを選ぶ",
            description: "ストーリーを選んだら、「シーン」ドロップダウンから開始シーンを選ぶ",
        },
    },
    localization: {
        panel: {
            title: "ローカライズ",
            description: "ローカライズパネルには翻訳用の原文言語と対象言語が並ぶ",
        },
        table: {
            title: "翻訳表",
            description: "言語ごとに翻訳表があり、ストーリーの台詞やインターフェースの文字を翻訳できる",
        },
        voice: {
            title: "ボイスパネル",
            description: "ボイスパネルでは収録言語と録音状況を管理する",
        },
        voiceTable: {
            title: "ボイス表",
            description: "サンプルの収録言語のボイス表です。台詞ごとの録音状態と音声ファイルを確認できます",
        },
    },
    build: {
        notice: "チュートリアルではビルドを開始せず、成果物も生成しない。「ビルド開始」を押すとチュートリアルを終了する",
        overview: {
            title: "本番ビルド",
            description: "出力設定を確認するだけの章で、実際のビルドや書き込みは行わない",
        },
        commit: {
            title: "チュートリアルを終了",
            description: "「ビルド開始」を押す。ビルドを開始せず成果物も生成せずにチュートリアルが終了する",
        },
    },
    completion: {
        title: "チュートリアル完了",
        description: "対応している機能では F1 を押すとヘルプを表示できる。公式ドキュメントも参照できる",
        replayHint: "「ヘルプ > チュートリアル」からいつでも再開できる",
        restoreQuestion: "プロジェクトをチュートリアル開始前の状態に戻しますか？",
        docs: "公式ドキュメントを開く",
        keep: "プロジェクトを保持",
        restore: "開始前に戻す",
        restoring: "プロジェクトを復元している…",
        restoreFailed: "プロジェクトを自動で復元できなかった。バージョン履歴から手動で復元できる",
    },
} satisfies LocaleNamespace<"tutorial">;
