/**
 * The plugin's own words, in the three languages Studio speaks.
 *
 * Each table is written for a reader who has only that language: an English sentence is a sentence
 * and ends in a full stop, a Chinese or Japanese hint does not, and Japanese is plain form.
 *
 * The words the model reads (the system prompt, the stub that stands in for an elided result) are
 * not here. They are English and they live with the code that sends them.
 */

import { useEffect, useMemo, useState } from "react";
import type { PluginApp, PluginMessageBundle } from "narraleaf-studio/plugin";

const en = {
    title: "Sidekick",
    composerPlaceholder: "Ask for a change to this project",
    send: "Send",
    stop: "Stop",
    settings: "Settings",
    history: "Conversations",
    historyNew: "New conversation",
    historyEmpty: "No other conversations",
    historyUntitled: "Untitled conversation",
    historyUpdated: "Updated {time}",
    historyDelete: "Delete conversation",
    historyDeleteTitle: "Delete this conversation?",
    historyDeleteMessage: "Its messages are removed from this machine. This cannot be undone.",
    delete: "Delete",
    emptyTitle: "No conversation yet",
    emptyDescription: "Ask for a change to the open project. Each change is one undo step.",
    notConfiguredTitle: "No model connected",
    notConfiguredDescription: "Connect a model provider to start a conversation.",
    configure: "Connect a model",
    running: "Working",
    stopped: "Stopped",
    toolRunning: "Running",
    toolDone: "Done",
    toolRefused: "Not run",
    toolFailed: "Failed",
    transcriptAria: "Conversation",
    composerAria: "Message",
    fullAccess: "Change projects without asking",
    fullAccessShort: "Auto",
    fullAccessHint: "Each change is confirmed in a Studio window unless this is on",
    fullAccessFailed: "Full access could not be changed",
    settingsTitle: "Model provider",
    protocol: "Protocol",
    protocolAnthropic: "Anthropic",
    protocolOpenai: "OpenAI compatible",
    baseUrl: "Address",
    baseUrlHint: "The provider's API address, for example https://api.anthropic.com",
    model: "Model",
    modelHint: "The model name the provider expects",
    credential: "Credential",
    credentialSet: "Stored on this machine",
    credentialUnset: "Not stored",
    credentialEnter: "Enter",
    credentialReplace: "Replace",
    credentialRemove: "Remove",
    credentialRemoved: "Credential removed",
    credentialLabel: "API key",
    save: "Save",
    cancel: "Cancel",
    saved: "Model provider saved",
    saveFailed: "The model provider could not be saved",
    storageNote: "The address and model are stored in the project and travel with it. The credential and the conversation stay on this machine.",
    errorAuth: "The provider refused the credential.",
    errorNotFound: "The provider does not know this model or address.",
    errorRateLimit: "The provider is rate limiting. Send the message again in a moment.",
    errorNetwork: "The provider could not be reached.",
    errorNoTools: "This model does not accept tools, so it cannot work on the project.",
    errorContextLength: "The conversation is too long for this model. Start a new conversation and try again.",
    errorGeneric: "The provider could not answer.",
    errorStopped: "The conversation was stopped.",
    errorHost: "Studio refused the request",
    errorStorage: "The conversation could not be saved on this machine.",
    usage: "{input} in, {output} out, {cached} cached",
};

const zh = {
    title: "侧栏助手",
    composerPlaceholder: "描述要对这个项目做的修改",
    send: "发送",
    stop: "停止",
    settings: "设置",
    history: "对话历史",
    historyNew: "新对话",
    historyEmpty: "还没有其他对话",
    historyUntitled: "未命名对话",
    historyUpdated: "更新于 {time}",
    historyDelete: "删除对话",
    historyDeleteTitle: "删除这段对话？",
    historyDeleteMessage: "这段对话的记录会从本机移除，且无法恢复",
    delete: "删除",
    emptyTitle: "还没有对话",
    emptyDescription: "描述要对当前项目做的修改，每次修改是一步撤销",
    notConfiguredTitle: "尚未连接模型",
    notConfiguredDescription: "连接一个模型供应商后即可开始对话",
    configure: "连接模型",
    running: "处理中",
    stopped: "已停止",
    toolRunning: "执行中",
    toolDone: "已完成",
    toolRefused: "未执行",
    toolFailed: "失败",
    transcriptAria: "对话",
    composerAria: "消息",
    fullAccess: "修改项目不再询问",
    fullAccessShort: "自动",
    fullAccessHint: "未开启时，每次修改都会在 Studio 窗口中确认",
    fullAccessFailed: "无法更改完全权限",
    settingsTitle: "模型供应商",
    protocol: "协议",
    protocolAnthropic: "Anthropic",
    protocolOpenai: "OpenAI 兼容",
    baseUrl: "地址",
    baseUrlHint: "供应商的 API 地址，例如 https://api.anthropic.com",
    model: "模型",
    modelHint: "供应商要求的模型名称",
    credential: "凭据",
    credentialSet: "已保存在本机",
    credentialUnset: "尚未保存",
    credentialEnter: "输入",
    credentialReplace: "更换",
    credentialRemove: "移除",
    credentialRemoved: "凭据已移除",
    credentialLabel: "API 密钥",
    save: "保存",
    cancel: "取消",
    saved: "模型供应商已保存",
    saveFailed: "无法保存模型供应商",
    storageNote: "地址与模型保存在项目中并随之同步；凭据与对话只留在本机",
    errorAuth: "供应商拒绝了该凭据",
    errorNotFound: "供应商不认识该模型或地址",
    errorRateLimit: "供应商正在限流，请稍后重新发送",
    errorNetwork: "无法连接到供应商",
    errorNoTools: "该模型不接受工具调用，无法修改项目",
    errorContextLength: "对话已超出该模型的上下文长度，请新建对话后重试",
    errorGeneric: "供应商未能给出回答",
    errorStopped: "对话已停止",
    errorHost: "Studio 拒绝了该请求",
    errorStorage: "无法将对话保存到本机",
    usage: "输入 {input}，输出 {output}，缓存 {cached}",
};

const ja = {
    title: "サイドキック",
    composerPlaceholder: "このプロジェクトへの変更を伝える",
    send: "送信",
    stop: "停止",
    settings: "設定",
    history: "会話の履歴",
    historyNew: "新しい会話",
    historyEmpty: "ほかの会話はまだない",
    historyUntitled: "無題の会話",
    historyUpdated: "{time} に更新",
    historyDelete: "会話を削除",
    historyDeleteTitle: "この会話を削除しますか？",
    historyDeleteMessage: "この端末から会話の記録が消える。元には戻せない",
    delete: "削除",
    emptyTitle: "会話はまだない",
    emptyDescription: "開いているプロジェクトへの変更を伝える。変更はそれぞれ取り消し 1 ステップになる",
    notConfiguredTitle: "モデルが未接続",
    notConfiguredDescription: "モデルプロバイダーを接続すると会話を始められる",
    configure: "モデルを接続",
    running: "処理中",
    stopped: "停止した",
    toolRunning: "実行中",
    toolDone: "完了",
    toolRefused: "未実行",
    toolFailed: "失敗",
    transcriptAria: "会話",
    composerAria: "メッセージ",
    fullAccess: "確認なしでプロジェクトを変更",
    fullAccessShort: "自動",
    fullAccessHint: "オフの間は、変更ごとに Studio のウィンドウで確認する",
    fullAccessFailed: "確認なしの設定を変更できなかった",
    settingsTitle: "モデルプロバイダー",
    protocol: "プロトコル",
    protocolAnthropic: "Anthropic",
    protocolOpenai: "OpenAI 互換",
    baseUrl: "アドレス",
    baseUrlHint: "プロバイダーの API アドレス。例: https://api.anthropic.com",
    model: "モデル",
    modelHint: "プロバイダーが求めるモデル名",
    credential: "認証情報",
    credentialSet: "この端末に保存済み",
    credentialUnset: "未保存",
    credentialEnter: "入力",
    credentialReplace: "変更",
    credentialRemove: "削除",
    credentialRemoved: "認証情報を削除した",
    credentialLabel: "API キー",
    save: "保存",
    cancel: "キャンセル",
    saved: "モデルプロバイダーを保存した",
    saveFailed: "モデルプロバイダーを保存できなかった",
    storageNote: "アドレスとモデルはプロジェクトに保存され、プロジェクトと一緒に移動する。認証情報と会話はこの端末にだけ残る",
    errorAuth: "プロバイダーが認証情報を拒否した",
    errorNotFound: "プロバイダーがこのモデルまたはアドレスを認識しない",
    errorRateLimit: "プロバイダーがレート制限中。しばらくしてから再送信する",
    errorNetwork: "プロバイダーに接続できなかった",
    errorNoTools: "このモデルはツール呼び出しを受け付けないため、プロジェクトを変更できない",
    errorContextLength: "会話がモデルのコンテキスト長を超えた。新しい会話でやり直す",
    errorGeneric: "プロバイダーが応答できなかった",
    errorStopped: "会話を停止した",
    errorHost: "Studio がリクエストを拒否した",
    errorStorage: "会話をこの端末に保存できなかった",
    usage: "入力 {input}、出力 {output}、キャッシュ {cached}",
};

export const SIDECHAT_MESSAGES = {
    messages: { en, zh, ja },
    fallbackLocale: "en",
} satisfies PluginMessageBundle;

export type SidechatMessageKey = keyof typeof en;

/** The plugin translator, narrowed to this bundle's keys. Every `PluginTranslator` is one. */
export type SidechatTranslator = {
    readonly locale: string;
    t(key: SidechatMessageKey, params?: Record<string, string | number>): string;
};

export function createSidechatTranslator(app: PluginApp): SidechatTranslator {
    return app.services.i18n.createTranslator(SIDECHAT_MESSAGES);
}

/** A translator that follows the editor's language while a component is mounted. */
export function useSidechatTranslator(app: PluginApp): SidechatTranslator {
    const translator = useMemo(() => createSidechatTranslator(app), [app]);
    const [, setLocale] = useState(app.services.i18n.locale);
    useEffect(() => {
        const cleanup = app.services.i18n.onLocaleChange(next => setLocale(next));
        return () => {
            void cleanup();
        };
    }, [app]);
    return translator;
}
