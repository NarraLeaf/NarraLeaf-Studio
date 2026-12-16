import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AlertTriangle, ArrowUp, Check, ChevronDown, ChevronRight, CircleDashed, History, Loader, Loader2, LoaderCircle, LoaderPinwheel, Plus, Settings, Square, Trash2, WandSparkles, X, Zap } from "lucide-react";
import { ui, type PluginApp } from "narraleaf-studio/plugin";
import { Markdown } from "./markdown";
import { useSidechatTranslator, type SidechatMessageKey, type SidechatTranslator } from "./messages";
import type { SidechatActivity, SidechatToolCall, SidechatTurnView } from "./conversation";
import type { SidechatSessionSummary } from "./history";
import { isPlainHttpOffMachineAddress, type SidechatError } from "./providers";
import type { SidechatEntry, SidechatSession, SidechatSettings, SidechatSnapshot } from "./session";

/**
 * The conversation, in the right dock.
 *
 * The panel draws a snapshot from {@link SidechatSession} and holds nothing else, so what it shows
 * is what the session says, including the outcome of every tool call, which comes from the host
 * and not from anything this component decides.
 *
 * What the author is told is kept to what they need to act: the state of a call, a failure in
 * words, and how much the conversation cost. The question the host asks before a write is not
 * drawn here, because this page runs plugin code and the answer must come from somewhere it
 * cannot reach.
 *
 * Comments in English per project convention.
 */

const ERROR_KEYS: Record<SidechatError["kind"], SidechatMessageKey> = {
    auth: "errorAuth",
    not_found: "errorNotFound",
    rate_limit: "errorRateLimit",
    network: "errorNetwork",
    no_tools: "errorNoTools",
    context_length: "errorContextLength",
    generic: "errorGeneric",
    host: "errorHost",
    storage: "errorStorage",
    aborted: "errorStopped",
};

/**
 * A refused call reads as "not run", not as a failure: the author said no, or the host had no
 * answer to give, and nothing in the project changed. Only the codes that describe something going
 * wrong keep the failure label and their sentence, which the model also relays in the author's
 * language.
 */
const NOT_RUN_CODES = new Set(["declined"]);

function ToolRow({ tool, tr }: { tool: SidechatToolCall; tr: SidechatTranslator }) {
    const notRun = tool.state === "failed" && tool.code !== undefined && NOT_RUN_CODES.has(tool.code);
    const label = tool.state === "running"
        ? tr.t("toolRunning")
        : tool.state === "done"
            ? tr.t("toolDone")
            : notRun ? tr.t("toolRefused") : tr.t("toolFailed");
    return (
        <div
            className="flex min-w-0 items-start gap-2 rounded-md border border-edge px-2 py-1.5"
            data-sidechat-tool={tool.name}
            data-sidechat-tool-state={tool.state}
        >
            <span className="mt-0.5 shrink-0 text-fg-subtle" aria-hidden>
                {tool.state === "running"
                    ? <Loader2 className="h-3 w-3 animate-spin" />
                    : tool.state === "done"
                        ? <Check className="h-3 w-3 text-success" />
                        : notRun ? <X className="h-3 w-3 text-fg-subtle" /> : <X className="h-3 w-3 text-danger" />}
            </span>
            <div className="min-w-0">
                <div className="truncate text-xs text-fg">{tool.title}</div>
                <div className="text-2xs leading-4 text-fg-subtle">{label}</div>
                {tool.message && !notRun ? <div className="mt-0.5 break-words text-2xs leading-4 text-fg-muted">{tool.message}</div> : null}
            </div>
        </div>
    );
}

/** Whole seconds since an exchange started, ticking once a second; null when no start is known. */
function useElapsedSeconds(startedAt: number | null): number | null {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (startedAt === null) {
            return;
        }
        setNow(Date.now());
        const timer = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, [startedAt]);
    return startedAt === null ? null : Math.max(0, Math.floor((now - startedAt) / 1000));
}

/** The model's own reasoning, folded or open, only when the model returned some. */
function ThinkingBlock({
    text,
    tr,
    defaultOpen,
    startedAt,
    durationMs,
}: {
    text: string;
    tr: SidechatTranslator;
    defaultOpen: boolean;
    /** When the exchange being drawn started, while it is still running. */
    startedAt: number | null;
    /** How long the exchange ran, once the turn has ended. */
    durationMs?: number;
}) {
    const [open, setOpen] = useState(defaultOpen);
    const seconds = useElapsedSeconds(startedAt) ?? (durationMs !== undefined ? Math.max(0, Math.floor(durationMs / 1000)) : null);
    return (
        <div
            className="min-w-0 rounded-md border border-edge bg-fill-subtle"
            data-sidechat-thinking=""
            data-sidechat-thinking-open={open ? "true" : "false"}
        >
            <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen(value => !value)}
                className="flex w-full items-center gap-1 rounded-md px-2 py-1 text-left text-2xs leading-4 text-fg-subtle hover:text-fg-muted"
            >
                {open
                    ? <ChevronDown className="h-3 w-3 shrink-0" aria-hidden />
                    : <ChevronRight className="h-3 w-3 shrink-0" aria-hidden />}
                <span>{tr.t("thinking")}</span>
                {seconds !== null ? (
                    <span className="ml-auto shrink-0 tabular-nums" data-sidechat-thinking-elapsed="">
                        {elapsedText(tr, seconds)}
                    </span>
                ) : null}
            </button>
            {open ? (
                <div className="whitespace-pre-wrap break-words border-t border-edge px-2 py-1.5 text-2xs leading-4 text-fg-muted">
                    {text}
                </div>
            ) : null}
        </div>
    );
}

/** What each activity is called in the panel's words. */
const ACTIVITY_KEYS: Record<SidechatActivity, SidechatMessageKey> = {
    thinking: "activityThinking",
    reading: "activityReading",
    writing: "activityWriting",
    playing: "activityPlaying",
    calling: "activityCalling",
    replying: "activityReplying",
};

/** The spinner shapes, taken in turn every few seconds so a long wait does not rest on one ring. */
const ACTIVITY_SPINNERS = [LoaderPinwheel, LoaderCircle, Loader, CircleDashed] as const;
const SPINNER_HOLD_SECONDS = 3;

function elapsedText(tr: SidechatTranslator, seconds: number): string {
    if (seconds < 60) {
        return tr.t("elapsedSeconds", { seconds });
    }
    return tr.t("elapsedMinutes", { minutes: Math.floor(seconds / 60), seconds: seconds % 60 });
}

/** What the model is doing now, and how long this exchange has been running. */
function ActivityRow({ tr, activity, startedAt }: { tr: SidechatTranslator; activity: SidechatActivity; startedAt: number }) {
    const seconds = useElapsedSeconds(startedAt) ?? 0;
    const Spinner = ACTIVITY_SPINNERS[Math.floor(seconds / SPINNER_HOLD_SECONDS) % ACTIVITY_SPINNERS.length] ?? LoaderCircle;
    return (
        <div
            className="flex min-w-0 items-center gap-2 text-xs leading-5 text-fg-muted"
            data-sidechat-working=""
            data-sidechat-activity={activity}
        >
            <Spinner className="h-3 w-3 shrink-0 animate-spin" aria-hidden />
            <span className="min-w-0 truncate">{tr.t(ACTIVITY_KEYS[activity])}</span>
            <span className="shrink-0 tabular-nums text-2xs text-fg-subtle" data-sidechat-elapsed="">
                {elapsedText(tr, seconds)}
            </span>
        </div>
    );
}

function AgentTurn({
    view,
    tr,
    showThinking,
    thinkingDefaultOpen,
    startedAt = null,
}: {
    view: SidechatTurnView;
    tr: SidechatTranslator;
    showThinking: boolean;
    thinkingDefaultOpen: boolean;
    /** When the exchange being drawn started; null for a turn that is not running. */
    startedAt?: number | null;
}) {
    return (
        <div className="flex min-w-0 flex-col gap-2" aria-busy={view.state === "streaming"} data-sidechat-turn-state={view.state}>
            {showThinking && view.thinking.trim() !== ""
                ? (
                    <ThinkingBlock
                        text={view.thinking}
                        tr={tr}
                        defaultOpen={thinkingDefaultOpen}
                        startedAt={view.state === "streaming" ? startedAt : null}
                        durationMs={view.durationMs}
                    />
                )
                : null}
            {view.tools.map(tool => <ToolRow key={tool.id} tool={tool} tr={tr} />)}
            {view.text ? <Markdown text={view.text} /> : null}
            {view.state === "streaming" && startedAt !== null
                ? <ActivityRow tr={tr} activity={view.activity} startedAt={startedAt} />
                : null}
            {view.state === "stopped" ? <div className="text-2xs leading-4 text-fg-subtle">{tr.t("stopped")}</div> : null}
            {view.state === "failed" && view.error ? <div className="text-xs leading-5 text-danger">{tr.t(ERROR_KEYS[view.error.kind])}</div> : null}
            {view.usage && view.state !== "streaming" ? (
                <div className="text-2xs leading-4 text-fg-subtle">
                    {tr.t("usage", { input: view.usage.input, output: view.usage.output, cached: view.usage.cached })}
                </div>
            ) : null}
        </div>
    );
}

function Entry({
    entry,
    tr,
    showThinking,
    thinkingDefaultOpen,
}: {
    entry: SidechatEntry;
    tr: SidechatTranslator;
    showThinking: boolean;
    thinkingDefaultOpen: boolean;
}) {
    if (entry.kind === "user") {
        return (
            <div className="min-w-0 rounded-md bg-fill-subtle px-2 py-1.5">
                <p className="whitespace-pre-wrap break-words text-xs leading-5 text-fg">{entry.text}</p>
            </div>
        );
    }
    return (
        <AgentTurn
            view={entry.view}
            tr={tr}
            showThinking={showThinking}
            thinkingDefaultOpen={thinkingDefaultOpen}
        />
    );
}

/** A failure that is not part of a turn: one raised before the model was asked at all. */
function Notice({ error, tr }: { error: SidechatError; tr: SidechatTranslator }) {
    return (
        <div className="rounded-md border border-danger/25 bg-danger/10 px-2 py-1.5 text-xs leading-5 text-fg" role="status">
            {tr.t(ERROR_KEYS[error.kind])}
        </div>
    );
}

/**
 * The provider settings.
 *
 * The credential row acts on the address that is stored, not on the one being typed: the host
 * keeps one credential per address, so a key entered here would belong to a different provider
 * than the one it is saved against. The row says so by being disabled until the address is saved.
 */
function SettingsDialog({
    session,
    snapshot,
    tr,
    onClose,
}: {
    session: SidechatSession;
    snapshot: SidechatSnapshot;
    tr: SidechatTranslator;
    onClose: () => void;
}) {
    const [draft, setDraft] = useState<SidechatSettings>(snapshot.settings);
    const [showThinking, setShowThinking] = useState(snapshot.showThinking);
    const [collapseThinking, setCollapseThinking] = useState(snapshot.collapseThinking);
    const [saving, setSaving] = useState(false);
    const [credentialBusy, setCredentialBusy] = useState(false);
    const [httpWarningOpen, setHttpWarningOpen] = useState(false);
    const freeze = ui.useFreezeGuard();
    const stored = snapshot.settings;
    const saved = stored.baseUrl !== "" && stored.baseUrl === draft.baseUrl.trim();
    const storedCredential = snapshot.credential === "set";

    const persist = async () => {
        setSaving(true);
        const done = await session.saveSettings(draft);
        if (showThinking !== snapshot.showThinking || collapseThinking !== snapshot.collapseThinking) {
            await session.savePreferences({ showThinking, collapseThinking });
        }
        setSaving(false);
        if (done) {
            onClose();
        }
    };
    const save = freeze.run(async () => {
        // Plain http to another machine sends the conversation and the credential in the clear.
        // The warning belongs to the moment the author settles the provider, not to every request.
        if (isPlainHttpOffMachineAddress(draft.baseUrl)) {
            setHttpWarningOpen(true);
            return;
        }
        await persist();
    });
    const confirmHttpWarning = freeze.run(async () => {
        setHttpWarningOpen(false);
        await persist();
    });
    const enterCredential = async () => {
        setCredentialBusy(true);
        await session.enterCredential(tr.t("credentialLabel"));
        setCredentialBusy(false);
    };
    const removeCredential = async () => {
        setCredentialBusy(true);
        await session.removeCredential();
        setCredentialBusy(false);
    };

    if (httpWarningOpen) {
        return (
            <ui.Modal
                isOpen
                onClose={() => setHttpWarningOpen(false)}
                title={tr.t("httpWarningTitle")}
                size="sm"
                footer={
                    <>
                        <ui.Button variant="secondary" size="md" onClick={() => setHttpWarningOpen(false)}>{tr.t("cancel")}</ui.Button>
                        <ui.Button variant="primary" size="md" {...freeze.writes(saving)} onClick={confirmHttpWarning}>{tr.t("httpWarningConfirm")}</ui.Button>
                    </>
                }
            >
                <ui.ModalBody>
                    <div
                        className="flex items-start gap-2 rounded-md border border-warning/25 bg-warning/10 px-3 py-2 text-xs leading-5 text-fg"
                        role="alert"
                        data-sidechat-http-warning
                    >
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden />
                        <span className="min-w-0 break-words">{tr.t("httpWarningMessage")}</span>
                    </div>
                </ui.ModalBody>
            </ui.Modal>
        );
    }

    return (
        <ui.Modal
            isOpen
            onClose={onClose}
            title={tr.t("settingsTitle")}
            footer={
                <>
                    <ui.Button variant="secondary" size="md" onClick={onClose}>{tr.t("cancel")}</ui.Button>
                    <ui.Button variant="primary" size="md" {...freeze.writes(saving)} onClick={save}>{tr.t("save")}</ui.Button>
                </>
            }
        >
            <ui.ModalBody>
                <div className="flex flex-col gap-3">
                    <div>
                        <div className="text-xs text-fg-muted">{tr.t("protocol")}</div>
                        <ui.Select
                            className="mt-1"
                            fullWidth
                            size="md"
                            ariaLabel={tr.t("protocol")}
                            value={draft.protocol}
                            options={[
                                { value: "anthropic", label: tr.t("protocolAnthropic") },
                                { value: "openai", label: tr.t("protocolOpenai") },
                            ]}
                            onChange={value => setDraft({ ...draft, protocol: value === "openai" ? "openai" : "anthropic" })}
                        />
                    </div>
                    <div>
                        <div className="text-xs text-fg-muted">{tr.t("baseUrl")}</div>
                        <ui.Input
                            className="mt-1"
                            size="md"
                            fullWidth
                            value={draft.baseUrl}
                            placeholder="https://api.anthropic.com"
                            onChange={event => setDraft({ ...draft, baseUrl: event.target.value })}
                        />
                        <div className="mt-1 text-2xs leading-4 text-fg-subtle">{tr.t("baseUrlHint")}</div>
                    </div>
                    <div>
                        <div className="text-xs text-fg-muted">{tr.t("model")}</div>
                        <ui.Input
                            className="mt-1"
                            size="md"
                            fullWidth
                            value={draft.model}
                            onChange={event => setDraft({ ...draft, model: event.target.value })}
                        />
                        <div className="mt-1 text-2xs leading-4 text-fg-subtle">{tr.t("modelHint")}</div>
                    </div>
                    <div className="flex min-w-0 flex-col gap-3 border-t border-edge pt-3">
                        <div className="flex min-w-0 items-center justify-between gap-3">
                            <div className="min-w-0">
                                <div className="text-xs text-fg">{tr.t("showThinking")}</div>
                                <div className="text-2xs leading-4 text-fg-subtle">{tr.t("showThinkingHint")}</div>
                            </div>
                            <ui.Switch
                                checked={showThinking}
                                onCheckedChange={setShowThinking}
                                aria-label={tr.t("showThinking")}
                            />
                        </div>
                        <div className="flex min-w-0 items-center justify-between gap-3">
                            <div className="min-w-0">
                                <div className="text-xs text-fg">{tr.t("collapseThinking")}</div>
                                <div className="text-2xs leading-4 text-fg-subtle">{tr.t("collapseThinkingHint")}</div>
                            </div>
                            <ui.Switch
                                checked={collapseThinking}
                                disabled={!showThinking}
                                onCheckedChange={setCollapseThinking}
                                aria-label={tr.t("collapseThinking")}
                            />
                        </div>
                    </div>
                    <div className="flex min-w-0 items-center justify-between gap-3 border-t border-edge pt-3">
                        <div className="min-w-0">
                            <div className="text-xs text-fg">{tr.t("credential")}</div>
                            <div className="text-2xs leading-4 text-fg-subtle">
                                {storedCredential ? tr.t("credentialSet") : tr.t("credentialUnset")}
                            </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                            {storedCredential ? (
                                <ui.Button variant="secondary" size="sm" disabled={credentialBusy} onClick={() => void removeCredential()}>
                                    {tr.t("credentialRemove")}
                                </ui.Button>
                            ) : null}
                            <ui.Button variant="secondary" size="sm" disabled={credentialBusy || !saved} onClick={() => void enterCredential()}>
                                {storedCredential ? tr.t("credentialReplace") : tr.t("credentialEnter")}
                            </ui.Button>
                        </div>
                    </div>
                    <div className="text-2xs leading-4 text-fg-subtle">{tr.t("storageNote")}</div>
                </div>
            </ui.ModalBody>
        </ui.Modal>
    );
}

/** When a conversation was last used, in the reader's own language. */
function formatUpdated(at: number, locale: string): string {
    return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(at);
}

type ListProps = {
    snapshot: SidechatSnapshot;
    tr: SidechatTranslator;
    onOpen: (id: string) => void;
    onDelete: (summary: SidechatSessionSummary) => void;
};

function SessionRow({ summary, active, running, tr, onOpen, onDelete }: {
    summary: SidechatSessionSummary;
    active: boolean;
    running: boolean;
    tr: SidechatTranslator;
    onOpen: (id: string) => void;
    onDelete: (summary: SidechatSessionSummary) => void;
}) {
    return (
        <li className="group flex min-w-0 items-center gap-1 rounded-md pr-1" data-sidechat-session={summary.id}>
            <button
                type="button"
                aria-current={active ? "true" : undefined}
                disabled={running}
                onClick={() => onOpen(summary.id)}
                className={"min-w-0 flex-1 rounded-md px-2 py-1.5 text-left hover:bg-fill disabled:cursor-not-allowed " + (active ? "bg-fill" : "")}
            >
                <span className="block truncate text-xs text-fg">{summary.title || tr.t("historyUntitled")}</span>
                <span className="block truncate text-2xs leading-4 text-fg-subtle">
                    {tr.t("historyUpdated", { time: formatUpdated(summary.updatedAt, tr.locale) })}
                </span>
            </button>
            <ui.IconButton
                size="sm"
                aria-label={tr.t("historyDelete")}
                data-tip={tr.t("historyDelete")}
                disabled={running}
                className="opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                onClick={() => onDelete(summary)}
            >
                <Trash2 className="h-3.5 w-3.5" />
            </ui.IconButton>
        </li>
    );
}

function ConversationList({ snapshot, tr, onOpen, onDelete }: ListProps) {
    if (snapshot.sessions.length === 0) {
        return <ui.Panel.EmptyState className="border-0" icon={<History className="h-5 w-5" />} title={tr.t("historyEmpty")} />;
    }
    return (
        <ul className="flex min-w-0 flex-col" aria-label={tr.t("history")}>
            {snapshot.sessions.map(summary => (
                <SessionRow
                    key={summary.id}
                    summary={summary}
                    active={summary.id === snapshot.activeId}
                    running={snapshot.running}
                    tr={tr}
                    onOpen={onOpen}
                    onDelete={onDelete}
                />
            ))}
        </ul>
    );
}

export function SidechatPanel({ app, session }: { app: PluginApp; session: SidechatSession }) {
    const tr = useSidechatTranslator(app);
    const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot);
    const [draft, setDraft] = useState("");
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [historyOpen, setHistoryOpen] = useState(false);
    const [pendingDelete, setPendingDelete] = useState<SidechatSessionSummary | null>(null);
    const scroller = useRef<HTMLDivElement | null>(null);
    const pinned = useRef(true);

    // Follow the conversation while the author is at the bottom, and leave it alone once they
    // have scrolled up to read something.
    useEffect(() => {
        const element = scroller.current;
        if (element && pinned.current) {
            element.scrollTop = element.scrollHeight;
        }
    }, [snapshot.entries]);

    const send = () => {
        const text = draft;
        if (text.trim() === "" || snapshot.running) {
            return;
        }
        setDraft("");
        void session.send(text);
    };
    const streaming = snapshot.entries.find(entry => entry.kind === "agent" && entry.view.state === "streaming");
    const settled = snapshot.entries.filter(entry => entry.kind === "user" || entry.view.state !== "streaming");
    const activeTitle = snapshot.sessions.find(summary => summary.id === snapshot.activeId)?.title ?? "";
    // A conversation gets its title from its first message, which is saved when the turn ends: until
    // then it has an id and no name. A blank one shows nothing here rather than repeating what the
    // empty state below it already says.
    const heading = snapshot.activeId ? activeTitle || tr.t("historyUntitled") : "";

    return (
        <ui.Panel.Root padded={false}>
            {/*
              * The dock's own header already names the panel, so this row names the conversation
              * instead. Repeating the panel title here read as two title bars stacked.
              */}
            <div className="flex items-center justify-between gap-2 border-b border-edge px-3 py-2">
                <div className={"min-w-0 truncate text-xs " + (snapshot.activeId ? "text-fg" : "text-fg-subtle")}>
                    {heading}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                    <ui.IconButton
                        size="sm"
                        aria-label={tr.t("history")}
                        data-tip={tr.t("history")}
                        aria-pressed={historyOpen}
                        className={historyOpen ? "bg-fill" : undefined}
                        onClick={() => setHistoryOpen(open => !open)}
                    >
                        <History className="h-3.5 w-3.5" />
                    </ui.IconButton>
                    <ui.IconButton
                        size="sm"
                        aria-label={tr.t("historyNew")}
                        data-tip={tr.t("historyNew")}
                        disabled={snapshot.running}
                        onClick={() => {
                            setHistoryOpen(false);
                            void session.startNew();
                        }}
                    >
                        <Plus className="h-3.5 w-3.5" />
                    </ui.IconButton>
                    <ui.IconButton size="sm" aria-label={tr.t("settings")} data-tip={tr.t("settings")} onClick={() => setSettingsOpen(true)}>
                        <Settings className="h-3.5 w-3.5" />
                    </ui.IconButton>
                </div>
            </div>

            {historyOpen ? (
                <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
                    <ConversationList
                        snapshot={snapshot}
                        tr={tr}
                        onOpen={id => {
                            setHistoryOpen(false);
                            void session.open(id);
                        }}
                        onDelete={setPendingDelete}
                    />
                </div>
            ) : (
                <div
                    ref={scroller}
                    className="min-h-0 flex-1 overflow-y-auto px-3 py-3"
                    onScroll={event => {
                        const element = event.currentTarget;
                        pinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < 24;
                    }}
                >
                    {!snapshot.ready ? (
                        <div className="flex h-full items-center justify-center text-fg-subtle">
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                        </div>
                    ) : snapshot.entries.length === 0 && !snapshot.error ? (
                        <ui.Panel.EmptyState
                            className="border-0"
                            icon={<WandSparkles className="h-5 w-5" />}
                            title={snapshot.configured ? tr.t("emptyTitle") : tr.t("notConfiguredTitle")}
                            description={snapshot.configured ? tr.t("emptyDescription") : tr.t("notConfiguredDescription")}
                            actions={snapshot.configured ? undefined : (
                                <ui.Button size="sm" variant="secondary" onClick={() => setSettingsOpen(true)}>{tr.t("configure")}</ui.Button>
                            )}
                        />
                    ) : (
                        <div className="flex min-w-0 flex-col gap-2">
                            {/*
                              * Only what is finished is announced: a reply arriving token by token would
                              * otherwise be read out word by word. The turn still being written is drawn
                              * right after it, with its own announcements off.
                              */}
                            <div role="log" aria-live="polite" aria-relevant="additions" aria-label={tr.t("transcriptAria")} className="flex min-w-0 flex-col gap-2 empty:hidden">
                                {settled.map(entry => (
                                    <Entry
                                        key={entry.kind === "user" ? entry.id : entry.view.id}
                                        entry={entry}
                                        tr={tr}
                                        showThinking={snapshot.showThinking}
                                        thinkingDefaultOpen={!snapshot.collapseThinking}
                                    />
                                ))}
                            </div>
                            {streaming && streaming.kind === "agent" ? (
                                <div aria-live="off" className="flex min-w-0 flex-col gap-2">
                                    <AgentTurn
                                        view={streaming.view}
                                        tr={tr}
                                        showThinking={snapshot.showThinking}
                                        thinkingDefaultOpen={!snapshot.collapseThinking}
                                        startedAt={snapshot.runStartedAt}
                                    />
                                </div>
                            ) : snapshot.running && snapshot.runStartedAt !== null ? (
                                <div aria-live="off">
                                    <ActivityRow tr={tr} activity="thinking" startedAt={snapshot.runStartedAt} />
                                </div>
                            ) : null}
                            {snapshot.error ? <Notice error={snapshot.error} tr={tr} /> : null}
                        </div>
                    )}
                </div>
            )}

            {historyOpen ? null : (
                <div className="border-t border-edge px-3 py-2">
                    {/*
                      * One box, not a stack of bars: the field and the row that acts on it share a
                      * border, so the composer reads as a single control. The model in use sits on
                      * the left because it is what the message will be sent to, and opens the
                      * provider settings; the two buttons on the right are the only actions.
                      */}
                    <div className="rounded-md border border-edge-strong bg-fill-subtle transition-colors focus-within:border-primary">
                        <textarea
                            rows={1}
                            value={draft}
                            placeholder={tr.t("composerPlaceholder")}
                            aria-label={tr.t("composerAria")}
                            onChange={event => setDraft(event.target.value)}
                            onKeyDown={event => {
                                // Enter belongs to the candidate window while an input method is
                                // composing, so a half-converted line is never sent.
                                const composing = event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229;
                                if (event.key === "Enter" && !event.shiftKey && !composing) {
                                    event.preventDefault();
                                    send();
                                }
                            }}
                            // Grows with the message up to a few lines, then scrolls. `field-sizing`
                            // is the browser's own measurement, so the box is right on the first
                            // paint rather than after an effect has run.
                            className="block max-h-32 w-full resize-none overflow-y-auto bg-transparent px-2.5 py-2 text-xs leading-5 text-fg placeholder:text-fg-subtle focus:outline-none [field-sizing:content]"
                        />
                        <div className="flex min-w-0 items-center justify-between gap-2 border-t border-edge px-1.5 py-1">
                            <ui.Button
                                variant="ghost"
                                size="sm"
                                className="min-w-0 px-1"
                                data-tip={tr.t("settingsTitle")}
                                onClick={() => setSettingsOpen(true)}
                            >
                                <span className="truncate text-2xs">
                                    {snapshot.configured ? snapshot.settings.model : tr.t("configure")}
                                </span>
                            </ui.Button>
                            <div className="flex shrink-0 items-center gap-1">
                                <ui.Button
                                    variant="ghost"
                                    size="sm"
                                    aria-pressed={snapshot.fullAccess}
                                    data-tip={tr.t("fullAccess")}
                                    className={snapshot.fullAccess ? "bg-primary/15 text-fg" : undefined}
                                    onClick={() => void session.setFullAccess(!snapshot.fullAccess)}
                                >
                                    <Zap className="h-3 w-3" aria-hidden />
                                    <span className="text-2xs">{tr.t("fullAccessShort")}</span>
                                </ui.Button>
                                {snapshot.running ? (
                                    <ui.IconButton
                                        variant="secondary"
                                        size="sm"
                                        aria-label={tr.t("stop")}
                                        data-tip={tr.t("stop")}
                                        onClick={() => session.stop()}
                                    >
                                        <Square className="h-3 w-3" aria-hidden />
                                    </ui.IconButton>
                                ) : (
                                    <ui.IconButton
                                        variant="primary"
                                        size="sm"
                                        aria-label={tr.t("send")}
                                        data-tip={tr.t("send")}
                                        disabled={!snapshot.configured || draft.trim() === ""}
                                        onClick={send}
                                    >
                                        <ArrowUp className="h-3.5 w-3.5" aria-hidden />
                                    </ui.IconButton>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {settingsOpen ? (
                <SettingsDialog session={session} snapshot={snapshot} tr={tr} onClose={() => setSettingsOpen(false)} />
            ) : null}

            <ui.ConfirmModal
                isOpen={pendingDelete !== null}
                onClose={() => setPendingDelete(null)}
                onConfirm={() => {
                    const target = pendingDelete;
                    setPendingDelete(null);
                    if (target) {
                        void session.remove(target.id);
                    }
                }}
                title={tr.t("historyDeleteTitle")}
                message={tr.t("historyDeleteMessage")}
                confirmText={tr.t("delete")}
                cancelText={tr.t("cancel")}
            />
        </ui.Panel.Root>
    );
}
