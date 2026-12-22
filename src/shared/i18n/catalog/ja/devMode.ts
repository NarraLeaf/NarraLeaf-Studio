import type { LocaleNamespace } from "../types";

/** `devMode` 日本語。開発モードのウィンドウとオーバーレイ。実行面、セッションの状態、実況デバッグの道具。 */
export const devMode = {
    title: "開発モード",
    agentHeldCapsule: "{client} が開発モードを使用中",
    agentHeldFallbackClient: "エージェント",
    agentHeldReadOnly: "現在は閲覧のみ",
    agentTakeOver: "引き継ぐ",
    agentTakenOverCapsule: "開発モードを引き継ぎました",
    agentTakenOverPaused: "{client} は一時停止中",
    agentHandBack: "再開",
    dismiss: "閉じる",
    surfaceUnavailable: "サーフェスが使えない",
    waitingPayload: "開発モードのペイロードを待っている…",
    surfaceNotFound: "サーフェスが見つからない：{surfaceId}",
    // 英語カタログを参照。行を Studio で開く 3 か所が同じラベルと同じ 1 文を使う。
    openInStudio: "Studio で開く",
    openInStudioFailed: "このプロジェクトのワークスペースウィンドウが開いていない",
    issues: {
        // ドロワーの他のパネルと同じく一語。
        title: "問題",
        // 英語カタログを参照。どちらも動いているゲームが報告したものだけを数えるので、実行を名指す。
        // 素の「失敗したものはない」はプロジェクト全体への判定に読まれるが、ここはそれを言えない。
        empty: "今回の実行で失敗したものはない",
        // 起動や再読み込みの失敗に付く見出し。指し示すストーリーがまだ無い時点で起きたもので、
        // 他の項目と違って場所を持たないので、何についての知らせかをここで言う。
        sessionFailure: "セッションを開始できなかった",
        atLine: "{line} 行目 · {scene}",
        inScene: "{scene} 内",
        // ゲーム UI のブループリントが失敗した。作者はシーンを書いていたのではなくインターフェースを
        // 描いていたので、指し示す場所はストーリーの行ではなく、その描いていたサーフェス。
        onSurface: "{surface} 上",
        onSurfaceGone: "このプロジェクトにないページ上",
        // 英語カタログを参照。第 3 の場所としてのプラグインと、外したプラグインを名指す理由。
        onPlugin: "プラグイン {plugin}",
        pluginNotDeclared: "{plugin} はインストールされているが、このプロジェクトのプラグイン依存に入っていない。このセッションでもビルドでも読み込まれない。「プロジェクト ▸ アプリ」で依存表を取り直す",
        pluginUnusable: "{plugin} はこのプロジェクトのプラグイン依存に入っているが、読み込めない。このセッションでもビルドでも読み込まれない。「プロジェクト ▸ アプリ」で状態を確認する",
        // 英語カタログを参照。このセッションで動くはずのプラグインで、ランタイムの入口が例外を投げたもの。
        pluginEntryFailed: "{plugin} の読み込みに失敗した：{error}。このセッションではブループリントノードとウィジェットが登録されない",
        pluginListFailed: "ランタイムプラグインの一覧を読み取れなかった：{error}。このセッションではプラグインが一つも読み込まれない",
        // 英語カタログを参照。ウィジェットがアセットを求めて、何も描かなかったもの。
        assetMissing: "「{element}」の「{property}」が、このプロジェクトに存在しないアセットを参照している",
        assetUnreadable: "「{element}」の「{property}」が参照するアセットを読み込めない",
        assetUnreadableNamed: "「{element}」の「{property}」が参照するアセット「{asset}」を読み込めない",
        assetNotAsset: "「{element}」の「{property}」の値がアセットではない",
        noLocation: "どの行かをたどれなかった",
        viaPlayHead: "再生位置",
        stack: "スタック",
        dismissAll: "すべて閉じる（{count}）",
        counts: "今回の実行で{errors} · {warnings}",
    },
    // ドロワーのパネル名は主題そのままの一語にする。ストーリー、インターフェース、デバッガー。
    // 並びをそろえるのは意図的で、「ストーリーランタイム」と「ブループリント DevTools」が並ぶと、
    // 動いている 1 本のゲームの 2 つの見方ではなく 2 つの製品に読める。
    devtools: {
        title: "インターフェース",
        menuAria: "プレビューのデバッグ道具",
        openMenu: "プレビューのデバッグ道具のメニューを開く",
        closeMenu: "プレビューのデバッグ道具のメニューを閉じる",
        panelsAria: "インターフェースのパネル",
        locateRow: "この行を Studio で開く",
        // A picture of the game sent to the workspace, which asks for a note and opens a Team thread.
        playtestFeedback: "テストプレイのフィードバックを送る",
        skipToNextChoice: "次の選択肢まで飛ばす",
        skipToNextChoiceBusy: "飛ばしている…",
        // このウィンドウのゲームからデバッグボタンを外す。戻す手段はこのキーだけなので、
        // 項目そのものが自分のキーを表示する。
        hide: "このボタンを隠す",
    },
    tabs: {
        blueprints: "ブループリント",
        output: "出力",
        // 「スコープ」とは呼ばない。その名前のタブはデバッガー側にあって、止まったフレームの変数を持つ。
        // こちらはどのフレームにも属さないホスト自身の実行時の状態。
        uiState: "UI の状態",
        variables: "変数",
        context: "コンテキスト",
        timeline: "タイムライン",
        scene: "シーン",
    },
    runtime: {
        title: "ストーリー",
        panelsAria: "ストーリーのパネル",
        snapshot: "スナップショット",
        snapshotDefault: "既定値",
        noStory: "ストーリーが動いていない",
        noVariables: "宣言された変数がない",
        noRows: "このシーンに行がない",
        jumpFailed: "その行へ移動できませんでした。ゲームは元の位置のままです",
        openRowFailed: "Studio でその行を開けませんでした。ワークスペースが開いているか確認してください",
        // 実行の文脈。動いているシーン、再生位置が入っている入れ物、並列の各枝。
        // いずれも見出しで、すぐ後ろに答えが続く。
        contextScene: "シーン",
        contextInside: "この中",
        contextRunning: "実行中",
        currentScene: "現在",
        // シーンマップ。マップの目盛りに使う番号と、動いているゲームがいま持っている値。
        // ランタイムが答えられるときだけ出る。既定値は現在の値ではない。
        focusNone: "フォーカスなし",
        focusLive: "現在の値",
    },
    /**
     * ブループリントのデバッガー。ブレークポイント、停止、ステップ実行。ここのラベルは
     * どれも DevTools と同じ語にしてある。JavaScript をデバッグしたことのある作者は
     * 「ステップオーバー」で何が起きるかをすでに知っていて、別の語を作るとその知識を捨てさせる。
     */
    debugger: {
        title: "デバッガー",
        openGraph: "グラフを表示",
        graphPicker: "グラフ",
        pickGraph: "表示するグラフを選ぶ",
        statusRunning: "実行中",
        statusPausePending: "次のノードで一時停止する…",
        statusBreakpoint: "ブレークポイントで停止中",
        statusStepped: "停止中",
        resume: "再開",
        pause: "一時停止",
        stepOver: "ステップオーバー",
        stepInto: "ステップイン",
        stepOut: "ステップアウト",
        callStack: "コールスタック",
        scope: "スコープ",
        scopeEmpty: "スコープに変数がない",
        eventPayload: "イベント",
        nodeOutputs: "ノードの出力",
        breakpoints: "ブレークポイント",
        breakpointsEmpty: "ブレークポイントがない。グラフ上のノードを右クリックして追加する",
        removeAllBreakpoints: "ブレークポイントをすべて取り除く",
        missingNode: "ノードがない",
        syncGraphNotice: "このグラフは同期的に評価されるので、ここに置いたブレークポイントでは止まらない",
    },
    /**
     * セーブのパネル。ディスク上のスロット、選んだスロットの中身、そしてどのスロットにも属さない
     * プロジェクト全体の永続ストア。
     *
     * 失敗の文言はわざと淡々と書いてある。書き換えたストーリーに古いセーブを読ませるのは
     * セーブの行き着く先であって事故ではない。だから作者が手を打てる事実、すなわちその
     * セーブがまだ立たせようとしている要素の名前と、実行がどうなったかだけを言って終える。
     */
    saves: {
        title: "セーブ",
        refresh: "更新",
        slots: "スロット",
        noSaves: "セーブがない",
        load: "セーブを読み込む",
        delete: "セーブを削除",
        deleteArmed: "もう一度クリックすると削除する",
        selectSlot: "中身を見るにはセーブを選ぶ",
        unreadable: "このセーブは読めなかった",
        contents: "中身",
        noStory: "ストーリーが動いていないので、名前空間の名前が分からない",
        savedScope: "セーブ変数",
        unclaimed: "引き取り手のないキー",
        visited: "訪問済み",
        visitedScenes: "シーン",
        visitedOptions: "選択肢",
        loaded: "読み込んだ",
        loadedWithLosses: "読み込んだが、失われたものがある",
        droppedBacklog: "落としたバックログの行：{total} 件中 {count} 件。対応する行がもう存在しない",
        unclaimedOnLoad: "宣言された変数のないキー：{count}",
        missingElement: "このセーブは、ストーリーにもう無い要素を立たせようとしている：{id}",
        unresolvedIds: "コンパイル後の id：{ids}",
        gameUnchanged: "走っているゲームは変わっていない",
        gameRestored: "走っているゲームは元に戻した",
        gameLost: "走っているゲームを元に戻せなかった",
        persistent: "永続変数",
        noPersistent: "宣言された永続変数がない",
        otherKeys: "その他のキー",
    },
    /**
     * レイヤーのパネル。いま画面に載っているものを下から上へ全部並べ、入力を誰が持っているかを示す。
     *
     * 各行は「それが何か」ではなく「それが何を受け取るか」を言う。パネルを開くのはまさにそれを
     * 知りたいときだから。モーダルなレイヤーが 1 枚あれば、その下はすべてクリックを受け取らなくなり、
     * スタックのどこか 1 行だけがキーを受け取る。
     */
    layers: {
        // ドロワーの他のパネルと同じく一語。
        title: "レイヤー",
        empty: "画面に何も出ていない",
        stack: "スタック（下から上へ）",
        stage: "舞台",
        gameUi: "ゲーム UI",
        page: "ページ",
        layer: "レイヤー",
        faded: "一時的に非表示",
        dialogHidden: "隠れている",
        hiddenForGame: "ゲーム中は非表示",
        returnsOnBack: "「戻る」で再び表示",
        onScreenCount: "{total} 枚中 {onScreen} 枚が画面に出ている",
        offScreen: "画面に出ていない",
        offScreenNote: "同じ id のサーフェスがこのプロジェクトに無いあいだ、そのレイヤーは画面に出ない",
        exitPending: "まだ退場中のレイヤーがある",
        queued: "グループの順番待ち",
        takesClicks: "クリックを受け取る",
        takesNoClicks: "クリックを受け取らない",
        takesNoInput: "クリックとキー入力を受け付けない",
        keyboard: "キーボード",
        modal: "モーダル",
        dismissible: "「戻る」で閉じる",
        notDismissible: "「戻る」では閉じない",
        group: "グループ：{group}",
        owner: "{owner} が表示した",
    },
    panel: {
        float: "パネルを切り離す",
        dock: "パネルを収める",
    },
    blueprints: {
        empty: "ブループリントがない",
        openWorkspace: "ワークスペース",
        cannotOpen: "このブループリントはプレビューからは開けない",
        openFailed: "ブループリントを開けなかった",
        scriptLoaded: "読み込み済み",
        scriptNotLoaded: "読み込まれていない",
        scriptExports: "エクスポート：{names}",
        scriptCalls: "ここで呼ばれる：{names}",
        scriptExportsNone: "何もエクスポートしていない",
    },
    output: {
        logLevel: "ログレベル",
        empty: "出力がない",
        level: {
            log: "ログ",
            verbose: "詳細",
        },
    },
    // インターフェース ▸ UI の状態。呼び出しフレームのスコープではなく、ホストの実行時の状態。
    // ドロワーに 2 つある「スコープ」がソース上でも別語のままになるよう、タブ名を群の名前にしてある。
    uiState: {
        surface: "サーフェス",
        global: "グローバル",
        widget: "ウィジェット",
        hover: "hover",
        active: "active",
        focus: "focus",
        variants: "バリアント",
    },
} satisfies LocaleNamespace<"devMode">;
