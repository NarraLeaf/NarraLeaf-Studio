import type { LocaleNamespace } from "../types";

/** `settings` 日本語。設定ウィンドウ（レジストリ駆動、appSettings.ts を参照）。 */
export const settings = {
    title: "設定",
    searchPlaceholder: "設定を検索…",
    loading: "設定を読み込んでいる…",
    noResults: "検索に一致する設定がない",
    empty: "使える設定がない",
    noneExposed: "この節に出している設定はない",
    invalidValue: "有効な値を入力してください",
    persistFailed: "設定を保存できなかった",
    resetToDefault: "既定に戻す",
    customColor: "カスタムカラー…",
    actionDone: "完了",
    // ダウンロード元の選択（SettingValueType.Source）。住所が分かっている配布元を並べ、
    // 最後に自分で指定するための欄を出す。
    source: {
        official: "公式の配布元",
        noMirror: "ミラーを使わない",
        chinaMirror: "中国のミラー",
        customPlaceholder: "自分で指定するアドレス",
    },
    // フォントの選択（SettingFontPicker）。プリセットと、この端末に入っているフォント。
    fontPicker: {
        searchPlaceholder: "フォントを検索…",
        presets: "プリセット",
        installed: "この端末のフォント",
        // 各行はそのフォント自身で描かれる。名前からは字面が分からないファミリー向けの見本で、
        // 日本語や中国語のファミリーはたいていラテン文字で名付けられている。
        sample: "AaBb 字体",
        noMatches: "検索に一致するフォントがない",
        loading: "この端末に入っているフォントを読んでいる…",
        unavailable: "このビルドでは端末のフォントを列挙できない。上のプリセットは使える",
        denied: "端末のフォントを読めなかった。このウィンドウを前面に出してから一覧を開き直す",
        failed: "端末のフォントを読めなかった：{message}",
        notInstalled: "未インストール",
    },
    // カテゴリの見出し。キーは appSettings.ts のカテゴリ `key` と対応する。
    groups: {
        update: "アップデート",
        story: "ストーリーエディタ",
        spellcheck: "スペルチェック",
        snapshots: "シーンのスナップショット",
        textEditor: "テキストエディタ",
        blueprint: "ブループリント",
        editorTabs: "タブとウィンドウ",
        cacheAndLogs: "キャッシュとログ",
        reset: "リセット",
    },
    categories: {
        general: {
            label: "一般",
            description: "アプリの既定、言語、通知",
        },
        appearance: {
            label: "外観",
            description: "画面のテーマ、アクセントカラー、動きの設定",
        },
        editor: {
            label: "エディタ",
            description: "文字の表示、行、折り返し、レイアウトの既定",
        },
        workspace: {
            label: "ワークスペース",
            description: "起動時の動作、ワークスペースの履歴、自動保存",
        },
        performance: {
            label: "パフォーマンス",
            description: "Studio がこのマシンをどれだけ使い、どれだけ待たせるか",
        },
        shortcuts: {
            label: "ショートカット",
            description: "Studio 全体で各コマンドに割り当てたキー",
        },
        versionControl: {
            label: "バージョン管理",
            description: "チェックポイントと、そこに記録される作者の情報",
        },
        servers: {
            // 製品名を省略せずに書く。Team だけでは訳し忘れた英単語に見える。
            // プロジェクト作成時とワークスペースの隅で出会う名前と同じものを使う。
            // パネル内では引き続き個々の機械をサーバーと呼ぶ。
            label: "NarraLeaf Team",
            description: "このインストールがサインインしている NarraLeaf Team サーバーと、使用しているアカウント",
        },
        network: {
            label: "ネットワーク",
            description: "プラグイン、テンプレート、ビルド用ツールの取得元",
        },
        agent: {
            label: "エージェント連携",
            description: "AI エージェントの MCP 接続と、開いているプロジェクトに対する権限",
        },
        data: {
            label: "データ",
            description: "キャッシュしたファイル、設定のリセット、端末間の移行",
        },
    },
    // 個々の設定。ローカライズ対象の設定をキーにする。
    items: {
        language: {
            label: "言語",
            description: "Studio の画面表示に使う言語",
        },
        developerMode: {
            label: "開発者オプション",
            description: "右クリックのメニューに、クリックした項目の ID をコピーする節が加わり、ノード追加のメニューに各ノードの種類の ID が出る",
        },
        screenEffectThreads: {
            label: "画面エフェクトのスレッド数",
            description: "エンコーダーの実行中にフレームを描くスレッドの数。自動はこのマシンを見て決める",
            options: {
                auto: "自動",
            },
        },
        screenEffectQuality: {
            label: "開発モードでの画面エフェクト",
            description: "プレビューとビルドは最終品質しか受け取らないため、下書きを選ぶと各エフェクトを二度焼くことになる。いま一度、初めて実行したときにもう一度",
            options: {
                draft: "下書き",
                final: "最終品質",
            },
        },
        confirmQuit: {
            label: "⌘Q で終了するときに確認する",
            description: "⌘Q を続けて 2 回押すと終了する。1 回だけでは終了しない",
        },
        themeMode: {
            label: "テーマ",
            description: "Studio の画面の配色",
            options: {
                auto: "システムに合わせる",
                light: "ライト",
                dark: "ダーク",
            },
        },
        windowIcon: {
            label: "アプリアイコン",
            description: "Studio がタスクバーと通知領域に表示するアイコン。デスクトップとスタートメニューのショートカットはインストール時のアイコンのまま",
            descriptionMac: "Studio の起動中に Dock に表示するアイコン。Finder と Launchpad はインストール時のアイコンのまま",
            options: {
                narra: "Narra",
                leafWhite: "白地のリーフ",
                leaf: "リーフ",
            },
            unsupportedPlatform: "この項目はこのオペレーティングシステムでは使用できない",
        },
        accentColor: {
            label: "アクセントカラー",
            description: "選択、フォーカスの枠、主要なボタンに使う色",
            options: {
                teal: "リーフティール",
                sky: "スカイ",
                indigo: "インディゴ",
                rose: "ローズ",
                slate: "スレート",
            },
        },
        uiFontFamily: {
            label: "インターフェイスのフォント",
            description: "Studio の画面に使う書体。この端末に入っているフォントならどれでも選べる",
        },
        tooltipDelay: {
            label: "ヒントの遅延",
            description: "ポインターがコントロールに止まってからヒントが出るまでの時間。同じツールバー内では最初の一つだけが待つ",
        },
        reduceMotion: {
            label: "動きを減らす",
            description: "Studio の画面のアニメーションを止める。ゲーム側のアニメーションには影響しない",
        },
        zoomPercent: {
            label: "画面の拡大率",
            description: "Studio の画面の拡大率（{min}%〜{max}%）",
        },
        editorFontSize: {
            label: "ストーリーエディタの文字サイズ",
            description: "シーンエディタのストーリー文の文字サイズ（{min}〜{max}）",
        },
        editorFontFamily: {
            label: "ストーリーエディタのフォント",
            description: "シーンエディタのストーリー文に使う書体。この端末に入っているフォントならどれでも選べる",
            // キーは camelCase。対応する保存値は editorFontOptions.ts の表示名で、
            // 古い global.json にはすでにそちらが入っている。
            options: {
                default: "既定",
                sansSerif: "サンセリフ",
                serif: "セリフ",
                monospace: "等幅",
            },
        },
        maxActiveEditors: {
            label: "同時に保持するエディタの数",
            description:
                "スクロール位置とフォーカスを保ったまま読み込んでおくエディタタブの数（{min}〜{max}）。それ以外は開き直したときに読み込み直される",
        },
        blueprintDragConnectExecOutput: {
            label: "実行出力ピンからドラッグしてノードを作る",
            description: "空のキャンバスで放すとノードを選べる。選んだノードはそのピンの後ろにつながる",
        },
        blueprintDragConnectDataOutput: {
            label: "データ出力ピンからドラッグしてノードを作る",
            description: "空のキャンバスで放すとノードを選べる。その値の型を受け取れるノードだけが並ぶ",
        },
        blueprintDragConnectInput: {
            label: "入力ピンからドラッグしてノードを作る",
            description: "空のキャンバスで放すとノードを選べる。選んだノードの出力がそのピンにつながる",
        },
        slashAtAlias: {
            label: "「@」でアクションの作成を開く",
            description: "中国語の入力方式で / と 、 がぶつかるのを避ける",
        },
        localizedCommands: {
            label: "ストーリーのコマンドを画面の言語で表示",
            description:
                "オフにすると、アクション作成のコマンド名、パラメータ名、値を英語のままにする。英語の綴りはどちらでも通る",
        },
        hideParamNames: {
            label: "コマンドはパラメータの値だけを表示",
            description: "行の中のコマンドをより短く読ませる",
        },
        storyRowHighlight: {
            label: "ストーリーの行を強調",
            description: "ある種類の行に背景色を付け、ほかから浮き立たせる",
            options: {
                none: "強調しない",
                script: "台詞の行を強調",
                command: "コマンドを強調",
            },
        },
        characterListGrouping: {
            label: "キャラクター一覧",
            description: "キャラクターを選ぶときの一覧の並べ方",
            options: {
                grouped: "グループごとに表示",
                all: "すべてのキャラクターを表示",
            },
        },
        groupSubmenus: {
            label: "グループをサブメニューで表示",
            description: "候補メニューで、キャラクターグループとアセットのフォルダを一項目にまとめ、中身を隣の列に表示する",
        },
        dictionaries: {
            label: "スペル辞書",
        },
        spellcheckLanguage: {
            label: "スペルチェックの言語",
            description: "ストーリー本文のつづりの誤りに印を付ける。訳文は対象外",
            noDictionary: "このプロジェクトの言語のスペル辞書がインストールされていません。",
            options: {
                followProject: "プロジェクトの言語に従う",
                off: "スペルチェックを行わない",
            },
        },
        detachedEditorOnClose: {
            label: "切り離したエディタのウィンドウを閉じたとき",
            description: "独立したウィンドウで開いたエディタを、ワークスペースに戻すか、ウィンドウごと閉じるか",
            options: {
                restoreTab: "ワークスペースに戻す",
                close: "エディタを閉じる",
            },
        },
        editorLineNumbers: {
            label: "行番号を表示",
            description: "アセットライブラリから開いたファイルを、組み込みのテキストエディタで見るとき",
        },
        editorSoftWrap: {
            label: "長い行を折り返す",
            description: "組み込みのテキストエディタで、横スクロールの代わりに折り返す",
        },
        recentProjectsLimit: {
            label: "覚えておく最近のプロジェクトの数",
            description: "ホーム画面と「最近使った項目を開く」が保つ件数",
        },
        electronMirror: {
            label: "Electron のダウンロードミラー",
            description: "Electron の取得元となるミラー",
        },
        electronBuilderBinariesMirror: {
            label: "ビルドツールのミラー",
            description:
                "ビルドがダウンロードするインストーラー関連ツール（NSIS、AppImage、コード署名の補助）のミラー",
        },
        zigMirror: {
            label: "コンパイラーツールチェーンのミラー",
            description: "ビルドがダウンロードするコンパイラーツールチェーンのミラー",
        },
        downloadRewrites: {
            label: "ダウンロード先の書き換え",
        },
        useSystemProxy: {
            label: "システムのプロキシ設定を使用",
            description: "Studio のダウンロードはオペレーティングシステムに設定されたプロキシを経由する",
        },
        storeSource: {
            label: "ストアのダウンロード元",
            description: "プラグインストア、テンプレートストア、スペル辞書のダウンロード元。自動では GitHub と GitCode に同時に接続し、先に応答した方を使う",
            options: {
                auto: "自動",
                gitcode: "GitCode（中国本土）",
                custom: "カスタム",
            },
            customOnly: "ストアのダウンロード元が「カスタム」のときに使う",
        },
        pluginRegistryUrl: {
            label: "プラグインレジストリの URL",
            description: "プラグインストアが索引を取ってくる先",
        },
        uiTemplateRegistryUrl: {
            label: "UI テンプレートレジストリの URL",
            description: "テンプレートストアが索引を取ってくる先",
        },
        autoSnapshotEnabled: {
            label: "シーンの自動スナップショット",
            description: "変更のあったシーンのコピーを一定間隔で保存し、「シーン履歴」パネルに表示します",
        },
        autoSnapshotInterval: {
            label: "自動スナップショットの間隔",
            description: "最初の未記録の変更からこの時間が経過するとスナップショットを保存します",
        },
        autoSnapshotKeep: {
            label: "保持する最近の自動スナップショット数",
            description: "シーンごとの数です。それより古い自動スナップショットは 2 週間、1 日 1 件に間引かれます。手動スナップショットは削除されません",
        },
        checkpointInterval: {
            label: "自動チェックポイントの間隔",
            description:
                "チェックポイントを記録するまでの待ち時間。変化があったときだけ記録する。0 にすると記録しない",
        },
        checkpointOnClose: {
            label: "ワークスペースを閉じるときにチェックポイントを記録",
            description: "上の間隔とは別に、ウィンドウを閉じる時点で記録する",
        },
        quitCheckpointTimeout: {
            label: "終了時のチェックポイントの制限時間",
            description:
                "終了時に開いているすべてのプロジェクトのチェックポイントを待つ時間。これを超えたプロジェクトは記録しない。0 にすると終了時は記録しない",
        },
        projectDefaultAuthor: {
            label: "新規プロジェクトの既定の作者",
            description: "プロジェクト作成時に作者欄へ入る。空欄なら作者欄も空のまま。既存のプロジェクトはそのまま",
        },
        versionControlAuthor: {
            label: "作者名",
            description: "サーバーに接続していないプロジェクトで記録される。空のままなら NarraLeaf Studio と記録する",
        },
        versionControlAuthorEmail: {
            label: "作者のメールアドレス",
            description: "サーバーに接続していないプロジェクトで、作者名の隣に「Name <email>」の形で記録される。空のままならアドレスを記録しない",
        },
        confirmBeforeClose: {
            label: "ワークスペースを閉じる前に確認",
            description: "ワークスペースのウィンドウを閉じるときに確認する",
        },
        closeShowsLauncher: {
            label: "ワークスペースを閉じた後にランチャーを表示",
            description: "オフにすると、ウィンドウを閉じても NarraLeaf Studio はバックグラウンドで動作を続ける",
        },
        reopenLastProject: {
            label: "起動時に前回のプロジェクトを開く",
            description: "ランチャーではなく、前回作業していたプロジェクトを開く",
        },
        maximizeOnOpen: {
            label: "ワークスペースを最大化して開く",
            description: "ワークスペースのウィンドウを画面いっぱいに開く。ウィンドウ内でプロジェクトを切り替えたときは、元のウィンドウの位置とサイズを引き継ぐ",
        },
        dashboardOnOpen: {
            label: "既定でプロジェクトのダッシュボードを表示",
            description: "個別の設定を持たないプロジェクトに効く。プロジェクトごとに上書きできる",
        },
        clearAllStats: {
            label: "統計データをすべて消去",
            description:
                "すべてのプロジェクトの執筆の記録、作業時間、ビルドの履歴を消す。プロジェクト自体から数えている値は変わらない",
            action: "消去",
            confirm: "すべて消去",
        },
        statusBarVisible: {
            label: "ステータスバーを表示",
            description: "ワークスペースの下端に並ぶ帯",
        },
        menuBarMode: {
            label: "メインメニュー",
            description: "タイトルバーでファイル・ヘルプ・各パネルのメニューを置く場所",
            unsupportedPlatform: "macOS ではこれらのメニューはシステムメニューバーにあります",
        },
        teamAvatarVisible: {
            label: "Team のアバターを表示",
            description: "プロジェクトが Team サーバーに接続しているとき、タイトルバーに Team アカウントのアバターを表示",
            noServer: "Team サーバーにサインインすると使用可能",
        },
        teamLatencyVisible: {
            label: "Team サーバーの遅延を表示",
            description: "ステータスバーのサーバー名の横に Team サーバーまでの往復遅延を表示",
        },
        titleBarSearchVisible: {
            label: "タイトルバーの検索欄を表示",
            description: "タイトルバー中央の検索欄",
        },
        backgroundImage: {
            label: "背景画像",
            description: "ワークスペースの背後に画像を表示する",
            action: "設定…",
            needsWorkspace: "背景画像を設定するにはワークスペースを開く",
        },
        keybindings: {
            label: "キーボードショートカット",
        },
        agentAccess: {
            label: "MCP エンドポイント",
        },
        agentFollow: {
            label: "エージェントの変更を追う",
            description: "エージェントが変更するたびに、そのページ・シーン・ブループリントを開いて前面に出し、変更箇所を枠で囲んで示す",
        },
        projectTrust: {
            label: "信頼済みプロジェクト",
            description: "Studio が作成していないプロジェクトと、実行を許可するかどうか。",
        },
        cacheInventory: {
            label: "キャッシュしたファイル",
        },
        openLogsFolder: {
            label: "Studio のログファイル",
            description: "Studio が動作中に書き出す記録。ファイルマネージャーでそのフォルダーを開く",
            action: "フォルダーを開く",
        },
        servers: {
            label: "サーバー",
        },
        teamMachineLabel: {
            label: "この端末の名前",
            description: "共同作業者にアカウント名と並べて表示される。空欄のときはホスト名を使う",
        },
        teamProjectsPlacement: {
            label: "チームプロジェクトの表示場所",
            description: "Team サーバー上のプロジェクトをランチャーのどこに表示するか",
            options: {
                projects: "プロジェクト一覧に表示",
                team: "Team ページに表示",
            },
        },
        settingsTransfer: {
            label: "設定を端末間で移す",
        },
        resetWorkspaceLayout: {
            label: "ワークスペースのレイアウトをリセット",
            description:
                "パネル、サイドバー、開いているエディタタブを初期状態に戻す。プロジェクトには手を付けない",
            action: "リセット",
            confirm: "レイアウトをリセット",
        },
        resetAllPreferences: {
            label: "すべての設定をリセット",
            description:
                "すべての設定を既定に戻す。プロジェクト、その履歴、統計には手を付けない",
            action: "リセット",
            confirm: "すべてリセット",
        },
    },
    // データのパネル自身の文言。
    dictionaries: {
        loading: "読み込んでいます…",
        remove: "削除",
        browse: "利用可能な辞書を表示",
        refresh: "再取得",
        browsing: "読み込んでいます…",
        download: "ダウンロード",
        update: "更新",
        downloading: "ダウンロードしています…",
        failed: "辞書の一覧を取得できませんでした。設定のネットワークポリシーを確認してください。",
        removeFailed: "辞書を削除できませんでした。もう一度お試しください",
        installed: {
            title: "インストール済み",
            emptyTitle: "辞書がインストールされていません",
        },
        available: {
            title: "ダウンロードできるもの",
            prompt: "辞書の一覧は網の向こうにある。必要なときに取りに行く",
            none: "提供されているものはすべて入っている",
        },
    },
    servers: {
        empty: "サーバーはまだ追加されていない",
        openAdd: "サーバーを追加",
        add: "追加",
        adding: "追加しています…",
        cancel: "キャンセル",
        continue: "続ける",
        checking: "確認しています…",
        done: "完了",
        signOut: "サインアウト",
        usedBy: "使用中のプロジェクト：{projects}",
        unused: "このサインインを使うプロジェクトはない",
        signOutBlocked: "このサーバーを使うプロジェクトを先に閉じる：{projects}",
        signOutConfirm: "サインアウトする",
        signOutWarning: "サインアウトすると、{projects} はこのサーバーと同期できなくなる。再度サインインが必要",
        signOutWarningUnused: "サインアウトすると、このサーバーを使うには再度サインインが必要",
        signOutFailed: "サインアウトできなかった。もう一度試すこと",
        signIn: "サインイン",
        signingIn: "サインインしています…",
        addressLabel: "サーバーアドレス",
        addressPlaceholder: "nlteam://studio.example.lan:54080",
        reached: "{address} のサーバーは {name}",
        changeAddress: "アドレスを変更",
        replaces: "このコンピューターはこのサーバーに {name} としてサインイン済み。続けるとそのアカウントを置き換える",
        tokenLabel: "アクセストークン",
        tokenPlaceholder: "アクセストークンを貼り付ける",
        hint: "アクセストークンはサーバー管理者が発行する",
        usernameLabel: "ユーザー名",
        passwordLabel: "パスワード",
        useToken: "代わりにアクセストークンを使う",
        usePassword: "代わりにユーザー名とパスワードを使う",
        useBrowser: "代わりにブラウザでサインインする",
        useDevice: "代わりにデバイスコードでサインインする",
        otherMethods: "その他のサインイン方法",
        browserCallback: {
            done: "サインインを完了しました",
            label: "コールバックアドレス",
            hint: "ブラウザから自動で戻らない場合は、アドレスバーの完全なアドレスをコピーしてここに貼り付けてください",
            mismatch: "このアドレスは今回のサインインのコールバックではありません",
            gone: "このサインインは終了しました。もう一度サインインしてください",
        },
        browserLead: "ブラウザで {name} のサインインページを開く。サインインして許可すると、ここに戻る",
        browserSignIn: "ブラウザでサインイン",
        browserWaiting: "ブラウザでサインインを完了してください…",
        deviceLead: "ブラウザが Studio に戻れない場合（リモートデスクトップや別の端末のブラウザ）に使う。表示されるコードを {name} のページに入力して許可する",
        deviceSignIn: "デバイスコードを取得",
        deviceWaiting: "ブラウザでの承認を待っています…",
        deviceCode: "{url} でこのコードを入力：",
        deviceOpened: "ブラウザでこのページを開こうとした。どの端末からでも手動で開ける",
        browserProblems: {
            denied: "ブラウザで許可が拒否された",
            timeout: "ブラウザでのサインインがタイムアウトした。もう一度試す",
            refused: "サーバーがこのサインインを受け付けなかった。もう一度試す",
            unreachable: "サーバーに接続できない",
            unknown: "ブラウザでのサインインが完了しなかった",
        },
        signInRefused: "サーバーはそのユーザー名とパスワードを受け付けなかった",
        signInUnavailable: "この端末ではパスワードでサインインできない",
        codeLabel: "確認コード",
        codeLead: "このアカウントは認証アプリの 6 桁のコードも必要",
        signInBadCode: "コードが違う。認証アプリに今表示されているコードを入力して",
        signInNeedsEnrollment: "このサーバーは 2 段階認証が必須。Web コンソールの「セキュリティ」で設定してから、ここでサインインして",
        noAccount: "{name} はアカウントを発行しないため追加できない。管理者にアカウントを求めること",
        joined: {
            title: "サーバーを追加した",
            signedInAs: "{name} としてサインインしている",
            projects: {
                other: "プロジェクト {count} 件",
            },
        },
        probe: {
            unreachable: "そのアドレスから応答がない",
            notAServer: "そのアドレスからの応答は NarraLeaf Team サーバーのものではない",
            notAnAddress: "サーバーアドレスではない。サーバーアドレスは nlteam:// で始まる",
            untrusted: "そのアドレスのサーバーは信頼されなかった",
            failed: "そのアドレスを確認できなかった",
        },
        problems: {
            scheme: "サインイン先アドレスは https:// または ucs-auth:// で始まる必要がある",
            token: "このサーバーが発行したトークンではない",
            address: "このトークンにはサインイン先が書かれていない",
            server: "このトークンには対象のサーバーが書かれていない",
            certificate: "この端末はそのアドレスが提示した証明書を信頼していない",
            unreachable: "そのアドレスから応答がない",
            refused: "サーバーがこのトークンを拒否した。期限切れか、失効している可能性がある",
            unknown: "サーバーを追加できなかった",
        },
    },
    // The agent access panel (`AgentAccessPanel`).
    agent: {
        loading: "読み込み中…",
        enable: "エージェントの接続を許可",
        enableHint: "Claude Code や opencode などの AI エージェント向けに、このコンピューターで MCP エンドポイントを提供する",
        allowWrites: "エージェントによるプロジェクトの変更を許可",
        allowWritesHint: "オフの間、エージェントはプロジェクトを読み取れるが、変更はすべて拒否される",
        fullAccess: "エージェントにフルアクセスを許可",
        fullAccessHint: "エージェントがプロジェクトを変更し、確認なしで任意のフォルダーを読み取れる（Studio 自身のフォルダー、ホームフォルダー全体、ドライブのルートを除く）",
        enableSetByLaunch: "開発モードでは起動引数 --agent で決まる",
        port: "エンドポイントのポート",
        portSetByLaunch: "開発モードでは起動引数 --agent-port で決まる",
        portHint: "変更はすぐに反映される。それ以前に設定したクライアントには、接続設定をコピーし直す",
        portInvalid: "{min} から {max} までのポート番号を指定する",
        portInUse: "ポート {port} は他のプログラムが使用している",
        portReserved: "ポート {port} はシステムによって予約されている",
        endpoint: "エンドポイントのアドレス",
        running: "待ち受け中",
        portMoved: "エンドポイントのポートが {port} に変わった。それ以前に設定したクライアントには、接続設定をコピーし直す",
        copyAddress: "アドレスをコピー",
        stopped: "停止中",
        failed: "起動できなかった：{message}",
        token: "アクセストークン",
        tokenHint: "すべてのリクエストに必要。コピーした設定に含まれている",
        copyToken: "トークンをコピー",
        regenerate: "アクセストークンを再生成",
        regenerateHint: "現在のトークンで設定したクライアントは接続できなくなる",
        regenerateAction: "再生成",
        copied: "コピーした",
        importRoots: "エージェントが読み込めるフォルダー",
        importRootsHint: "プロジェクト内のファイルはいつでも読み込める。エージェントがほかのフォルダーを必要とすると、Studio が確認してここに追加する",
        importRootsEmpty: "ほかのフォルダーはない",
        addFolder: "フォルダーを追加…",
        removeFolder: "削除",
        pluginTools: "プラグインのツール",
        pluginToolsHint: "有効なプラグインがエージェントに提供するツール。ここでオフにしたプラグインのツールはエージェントに表示されず、呼び出しも拒否される",
        pluginToolsEmpty: "エージェント向けのツールを提供する有効なプラグインはない",
        pluginToolsCount: "ツール {tools} 個（うちプロジェクトを変更できるもの {writes} 個）",
        pluginToolsAllow: "{plugin} のエージェント用ツールを許可",
        guide: {
            app: "エージェントアプリ",
            appHint: "下の接続設定と Agent Skill は選んだアプリのもの",
            other: "その他",
            connection: "接続設定",
            offHint: "「エージェントの接続を許可」をオンにすると使える",
            runCommand: "ターミナルで実行",
            mergeInto: "{file} に追記",
            claudeDesktop: "claude_desktop_config.json に追記し（Claude の Settings ▸ Developer ▸ Edit Config）、Claude を再起動",
            otherClient: "Streamable HTTP。クライアントの MCP 設定にこのアドレスとヘッダーを入力",
            skill: "Agent Skill",
            skillFolder: "{path} にインストールする。ほかのスキルはそのまま残る",
            skillInstall: "Agent Skill をインストール",
            skillReinstall: "再インストール",
            skillInstalled: "{path} にインストール済み",
            skillUpload: "zip として保存し、Claude の Settings ▸ Capabilities ▸ Skills でアップロード",
            skillSave: "zip を保存…",
            skillSaved: "{path} に保存済み",
            skillServed: "ほかのアプリは Studio の MCP サーバーから同じガイドを読む",
            skillExport: "Agent Skill を書き出す…",
            skillExported: "{path} に書き出し済み",
            copyFailed: "接続設定をコピーできない：{error}",
            installFailed: "Agent Skill をインストールできない：{error}",
            saveFailed: "Agent Skill を保存できない：{error}",
            exportFailed: "Agent Skill を書き出せない：{error}",
        },
    },
    data: {
        projectTrust: {
            loading: "読み込み中…",
            empty: "プロジェクトはない",
            waiting: "未処理",
            granted: "信頼済み",
            trust: "信頼する",
            revoke: "解除",
            delete: "一覧から削除",
            revokeConfirm: "解除する",
            deleteConfirm: "削除する",
            failed: "失敗しました。もう一度お試しください",
            loadFailed: "信頼済みプロジェクトの一覧を読み込めません",
            deleteCovered: "信頼済みのプロジェクト内にあるため削除できない",
            reloadNote: "開いているプロジェクトは、信頼の状態が変わると読み込み直される。",
            origin: {
                package: "パッケージから",
                remote: "リモートソースから",
                opened: "フォルダーから開いた",
                created: "Studio が作成",
                recent: "以前に開いた",
                commandLine: "コマンドラインから",
            },
        },
        cache: {
            measuring: "計測中…",
            unavailable: "取得不可",
            clear: "消去",
            clearAll: "すべて消去",
            clearAllConfirm: "{size} を消去",
            clearFailed: "消去できませんでした。使用中のファイルがある可能性があります",
            refresh: "再計測",
            freed: "{size} を解放した",
            buckets: {
                electronBuilder: {
                    label: "ゲームビルド用ツール",
                    description: "ビルドのために取得した Electron とインストーラー関連のツール",
                },
                buildDependencies: {
                    label: "プラグインのビルド用ファイル",
                    description: "ビルドしたゲームに含めるためプラグインが取得するアーカイブ",
                },
                toolchains: {
                    label: "コンパイラーツールチェーン",
                    description: "ビルドのために取得したコンパイラー。次のビルドで必要になったとき再取得される",
                },
                puppetRuntimes: {
                    label: "モデルランタイムのソースファイル",
                    description: "キャラクターモデルのランタイムを構築するために展開した SDK。次に構築するとき再展開される",
                },
                browser: {
                    label: "画面のキャッシュ",
                    description: "起動を速くするために保持する画面の状態",
                },
                pluginIcons: {
                    label: "プラグインストアのサムネイル",
                    description: "次にストアを開いたときに再取得される",
                },
                uiTemplatePosters: {
                    label: "テンプレートストアのポスター",
                    description: "次にストアを開いたときに再取得される",
                },
                spellcheckDictionaries: {
                    label: "スペル辞書",
                    description: "スペルチェック用にダウンロードした単語リスト。プロジェクト自身の用語は含まれない",
                },
                optimizedImages: {
                    label: "ビルドで再エンコードした画像",
                    description: "ビルド時に再エンコードした画像。次のビルドで再生成される",
                },
                compressedMedia: {
                    label: "ビルドで再エンコードした音声と映像",
                    description: "ビルド時に再エンコードした音声と映像。次のビルドで再生成される",
                },
                psdImports: {
                    label: "PSD 読み込みの作業ファイル",
                    description: "PSD を読み込むときに書き出したレイヤーの画像",
                },
                payloadReaders: {
                    label: "保護されたビルドの読み取りモジュール",
                    description: "パッチや DLC を書き出すため、アセットの保護を有効にしたビルドから複製した読み取りモジュール。次に書き出すとき再び複製される",
                },
                logs: {
                    label: "ログ",
                    description: "診断ファイルの書き出し元となるログ",
                },
            },
        },
    },
    transfer: {
        export: "書き出す…",
        import: "読み込む…",
        apply: "適用",
        exportHint: "設定をそのままの JSON ファイルとして書き出す。ワークスペースの背景、コミットに記録する名前、最近のプロジェクト、統計、ウィンドウのレイアウトはこの端末に残る",
        exported: "{path} に保存した",
        imported: {
            other: "設定 {count} 件を適用した",
        },
        exportFailed: "設定を保存できなかった",
        importFailed: "ファイルを読めなかった",
        planSummary: "変更 {change} 件、すでに同じ {same} 件、対象外 {skipped} 件",
        skippedUnknown: "{key}：このバージョンの Studio にその設定はない",
        skippedInvalid: "{key}：{reason}",
        skippedKept: "{key}：この端末の設定を保持する",
        team: {
            hint: "Team にサインインしていれば、この設定をサーバーに保存し、別の端末で同じアカウントにサインインして復元できる",
            server: "Team サーバー",
            backup: "Team に保存",
            backupConfirmTitle: "{server} に保存するか",
            backupConfirmMessage: "サーバーにあるこのアカウントの設定は、この端末の現在の設定で置き換えられる",
            backupConfirmAction: "置き換える",
            restore: "Team から復元…",
            backedUp: "{server} に保存した",
            nothingKept: "{server} にはこのアカウントの設定がまだない",
            signedOut: "このサーバーにサインインしていないか、サインインが切れている。もう一度サインインしてほしい",
            forbidden: "管理者がこのアカウントの設定同期を有効にしていない",
            forbiddenUpload: "管理者の設定により、復元はできるが新しい設定は保存できない",
            tooLarge: "設定がサーバーの上限を超えている",
            unsupported: "このサーバーのバージョンは Studio の設定の保存にまだ対応していない",
            unreachable: "サーバーに接続できない",
            failed: "サーバーに拒否された",
        },
    },
    // ネットワークのパネル自身の文言。上の設定ごとのラベルとは別。
    network: {
        test: "確認",
        probing: "確認している…",
        probeAnswered: "そのアドレスは {status} を返した",
        probeNoAnswer: "応答なし：{error}",
        probeFailed: "確認を実行できなかった",
        rewrites: {
            hint: "ダウンロードの中には、上の設定ではなくカタログから来たアドレスを使うものがある。プラグインのパッケージファイルなど。ここのルールは、そうしたアドレスの先頭を置き換える",
            empty: "書き換えのルールがない。ダウンロードは元のアドレスをそのまま使う",
            add: "ルールを追加",
            remove: "このルールを取り除く",
            enabled: "このルールを使う",
            fromPlaceholder: "https://github.com/",
            toPlaceholder: "https://your-mirror.example/gh/",
        },
    },
} satisfies LocaleNamespace<"settings">;
