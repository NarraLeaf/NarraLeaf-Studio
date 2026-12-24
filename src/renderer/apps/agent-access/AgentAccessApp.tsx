import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { AppLayout } from "@/lib/components/layout";
import { Button, Input, TextArea } from "@/lib/components/elements";
import { getInterface } from "@/lib/app/bridge";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils/cn";
import type { TranslationKey } from "@shared/i18n";
import { AGENT_TOOLS_BY_NAME } from "@shared/agent/tools";
import type { AgentAccessChangeEntry, AgentAccessPromptProps } from "@shared/types/agentAccess";
import { codePointLabel, splitHiddenCharacters } from "@shared/utils/hiddenCharacters";
import { WindowAppType, WindowControlPolicy, type WindowControlAbility } from "@shared/types/window";
import { splitRowAnchors } from "./rowAnchors";

const AGENT_ACCESS_WINDOW_CONTROL_ABILITY: WindowControlAbility = {
    minimizable: false,
    maximizable: false,
    closable: true,
    resizable: false,
    movable: true,
    fullscreenable: false,
};

type Translate = ReturnType<typeof useTranslation>["t"];
type TranslateCount = ReturnType<typeof useTranslation>["tn"];
type Has = ReturnType<typeof useTranslation>["has"];

/** The longest correction the window takes. Main cuts at the same length. */
const CORRECTION_MAX_CHARS = 4000;

/** What one kind of question puts on screen. */
type PromptView = {
    title: string;
    warning: boolean;
    /** The boxed identity: who is asking, or where the write lands. */
    box?: ReactNode;
    /** Context, muted. */
    context?: string;
    /** The consequence of agreeing, at full strength. */
    consequence?: string;
    /** Where this can be changed later. */
    footnote?: string;
    confirm: string;
    /** A third answer beside the two, for a question with a wider and a narrower yes. */
    sessionConfirm?: string;
    /** A third answer that refuses and says why: the labels of the step that takes the text. */
    correction?: { action: string; placeholder: string; send: string; back: string };
    /** Every argument of the call being asked about, whole. Scrolls where it is long. */
    change?: {
        label: string;
        size?: string;
        entries: AgentAccessChangeEntry[];
        /** What an argument is called in the interface language, printed beside the name the call used. */
        nameOf: (argument: string) => string | null;
    };
    cancel: string;
};

/**
 * A text from outside Studio, printed so that what is on screen is what is there: a character that
 * draws nothing, or reorders what follows it, is shown as its code point where it stands.
 */
function ShownText({ text }: { text: string }) {
    const segments = useMemo(() => splitHiddenCharacters(text), [text]);
    return (
        <>
            {segments.map((segment, index) => segment.kind === "text" ? segment.text : (
                <span
                    key={index}
                    className="rounded-sm bg-warning/15 px-0.5 text-warning"
                    data-agent-access-hidden-character={codePointLabel(segment.codePoint)}
                >
                    {segment.count > 1 ? `${codePointLabel(segment.codePoint)} ×${segment.count}` : codePointLabel(segment.codePoint)}
                </span>
            ))}
        </>
    );
}

/**
 * The value of one argument, whole. A row anchor at the end of a story line prints in the quiet
 * tone, so the lines read as the author wrote them; nothing is left out, and a flag an anchor
 * carries stays at full strength.
 */
function ChangeValue({ text }: { text: string }) {
    const segments = useMemo(() => splitRowAnchors(text), [text]);
    return (
        <>
            {segments.map((segment, index) => segment.kind === "anchor" ? (
                <span key={index} className="text-fg-subtle" data-agent-access-anchor>{segment.text}</span>
            ) : (
                <ShownText key={index} text={segment.text} />
            ))}
        </>
    );
}

/** How many lines the arguments of a call run to, counted the way the list prints them. */
function changeLineCount(entries: readonly AgentAccessChangeEntry[]): number {
    return entries.reduce((sum, entry) => sum + entry.value.split("\n").length, 0);
}

/**
 * An argument's name in the interface language, for Studio's own tools only. A plugin's own tool gets
 * none: its author may use the same word for something else.
 */
function argumentLabel(tool: string, argument: string, has: Has, t: Translate): string | null {
    const key = `workspace.agent.confirm.argument.${argument}`;
    return AGENT_TOOLS_BY_NAME.has(tool) && has(key) ? t(key as TranslationKey) : null;
}

/**
 * A sentence with the asking plugin's name in it. One of Studio's own plugins has a name that ends
 * in a full-width bracket, which is drawn with its own space after it; the sentence sets a space
 * after every name, and the two together read as a hole.
 */
function aboutAsker(sentence: string): string {
    return sentence.replace("） ", "）");
}

function describePrompt(prompt: AgentAccessPromptProps, t: Translate, tn: TranslateCount, has: Has): PromptView {
    switch (prompt.kind) {
        case "folderAccess": {
            const client = prompt.clientName?.trim() || t("workspace.agent.confirm.folderAccess.unknownClient");
            const many = prompt.folders.length > 1;
            return {
                title: t("workspace.agent.confirm.folderAccess.title"),
                warning: false,
                box: (
                    <>
                        <div className="text-sm font-medium text-fg" data-agent-access-client>
                            {t(many ? "workspace.agent.confirm.folderAccess.messageMany" : "workspace.agent.confirm.folderAccess.messageOne", { client })}
                        </div>
                        {prompt.folders.map(folder => (
                            <div key={folder} className="mt-1 break-all text-2xs leading-4 text-fg-muted" data-agent-access-folder>
                                {folder}
                            </div>
                        ))}
                    </>
                ),
                context: prompt.reason
                    ? t("workspace.agent.confirm.folderAccess.reason", { client, reason: prompt.reason })
                    : undefined,
                consequence: t("workspace.agent.confirm.folderAccess.detail"),
                footnote: t("workspace.agent.confirm.folderAccess.settings"),
                confirm: t(many ? "workspace.agent.confirm.folderAccess.allowMany" : "workspace.agent.confirm.folderAccess.allowOne"),
                cancel: t("workspace.agent.confirm.folderAccess.deny"),
            };
        }
        case "fullAccess":
            return {
                title: t("workspace.agent.confirm.fullAccess.message"),
                warning: true,
                consequence: t("workspace.agent.confirm.fullAccess.detail"),
                confirm: t("workspace.agent.confirm.fullAccess.allow"),
                cancel: t("common.cancel"),
            };
        case "enable":
            return {
                title: t("workspace.agent.confirm.enable.message"),
                warning: false,
                consequence: t("workspace.agent.confirm.enable.detail"),
                confirm: t("workspace.agent.confirm.enable.allow"),
                cancel: t("common.cancel"),
            };
        case "allowWrites":
            return {
                title: t("workspace.agent.confirm.allowWrites.message"),
                warning: false,
                consequence: t("workspace.agent.confirm.allowWrites.detail"),
                confirm: t("workspace.agent.confirm.allowWrites.allow"),
                cancel: t("common.cancel"),
            };
        case "exportOverwrite":
            return {
                title: t("workspace.agent.confirm.exportSkill.title"),
                warning: true,
                box: (
                    <>
                        <div className="text-sm font-medium text-fg">
                            {t("workspace.agent.confirm.exportSkill.existsMessage", { folder: prompt.folder })}
                        </div>
                        <div className="mt-1 break-all text-2xs leading-4 text-fg-muted">{prompt.path}</div>
                    </>
                ),
                consequence: t("workspace.agent.confirm.exportSkill.existsDetail"),
                confirm: t("workspace.agent.confirm.exportSkill.replace"),
                cancel: t("common.cancel"),
            };
        case "skillOverwrite":
            return {
                title: t("workspace.agent.confirm.installSkill.title"),
                warning: true,
                box: (
                    <>
                        <div className="text-sm font-medium text-fg">
                            {t(prompt.folders.length > 1
                                ? "workspace.agent.confirm.installSkill.changedMany"
                                : "workspace.agent.confirm.installSkill.changedOne")}
                        </div>
                        {prompt.folders.map(folder => (
                            <div key={folder} className="mt-1 break-all text-2xs leading-4 text-fg-muted">{folder}</div>
                        ))}
                    </>
                ),
                consequence: t("workspace.agent.confirm.installSkill.changedDetail"),
                confirm: t("workspace.agent.confirm.installSkill.replace"),
                cancel: t("common.cancel"),
            };
        case "pluginToolCall": {
            const lines = changeLineCount(prompt.change);
            return {
                title: t("workspace.agent.confirm.pluginToolCall.title"),
                warning: false,
                box: (
                    <>
                        <div className="text-sm font-medium text-fg" data-agent-access-client>
                            {aboutAsker(t("workspace.agent.confirm.pluginToolCall.message", { client: prompt.clientName }))}
                        </div>
                        <div className="mt-1 break-words text-2xs leading-4 text-fg-muted" data-agent-access-tool>
                            {prompt.title}
                        </div>
                        {prompt.projectPath ? (
                            <div className="mt-1 break-all text-2xs leading-4 text-fg-muted" data-agent-access-project>
                                <ShownText text={prompt.projectPath} />
                            </div>
                        ) : null}
                    </>
                ),
                change: prompt.change.length > 0
                    ? {
                        label: t("workspace.agent.confirm.pluginToolCall.change"),
                        ...(lines > 1 ? { size: tn("workspace.agent.confirm.pluginToolCall.changeLines", lines) } : {}),
                        entries: prompt.change,
                        nameOf: argument => argumentLabel(prompt.tool, argument, has, t),
                    }
                    : undefined,
                consequence: t("workspace.agent.confirm.pluginToolCall.detail"),
                ...(prompt.answers === "correction"
                    ? {
                        confirm: t("workspace.agent.confirm.pluginToolCall.allow"),
                        correction: {
                            action: t("workspace.agent.confirm.pluginToolCall.correct"),
                            placeholder: t("workspace.agent.confirm.pluginToolCall.correctionPlaceholder"),
                            send: t("workspace.agent.confirm.pluginToolCall.sendCorrection"),
                            back: t("workspace.agent.confirm.pluginToolCall.back"),
                        },
                    }
                    : {
                        confirm: t("workspace.agent.confirm.pluginToolCall.allowOnce"),
                        sessionConfirm: t("workspace.agent.confirm.pluginToolCall.allowSession"),
                    }),
                cancel: t("workspace.agent.confirm.pluginToolCall.deny"),
            };
        }
        case "pluginNetwork":
            return {
                title: t("workspace.agent.confirm.pluginNetwork.title"),
                warning: false,
                box: (
                    <>
                        <div className="text-sm font-medium text-fg" data-agent-access-client>
                            {aboutAsker(t("workspace.agent.confirm.pluginNetwork.message", { client: prompt.clientName }))}
                        </div>
                        <div className="mt-1 break-all text-2xs leading-4 text-fg-muted" data-agent-access-origin>
                            {prompt.origin}
                        </div>
                    </>
                ),
                consequence: t("workspace.agent.confirm.pluginNetwork.detail"),
                confirm: t("workspace.agent.confirm.pluginNetwork.allow"),
                cancel: t("workspace.agent.confirm.pluginNetwork.deny"),
            };
        case "pluginFullAccess":
            return {
                title: aboutAsker(t("workspace.agent.confirm.pluginFullAccess.title", { client: prompt.clientName })),
                warning: true,
                consequence: aboutAsker(t("workspace.agent.confirm.pluginFullAccess.detail", { client: prompt.clientName })),
                confirm: t("workspace.agent.confirm.pluginFullAccess.allow"),
                cancel: t("workspace.agent.confirm.pluginFullAccess.deny"),
            };
        case "pluginSecret":
            return {
                title: aboutAsker(t("workspace.agent.confirm.pluginSecret.title", { client: prompt.clientName })),
                warning: false,
                consequence: t("workspace.agent.confirm.pluginSecret.detail"),
                confirm: t("workspace.agent.confirm.pluginSecret.save"),
                cancel: t("common.cancel"),
            };
    }
}

/**
 * The questions agent access puts to the author, each in a window of its own: may an agent read
 * these folders, may agent access be switched on, may agents change projects, may they have full
 * access, may the skill export replace what a folder already holds, may the skill install replace a
 * `SKILL.md` that is not Studio's.
 *
 * A window rather than a sheet inside the workspace, for the project-trust window's reason: a
 * workspace runs plugin code, and an answer that widens what an outside program may do must come
 * from a surface that code cannot reach. Everything shown is main's record - the client's name, the
 * folders, the agent's stated purpose - read from this window's own props; the host reads the answer
 * off the close result and acts on it itself.
 *
 * The refusing answer takes the focus, as "Not now" does in the trust window: the mistake within
 * reach is agreeing without meaning to. Escape, and closing the window any other way, is "no".
 *
 * A change a plugin's agent wants to make is listed whole: every argument, uncut, with the folder
 * it lands in spelled out. This is the only place the author is shown it before it runs, and the
 * only place an answer to it can come from.
 */
export function AgentAccessApp() {
    const { t, tn, has } = useTranslation();
    const [prompt, setPrompt] = useState<AgentAccessPromptProps | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let mounted = true;
        getInterface()
            .getWindowProps<WindowAppType.AgentAccessPrompt>()
            .then(result => {
                if (!mounted) {
                    return;
                }
                if (!result.success) {
                    setError(result.error ?? t("workspace.agent.confirm.loadError"));
                    return;
                }
                setPrompt(result.data);
            })
            .catch(err => {
                if (mounted) {
                    setError(err instanceof Error ? err.message : String(err));
                }
            })
            .finally(() => {
                // Announced either way: the host holds the window hidden until this arrives, and an
                // agent call waiting on the answer would wait on a window nobody can see.
                if (mounted) {
                    getInterface().window.ready();
                }
            });

        return () => {
            mounted = false;
        };
    }, []);

    const answer = useCallback((allowed: boolean, extra?: { scope?: "once" | "session"; secret?: string }) => {
        getInterface().window.closeWith<WindowAppType.AgentAccessPrompt>(
            allowed ? { allowed: true, ...extra } : { allowed: false },
        );
    }, []);

    /** Whether the author is writing what should change instead of choosing an answer. */
    const [correcting, setCorrecting] = useState(false);
    const [correction, setCorrection] = useState("");
    const sendCorrection = useCallback(() => {
        const text = correction.trim();
        if (text.length > 0) {
            getInterface().window.closeWith<WindowAppType.AgentAccessPrompt>({ allowed: false, correction: text });
        }
    }, [correction]);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            // Escape while an input method is composing belongs to the input method.
            if (event.key !== "Escape" || event.isComposing) {
                return;
            }
            // Escape steps back out of the correction before it answers "no", so a slip of the
            // hand does not throw away what was typed and refuse the change in one keystroke.
            if (correcting) {
                setCorrecting(false);
            } else {
                answer(false);
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [answer, correcting]);

    const view = prompt ? describePrompt(prompt, t, tn, has) : null;
    const needsSecret = prompt?.kind === "pluginSecret";
    const [secret, setSecret] = useState("");
    const confirmDisabled = !view || (needsSecret && secret.trim().length === 0);

    return (
        <AppLayout
            title={t("workspace.agent.confirm.window")}
            initialControlAbility={AGENT_ACCESS_WINDOW_CONTROL_ABILITY}
            windowControlPolicy={WindowControlPolicy.None}
        >
            <div
                className="flex h-full min-h-0 flex-col bg-surface text-fg"
                data-agent-access-prompt={prompt?.kind}
            >
                {!view && !error ? (
                    <div className="flex min-h-0 flex-1 items-center justify-center">
                        <Loader2 className="h-6 w-6 animate-spin text-fg-subtle" aria-label={t("common.loading")} />
                    </div>
                ) : null}

                {view ? (
                    <>
                        <div className="flex items-center gap-2 border-b border-edge bg-surface-sunken px-4 py-2">
                            {view.warning ? (
                                <AlertTriangle className="h-4 w-4 shrink-0 text-warning" aria-hidden />
                            ) : null}
                            <div className="min-w-0 text-sm font-medium text-fg">{view.title}</div>
                        </div>

                        {/*
                          * The trust window's structure: the identity boxed, then prose in two tones -
                          * what the asker says muted, what agreeing does not - and a footnote in the
                          * small size. A warning question carries its consequence in the warning
                          * tone instead, since that sentence is the whole of what it asks.
                          */}
                        {/*
                          * A question that lists a change keeps who is asking and where it lands in
                          * place and scrolls the change between them and the answers: a long change
                          * must not push the folder it is written to off the window.
                          */}
                        <div className={cn("min-h-0 flex-1 px-4 py-3", view.change ? "flex flex-col" : "overflow-auto")}>
                            {view.box ? (
                                <div className="shrink-0 rounded-md border border-edge bg-fill-subtle px-3 py-2">{view.box}</div>
                            ) : null}
                            {view.change ? (
                                <>
                                    <div className="mt-3 flex shrink-0 items-baseline justify-between gap-2 text-2xs leading-4 text-fg-subtle">
                                        <span>{view.change.label}</span>
                                        {view.change.size ? <span data-agent-access-change-size>{view.change.size}</span> : null}
                                    </div>
                                    <div
                                        className="mt-1 min-h-16 flex-1 overflow-auto rounded-md border border-edge bg-fill-subtle px-3 py-2"
                                        tabIndex={0}
                                        data-agent-access-change
                                    >
                                        {view.change.entries.map((entry, index) => {
                                            const label = view.change?.nameOf(entry.name) ?? null;
                                            return (
                                            <div key={index} className={cn(index > 0 && "mt-3")} data-agent-access-argument={entry.name}>
                                                <div className="break-all text-2xs leading-4 text-fg-subtle">
                                                    {label ? <span className="mr-1.5 text-fg-muted">{label}</span> : null}
                                                    <ShownText text={entry.name} />
                                                </div>
                                                <pre className="mt-0.5 whitespace-pre-wrap break-words font-mono text-2xs leading-4 text-fg">
                                                    {entry.value === "" ? <span className="text-fg-subtle">""</span> : <ChangeValue text={entry.value} />}
                                                </pre>
                                            </div>
                                            );
                                        })}
                                    </div>
                                </>
                            ) : null}
                            {view.context ? (
                                <p
                                    className={cn("break-words text-xs leading-5 text-fg-muted", view.box && "mt-3")}
                                    data-agent-access-reason
                                >
                                    {view.context}
                                </p>
                            ) : null}
                            {view.consequence ? (
                                view.warning ? (
                                    <div
                                        className={cn(
                                            "rounded-md border border-warning/25 bg-warning/10 px-3 py-2 text-xs leading-5 text-fg",
                                            (view.box || view.context) && "mt-3",
                                        )}
                                    >
                                        {view.consequence}
                                    </div>
                                ) : (
                                    <p
                                        className={cn(
                                            "shrink-0 text-xs font-medium leading-5 text-fg",
                                            view.context ? "mt-2" : view.box ? "mt-3" : null,
                                        )}
                                    >
                                        {view.consequence}
                                    </p>
                                )
                            ) : null}
                            {view.footnote ? (
                                <p className="mt-3 text-2xs leading-4 text-fg-subtle">{view.footnote}</p>
                            ) : null}
                            {needsSecret ? (
                                <div className="mt-3">
                                    <label className="block text-2xs leading-4 text-fg-muted" htmlFor="agent-access-secret">
                                        {prompt.label}
                                    </label>
                                    <Input
                                        id="agent-access-secret"
                                        type="password"
                                        size="md"
                                        fullWidth
                                        className="mt-1"
                                        value={secret}
                                        onChange={event => setSecret(event.target.value)}
                                        autoComplete="new-password"
                                        spellCheck={false}
                                        data-agent-access-secret
                                    />
                                </div>
                            ) : null}
                        </div>
                    </>
                ) : error ? (
                    <div className="flex min-h-0 flex-1 items-center justify-center p-4">
                        <div className="rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
                            {error}
                        </div>
                    </div>
                ) : null}

                {/*
                  * Both answers stay reachable even where the props could not be read: this window
                  * carries no title-bar controls, so a state without these buttons is a window that
                  * cannot be dismissed.
                  */}
                {view?.correction && correcting ? (
                    <div className="border-t border-edge bg-surface-sunken p-3">
                        <TextArea
                            size="md"
                            rows={3}
                            fullWidth
                            autoFocus
                            maxLength={CORRECTION_MAX_CHARS}
                            value={correction}
                            placeholder={view.correction.placeholder}
                            aria-label={view.correction.placeholder}
                            onChange={event => setCorrection(event.target.value)}
                            data-agent-access-correction
                        />
                        <div className="mt-2 grid grid-cols-2 gap-2">
                            <Button variant="secondary" size="md" data-agent-access-answer="back" onClick={() => setCorrecting(false)}>
                                {view.correction.back}
                            </Button>
                            <Button
                                variant="primary"
                                size="md"
                                disabled={correction.trim().length === 0}
                                data-agent-access-answer="correction"
                                onClick={sendCorrection}
                            >
                                {view.correction.send}
                            </Button>
                        </div>
                    </div>
                ) : view || error ? (
                    <div className={cn("grid gap-2 border-t border-edge bg-surface-sunken p-3", view?.sessionConfirm || view?.correction ? "grid-cols-3" : "grid-cols-2")}>
                        <Button
                            variant="secondary"
                            size="md"
                            autoFocus
                            data-agent-access-answer="no"
                            onClick={() => answer(false)}
                        >
                            {view?.cancel ?? t("common.cancel")}
                        </Button>
                        {view?.correction ? (
                            <Button
                                variant="secondary"
                                size="md"
                                data-agent-access-answer="correct"
                                onClick={() => setCorrecting(true)}
                            >
                                {view.correction.action}
                            </Button>
                        ) : null}
                        {view?.sessionConfirm ? (
                            <Button
                                variant="secondary"
                                size="md"
                                data-agent-access-answer="once"
                                onClick={() => answer(true, { scope: "once" })}
                            >
                                {view.confirm}
                            </Button>
                        ) : null}
                        <Button
                            variant={view?.sessionConfirm ? "secondary" : "primary"}
                            size="md"
                            disabled={confirmDisabled}
                            data-agent-access-answer={view?.sessionConfirm ? "session" : "yes"}
                            onClick={() => answer(true, view?.sessionConfirm ? { scope: "session" } : needsSecret ? { secret } : undefined)}
                        >
                            {view?.sessionConfirm ? view.sessionConfirm : view?.confirm ?? t("common.confirm")}
                        </Button>
                    </div>
                ) : null}
            </div>
        </AppLayout>
    );
}

export default AgentAccessApp;
