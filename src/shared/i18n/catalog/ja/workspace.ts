import type { LocaleNamespace } from "../types";

/**
 * `workspace` 日本語。ワークスペースのウィンドウの枠組みと、ゲームのローカライズのパネル。
 * `shell` はウィンドウの枠（ツールバー、タブ、パネル、共通のダイアログ）を受け持つ。
 */
export const workspace = {
    localization: {
        panel: {
            languagesTitle: "言語",
            languagesHint: "ゲーム自身の言語。原文の言語はストーリーを書いている言語で、ほかはそれを元に翻訳する",
            addLanguage: "言語を追加",
            codePlaceholder: "コード（例：ja）",
            namePlaceholder: "表示名",
            invalidCode: "言語コードに使えるのは英数字とハイフンだけ",
            sourceBadge: "原文",
            more: "その他",
            confirm: "確定",
            setSource: "原文の言語にする",
            removeLanguage: "言語を取り除く",
            removeConfirm: "{name} を取り除くか",
            removeConfirmDetail: "翻訳はディスクに残り、この言語を追加し直すと復元される",
            openTable: "翻訳の表を開く",
            progress: "{total} 件中 {completed} 件が翻訳済み",
            staleCount: "確認が必要なもの {count} 件",
            importCounts: "{applied}を読み込んだ（変更なし {unchanged}、対応不明 {unknown}、空のため飛ばした {skippedEmpty}）",
            translationCount: {
                other: "翻訳 {count} 件",
            },
            readFailed: "{name} の翻訳を読み込めなかった",
            alreadyAdded: "{name} はすでに言語の一覧にある",
            sourceLocked: "{name} は原文の言語。先にほかの言語を取り除くか、別の言語を原文の言語にする",
            languageGone: "この言語はもう言語の一覧にない",
        },
        settings: {
            menu: "言語の設定…",
            title: "{name} の言語の設定",
            displayNameLabel: "表示名",
            fallbackLabel: "代わりに使う言語",
            fallbackHint: "この言語に翻訳の無い項目は、まずこの言語を使い、次に原文の言語を使う",
            fallbackLoops: "ここに戻ってくる",
            fallbackSelf: "この言語自身は代わりに使う言語にできない",
            fallbackGone: "代わりに使う言語がもう言語の一覧にない",
            fallbackLoop: "{fallback} は {name} に戻ってくる",
        },
        exchange: {
            exportMenu: "翻訳を書き出す…",
            importMenu: "翻訳を読み込む…",
            importDialogTitle: "翻訳ファイルを選ぶ",
            exportTitle: "{name} の翻訳を書き出す",
            formatLabel: "形式",
            formatCsv: "CSV",
            formatCsvHint: "Excel、Google スプレッドシート",
            formatXliff: "XLIFF 1.2",
            formatXliffHint: "Trados、memoQ、OmegaT",
            formatPo: "gettext PO",
            formatPoHint: "Poedit、Weblate、Crowdin",
            formatJson: "JSON",
            formatJsonHint: "スクリプトや独自の処理",
            scopeLabel: "含めるもの",
            scopeAll: "すべて",
            scopePending: "未翻訳と要確認",
            exportAction: "書き出す",
            exportDone: {
                other: "{count} 行を {path} に書き出した",
            },
            exportEmpty: "書き出すものがない",
            importUnsupported: "Studio が読めるのは CSV、XLIFF、PO、JSON",
            importWarnings: {
                other: "{count} 件を飛ばした。最初のもの：{first}",
            },
            localeMismatch: "このファイルは {declared} 向け。{name} に読み込むか",
            localeMismatchDetail: "ファイルが何と宣言していても、翻訳は選んだ言語に読み込まれる",
        },
        table: {
            storyLabel: "内容",
            sourceUi: "画面のテキスト",
            sourceKeys: "翻訳キー",
            modeTranslate: "翻訳",
            modeReview: "確認",
            filterAll: "すべて",
            filterUntranslated: "未翻訳",
            filterStale: "要確認",
            filterCompleted: "翻訳済み",
            reviewFilterReviewed: "確認済み",
            reviewFilterUnreviewed: "未確認",
            charactersGroup: "キャラクター",
            characterSpeaker: "キャラクター",
            scenesGroup: "シーン",
            sceneSpeaker: "シーン",
            endingsGroup: "エンディング",
            endingSpeaker: "エンディング",
            renamesGroup: "改名",
            renameSpeaker: "改名",
            addKey: "追加",
            keyNamePlaceholder: "キー（menu.start…）",
            keySourcePlaceholder: "原文",
            invalidKeyName: "キー名に使えるのは英数字と、その間に置くドット、アンダースコア、ハイフン",
            keyExists: "「{name}」というキーはすでにある",
            removeKey: "キーを取り除く",
            removeKeyConfirm: "{name} を取り除くか",
            removeKeyConfirmDetail: "このキーの既存の翻訳は言語ファイルに残る",
            removeKeyWidgets: "次のウィジェットは直接入力に切り替わり、このキーのテキストと翻訳を引き継ぐ：",
            removeKeyBlueprints: "このキーを使っているブループリント：",
            removeKeyUsedByElement: "{owner} ▸ {element}",
            removeKeyUsedByBlueprint: "ブループリント「{name}」",
            removeKeyUsedByMore: "ほか {count} 箇所",
            removeKeyUsedByAfter: "取り除いたあと、プロジェクトの検査がこれらのブループリントを一つずつ報告する",
            sourceColumn: "原文",
            targetColumn: "翻訳",
            targetPlaceholder: "翻訳する…",
            narrationSpeaker: "地の文",
            choiceSpeaker: "選択",
            markReviewed: "確認済みにする",
            unmarkReviewed: "翻訳済みに戻す",
            reviewApprove: "承認",
            reviewReturn: "差し戻す",
            reviewPendingCount: "残り {count} 件",
            reviewAllClear: "確認するものはもうない",
            staleHint: "この翻訳の後に原文が変わっている。保存し直すと最新として扱う",
            placeholderHint: "{n} のプレースホルダはそのまま残す。行の中の値になる",
            tagsLabel: "タグ",
            applyStyle: "選んだ語にこの装飾を付ける",
            placeToken: "ここに置く",
            clearStyle: "選んだ語の装飾を外す",
            clearStyleShort: "装飾なし",
            runTagHint: "‹n› のタグは対応する語に付け直す。文字装飾・間・立ち絵の切り替えを運ぶ",
            emptyStory: "このストーリーにはまだ翻訳できる行がない",
            loadFailed: "このストーリーを読み込めず、翻訳する行を表示できない",
            emptyFilter: "この絞り込みに一致するものがない",
            noStories: "先にストーリーを作る。その行がここに翻訳対象として並ぶ",
            statusUntranslated: "未翻訳",
            statusMachine: "機械翻訳",
            statusTranslated: "翻訳済み",
            statusReviewed: "確認済み",
            statusStale: "要確認",
            findPlaceholder: "訳文を検索",
            orphans: {
                source: "対応する行のない翻訳（{count}）",
                summary: {
                    other: "ゲームに含まれない行の翻訳が {count} 件ある",
                },
                none: "対応する行のない翻訳はない",
                disabledLine: "無効にした行",
                deletedLine: "削除した行",
                delete: "削除",
                deleteAll: "すべて削除",
                deleteConfirm: {
                    other: "対応する行のない翻訳 {count} 件を削除するか",
                },
                deleteDetail: "元に戻せない。行を有効に戻すか復元した場合は翻訳し直す",
                changed: "ストーリーか翻訳が変わった。対応する行のない翻訳を確認してから削除する",
                unknown: "読み込めないストーリーがあるため、対応する行のない翻訳は表示しない",
            },
        },
    },
    voice: {
        panel: {
            languagesTitle: "ボイスの言語",
            languagesHint: "ボイスを収録する言語。テキストの言語とは独立している",
            addLanguage: "ボイスの言語を追加",
            codePlaceholder: "コード（例：ja）",
            namePlaceholder: "表示名",
            invalidCode: "言語コードに使えるのは英数字とハイフンだけ",
            more: "その他",
            confirm: "確定",
            removeLanguage: "ボイスの言語を取り除く",
            removeConfirm: "{name} を取り除くか",
            removeConfirmDetail: "ボイスの割り当てはディスクに残り、この言語を追加し直すと復元される",
            openTable: "ボイスの表を開く",
            progress: "{total} 行中 {covered} 行に収録済み",
            staleCount: "古いもの {count} 件",
            exportScript: "収録台本を書き出す",
            exportPickup: "追加収録の台本を書き出す（古いものだけ）",
            importAudio: "音声を読み込む…",
            exportDone: "{path} に書き出した",
            pickupEmpty: "録り直しが必要な行はない",
            importCounts: "{linked}を結びつけた（対応不明 {unmatched}、失敗 {failed}）",
            takeCount: {
                other: "テイク {count} 件",
            },
            importFailed: "音声ファイルを読み込めなかった",
            // 読み込むファイルの名前が、すでにテイクのある行に対応するときに尋ねる（追加収録）
            replaceTakesTitle: "既存のテイクを差し替える",
            replaceTakesMessage: {
                other: "{count} 件のファイルが、すでにテイクのある行に対応している",
            },
            replaceTakesDetail: "差し替えると、新しいファイルが対応するテイクに書き込まれる。新しい音声として読み込むと、元のテイクはどの行にも結びつかないままアセットライブラリに残る",
            replaceTakesImport: "新しい音声として読み込む",
            replaceTakesReplace: "テイクを差し替える",
            importScript: "収録台本を読み込む…",
            importScriptCounts: "{applied}を反映した（変更なし {unchanged}、ボイス対象外 {unknown}）",
            scriptRowCount: {
                other: "{count} 行",
            },
            importScriptSkipped: {
                other: "{count} 行を飛ばした",
            },
            readFailed: "{name} のボイスの割り当てを読み込めなかった",
            alreadyAdded: "{name} はすでにボイスの言語の一覧にある",
            languageGone: "このボイスの言語はもう一覧にない",
            namingTitle: "収録ファイル名のパターン",
            namingHint: "使える語：{tokens}。読み込んだ音声はこの名前で行と対応づける",
            namingReset: "既定に戻す",
            choicesTitle: "選択肢にボイスを付ける",
        },
        table: {
            storyLabel: "ストーリー",
            groupByScene: "シーン別",
            groupByCharacter: "キャラクター別",
            modeAssign: "割り当て",
            modeAudition: "試聴",
            filterAll: "すべて",
            filterMissing: "未収録",
            filterOutdated: "古い",
            filterVoiced: "収録済み",
            filterApproved: "承認済み",
            auditionFilterAll: "すべて",
            auditionFilterApproved: "承認済み",
            auditionFilterPending: "未処理",
            filterSpeakerAll: "すべての話者",
            selectAllSpeakers: "すべて選択",
            deselectAllSpeakers: "すべて解除",
            speakerFilterLabel: "話者",
            searchPlaceholder: "セリフを検索",
            narrationSpeaker: "地の文",
            narrationGroup: "地の文",
            choiceSpeaker: "選択肢",
            choiceGroup: "選択肢",
            castPlaceholder: "声の担当…",
            assign: "音声を割り当てる",
            replace: "音声を差し替える",
            remove: "ボイスを外す",
            play: "テイクを再生",
            showInStory: "ストーリーで表示",
            stop: "テイクを停止",
            approve: "承認",
            reject: "差し戻す",
            clipMissing: "クリップが見つからない",
            outdatedHint: "このテイクを読み込んだ後に行が変わっている。クリップを読み込み直すと最新として扱う",
            noStories: "先にストーリーを作る。その地の文と台詞がここにボイス対象として並ぶ",
            emptyStory: "このストーリーにはまだボイスを付ける行がない",
            emptyFilter: "この絞り込みに一致するものがない",
            auditionAllClear: "試聴するものはもうない",
            auditionPendingCount: "残り {count} 件",
            statusMissing: "未収録",
            statusVoiced: "収録済み",
            statusApproved: "承認済み",
            statusOutdated: "古い",
            notePlaceholder: "メモ…",
            dropHint: "音声をドロップすると割り当てる",
            findPlaceholder: "セリフを検索",
            orphans: {
                source: "対応する行のない録音（{count}）",
                summary: {
                    other: "ゲームに含まれない行に結びついた録音が {count} 件ある",
                },
                none: "対応する行のない録音はない",
                removeAll: "すべて取り除く",
                removeConfirm: {
                    other: "対応する行のない録音 {count} 件を取り除くか",
                },
                removeDetail: "音声ファイルはアセットライブラリに残る。行を有効に戻すか復元した場合は音声を割り当て直す",
                unknown: "読み込めないストーリーがあるため、対応する行のない録音は表示しない",
            },
        },
        // 収録台本の列名。最後の列は行の ID で、読み込み時にこれで行と対応づける
        script: {
            column: {
                filename: "ファイル名",
                character: "話者",
                scene: "シーン",
                line: "テキスト",
                status: "状態",
                note: "メモ",
                unitId: "行 ID",
            },
        },
    },
    textSourceMigration: {
        message: {
            other: "インターフェースのテキストを更新した。{count} 個のウィジェットでテキストの出どころが変わった",
        },
        place: "{n}. {owner} ▸ {element}：{change}",
        marksKept: "直接入力に変更。文字装飾を保持し、翻訳キー {key} は使わない",
        bindingDropped: "表示されていなかったバインドを削除。翻訳キー {key} のテキストを表示",
        missingKey: "翻訳キー {key} が存在しないため直接入力に変更。テキストと翻訳は変わらない",
        keyDiffered: "直接入力に変更。表示していたテキストを保持し、翻訳キー {key} は使わない",
        locate: "{n} へ移動",
    },
    // 復旧モード。プロジェクトが読み込めない、あるいは正しく読み込めないワークスペースを、
    // 読み取り専用かつプラグイン無しで開き直す道。
    recovery: {
        enter: "復旧モードで開く",
        enterFailed: "復旧モードを開けなかった：{error}",
        panelTitle: "復旧",
        // ウィンドウ上端の帯。事実 2 つと出口だけ。このモードについての残りは、場所のあるパネルに置く。
        banner: {
            state: "復旧モード：読み取り専用、プラグインは読み込んでいない",
            exit: "復旧モードを出る",
        },
        intro: "検査を走らせると、その部分だけを読み込んで結果を報告する。読み込めた部分は通常どおり閲覧できる",
        problems: {
            title: "見つかった問題",
            count: "{count}",
            empty: "このウィンドウを開く間に報告されたものはない",
            showRaw: "元のエラー",
            copy: "このエラーをコピー",
            copied: "コピーした",
        },
        probes: {
            title: "読み込みの検査",
            run: "実行",
            rerun: "もう一度実行",
            runAll: "すべて実行",
            project: "プロジェクトのマニフェスト",
            assets: "アセットの索引",
            story: "ストーリーのアウトライン",
            storyDocuments: "ストーリーの台本",
            interface: "インターフェースのドキュメント",
            characters: "キャラクター",
            localization: "ローカライズ",
            voice: "ボイス",
            variables: "永続変数",
            audioTracks: "オーディオトラック",
        },
        details: {
            noStories: "このプロジェクトにストーリーがない",
            storiesRead: "ストーリーのドキュメント {count} 件を読んだ",
        },
        tools: {
            title: "道具",
            openFolder: "プロジェクトのフォルダを開く",
            copyAll: "すべてコピー",
            copiedAll: "診断内容をコピーした",
            openFolderFailed: "プロジェクトのフォルダを開けなかった：{error}",
        },
        lore: {
            title: "バージョン履歴",
            loading: "バージョン管理を確認している",
            unavailable: "バージョン管理を使えない：{reason}",
            notARepository: "このプロジェクトは一度もバージョン管理下に置かれていない",
            noService: "このウィンドウではバージョン管理が起動しなかった",
            disabledHint: "このプロジェクトには復元できるバージョン履歴がない",
            head: "現在はバージョン {version}、ブランチ {branch}",
            emptyHistory: "記録されたバージョンがまだない",
            noMessage: "（メッセージなし）",
            checkpoint: "復旧用の地点を記録",
            checkpointDone: "{revision} として記録した",
            checkpointNothing: "記録するものがない。現在のバージョンがすでにこれらのファイルと一致している",
            checkpointFailed: "バージョンを記録できなかった：{error}",
            restore: "このバージョンを復元",
            restoreConfirm: "{version} を復元するか",
            restoreExplain: "プロジェクトのすべてのファイルが、そのバージョンの中身に置き換わる。先に現在の状態をバージョンとして記録し、復元もさらに 1 つのバージョンとして足される。消えるバージョンはない",
            cancel: "キャンセル",
            restoreDone: "{version} を復元した。通常のワークスペースとして開き直す",
            restoreUnrecorded: "ファイルは復元したが、新しいバージョンを記録できなかった：{error}",
            restoreFailed: "復元できなかった：{error}",
        },
        // 読み込みに失敗したまま通常のワークスペースが動き出したときに出る。何が原因になりやすいか、
        // なぜいま編集するのが危ないかを言う。復旧モードが *何であるか* は、入ってから読めばよい。
        offer: {
            message: "このプロジェクトは正しく読み込めなかった",
            // 「ファイル（複数可）」とは書かず 2 通り用意する。件数は最初に読まれるもので、
            // データ喪失の警告の中の括弧つきの複数形は、書きかけの穴埋めに読める。
            detailOne: "ファイルを 1 つ読めなかったので、このウィンドウにはプロジェクトの一部が欠けている。いま編集すると、この欠けた状態を無事なファイルの上に書いてしまうことがある",
            detailMany: "{count} 個のファイルを読めなかったので、このウィンドウにはプロジェクトの一部が欠けている。いま編集すると、この欠けた状態を無事なファイルの上に書いてしまうことがある",
            // {operation} は下の `operations` の文で、「そのとき何をしていたか」として読む
            detailOneNamed: "{operation}ときに失敗し、「{file}」を読めなかったので、このウィンドウにはプロジェクトの一部が欠けている。いま編集すると、この欠けた状態を無事なファイルの上に書いてしまうことがある",
            detailManyNamed: "{operation}ときに失敗し、「{file}」など {count} 個のファイルを読めなかったので、このウィンドウにはプロジェクトの一部が欠けている。いま編集すると、この欠けた状態を無事なファイルの上に書いてしまうことがある",
            enter: "復旧モードで開く",
        },
        // 各キーは、何がおかしかったかではなく、ワークスペースが何をしていたかを言う。
        // エラーそのものはこの下にそのまま出る。
        operations: {
            enteredBecause: "ここへ至った失敗",
            shellService: "復旧モードのサービスを開始している",
            preflight: "プロジェクトのフォルダを確認している",
            assetsShardCreate: "アセットの索引を作成している",
            assetsShardRead: "アセットの索引を読んでいる",
            storyIndexRead: "ストーリーのアウトラインを読んでいる",
            storyIndexParse: "ストーリーのアウトラインを解析している",
            storyDocumentRead: "ストーリーの台本を読んでいる",
            storyDocumentParse: "ストーリーの台本を解析している",
            interfaceDocumentRead: "インターフェースのドキュメントを読んでいる",
            charactersRead: "キャラクターを読んでいる",
            pluginLoad: "プラグインを読み込んでいる",
            pluginHostLoad: "プラグインを読み込んでいる",
        },
    },
    // 元に戻すとやり直す。`scope` は積み重ねの名前（「<ここ> で元に戻す」）、
    // `entry` はその 1 段の名前で、メニューやトーストが何を取り消すかを言うときに使う。
    history: {
        scope: {
            storyScene: "シーン",
            storyMotion: "モーション",
            audioLoop: "音声のマーカーとゲイン",
            uiSurface: "インターフェース",
            blueprint: "ブループリント",
            project: "プロジェクト",
        },
        menu: {
            undoNamed: "{step}を元に戻す",
            redoNamed: "{step}をやり直す",
        },
        entry: {
            edit: "編集",
            storyEdit: "ストーリーの編集",
            storyMoveRowsToScene: "別のシーンへの移動",
            storySplitScene: "シーンの分割",
            storyMergeScenes: "シーンの結合",
            storySpeakerChange: "話者の変更",
            storyMotionEdit: "モーションの編集",
            audioMarkers: "マーカーの変更",
            audioGain: "ゲインの変更",
            surfaceEdit: "インターフェースの編集",
            blueprintEdit: "ブループリントの編集",
            replaceText: "テキストの置換",
            agentEdit: "エージェントの編集",
            agentPluginEdit: "エージェント: {tool}",
            importPsd: "PSD の読み込み",
            addPoses: "ポーズの一括追加",
            importAudio: "音声の読み込み",
        },
        team: {
            undoRefused: "元に戻せません",
            redoRefused: "やり直せません",
            changed: "この操作の後に関連する内容が変更されています。続けるとその変更が上書きされます",
            gone: "この操作で変更した内容は削除されています",
            pending: "この操作はサーバーの確認待ちです。しばらくしてからもう一度お試しください",
            syncing: "プロジェクトをサーバーと同期中です。しばらくしてからもう一度お試しください",
            unavailable: "この操作には元に戻すための記録がありません",
            offline: "この操作はオフライン中に記録されたため、変更したファイルをサーバー経由で戻せません",
        },
    },
    // An AI agent connected over Studio's MCP endpoint: its status bar cell and the cell's menu.
    agent: {
        editorLock: {
            title: {
                story: "{client} がストーリーを編集中",
                interface: "{client} がインターフェースを編集中",
            },
            detail: {
                readOnly: "現在は閲覧のみ",
                readWrite: "読み書きに切り替えました",
            },
            action: {
                readWrite: "読み書きにする",
                readOnly: "閲覧のみに戻す",
            },
            fallbackClient: "エージェント",
            reason: {
                story: "エージェントがストーリーを編集中のため、閲覧のみです。エディター上部の通知で読み書きに切り替えられます",
                interface: "エージェントがインターフェースを編集中のため、閲覧のみです。エディター上部の通知で読み書きに切り替えられます",
            },
        },
        devMode: {
            status: "エージェント使用中",
            tooltip: "開発モードのウィンドウを表示（閲覧のみ）",
            confirmTitle: "エージェントが開発モードを使用中です",
            confirmStopDetail: "停止するとエージェントのテストプレイが中断されます",
            confirmLaunchDetail: "今実行するとエージェントのテストプレイが中断され、開発モードはあなたに戻ります",
            confirmStop: "停止",
            confirmLaunch: "実行",
        },
        status: {
            editing: "エージェントが編集中：{name}",
            working: "エージェントが作業中",
            connected: "エージェント：{client}",
            edited: "エージェントが編集した：{name}",
            unknownClient: "外部エージェント",
            paused: "エージェントは一時停止中",
            pausedTakeover: "エージェント一時停止中：開発モードを引き継ぎました",
        },
        menu: {
            pause: "エージェントを一時停止",
            resume: "エージェントを再開",
            follow: "エージェントの変更を追う",
        },
        tooltip: "エージェントのオプション",
        appMenu: {
            title: "エージェント",
            status: "エージェント：{client} · {state}",
            statusOff: "エージェント連携：無効",
            notConnected: "未接続",
            state: {
                working: "作業中",
                idle: "待機中",
                paused: "一時停止中",
            },
            log: "エージェントログ",
            enable: "エージェント連携を有効にする",
            allowWrites: "エージェントによるプロジェクトの変更を許可",
            fullAccess: "エージェントにフルアクセスを許可",
            copyConfig: "接続設定をコピー",
            exportSkill: "Agent Skill を書き出す…",
            settings: "エージェント連携の設定…",
            notice: {
                copied: "{client} の接続設定をコピーした",
                copyFailed: "接続設定をコピーできない：{error}",
                toggleFailed: "エージェント連携を変更できない：{error}",
                exported: "Agent Skill を {path} に書き出した",
                exportFailed: "Agent Skill を書き出せない：{error}",
            },
        },
        confirm: {
            window: "エージェント連携",
            loadError: "リクエストを読み取れなかった",
            enable: {
                message: "エージェント連携を有効にする？",
                detail: "Studio に接続したエージェントが、Studio で開いているすべてのプロジェクトを読み取れるようになる。プロジェクトの変更には別途許可が必要",
                allow: "有効にする",
            },
            allowWrites: {
                message: "エージェントによるプロジェクトの変更を許可する？",
                detail: "接続中のエージェントが、開いているプロジェクトの内容を作成・変更・削除できるようになる。ほとんどの変更は取り消せる",
                allow: "許可する",
            },
            exportSkill: {
                title: "Agent Skill を書き出す",
                existsMessage: "ここにはすでに「{folder}」フォルダーがある",
                existsDetail: "同じ名前のファイルは置き換え、ほかのファイルはそのまま残す",
                replace: "置き換える",
            },
            installSkill: {
                title: "Agent Skill をインストール",
                changedOne: "このフォルダーの SKILL.md は Studio のものと異なる",
                changedMany: "次のフォルダーの SKILL.md は Studio のものと異なる",
                changedDetail: "同じ名前のファイルは現在の Studio の Agent Skill で置き換え、ほかのスキルはそのまま残す",
                replace: "置き換える",
            },
            folderAccess: {
                title: "エージェントにフォルダーの読み取りを許可する？",
                messageOne: "{client} が次のフォルダーの読み取りを求めている",
                messageMany: "{client} が次のフォルダーの読み取りを求めている",
                detail: "エージェントはフォルダー内のファイルを読み取り、このプロジェクトに読み込む。プロジェクト外のものは変更しない",
                reason: "エージェントが示した目的：{reason}",
                settings: "許可したフォルダーは「設定 ▸ エージェント連携」で削除するまで、すべてのエージェントに許可されたままになる。フルアクセスもそこで切り替えられる",
                allowOne: "このフォルダーへのアクセスを許可",
                allowMany: "これらのフォルダーへのアクセスを許可",
                deny: "拒否",
                unknownClient: "外部エージェント",
            },
            fullAccess: {
                message: "エージェントにフルアクセスを許可する？",
                detail: "接続中のエージェントがプロジェクトを変更し、確認なしで任意のフォルダーのファイルを読み取れるようになる（Studio 自身のフォルダー、ホームフォルダー全体、ドライブのルートを除く）。エージェントメニューか「設定 ▸ エージェント連携」でオフにできる",
                allow: "フルアクセスを許可する",
            },
            // 自分のエージェントを動かすプラグインも同じウィンドウで尋ねる。プラグインが動くワークスペースにこの質問は描かせない
            pluginToolCall: {
                title: "この変更を許可する？",
                message: "{client} がこの変更を求めている",
                detail: "許可するとすぐにプロジェクトへ書き込まれる。ほとんどの変更は取り消せる",
                allowOnce: "一度だけ許可",
                allowSession: "このセッションでは常に許可",
                deny: "拒否",
                allow: "許可",
                correct: "指摘して続ける",
                correctionPlaceholder: "問題点と修正方法を入力",
                sendCorrection: "指摘を送信",
                back: "戻る",
                change: "書き込まれる内容（送信されたまま表示）",
                changeLines: {
                    other: "{count} 行",
                },
            },
            argument: {
                name: "名前",
                dir: "フォルダ",
                template: "テンプレート",
                leaveOut: "含めない内容",
                language: "言語",
                languages: "言語",
                removeLanguages: "削除する言語",
                width: "幅",
                height: "高さ",
                appId: "アプリ ID",
                playerDefaults: "プレイヤーの既定値",
                project: "プロジェクト",
                paths: "ファイル",
                type: "種類",
                names: "名前",
                folder: "フォルダ",
                asset: "アセット",
                assets: "アセット",
                color: "色",
                caption: "キャプション",
                id: "変更する既存の項目",
                nicknames: "別名",
                group: "グループ",
                nameColor: "名前の色",
                poses: "ポーズ",
                defaultPose: "既定のポーズ",
                defaultAvatar: "既定のアバター",
                avatars: "アバター",
                avatarAxes: "アバターが従う差分軸",
                confirmSwitch: "立ち絵の種類を変更",
                entranceTransform: "登場の既定値",
                behaviours: "キャラクターの動作",
                character: "キャラクター",
                axes: "差分軸",
                layers: "レイヤー",
                dryRun: "確認のみ",
                prefix: "名前の接頭辞",
                psd: "PSD ファイル",
                blendModes: "描画モード",
                order: "順序",
                defaults: "既定値",
                overwrite: "既存の切り抜きを置き換える",
                valueType: "値の型",
                scope: "有効範囲",
                defaultValue: "既定値",
                description: "説明",
                variable: "変数",
                source: "内容",
                baseRevision: "元になるリビジョン",
                story: "ストーリー",
                chapter: "チャプター",
                after: "この後に置く",
                scene: "シーン",
                surface: "画面",
                page: "画面",
                ops: "編集",
                replace: "既存の画面を置き換える",
                colors: "色",
                fonts: "フォント",
                blueprint: "ブループリント",
                entries: "翻訳",
                links: "ボイスの割り当て",
                assetFolder: "アセットのフォルダ",
                assetQuery: "アセット名に含む文字",
                relink: "既存の割り当てを置き換える",
                status: "状態",
                namingPattern: "ファイル名の形式",
                voiceChoices: "選択肢にボイスを付ける",
                target: "対象プラットフォーム",
                output: "出力フォルダ",
            },
            pluginNetwork: {
                title: "このアドレスへのリクエストを許可する？",
                message: "{client} がこのアドレスへのリクエストを求めている",
                detail: "会話、プロジェクトから読み取った内容、ツールの結果がこのアドレスに送られる。認証情報が指定されている場合はリクエストに付いて送られる",
                allow: "許可",
                deny: "拒否",
            },
            pluginFullAccess: {
                title: "{client} に確認なしでプロジェクトを変更させる？",
                detail: "{client} は開いているプロジェクトの内容を作成・変更・削除でき、変更ごとの確認は出ない。ほとんどの変更は取り消せる。ステータスバーから一時停止できる",
                allow: "確認なしで許可",
                deny: "拒否",
            },
            pluginSecret: {
                title: "{client} に認証情報が必要",
                detail: "値は、この端末だけに保存され、プラグインには表示されない",
                save: "保存",
            },
        },
        log: {
            pluginTool: "プラグイン {plugin} のツール",
            target: {
                standardScreens: "標準画面",
            },
            filter: {
                all: "すべて",
                writes: "変更のみ",
                failures: "失敗のみ",
            },
            filterAria: "呼び出しの絞り込み",
            listAria: "エージェントの呼び出し",
            export: "書き出す…",
            exportHint: "JSON Lines として書き出す",
            empty: "エージェントの呼び出しはない",
            emptyHint: "エージェントは設定の「エージェント連携」から接続する",
            emptyFiltered: "条件に合う呼び出しはない",
            running: "実行中",
            ok: "成功",
            durationMs: "{value} ms",
            durationS: "{value} s",
            showChange: "変更箇所を表示",
            targetGone: "対象はもう存在しない",
            message: "エージェントへの返答",
            hint: "エージェントへの指示",
            exported: "エージェントログを {path} に書き出した",
            exportFailed: "エージェントログを書き出せない：{error}",
            exportEmpty: "エージェントログは空",
            code: {
                invalid_args: "引数が無効",
                unknown_tool: "不明なツール",
                no_workspace: "開いているプロジェクトがない",
                writes_disabled: "変更は許可されていない",
                paused: "一時停止中",
                frozen: "プロジェクトは凍結中",
                live_session: "チームプロジェクト",
                stale_revision: "読み取り後に変更あり",
                check_failed: "チェック不合格",
                not_found: "見つからない",
                path_not_allowed: "許可されていないフォルダー",
                untrusted: "信頼されていないプロジェクト",
                unavailable: "実行できない",
                declined: "未実行",
                internal: "内部エラー",
            },
        },
        tool: {
            agent_status: "Studio の状態",
            agent_guide: "ガイドを読む",
            request_folder_access: "フォルダーへのアクセスを要求",
            project_create: "プロジェクトを作成",
            project_open: "プロジェクトを開く",
            project_info: "プロジェクトの概要",
            project_settings_set: "プロジェクト設定を変更",
            assets_list: "アセット一覧",
            assets_import: "ファイルを読み込む",
            assets_placeholder: "仮画像を作成",
            asset_delete: "アセットを削除",
            characters_list: "キャラクター一覧",
            character_upsert: "キャラクターを作成・更新",
            character_layered_set: "レイヤー立ち絵を設定",
            character_layers_import: "ファイルからレイヤー立ち絵を構成",
            character_preview: "キャラクターの見た目をプレビュー",
            character_avatars_autoframe: "アバターを自動で切り抜く",
            variables_list: "変数一覧",
            variable_upsert: "変数を作成・更新",
            variable_delete: "変数を削除",
            audio_tracks_list: "オーディオトラック一覧",
            story_commands: "ストーリーコマンド一覧",
            story_command: "ストーリーコマンドの詳細",
            story_targets: "ストーリー行で使える名前",
            story_list: "ストーリーとシーン一覧",
            story_rename: "ストーリー名を変更",
            story_show: "シーンをテキストで読む",
            story_apply: "シーンを書き込む",
            scene_create: "シーンを作成",
            scene_rename: "シーン名を変更",
            scene_set_entry: "開始シーンを設定",
            scene_delete: "シーンを削除",
            character_delete: "キャラクターを削除",
            ui_widgets: "ウィジェット一覧",
            ui_widget: "ウィジェットの詳細",
            ui_usage: "ウィジェットの使用例",
            ui_surfaces: "ページとコンポーネント一覧",
            ui_show: "ページをテキストで読む",
            ui_selection: "選択中の要素",
            ui_screenshot: "ページのスクリーンショット",
            ui_apply: "ページを書き込む",
            ui_patch: "要素を編集",
            ui_templates: "インターフェーステンプレート",
            ui_template_apply: "テンプレートを適用",
            ui_page_rename: "ページ名を変更",
            ui_page_delete: "ページを削除",
            ui_page_set_entry: "開始ページを設定",
            ui_install_standard_screens: "標準画面を導入",
            brand_get: "配色を読む",
            brand_set: "配色を変更",
            blueprint_nodes: "ブループリントノード一覧",
            blueprint_node: "ブループリントノードの詳細",
            blueprint_list: "ブループリント一覧",
            blueprint_show: "ブループリントをテキストで読む",
            blueprint_apply: "ブループリントを書き込む",
            blueprint_remove: "ブループリントを削除",
            localization_status: "翻訳の進捗",
            localization_list: "翻訳するテキストを一覧",
            localization_set: "翻訳を書き込む",
            voice_status: "ボイスの進捗",
            voice_list: "ボイスのセリフを一覧",
            voice_link: "ボイスをリンク",
            voice_auto_link: "名前でボイスをリンク",
            voice_settings_set: "ボイス設定を変更",
            lint: "プロジェクトを検査",
            test: "プロジェクトのテストを実行",
            playtest_start: "ゲームをプレイ",
            playtest_advance: "プレイを進める",
            playtest_screenshot: "プレイ画面のスクリーンショット",
            asset_usage: "アセットの使用箇所",
            chapter_rename: "チャプターの名前を変更",
            chapter_delete: "チャプターを削除",
            playtest_click: "プレイ中にクリック",
            playtest_hover: "プレイ中にポインターを重ねる",
            playtest_key: "プレイ中にキーを押す",
            playtest_stop: "プレイを終了",
            editor_lock: "エディターを閲覧のみにする",
            editor_unlock: "エディターの閲覧のみを解除",
            playtest_variables: "ゲームの変数を読む",
            console_read: "コンソールを読む",
            build: "ゲームをビルド",
        },
    },
    shell: {
    /**
     * ウィンドウの隅に置かれた NarraLeaf Team。
     *
     * セルの背後にあるパネルは、これまでバージョンレールが抱えていた二つの問い、つまり
     * このプロジェクトのバージョンをどのサーバーへ送るのか、そこでこの端末が誰であるのかを扱う。
     * サーバーに関する語はレールと同じキーを共有しているため、ここにはこのパネル固有のものだけを置く。
     */
    team: {
        docs: {
            refused: "サーバーがこの編集を受け付けませんでした",
            refusedWithdrawn: "サーバーがこの編集を受け付けなかったため、エディターから取り消しました",
            refusedReasons: {
                nothingThere: "変更対象がサーバー上に存在しないか、変更による差分がありません",
                conflict: "他のメンバーが先に変更しました",
                rejected: "サーバー上の現在の内容には適用できません",
                role: "このプロジェクトでの権限では変更できません",
                assetHeld: "{name} が {until} までこのアセットをロックしています",
                unreachable: "サーバーに接続できませんでした",
            },
            areaRefused: "この部分は編集できる範囲の外です",
            syncingRefused: "サーバーと同期中のため、編集を一時停止しています",
            syncingRefusedDetail: "この編集は反映されていません。同期が完了してからもう一度行ってください",
            areaRefusedDetail: "編集できる範囲：{areas}",
            areaNames: {
                story: "ストーリー",
                characters: "キャラクター",
                assets: "アセット",
                ui: "UI",
                localization: "ローカライズ",
                config: "ゲーム設定",
            },
            areaSeparator: "、",
            restored: "全メンバーに「{name}」を復元しました",
            diverged: "このウィンドウはサーバーと食い違ったため、最後に保存されたバージョンからやり直します",
            filesOwed: "一部のファイルを Team サーバーからダウンロードできませんでした。Studio が自動で再試行します",
            kernelMismatch: "この Studio と Team サーバーの編集カーネルが異なります（Studio {ours}、サーバー {theirs}）。両方を更新するまで編集はこの端末に残ります。",
            localKeptCommit: "チームのバージョンを取り込む前の手元の作業",
            localKept: "チームのバージョンを取り込む前に、手元の作業をこのプロジェクトのローカル履歴に保存しました。",
            localKeepFailed: "手元の作業を先に保存できなかったため、チームのバージョンは取り込んでいません。オフラインで作業中です。",
            unshared: "{path} はチームと同期されていません",
            unsharedMany: "{count} 個のファイルがチームと同期されていません",
            unsharedLine: "{path}：{reason}",
            unsharedMore: "ほか {count} 個",
            unsharedReasons: {
                shortName: "「{name}」は Windows の短いファイル名と同じ形式です。名前を変更すると同期されます。",
                deviceName: "「{name}」は Windows が予約しているデバイス名です。名前を変更すると同期されます。",
                trailing: "「{name}」の末尾がピリオドまたはスペースです。名前を変更すると同期されます。",
                characters: "「{name}」にコロン、バックスラッシュ、または制御文字が含まれています。名前を変更すると同期されます。",
                reserved: "このパスは Windows と macOS でプロジェクトの予約済みパスと同じものとして扱われます。ファイルまたはフォルダーの名前を変更すると同期されます。",
                name: "このパスはすべてのシステムで同じファイルを指すとは限りません。名前を変更すると同期されます。",
                respelled: "このファイルと {sharedAs} は Windows と macOS で同じファイルとして扱われます。どちらかの名前を変更すると両方が同期されます。",
                taken: "プロジェクトには、このパスを使用している別のファイルまたはフォルダーがあります。ファイルまたはフォルダーの名前を変更すると同期されます。",
            },
            history: "履歴",
            historyHint: "全員の編集はその場でサーバーに保存されます。プロジェクトが落ち着くと自動でバージョンが保存されます。戻ってこられる地点を残したいときは手動で保存してください。",
            saveVersion: "バージョンを保存",
            versionLabel: "このバージョンの名前（任意）",
            saved: "バージョンを保存しました",
            savedNamed: "バージョン「{name}」を保存しました",
            nothingToSave: "前のバージョンから変更がないため、保存していません",
            restore: "復元",
            restoreConfirm: "このバージョンを全員に対して復元しますか？新しいバージョンになるので、同じ方法で元に戻せます。",
            restoreFailed: "このバージョンを復元できませんでした",
            noVersions: "まだバージョンがありません",
            online: "リアルタイム共同編集中",
            offline: "オフライン：編集はこの端末に保存され、再接続後に送信されます",
            syncing: "同期中",
            readOnly: "このプロジェクトでは閲覧のみの役割です",
            conflictsTitle: "一部の編集を適用できませんでした",
            conflictsHint: "オフライン中に同じ内容がサーバーでも変更されました。プロジェクトにはサーバーの内容が表示されています",
            conflictsWaiting: {
                other: "オフラインの変更 {count} 件が適用されていません",
            },
            conflictsOpen: "確認",
            conflictItem: "プロジェクト項目",
            conflictMine: "自分の内容",
            conflictTheirs: "プロジェクトの現在の内容",
            conflictTheirsBy: "プロジェクトの現在の内容（{name}）",
            conflictTheirsGone: "削除済み",
            conflictChanged: "変更",
            conflictRemoved: "削除",
            conflictSceneAdded: "シーンを追加",
            conflictSceneRemoved: "シーンを削除",
            conflictSceneRenamed: "シーン名を変更",
            conflictSceneMoved: "シーンを移動",
            conflictStartingScene: "開始シーンを変更",
            conflictSnapshots: "シーンスナップショットを変更",
            conflictLayers: "シーンレイヤーを変更",
            conflictRowsAdded: "行を追加",
            conflictRowsChanged: "行を変更",
            conflictRowsRemoved: "行を削除",
            conflictRowsMoved: "行を移動",
            dismiss: "閉じる",
            savedBy: "{name} が保存",
            automatic: "自動保存",
            restoredVersion: "以前のバージョンに復元",
            importedVersion: "プロジェクトパッケージ「{name}」から読み込み",
            preview: "表示",
            previewing: "保存済みのバージョンを表示中。ここでの変更は保存されません",
            backToPresent: "現在に戻る",
            compare: "現在と比較",
            versionUnreadable: "サーバーからこのバージョンを読み込めませんでした",
            comparing: "このバージョン以降の変更",
            noDifferences: "このバージョン以降の変更はありません",
            documentAdded: "このバージョン以降に作成",
            documentRemoved: "このバージョン以降に削除",
            loadMore: "さらに読み込む",
            override: "自分の内容を使う",
            keepTheirs: "自分の変更を破棄",
            keepTheirsConfirm: "一覧の変更を破棄しますか？",
            keepTheirsDetail: "プロジェクトにはサーバーの内容が残ります。破棄した変更は元に戻せません",
            close: "閉じる",
            conflictFile: "{path}：チームもこのファイルを変更しました。いまはサーバー上の版が開いています",
            detachedHint: "これはチームプロジェクトの個人用コピーです。再接続すると、その後の変更がチームプロジェクトに送られます。チームも変更した箇所は一覧で選べます。",
            reconnect: "チームプロジェクトに再接続",
            reconnecting: "再接続しています。「サーバーのサインイン」ウィンドウが表示された場合は、選択すると続行します",
            reconnectSignedOut: "再接続できませんでした：このサーバーにサインインしていません",
            reconnectUnused: "再接続できませんでした：このプロジェクトではサーバーのサインインを使わない設定です",
            reconnectUnreachable: "再接続できませんでした：サーバーが応答しません",
            reconnectFailed: "再接続できませんでした。サーバーへの接続を確認してから、もう一度お試しください",
        },
        // 製品名。作者がこの名前に出会う場所なので省略しない。パネル内の他の行はサーバーをサーバーと呼ぶ。
        title: "NarraLeaf Team",
        command: {
            open: "NarraLeaf Team を開く",
        },
        destination: "サーバー",
        noAccountHere: "この端末はこのサーバーのアカウントを持っていない",
        signInUnused: "このプロジェクトはこのサーバーのサインインを使っていない",
        signInUnusedHint: "このプロジェクトは {server} のサインインをまだ使っていません。変更はこのマシンだけに保存されます",
        useSignIn: "{name} のサインインを使う…",
        serverLocked: "サーバーの変更、サインアウト、個人プロジェクトへの変換は、このプロジェクトを閉じてから行う",
        // 設定を開く。サーバーの追加とサインアウトはそこで行う。
        manage: "サーバーを管理…",
        // サーバーに尋ねた結果。対処できることがあるときだけ表示する。問題のない
        // プロジェクトでは何も出さない。毎日出ている「異常なし」は誰も読まない。
        notThere: "このサーバーにこのプロジェクトはない",
        // 応答があり、このプロジェクトを保持しているサーバー。同期状態にまだ言うことが
        // ないときに表示する。アドレスの横のこの語はサーバーについての語として読まれ、
        // ワークスペースが自分で確認するようになった時点で「未確認」は事実でなくなった。
        connected: "接続済み",
        unreachable: "このサーバーは応答していない",
        // 応答はあるが、この端末のサインインを受け付けない（トークンの期限切れか失効）。
        signedOut: "このサーバーへのサインインは期限切れ",
        // 誰がいて何が開いているかの見出し。
        presence: "コラボレーション",
        hereAlone: "この端末のみ",
        hereMany: "{count} 台",
        todos: {
            title: "自分の ToDo",
            failed: "ToDo を更新できませんでした",
        },
        editing: {
            here: "{name} が編集中",
        },
        assetLock: {
            theirs: "{name} が {until} までこのアセットをロックしています。その間は読み取り専用です",
            mine: "{until} までこのアセットをロックしています。その間、ほかのメンバーは編集できません",
            release: "ロック解除",
        },
        requests: {
            assignLanguage: "メンバーに割り当て…",
            assignTranslation: "翻訳を割り当て：{language}",
            assignVoice: "ボイスを割り当て：{language}",
            story: "ストーリー",
            assignee: "メンバー",
            askAsset: "アセットを依頼",
            nobodyYet: "未割り当て",
            assign: "割り当て",
            translateTitle: "「{story}」を翻訳 → {locale}",
            voiceTitle: "「{story}」のボイス（{locale}）",
            assetPlaceholder: "必要なアセット（例：Ada の泣き差分）",
            sendAsset: "送信",
            sent: "送信しました。Web コンソールの ToDo で確認できます",
            failed: "送信できませんでした。接続とプロジェクトの権限を確認してください",
        },
        buildUpload: {
            upload: "Teamにアップロード",
            retry: "再試行",
            tip: "このビルドを Team サーバーにアップロードし、メンバーがダウンロードできるようにします",
            sending: "アップロード中 {percent}%",
            done: "アップロード済み",
            failed: "アップロードに失敗しました：{reason}",
        },
        playtest: {
            title: "テストプレイのフィードバック",
            atRow: "再生中の行のコメントとして追加されます",
            noRow: "再生中の行がないため、Web コンソールのコメント一覧に表示されます",
            placeholder: "問題の内容（Ctrl/⌘+Enter で送信）",
            unavailable: "このプロジェクトの Team サーバーは画像とコメントに対応していません",
            cancel: "キャンセル",
            send: "送信",
            sending: "送信中…",
            failed: "フィードバックを送信できませんでした",
        },
        assetRequest: {
            title: "「{name}」をアセットの依頼に関連付ける",
            detail: "選んだ依頼は完了になります",
            none: "関連付けない",
            failed: "依頼を更新できませんでした",
        },
        roleNotice: {
            reviewer: "このアカウントはレビュー担当です。閲覧、コメント、ToDo の受け取りができ、編集はできません",
            viewer: "このアカウントは読み取り専用です",
            areas: "このアカウントが編集できる範囲：{areas}",
            dismiss: "了解",
        },
        latency: {
            value: "{ms} ms",
            title: "サーバーまでの往復遅延：直近 5 回の中央値 {median} ms、直近 {last} ms",
            reconnecting: "再接続中",
        },
        account: {
            history: "バージョン履歴",
            add: "アカウントを追加",
            manage: "Team を管理",
            online: "オンライン {count}",
            onlineEmpty: "オンラインのメンバーはいません",
            offline: "Team サーバーに未接続",
            // サーバーがこの端末のトークンを拒否した：期限切れか、サーバー側でサインインが終了した。
            // 待っても戻らない。もう一度サインインするしかない。
            signedOut: "サインインの有効期限が切れました。もう一度サインインしてください",
        },
        notifications: {
            label: "チーム",
            empty: "通知はない",
            markAllRead: "すべて既読にする",
            mention: "{who} がコメントであなたに言及した",
            reply: "{who} があなたの参加しているスレッドに返信した",
            assigned: "{who} があなたに ToDo を割り当てた",
            "review-requested": "{who} からレビューを依頼されました",
            "review-answered": "{who} がレビュー依頼に回答しました",
            "access-requested": "{who} が権限を申請しました",
            "access-decided": "{who} があなたの権限申請に回答しました",
            watch: "{who} があなたのウォッチ中の内容を更新しました",
            picture: "（画像）",
            openFailed: "ブラウザーでページを開けませんでした",
        },
        projectUnavailableHere: "チームプロジェクトでは使用できない",
        // バージョンレールの凍結ストリップにある、セッションからの出口。抜けるモードの名前で、
        // かつこのウィンドウにとっての意味で呼ぶ。
        projectFrozenTitle: "チームプロジェクト：変更はチームサーバー経由で同期される",
        // プロジェクトに付いているが、プロジェクトの中にはないデータ。そのうち
        // 現在のものではないバージョンに対して書かれた件数。
        attached: "付随データ {count} 件",
        attachedOutdated: "{count} 件が古い",
    },
        errorTitle: "ワークスペースを初期化できなかった",
        showStackTrace: "スタックトレースを表示",
        retry: "再試行",
        openOtherProject: "別のプロジェクトを開く",
        errorCopyDetails: "詳細をコピー",
        errorCopied: "エラーの詳細をクリップボードにコピーした",
        errorCopyFailed: "コピーできなかった：{error}",
        errorExportLogs: "ログを書き出す",
        errorExported: "ログを {path} に保存した",
        errorExportFailed: "ログを書き出せなかった：{error}",
        errorOpenFailed: "そのフォルダを開けなかった：{error}",
        notAProjectTitle: "このフォルダは NarraLeaf のプロジェクトではない",
        notAProjectDetail: ".nlproj ファイルが見つからない",
        // プロジェクトは最初に取得した NarraLeaf Studio のもので、それが手放すまで変わらない。
        // 別のセッションについて示すのは端末と時刻だけ。作者が動かせるのはその二つだけである。
        projectLockedTitle: "このプロジェクトは別の NarraLeaf Studio で開かれている",
        projectLockedHere: "この端末で {time} から開かれており、閉じると再試行できる",
        projectLockedElsewhere: "{host} で {time} から開かれており、そちらを閉じると再試行できる",
        // 同じプロジェクトを、このウィンドウで開いている間に別の Studio が引き継いだ場合。以後ここでの変更は書き込まれない。
        // 時刻は引き継がれた時点。
        projectTakenOverTitle: "このプロジェクトは現在、別の NarraLeaf Studio で開かれている",
        projectTakenOverHere: "この端末で {time} から開かれており、このウィンドウでの変更は保存されない。そちらを閉じると再試行できる",
        projectTakenOverElsewhere: "{host} で {time} から開かれており、このウィンドウでの変更は保存されない。そちらを閉じると再試行できる",
        // 同じく引き継がれたが、気づいた時点で相手はすでにプロジェクトを閉じていた場合。時刻は相手が開いた時点。
        projectDisplacedTitle: "このプロジェクトは別の NarraLeaf Studio で開かれた",
        projectDisplacedHere: "この端末で {time} に開かれ、このウィンドウでの変更は保存されない。再試行するとプロジェクトを開き直す",
        projectDisplacedElsewhere: "{host} で {time} に開かれ、このウィンドウでの変更は保存されない。再試行するとプロジェクトを開き直す",
        openLauncher: "ランチャーを開く",
        panelRenderError: "このパネルで描画のエラーが起きた",
        mainEditorRegion: "メインのエディタ",
        resizeSplit: "分割の幅を変える",
        resizeSections: "セクションの高さを変える",
        noActiveEditor: "エディタが開いていない",
        closePanel: "パネルを閉じる",
        closeTab: "{name} を閉じる",
        tabMenu: {
            keepOpen: "タブとして残す",
            close: "閉じる",
            closeOthers: "ほかを閉じる",
            closeToRight: "右側のタブを閉じる",
            closeAll: "すべて閉じる",
            splitRight: "右に分割",
            splitDown: "下に分割",
            closeSplit: "分割を閉じる",
            reopenClosed: "閉じたタブを開き直す",
        },
        mainMenu: {
            label: "メインメニュー",
            modes: {
                hamburger: "ハンバーガーボタンにまとめる",
                toolbar: "タイトルバーに個別に表示",
            },
        },
        // サイドバーのレールを右クリックしたときのメニュー。各パネルのアイコンの表示を切り替える
        // チェックリストと、右クリックしたパネルへの操作。
        panelMenu: {
            hideItem: "この項目を隠す",
            collapseItem: "グループにまとめる",
            resetLayout: "レイアウトを既定に戻す",
            resetLayoutDisabled: "すでに既定のレイアウト",
        },
        // 左のレールのまとめ役。畳んだパネルを 1 つのアイコンで代表し、押すと一覧が開く。
        panelGroup: {
            title: "畳んだパネル",
        },
        openSettings: "設定を開く",
        stopDevMode: "開発モードを停止",
        stopPreview: "プレビューを停止",
        logoAlt: "NarraLeaf Studio のロゴ",
        editorTabsLabel: "エディタのタブ",
        // 検索できるコマンドパレット（Cmd/Ctrl+Shift+P）。すべての操作、メニューのコマンド、
        // 説明のあるショートカットを 1 つの一覧にし、打つそばから絞り込む。
        quickSwitch: {
            group: "エディターグループ {number}",
        },
        commandPalette: {
            title: "コマンドパレット",
            placeholder: "コマンドを入力…",
            empty: "一致するコマンドがない",
            // 空のときに出る、パレットをコマンドモードにする行（">" を入れる）。
            goToCommands: "コマンドを表示して実行",
            // 「<パネル>を開く」の移動系の項目に付く分類。
            categoryView: "表示",
            // エディタのタブに効くコマンドの分類と名前。
            categoryEditor: "エディタ",
            // 分類を宣言していないコマンドの見出し。
            categoryOther: "その他",
            categoryGo: "移動",
            categoryStory: "ストーリー",
            categoryRun: "実行",
            categoryProject: "プロジェクト",
            categoryPreferences: "環境設定",
            // バージョン管理のコマンドの分類。
            categoryVersionControl: "バージョン管理",
            editor: {
                closeTab: "タブを閉じる",
                closeOthers: "ほかのタブを閉じる",
                closeToRight: "右側のタブを閉じる",
                closeAll: "すべてのタブを閉じる",
                splitRight: "エディタを右に分割",
                splitDown: "エディタを下に分割",
                closeOtherGroups: "ほかのエディタの組を閉じる",
            },
        },
        // ワークスペース通知（右ドックのパネルとステータスバーの項目。すべてのトーストを一定数まで残す）。
        notifications: {
            title: "通知",
            workspace: "ワークスペース",
            clearAll: "消去",
            empty: "まだ何もない",
            queued: {
                other: "残り {count} 件",
            },
            repeated: {
                other: "計 {count} 回",
            },
        },
        // 背景画像のダイアログ（設定またはコマンドパレットから開く）。
        background: {
            command: "背景画像を設定…",
            title: "背景画像",
            image: "画像",
            imagePlaceholder: "画像未選択",
            browse: "選ぶ…",
            opacity: "不透明度",
            blur: "ぼかし",
            // 0 のときはピクセル数の代わりにこれを出す。効果そのものが切れている状態。
            blurOff: "オフ",
            fillMode: "埋め方",
            anchor: "位置",
            editorPlate: "エディタの下地",
            editorPlateOpacity: "エディタの下地の不透明度",
            sidebarPlate: "サイドバーの下地",
            sidebarPlateOpacity: "サイドバーの下地の不透明度",
            framePlate: "フレームの下地",
            framePlateOpacity: "フレームの下地の不透明度",
            fill: {
                cover: "拡大して埋める",
                contain: "収める",
                tile: "タイル",
                center: "中央",
            },
            cancel: "キャンセル",
            clear: "消して閉じる",
            apply: "完了",
        },
        // クイックオープン（mod+p）。開けるものを曖昧検索で選ぶ。
        quickOpen: {
            title: "クイックオープン",
            placeholder: "シーン、キャラクター、サーフェス、アセット、ブループリント…",
            empty: "一致するものがない",
            kinds: {
                scene: "シーン",
                character: "キャラクター",
                uiSurface: "UI",
                asset: "アセット",
                blueprint: "ブループリント",
            },
            // 種類・名前・場所がすべて同じ行に、プロジェクト内の順序で振る番号。
            ordinal: "{n} 番目",
        },
        // 下端のステータスの帯。意味のあるときだけ出る。
        statusBar: {
            distrusted: {
                label: "未信頼",
                tooltip: "このプロジェクトは信頼するまで実行できない。クリックして信頼する。",
            },
            // 実行状態のセルのモード名。「<モード> | <段階>」と読ませ、いずれかが動いている間は
            // 帯全体にテーマ色が乗る。
            devMode: "開発モード",
            preview: "プレビュー",
            production: "製品ビルド",
            // 区切りの後ろの段階。すべての段階がすべてのモードにあるわけではない。
            phase: {
                starting: "開始している…",
                checking: "検査している…",
                preparing: "準備している…",
                compiling: "コンパイルしている…",
                launching: "起動している…",
                packaging: "パッケージしている…",
                running: "実行中",
                reloading: "読み込み直している…",
                stopping: "停止している…",
            },
            /**
             * What a long task is called while it runs.
             *
             * Names the author's own object and the work being done to it, never the machinery
             * that does it. "Baking" is what the wait is; the encoder and the file format the
             * clip ends up in are not the author's business and never appear here.
             */
            task: {
                weatherBake: "画面エフェクトを焼き込み中",
                toolchainDownload: "ビルドツールをダウンロード中",
                pluginDownload: "プラグインのファイルをダウンロード中",
            },
            openConsole: "コンソールを開く",
            unsavedChanges: "未保存の変更",
            saveNow: "いま保存",
            saving: "保存している…",
            saveFailed: "保存に失敗",
            retrySave: "いますぐ保存し直す",
            resetZoom: "拡大率を 100% に戻す",
            shortcuts: "ショートカットとマウス操作",
            words: {
                other: "{count} 語",
            },
            lines: {
                other: "{count} 行",
            },
            noStoryOpen: "ストーリーを開いていない",
            openDashboard: "プロジェクトのダッシュボードを開く",
            openCurrentScene: "現在のシーンを開く",
            // 登録された各セルの名前。帯の右クリックの表示切り替えメニューにだけ出る。
            // セル自身はアイコンが主で、自分の状態を自分で示す。
            entries: {
                // The brand, not a description of the cell: it is where an author learns the
                // name of the thing their project is shared through.
                team: "NarraLeaf Team",
                runStatus: "実行状態",
                projectTrust: "プロジェクトの信頼",
        studioTasks: "バックグラウンド処理",
                problems: "問題",
                unsavedChanges: "未保存の変更",
                wordCount: "ストーリーの統計",
                shortcuts: "ショートカットとマウス操作",
                notifications: "通知",
                theme: "テーマの切り替え",
                zoom: "拡大率",
                version: "バージョン",
                // テキストドキュメントのセル。どのエディタから来たかではなく、何を報告するかで名付ける。
                // 作者が隠すかどうかを決めるのはそちらだから。
                textFileName: "テキストファイル名",
                textEncoding: "文字コード",
                textLineEnding: "改行コード",
                textSelection: "カーソル位置",
                agent: "エージェント",
            },
        },
        // 保存の報告。ファイルを書けなかったときに出す居座るトーストと、「ストレージ」チャンネルに
        // 流れる行。書き込みの失敗は間隔を空けて諦めずに再試行するので、「失われた」ではなく
        // 「まだ試している」と書く。
        save: {
            // 作者が知っている名前で呼び、パスでは呼ばない。`{name}` は下のストア名、
            // `failedTitleNamed` は作者が付けた名前（アセット、ストーリー）。書き込み側が何かを
            // 言わなかったときは、ファイルを名指ししない。
            failedTitle: "{name}を保存できなかった",
            failedTitleNamed: "「{name}」を保存できなかった",
            failedTitleUnnamed: "ファイルを保存できなかった",
            // 最初の 2 つは自動保存が書き込みを続けるファイル用。3 つ目はもう書き込まれない
            // ファイル用で、再試行は出さない。
            failedDetailTransient: "裏で再試行を続けている",
            failedDetailPermanent: "これが直るまで、再試行しても変わらない",
            failedDetailNotSaved: "この変更は保存されていない",
            failedDetailWithReason: "{reason}。{retry}",
            // 作者が求めた書き込みを、求めた画面が自分で報告する：書き出し、テキストファイル、サムネイル。
            // プロジェクトを開いたときに読めなかったストア。メモリ上は空なので、書き込むとファイルを
            // 空で上書きしてしまう。そのため書き込みを断る。
            refusedUnreadable: "{name}を読めなかった。変更は保存されない",
            fileFailed: {
                plain: "「{name}」を保存できなかった",
                withReason: "「{name}」を保存できなかった。{reason}",
            },
            storeFailed: {
                plain: "{name}を保存できなかった",
                withReason: "{name}を保存できなかった。{reason}",
            },
            reason: {
                permissionDenied: "ファイルが読み取り専用か、Studio に書き込み権限がない",
                folderMissing: "保存先のフォルダーが存在しない",
                diskFull: "ディスクの空き容量がない",
            },
            retry: "いますぐ再試行",
            consoleFailed: "書き込み失敗（{code}、{attempt} 回目）：{path} · {error}",
            consoleFailedNotRetried: "書き込み失敗（{code}、再試行なし）：{path} · {error}",
            consoleRecovered: "書き込み成功：{path}",
            flushFailed: "{label} を書き出せなかった：{error}",
            // 読む側。ディスクにはあるが解釈できないドキュメント。「Studio が作業を食べたのか」という
            // 不安に対して、まず起きなかったことを言う。
            // `{reason}` は下の `unreadableReason` のどれかで、パーサー自身のメッセージは出さない。
            // 取っておいた複製はあることだけを言い、場所はコンソールの行に書く。
            unreadableTitle: "{name}を読めなかった",
            unreadableDetail: "{reason}。ファイルは変わっていない。上書きもしていない",
            unreadableDetailQuarantined: "{reason}。ファイルは変わっていない。複製も残してある",
            unreadableReason: {
                damaged: "ファイルが壊れているか、Studio で読めない形式",
                newerVersion: "新しいバージョンの NarraLeaf Studio で保存されている",
            },
            consoleUnreadable: "読み込み失敗（{kind}）：{path} · {reason}",
            consoleQuarantined: "読めなかったファイルの複製を {path} に残した",
            // ワークスペースが凍結しているため断られた書き込み。失敗ではない。何も壊れておらず、
            // 再試行もしない。理由を言わないとバグに読める。
            frozenTitle: "変更は保存されていない",
            frozenDetailRevision: "バージョン {version} を開いている。バージョンを開いている間は何も保存されない",
            frozenDetailManual: "ワークスペースが凍結している。解除すると保存が再開する",
            // ライブセッションは自分が持つドキュメントだけを保存してほかを拒否するため、
            // 上のタイトルは作者が実際に入力しているファイルについては偽になる。
            frozenTitleSession: "このファイルは保存されない",
            frozenTitleTeam: "変更は保存されません",
            frozenDetailSession: "ライブセッション中。保存されるのはセッションが持つドキュメントだけで、ほかを変更するにはセッションから抜ける",
            frozenDetailTeam: "このアカウントはこのプロジェクトで読み取り専用です",
            // マージには「解除」が無い。マージが終わるまで作業ツリーは両側を抱えるので、
            // それを名指しすることだけが役に立つ。
            frozenDetailMerge: "マージが終わっていない。バージョンのパネルで終わらせると保存が再開する",
            consoleFrozen: "書き込みを拒否、ワークスペースが凍結中（{reason}）：{path}",
            // プロジェクトのデータを持つものの名前。書き出しに失敗したとき、および作業ツリーの
            // 読み直しでどれかに届かなかったときに使う。
            stores: {
                uiDocument: "インターフェースのドキュメント",
                uiGraph: "インターフェースのブループリント",
                story: "ストーリー",
                localization: "ローカライズ",
                voice: "ボイスのライブラリ",
                variables: "変数の登録",
                audioTracks: "オーディオトラック",
                appTags: "ビルドバリアント",
                dlc: "DLC",
                assetSets: "アセットセット",
                brand: "ブランドの配色",
                dictionary: "プロジェクト辞書",
                storyComments: "ストーリーのコメント",
                transformPresets: "変換プリセット",
                storyCommands: "カスタムコマンド",
                saveSchema: "セーブ項目",
                characters: "キャラクター",
                project: "プロジェクトの設定",
                assets: "アセットのライブラリ",
                // Studio 自身の状態で、作者のプロジェクトではない。「保存できなかった」の通知で使う。
                projectIcon: "プロジェクトのアイコン",
                playerTile: "Player のタイル画像",
                panelLayout: "パネルのレイアウト",
                recentColors: "最近使った色",
                teamDocs: "チームプロジェクトの同期位置",
                pluginData: "プラグインのデータ",
                // ドキュメントの保存先ではない。作者が編集中の行で、その文字はまだドキュメントに
                // 渡っていない。
                openEditors: "編集中の行",
            },
        },
        // プロジェクトに取り込めなかったファイル。アセット、翻訳ファイル、収録台本、ストーリーの
        // スクリプト。{name} はファイル自身の名前で、パスではない。理由は下の reason から、作者が
        // 対処できるものだけを選ぶ。読み取りや取り込み自身のメッセージは出さない。
        import: {
            failed: "「{name}」を読み込めなかった",
            withReason: "{headline}。{reason}",
            reason: {
                missing: "ファイルがもう存在しない",
                accessDenied: "Studio にファイルの読み取り権限がない",
                empty: "ファイルが空",
                // unit_id は書き出したファイルの列名で、翻訳者が見るとおりに書く。
                noIdColumn: "ファイルに unit_id 列がない",
                notFormat: "読み取れる {format} ファイルではない",
                noRows: "ファイルに読み込める項目がない",
                wrongType: "ここでは .{ext} ファイルを読み込めない",
                cannotDisplay: "NarraLeaf では .{ext} ファイルを表示できない。{first} か {second} に変換してから読み込む",
                cannotPlay: "NarraLeaf では .{ext} ファイルを再生できない。{first} か {second} に変換してから読み込む",
                cannotUse: "NarraLeaf では .{ext} ファイルを使えない。{first} か {second} に変換してから読み込む",
                mismatch: "拡張子は .{ext} だが、中身は {actual} 形式",
                copyFailed: "プロジェクトフォルダーにコピーできなかった",
                projectReadOnly: "Studio にプロジェクトフォルダーへの書き込み権限がない",
                notAFolder: "モデルはフォルダーごと読み込む",
                emptyFolder: "フォルダーが空",
                copyIncomplete: "フォルダー内の一部のファイルをプロジェクトにコピーできなかった",
                projectNotAccepting: "プロジェクトはいま変更を受け付けていない",
            },
            // URL がアセットにならなかった理由、またはリモートアセットの取得元を確認できなかった理由。
            // サーバーとアドレスについて述べ、ステータス行や URL そのものは引用しない。
            remote: {
                invalidUrl: "このアドレスは有効な URL ではない",
                unsupportedScheme: "ダウンロードできるのは http と https のアドレスだけ",
                unreachable: "サーバーに接続できなかった",
                timeout: "サーバーが {seconds} 秒以内に応答しなかった",
                notFound: "サーバーのこのアドレスにファイルがない",
                accessDenied: "サーバーがこのファイルのダウンロードを許可していない",
                serverError: "サーバーでエラーが起きた。時間をおいて再試行する",
                refused: "サーバーがリクエストを受け付けなかった",
                tooLarge: "ファイルがリモートアセットの上限 {limit} MB を超えている",
                noContent: "サーバーが中身を返さなかった",
                bundle: "モデルは URL から読み込めない",
                // {codecs} と {container} はファイル自身が名乗る形式名（HEVC、AVI）。ダウンロードした
                // ファイルはその場で変換できないので、変換したものをローカルから読み込む。
                unplayableCodecs: "NarraLeaf では {codecs} を再生できない。変換したファイルをローカルから読み込む",
                unplayableContainer: "NarraLeaf では {container} ファイルを開けない。変換したファイルをローカルから読み込む",
                unplayableFormat: "NarraLeaf ではこのファイルの形式を開けない。変換したファイルをローカルから読み込む",
                unplayableNoStreams: "ファイルに NarraLeaf で再生できる音声も映像もない",
                // サインインページ、同意画面、成功として返されたエラーページ。
                webPage: "このアドレスが返したのはファイルではなくウェブページ",
                // テキストや文書、または読み込み先の区分のどの形式にも当たらないバイト列。
                unrecognizedImage: "このアドレスが返した内容は NarraLeaf が認識できる画像形式ではない",
                unrecognizedMedia: "このアドレスが返した内容は NarraLeaf が認識できる音声・動画形式ではない",
                unrecognizedFont: "このアドレスが返した内容は NarraLeaf が認識できるフォント形式ではない",
            },
            // 翻訳ファイルや収録台本で飛ばした項目。残りは読み込む。位置はファイル自身の数え方で、
            // 表の行、JSON 配列の項目、PO ファイルの行。
            skipped: {
                missingId: "ID のない項目がある",
                missingIdAtRow: "{n} 行目に ID がない",
                missingIdAtEntry: "{n} 番目の項目に ID がない",
                notEntry: "翻訳ではない項目がある",
                notEntryAtEntry: "{n} 番目の項目は翻訳ではない",
                unreadableLine: "{n} 行目を読み取れない",
                noTake: "未収録の台詞の行がある。その行のメモと状態は反映していない",
                noTakeAtRow: "{n} 行目の台詞は未収録。メモと状態は反映していない",
            },
        },
        fileDialogFailed: "ファイルのダイアログを開けなかった",
        // 作業ツリーの読み直し。ディスク上のバイト列が、エディタの表示と一致しなくなったとき
        // （凍結を解いた、バージョンを復元した）。普通は何も見えないのが正しく、
        // 一部を読み戻せなかったときだけ口を開く。そのときパネルが古いままになるから。
        reload: {
            failedTitle: "プロジェクトを完全には読み直せなかった",
            failedDetail: "次のものは前の中身のまま：{stores}。もう一度読むにはプロジェクトを開き直す",
            console: "ディスクからプロジェクトを読み直した（{cause}）：{count} 件",
            consoleFailed: "{label} を読み直せなかった：{error}",
        },
        // ワークスペースの凍結。プロジェクトのデータは書かれなくなり、エディタの状態はそのまま。
        // 仕組みではなく、作者に何が起きるかで名付ける。
        freeze: {
            command: "プロジェクトを凍結（保存を止める）",
            release: "凍結を解除（保存を再開）",
            enteredTitle: "プロジェクトを凍結した",
            enteredDetail: "凍結を解除するまで、プロジェクトのファイルは書かれない",
            leftTitle: "凍結を解除した",
            leftDetail: "変更はまた保存される",
            // 凍結が無効にする上部バーのすべてのコントロールに出る説明。全部で 1 つの文にしてある。
            // 作者は「凍結したプロジェクトはこう見える」を一度覚えればよく、ボタンごとに違う言い訳を
            // 読まされる必要はない。隠さず無効にしてあるのは、まさにここに出す先を残すため。
            unavailable: "プロジェクトが凍結している間は使えない。凍結を解除すると使える",
            unavailableLive: "リアルタイムセッション中は使えない。セッションから退出すると使える",
            unavailableRevision: "履歴の閲覧中は使えない。履歴の閲覧をやめると使える",
            unavailableTeam: "このアカウントはこのプロジェクトで読み取り専用です",
            unavailableArea: "このアカウントが編集できる範囲の外です",
        },
        distrust: {
            unavailable: "このプロジェクトを信頼するまで使えない。ステータスバーの「未信頼」から信頼できる",
            // 灰色にできない操作もある。ストーリー行にポインタを重ねたときだけ出る再生の矢印が
            // そうで、押すとこれを出す。本文は上と同じ一文にして、どの道から出会っても同じ説明にする。
            refusedTitle: "このプロジェクトは信頼されていない",
        },
        // 実際のエディタで履歴を見る。バージョンのレールができるまでの道。
        revisionView: {
            showPrevious: "前のバージョンを表示（読み取り専用）",
            // 着く場所ではなく、出るモードで名付ける。docs/help-system.md §4 を参照。
            leave: "履歴の閲覧をやめる",
            loadingTitle: "前のバージョンを読んでいる…",
            loadingDetail: "初回の読み込みではサーバーから取得することがある",
            shownTitle: "バージョン {revision} を表示している",
            shownDetail: "エディタは読み取り専用。ディスク上のファイルは変わらない",
            noneTitle: "これより前のバージョンはない",
            noneDetail: "このプロジェクトにはバージョンが 1 つしかない",
            failedTitle: "そのバージョンを表示できなかった",
        },
        // バージョン管理の各画面。左端のレール、プロジェクト切り替えのメニューの中のバージョンの節、
        // そしてステータスバーのセル。3 つとも *バージョン* を名指しし、変更の件数は決して言わない。
        // 数えるには走査が要り、走査は純粋な読み取りではない（docs/version-control.md §4.17）。
        versionControl: {
            title: "バージョン",
            open: "バージョンのレールを開く",
            // 1 つのボタンに 2 つのラベル。することが 2 つあるから。ワークスペースが凍結している間は
            // 48px の帯まで縮む。その帯は出口なので必ず残る。HEAD ではその帯が無いので、閉じると
            // 何も残らない。そこで「畳む」と書くと、作者が探しても見つからない列を約束することになる。
            collapse: "バージョンのレールを畳む",
            close: "バージョンのレールを閉じる",
            // 過去のリビジョンを表示している間、畳んだレール、ウィジェット、ステータスのセルに出る説明。
            // `{version}` はそのリビジョン自身のラベル、たとえば `#4`。
            viewingVersion: "バージョン {version} を表示中",
            currentVersion: "現在のバージョン",
            // 抜け道。レールがどちらの状態でも出るのは、出られない凍結したワークスペースこそ、
            // この機能が作者にしうる最悪のことだから。
            //
            // 出る *モード* で名付けている（docs/help-system.md §4）。
            returnToCurrent: "履歴の閲覧をやめる",
            returning: "履歴の表示から戻っている…",
            // この画面で唯一、作者のファイルを書き換える操作。下の 3 行だけが、それが起きるのを
            // 隔てている。
            //
            // 「復元」とだけ言わず、操作そのものを名乗る。確認ダイアログはこの文字列をボタンに載せる。
            // ファイルの上書きを説明する文の隣で「OK」とだけ書いてあるボタンは、押し間違いの温床。
            restore: "このバージョンを復元",
            // どのバージョンの話かを名指しする。作者はバージョンの一覧からここへ来ている。
            restoreConfirm: "バージョン {version} を復元するか",
            // 2 つの文があり、どちらも省けない。前半は作者が同意する内容、後半はなぜ同意しても
            // 安全かで、これを落とすと取り返しのつく操作が取り返しのつかない操作に見え、
            // その後は誰も使わなくなる。「先に記録する」は文字どおりで、1 バイトも書く前に
            // チェックポイントを確定し、それが取れなければ操作ごと取りやめる。
            restoreConfirmDetail:
                "プロジェクトのファイルが、このバージョンの中身に置き換わる。"
                + "先に現在の状態をチェックポイントとして記録し、消えるバージョンはない",
            // 長い。チェックポイント、バージョン管理下の全ファイルの書き換え、2 つ目のバージョン、
            // そして現在のバージョンへ戻るときと同じ全体の読み直し。
            restoring: "このバージョンを復元している…",
            // 復元の失敗のうち、作者のファイルが **すでに** 置き換わった後に起きるもの。書き換えは
            // 終わり、それを記録するコミットだけができなかった。エラーより先にプロジェクトの事実を言う。
            // そうしないと「失敗したから何も起きていない」という、真実と正反対の思い込みのまま
            // 1 週間前に戻ったプロジェクトで作業を続けることになる。`{action}` はバージョンを
            // 記録するボタンで、その文字列から取っている。
            restoreNotRecordedTitle: "ファイルは復元したが、バージョンは記録していない",
            restoreNotRecordedDetail:
                "プロジェクトのファイルはいまバージョン {version} の中身になっている。それを新しい"
                + "バージョンとして記録するのに失敗した（{error}）。「{action}」を押すと記録できる",
            // リポジトリの無いプロジェクト。仕組みではなく、何が無いかで名付ける。
            //
            // 短いのは、3 つの置き場所のうち 2 つが狭いから。ステータスバーのセルと上部バーの
            // ウィジェットはどちらも省略が起きる。3 つ目はレールで、そこには有効化のボタンと
            // `enableHint` がすぐ下に付いて説明を担うので、見出しは状態を名乗るだけでよい。
            //
            // 下の `noHistory` とは意図して別物。こちらはこのプロジェクトでバージョン管理が
            // 切れていること、あちらは入っていて何も記録していないこと。
            notVersioned: "バージョン管理なし",
            enable: "バージョン管理を有効にする",
            // 1 行。有効にすると作者のプロジェクトフォルダに書き込み、そこに排他ロックを取るので、
            // 押す前に何をするかを言う。
            enableHint: "このプロジェクトのフォルダの中にバージョン履歴を持つ",
            enabling: "バージョン管理を用意している…",
            // 存在するが何も入っていないリポジトリ。上の `notVersioned` とは別物で、書き分けている。
            noHistory: "履歴が空",
            history: "履歴",
            loadingHistory: "バージョン履歴を読んでいる…",
            // 一覧の末尾。プロジェクトの先頭ではなく上限で読み取りが止まったとき。取り方ではなく、
            // 作者が何を得るかを言う。
            loadMoreHistory: "古いバージョンを表示",
            // リモートのあるプロジェクトでリビジョンを初めて読むときはネットワークを通るので、
            // これは体裁のスピナーではなく本当の待ち時間。
            loadingRevision: "そのバージョンを開いている…",
            showVersion: "このバージョンをエディタで表示",
            // 親が 2 つ以上あるリビジョン。展開せず印を付ける。レールは 1 本の並びで、
            // 印の無いマージはその並びを嘘にする。
            merge: "マージ",
            changes: "変更",
            refreshChanges: "変更を調べる",
            // バージョンを記録するボタン。「コミット」ではなく「記録」に寄せる。ここのほかの行は
            // すべてバージョンの語で話しており、バージョン管理を使ったことのない作者に
            // その語を知る理由はない。
            commit: "バージョンを記録",
            // 命令ではなく問いで、「任意」と書いてある。実際そのとおりで、メッセージが空でも
            // 正当なリビジョンになり、メッセージの無いものは上の一覧で自分の名を名乗る。
            commitPlaceholder: "何が変わったか（任意）",
            openThreadsInChanges: "この変更に含まれるストーリーに未解決のコメントが {count} 件あります。",
            openThreadsShow: "表示",
            commitMessage: "バージョンのメッセージ",
            authorLabel: "バージョンに記録される作成者",
            authorPlaceholder: "作成者名",
            authorSave: "保存",
            // 一瞬では終わらない。このウィンドウの未保存の作業を落ち着かせ、プロジェクト全体を
            // 対象に取り、バックエンドが自分のストアをディスクに置くのを待つ。
            committing: "このバージョンを記録している…",
            // 「まだ誰も見ていない」であって「変更なし」ではない。その違いは重要で、見ることは
            // 走査であり、この画面は自分から走査しない。
            nothingToCommit: "前のバージョンから変更はありません",
            closingWithApp: "Studio を終了しています。再起動後にもう一度お試しください",
            // 別のプログラムがこのプロジェクトのバージョン履歴を開いている。多くは二つ目の Studio か、
            // ターミナルに残った lore コマンド。編集には影響せず、バージョン履歴だけが使えない。
            repositoryLocked: "別のプログラムがこのプロジェクトのバージョン履歴を開いています。閉じるとここでバージョンを使えます",
            commitBeforeSync: "サーバーから取得する前にバージョンを提出してください",
            branchDiverged: "このプロジェクトとサーバーの両方が変更されています。先にサーバーのバージョンを取得してから送信してください",
            changesUnknown: "未確認",
            noChanges: "変更なし",
            changesCount: "{count} 件が変化",
            // ファイルごとの一覧。どの行も表示だけ。
            //
            // 各行の印が意味するもの。バックエンドには「変更」という動作が無く、編集されたファイルは
            // KEEP として報告される（docs §4.18）ので、この 5 つは Studio の語彙で、
            // 作者がバックエンドの語彙を見ることはない。
            changeKind: {
                added: "追加",
                modified: "変更",
                deleted: "削除",
                moved: "移動",
                copied: "複製",
            },
            // 移動や複製の元（行のツールチップ）。`{name}` は行と同じ付け方をした元の名前で、パスではない。
            changeFrom: "{name} から",
            // バージョンの記録を止める唯一の変更。だから名指しし、パスの順ではなく一覧の先頭に並べる。
            changeConflict: "未解決の衝突",
            // 一覧には上限がある。黙って 50 件で止まった一覧は「これで全部」と読まれ、作者は
            // 記録しようとしているものをすべて見たつもりでバージョンを記録してしまう。
            changesMore: "ほかに {count} 件（未表示）",
            // チェックポイントは Studio が時間で記録したもの。書いている日には何十件も並ぶ。
            command: {
                openRail: "バージョン管理を開く",
                commit: "バージョンを提出",
                refreshChanges: "変更を確認",
                compareChanges: "前のバージョンと変更を比較",
            },
            filterPlaceholder: "名前または番号でバージョンを探す",
            filterNoMatch: {
                other: "読み込んだ {count} 件のバージョンに一致はありません",
            },
            today: "今日",
            yesterday: "昨日",
            compareBase: {
                set: "他のバージョンをこのバージョンと比較する",
                clear: "このバージョンとの比較をやめる",
                current: "{version} と比較中",
                compare: "{version} と比較",
            },
            showCheckpoints: {
                other: "チェックポイント {count} 件を表示",
            },
            hideCheckpoints: "チェックポイントを隠す",
            systemMessage: {
                unnamed: "名前のないバージョン",
                enabled: "バージョン管理を有効にしました",
                created: "プロジェクトを作成しました",
                merge: "マージ",
                checkpoint: "チェックポイント",
                checkpointClose: "プロジェクトを閉じる前のチェックポイント",
                checkpointBuild: "ビルド前のチェックポイント",
                checkpointRestore: "復元前のチェックポイント",
                checkpointLiveSession: "ライブセッション前のチェックポイント",
                liveSessionMatched: "ライブセッションのバージョンに合わせました",
                restored: "{version} を復元しました",
            },
            // バージョン管理は必須ではない。macOS Intel と Windows ARM64 向けのネイティブの実装が
            // 無いので、この 2 つは別のことを言う。作者が手を打てるのは一方だけだから。
            // どちらも無効化されたコントロールとしては描かない。それらの端末では最初から
            // 同梱していないので、灰色のレールは壊れていないものを壊れていると報告することになる。
            unavailable: {
                platform: "この端末ではバージョン管理を使えない",
                installation: "この Studio ではバージョン管理を使えない",
            },
            // レールのサーバーの節。「リモート」ではなく「サーバー」。バージョン管理を使ったことの
            // ない作者もサーバーなら分かるが、「リモート」はその仕組みを知っていて初めて意味を持つ。
            server: {
                // サーバーにつながっていないプロジェクト。誰かがそうしない限り、どのプロジェクトもこれ。
                // 1 行と 1 つのボタン。つなぐのは既定ではなく判断だから。
                none: "サーバーにつながっていない",
                // すでにサーバーを持つプロジェクトを、別のサーバーへ向け直す。「つなぐ」ではなく
                // 「変更」。三点リーダーは、その場で実行せず別の場所を開くコントロールの印。
                change: "サーバーを変更…",
                // サーバー行のあふれコントロール。この奥にあるのはプロジェクトの一生で数回決めること、
                // その手前にあるのは毎日押すもの。
                more: "その他の操作",
                picker: {
                    // 一覧の最後の行。三点リーダーは別の場所を開くコントロールの既存の書き方で、
                    // これは設定を開いてこのダイアログを閉じる。
                    add: "サーバーを追加…",
                },
                // サーバーに届くまで最大 2 秒かかるので、自動では行わない。パネルは「未確認」で開き、
                // これがその確認を頼む。
                check: "サーバーを確認",
                checking: "サーバーを確認している…",
                notChecked: "未確認",
                // サーバーが応答し、このブランチと一致している。
                upToDate: "最新",
                // ファイルではなくバージョンの数で数える。作者が記録するのはバージョンで、
                // 送るべきかどうかを教えるのは、そのうち何本がこの端末を出ていないかの数。
                localAhead: "手元のバージョンがサーバーに無い",
                remoteAhead: "サーバーに、この端末に無いバージョンがある",
                // 両方が進んだ状態。送信はこの状態では断り、そう言う。取得はまずマージする。
                diverged: "手元とサーバーの両方でバージョンが進んでいる",
                unreachable: "このサーバーに届かない",
                // サーバーは応答したが、こちらを受け入れなかった。資格情報の入力欄が出る唯一の状態。
                unauthorized: "このサーバーはアクセスを拒否した",
                // 同じ 7 つの状態を、サーバー名の隣に置ける長さで。上の文はその状態が何を意味するかで、
                // ホバーで出るのは今もそちら。こちらは 320px の列に名前と状態とメニューを 1 行で
                // 収めるための、ひと目で読める言い方。真下のボタンと同じ語で言う。
                state: {
                    notChecked: "未確認",
                    upToDate: "最新",
                    localAhead: "未送信",
                    remoteAhead: "サーバーに新着",
                    diverged: "両方が進行",
                    // 悪いことではなく起きたことを言う。ネットワークを離れた端末でも同じ。
                    unreachable: "応答なし",
                    unauthorized: "拒否された",
                },
                push: "サーバーへ送る",
                pushing: "サーバーへ送っている…",
                // 「すでにある」は成功。これを 2 回押すのはごく普通のこと。
                pushedAlready: "サーバーはすでにこれらのバージョンを持っている",
                sync: "サーバーから取得",
                syncing: "サーバーからバージョンを取得している…",
                syncedNothing: "すでに最新",
                signIn: {
                    // プロジェクトを、この端末にアカウントの無いサーバーへ向けたときに出る。
                    required: "このサーバーへプロジェクトを接続するにはアカウントが要る。",
                    signedInAs: "{name} としてサインイン中",
                    signOut: "サインアウト",
                },
            },
            // マージが片付かなかった取得。居座る形にしてあるのは、取得が抜けるときにバージョンの
            // 表示から離れ、その変化でレールが読み直され、誰かが読む前に行内のエラーが消えるから。
            //
            // 何が起きたかより、作者が次にどこへ行くかを名指しする。取得はわざとそこへ連れて行かない。
            // 報告して止まるという姿勢は、勝手にリポジトリを作らないのと同じ規律。
            syncConflictTitle: "マージできなかったファイルがある",
            // 「ファイル（複数可）」とはせず 2 通り用意する。docs/help-system.md §3 に従う。
            syncConflictDetailOne:
                "1 つのファイルが、こちらとサーバーの両方で変わっている：\n"
                + "{files}\n"
                + "残りの変更はマージした。どちらを残すかはバージョンのパネルで選ぶ",
            syncConflictDetailMany:
                "{count} 個のファイルが、こちらとサーバーの両方で変わっている：\n"
                + "{files}\n"
                + "残りの変更はマージした。どちらを残すかはバージョンのパネルで選ぶ",
            // 進行中のマージ。レールに出る。あることはめったに無いが、あるときはパネルで最も重要。
            mergeOpen: "マージが進行中",
            mergeConflicts: {
                other: "{count} 個のファイルでどちらを残すか決める必要がある",
            },
            // 自動マージがすべて片付けた。あとは記録するだけ。
            mergeNoConflicts: "すべて自動でマージできた。バージョンを記録すると終わる",
            mergeResolve: "マージを完了する",
        },
        // キーボードショートカットの変更（設定ウィンドウ → エディタ）と「?」の一覧。
        // 翻訳表と音声表が共有する検索の浮動パネル。検索欄の見出しは各表が渡す。
        tableFind: {
            caseSensitive: "大文字小文字を区別",
            wholeWord: "単語全体に一致",
            regex: "正規表現を使う",
            invalidPattern: "パターンが不正",
            noMatches: "結果なし",
            previous: "前の一致",
            next: "次の一致",
            // 絞り込みが項目を隠しているとき、件数の隣に出す。出さないと、表にあると
            // わかっている行に対して「結果なし」と答えることになる。
            filterHidden: "絞り込みで非表示 {count} 件",
        },
        keybindings: {
            searchPlaceholder: "ショートカットを検索…",
            hint: "ショートカットをクリックすると新しいキーを記録する。Esc で取り消し",
            record: "ショートカットを記録",
            recording: "新しいショートカットを押す…",
            reset: "既定に戻す",
            resetAll: "すべて既定に戻す",
            resetAllConfirm: "{count} 件のカスタムショートカットを戻す",
            customized: "変更済み",
            conflict: "{name} にも割り当て済み",
            empty: "一致するショートカットがない",
            openSettings: "キーボードショートカットを変更",
            cheatSheetTitle: "ショートカットとマウス操作",
            cheatSheetCustomize: "変更…",
            // 各グループの上に固定する節：フォーカスのある場所で使える操作。
            cheatSheetFocused: "フォーカス中：{name}",
            // 設定の表と一覧の見出し（静的なカタログから来る）。
            categories: {
                general: "一般",
                run: "実行",
                view: "表示",
                story: "ストーリーエディタ",
                uiEditor: "UI エディタ",
                blueprint: "ブループリントエディタ",
                storyMotion: "ストーリーモーション",
                assets: "アセット",
                localization: "翻訳表",
                voice: "音声表",
                lint: "問題",
                search: "検索",
                other: "その他",
            },
            // 自分の i18n キーを持たなかったカタログの項目の名前。
            catalog: {
                commandPalette: "コマンドを表示して実行",
                quickOpen: "クイックオープン",
                cheatSheet: "ショートカットとマウス操作を表示",
                contextHelp: "フォーカスされているもののヘルプ",
                reopenClosedTab: "閉じたタブを開き直す",
                localizationFind: "訳文を検索",
                voiceFind: "音声を検索",
                lintFind: "問題を検索",
                blueprintOverviewFind: "ブループリント一覧を検索",
                // 開発モード・プレビュー・テストのうち、実行中のものを止める一つのキー。
                // 停止する三つのコマンドが同じ割り当てを共有する。
                run: {
                    stop: "実行を停止",
                },
                undo: "元に戻す",
                redo: "やり直す",
                quickSwitchNext: "次のエディタのタブへ",
                quickSwitchPrevious: "前のエディタのタブへ",
                uiEditor: {
                    undo: "元に戻す",
                    redo: "やり直す",
                    copy: "コピー",
                    cut: "切り取り",
                    paste: "貼り付け",
                    duplicate: "複製",
                    group: "グループにする",
                    ungroup: "グループを解除",
                    selectAll: "すべて選択",
                    delete: "選択を削除",
                    rename: "名前を変更",
                    autoLayout: "オートレイアウトを追加",
                    escape: "メニューを閉じる／編集を抜ける／親を選択",
                    alignLeft: "左揃え",
                    alignHorizontalCenter: "左右中央",
                    alignRight: "右揃え",
                    alignTop: "上揃え",
                    alignVerticalCenter: "上下中央",
                    alignBottom: "下揃え",
                    distributeHorizontal: "左右に均等配置",
                    distributeVertical: "上下に均等配置",
                    nudgeLeft: "左へ 1 px 移動",
                    nudgeRight: "右へ 1 px 移動",
                    nudgeUp: "上へ 1 px 移動",
                    nudgeDown: "下へ 1 px 移動",
                    nudgeLeftLarge: "左へ 10 px 移動",
                    nudgeRightLarge: "右へ 10 px 移動",
                    nudgeUpLarge: "上へ 10 px 移動",
                    nudgeDownLarge: "下へ 10 px 移動",
                    snapToGrid: "グリッドに吸着",
                    bringForward: "前面へ",
                    sendBackward: "背面へ",
                    bringToFront: "最前面へ",
                    sendToBack: "最背面へ",
                    zoomIn: "拡大",
                    zoomOut: "縮小",
                    zoomActual: "100% に拡大縮小",
                    zoomFit: "編集領域に合わせる",
                    zoomSelection: "選択範囲に拡大縮小",
                    toolSelect: "選択ツール",
                    toolHand: "手のひらツール",
                    selectChildren: "子を選択またはテキストを編集",
                    selectParent: "親を選択",
                    selectNextSibling: "次のレイヤーを選択",
                    selectPreviousSibling: "前のレイヤーを選択",
                },
                blueprint: {
                    undo: "元に戻す",
                    redo: "やり直す",
                    copy: "ノードをコピー",
                    cut: "ノードを切り取り",
                    paste: "ノードを貼り付け",
                    copyAsText: "ノードをテキストとしてコピー",
                    duplicate: "選んだノードを複製",
                    selectAll: "レイヤーのノードをすべて選択",
                    deselect: "ノードの選択を解除",
                },
                // 検索パネル：置換を、それが変えたすべてのシーンで元に戻す・やり直す。
                search: {
                    undo: "置換を元に戻す",
                    redo: "置換をやり直す",
                },
                storyMotion: {
                    undo: "元に戻す",
                    redo: "やり直す",
                    delete: "選択したキーフレームを削除",
                    prevFrame: "再生位置を 1 フレーム戻す",
                    nextFrame: "再生位置を 1 フレーム進める",
                    prevFrames: "再生位置を 10 フレーム戻す",
                    nextFrames: "再生位置を 10 フレーム進める",
                    playheadStart: "再生位置を先頭へ",
                    playheadEnd: "再生位置を末尾へ",
                    playPause: "再生と一時停止",
                    playReverse: "逆再生",
                    stop: "停止",
                    playForward: "再生",
                    loop: "ループを切り替え",
                    prevKeyframe: "前のキーフレームへ",
                    nextKeyframe: "次のキーフレームへ",
                    insertKeyframe: "再生位置にキーフレームを追加",
                    selectAll: "すべてのキーフレームを選択",
                    clearSelection: "選択を解除",
                    copy: "キーフレームをコピー",
                    cut: "キーフレームを切り取り",
                    paste: "再生位置にキーフレームを貼り付け",
                    nudgeLeft: "キーフレームを 1 フレーム前へ",
                    nudgeRight: "キーフレームを 1 フレーム後ろへ",
                    nudgeLeftLarge: "キーフレームを 10 フレーム前へ",
                    nudgeRightLarge: "キーフレームを 10 フレーム後ろへ",
                    zoomIn: "タイムラインを拡大",
                    zoomOut: "タイムラインを縮小",
                    zoomFit: "モーション全体を表示",
                    libraryRename: "モーションの名前を変更",
                    libraryDuplicate: "選択したモーションを複製",
                    libraryDelete: "選択したモーションを削除",
                },
            },
            // マウス操作。早見表とヘルプでラベルの横にキーの形で表示する。動詞と対象を組み立てず一文で書く。
            gestures: {
                withModifiers: "{keys}+{gesture}",
                middleClickTab: "タブを中クリック",
                doubleClickTab: "タブをダブルクリック",
                clickTab: "タブをクリック",
                doubleClickDivider: "区切り線をダブルクリック",
                doubleClickRow: "行をダブルクリック",
                clickRow: "行をクリック",
                dragAcrossRows: "複数の行の上をドラッグ",
                dragRowHandle: "行のハンドルをドラッグ",
                clickName: "名前をクリック",
                dragHandle: "ハンドルをドラッグ",
                arrowKeys: "矢印キー",
                middleDrag: "中ボタンでドラッグ",
                scroll: "ホイールを回す",
                drag: "ドラッグ",
                clickElement: "要素をクリック",
                doubleClickContainer: "コンテナをダブルクリック",
                doubleClickText: "テキストかボタンをダブルクリック",
                doubleClickImage: "画像をダブルクリック",
                dragImageAsset: "画像アセットをキャンバスへドラッグ",
                doubleClickOutlineItem: "アウトラインの要素をダブルクリック",
                dragOutlineItem: "アウトラインの要素をドラッグ",
                hoverElement: "レイヤーにホバー",
                dragOutsideCorner: "角または辺の中点の外側をドラッグ",
                clickNode: "ノードをクリック",
                rightClickCanvas: "キャンバスを右クリック",
                dragPinToCanvas: "ピンからキャンバスの空白へドラッグ",
                doubleClickWire: "線をダブルクリック",
                doubleClickGroupTitle: "グループのタイトルをダブルクリック",
                middleClickTitle: "タイトル行を中クリック",
                doubleClickTrack: "トラックをダブルクリック",
                dragKeyframe: "キーフレームをドラッグ",
                clickKeyframe: "キーフレームをクリック",
                dragAcrossTracks: "トラックの上をドラッグ",
                clickAsset: "アセットをクリック",
                clickMotion: "モーションをクリック",
                doubleClick: "ダブルクリック",
                dragToEditorArea: "エディター領域へドラッグ",
                dragOntoGroup: "グループへドラッグ",
                dragWaveform: "波形の上をドラッグ",
                doubleClickWaveform: "波形をダブルクリック",
                doubleClickMarker: "マーカーをダブルクリック",
                doubleClickPicture: "画面をダブルクリック",
                doubleClickTimeline: "タイムラインをダブルクリック",
            },
            // 割り当てを変更できない入力（fixedInputCatalog）のラベル。マウス操作と、ブラウザーのイベントやライブラリが扱うキー。
            fixed: {
                toggleSelection: "選択に追加または選択から外す",
                addToSelection: "選択に追加",
                panCanvas: "キャンバスを動かす",
                zoomAtPointer: "ポインターの位置を中心にズーム",
                easingSnap: "イージングのハンドルをグリッドにスナップ",
                easingNudge: "フォーカスしたイージングのハンドルを微調整",
                general: {
                    keepTabOpen: "プレビューのタブを残す",
                    selectTabs: "複数のタブを選択",
                    resetSplit: "エディター領域を均等に分割",
                },
                story: {
                    selectRowRange: "連続した行を選択",
                    moveRows: "行を移動",
                    followReference: "名前が指す対象へ移動",
                    continueRow: "確定して同じ種類の行を追加",
                    blankRow: "確定して空の行を追加",
                    finishEditing: "行の編集を終える",
                    pastePlain: "「行として貼り付け」を開かずに貼り付け",
                },
                uiEditor: {
                    selectInside: "コンテナ内の要素を選択",
                    editText: "テキストをその場で編集",
                    discardText: "テキストの編集を終了",
                    crop: "画像をトリミング",
                    suspendSnap: "スマートスナップを一時停止",
                    selectDeepest: "最も深い要素を選択",
                    selectLayer: "ポインター下のレイヤーを選択",
                    dragCopy: "コピーをドラッグ",
                    moveOnOneAxis: "1 軸に沿って移動",
                    keepProportions: "縦横比を保ってサイズ変更",
                    measureDistance: "レイヤーまでの距離を測る",
                    rotate: "回転",
                    rotateInSteps: "15° 刻みで回転",
                    dropImage: "画像要素を追加",
                    reorder: "順序を変更または別の要素へ移動",
                },
                blueprint: {
                    addNode: "ノードを追加",
                    addConnectedNode: "ノードを追加して接続",
                    deleteWire: "線を削除",
                    deleteSelection: "選択項目を削除",
                    renameGroup: "グループ名を変更",
                },
                storyMotion: {
                    noFrameSnap: "スナップせずにドラッグ",
                    moveKeyframes: "キーフレームを移動",
                    boxSelect: "キーフレームを範囲選択",
                    selectTrack: "トラックのキーフレームを選択",
                    addKeyframe: "キーフレームを追加",
                    panPreview: "プレビューを動かす",
                    zoom: "プレビューかタイムラインをズーム",
                    scrollTimeline: "タイムラインを横にスクロール",
                    openMotion: "モーションを開く",
                    selectMotionRange: "連続したモーションを選択",
                    selectAllMotions: "すべてのモーションを選択",
                },
                assets: {
                    selectAssetRange: "連続したアセットを選択",
                    open: "開く",
                    moveToGroup: "グループへ移動",
                    tileSize: "サムネイルの大きさを変更",
                    audioScroll: "波形を横にスクロール",
                    audioZoomTime: "波形を時間方向にズーム",
                    audioZoomAmplitude: "波形を縦に拡大",
                    selectAudioRange: "音声の範囲を選択",
                    clearMarker: "マーカーを消去",
                    videoZoom: "画面をズーム",
                    videoActualSize: "ウィンドウに合わせる表示と実寸を切り替え",
                    moveSelection: "選択を移動",
                    extendSelection: "選択を広げる",
                    moveThroughGroupTree: "グループツリー内を移動",
                },
            },
        },
        // プロジェクト全体の検索。ドックのパネルとパレットの検索モードで共通。
        search: {
            placeholder: "プロジェクトを検索…",
            // タイトルバーの検索ピルのラベル（押すとパレットが検索モードで開く）。
            titleBarPlaceholder: "{name} 内を検索",
            building: "検索の索引を作っている…",
            indexFailed: "検索の索引を作れなかった。結果が欠けている可能性がある",
            // 何も打つ前に出る。
            idle: "シーン、キャラクター、ストーリーの文、画面のテキスト、アセット、ブループリントを検索する",
            empty: "結果なし",
            more: "ほか {count} 件",
            moreRefine: "ほか {count} 件は表示していない。検索を絞り込むと表示される",
            replaceAllConfirm: "一致した {count} 件をすべて置き換えるか",
            replaceAllConfirmDetail: "プロジェクト内の一致するテキストがすべて変わる。元に戻せる",
            // 絞り込みの条件。シーン内の検索バーと共通で、同じ問いが同じ意味になる。
            caseSensitive: "大文字小文字を区別",
            wholeWord: "単語全体に一致",
            regex: "正規表現を使う",
            invalidPattern: "パターンが不正",
            // プロジェクト全体のストーリー文の置換。ボタンの末尾の数は出現数で、
            // 行数でも、表示できている件数でもない。
            toggleReplace: "置換",
            replacePlaceholder: "置換後",
            replaceAll: "すべて置換",
            replaceRow: "この行を置換",
            // 計画がプロジェクトに合わなくなった。書き換えるはずだったものが、その後に削除されたか
            // 変わっている。置換は全部通すか何もしないかなので、残りを書かずに断る。
            replaceStale: "プロジェクトが変わった。検索し直す",
            // パネルで Ctrl+Z を押すと、最新の手順がまだその置換であるシーンで置換を元に戻す。置換の後に
            // 編集したシーンは置換後のテキストのまま残り、下の 2 つがそのシーンを示す（シーン名は通知の詳細行）。
            // 「すべて置換」の後の通知。詳細行は、その置換を元に戻すキーを示す。
            replacedInScene: {
                other: "{scene} で {count} 箇所を置換した",
            },
            replacedInScenes: {
                other: "{scenes} 個のシーンで {count} 箇所を置換した",
            },
            replacedUndoHint: "検索パネルで {key} を押すと、すべてのシーンで元に戻る",
            undoSkipped: {
                other: "置換の後に編集された {count} 個のシーンでは、置換を元に戻していない",
            },
            redoSkipped: {
                other: "元に戻した後に編集された {count} 個のシーンでは、置換をやり直していない",
            },
            // 実体の群を先に出す。この欄はまず「X というものを開く」に答え、
            // 次に「X と書かれた行を探す」に答える。
            groups: {
                scene: "シーン",
                story: "ストーリー",
                character: "キャラクター",
                uiSurface: "UI サーフェス",
                blueprint: "ブループリント",
                asset: "アセット",
                storyText: "ストーリーの文",
                uiText: "画面のテキスト",
                variable: "変数",
                uiTextKey: "翻訳キー",
                blueprintNode: "ブループリントのノード",
            },
            // 同じ結果をまとめている行の末尾に付くバッジ。
            occurrences: "×{count}",
        },
        // タイトルバーのプロジェクト切り替え。現在のプロジェクト名と、最近のワークスペースの一覧。
        // ここで選んだプロジェクトはこのウィンドウでも新しいウィンドウでも開ける。
        // だからラベルは「切り替え」ではなく「開く」と言い、どちらかは `openTarget` で決める。
        projectSwitcher: {
            openAnother: "別のプロジェクトを開く",
            recentProjects: "最近のプロジェクト",
            current: "現在",
            openProject: "プロジェクトを開く…",
            newProject: "新規プロジェクト…",
            noRecent: "最近のワークスペースがない",
            untitled: "無題のプロジェクト",
            // プロジェクトを選んだあと、開く前に聞く。選んだプロジェクトの名前は本文が出すので、
            // この行は画面にあるプロジェクトがどうなるかを言う。ボタンには書けない部分。
            openTarget: {
                title: "プロジェクトを開く",
                detail: "このウィンドウで開くと「{current}」は閉じる。未保存の変更は自動で保存される",
                thisWindow: "このウィンドウで開く",
                newWindow: "新規ウィンドウで開く",
            },
            // ランチャーが入口で止める最近のプロジェクト。ワークスペースには選択肢がないので、
            // 行に理由を示し、対処はランチャーで行う
            unavailable: {
                folderMissing: "プロジェクトフォルダーは削除または移動された",
                notAProject: "このフォルダーは NarraLeaf プロジェクトではなくなった",
                signedOut: "{server} との接続を解除済み",
                refused: "このプロジェクトを開けない",
                detailFolderMissing: "プロジェクトフォルダーは削除または移動された。ランチャーで場所を指定し直すか、一覧から削除できる",
                detailNotAProject: "このフォルダーは NarraLeaf プロジェクトではなくなった。ランチャーで場所を指定し直すか、一覧から削除できる",
                detailSignedOut: "このマシンはプロジェクトの Team サーバーとの接続を解除済み。ランチャーで個人プロジェクトに変換するか削除できる",
            },
        },
        // `workspace.confirmBeforeClose` が有効なとき、ワークスペースを閉じる前に出るアプリ内の確認。
        closeConfirm: {
            message: "このワークスペースを閉じるか",
            detail: "未保存の変更は自動で保存される",
        },
        // 閉じている間にワークスペースが言うこと。メインプロセスが走らせる各段階に 1 行ずつ。
        closing: {
            title: "ワークスペースを閉じている",
            // このウィンドウで別のプロジェクトを開くとき: 新しいプロジェクトは見えないところで
            // 読み込まれ、準備できるまでこのウィンドウが残る。だからここで言うのは閉じる処理では
            // なく、その待ち時間のこと。
            switchingTitle: "プロジェクトを切り替えている",
            switching: "別のプロジェクトを開いている…",
            saving: "変更を保存している…",
            checkpoint: "プロジェクトのバージョンを記録している…",
            launcher: "ランチャーに戻っている…",
        },
        // 開くときの同じもの。描画側が走らせる各段階に 1 行ずつ。内部で何をしているかではなく、
        // ウィンドウが何を待っているかを言う。
        opening: {
            title: "ワークスペースを開いている",
            preparing: "プロジェクトを開いている…",
            services: "プロジェクトの中身を読み込んでいる…",
            interface: "エディタを用意している…",
        },
    },
} satisfies LocaleNamespace<"workspace">;
