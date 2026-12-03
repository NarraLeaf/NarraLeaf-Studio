import type { LocaleNamespace } from "../types";

/**
 * `storyVars` 日本語。
 *
 * 見出しはこのパネルの持ち分をそのまま表す。プロジェクトの 2 つのスコープはプロジェクト側で
 * 定義され、このパネルが書き換える。シーンスコープはストーリー側の宣言で、ここには写るだけ。
 * `persistent` はキー名も表示も「永続」。ブループリントエディタ、ヘルプ、開発モードがそう呼び、
 * 「グローバル」はアプリロジックのブループリント自身の変数を指すので、2 つのスコープで共有できない。
 */
export const storyVars = {
    value: {
        true: "真",
        false: "偽",
    },
    row: {
        nameAria: "変数名",
        defaultName: "変数",
        nameTaken: "「{name}」という変数はすでにあります。セーブ変数と永続変数に同じ名前は使えません",
        defaultPlaceholder: "既定値",
        defaultAria: "既定値",
        delete: "変数を削除",
        deleteConfirm: "変数「{name}」を削除するか",
        deleteDetail: "この変数を読み書きするブループリントのノードは空になる",
        deleteUnavailable: "インターフェース文書を読み込めなかったため、この変数は現在削除できない",
    },
    scene: {
        title: "シーン変数",
        hint: "ストーリーの /local で宣言する。行をクリックするとその宣言へ移動する",
    },
    saved: {
        title: "セーブ変数",
        hint: "プロジェクトで定義し、値はセーブファイルに入る",
    },
    persistent: {
        title: "永続変数",
        hint: "プロジェクトで定義し、アプリ全体で有効。ブループリントと共有される",
    },
} satisfies LocaleNamespace<"storyVars">;
