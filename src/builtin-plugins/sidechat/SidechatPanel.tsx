import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { ArrowUp, BookOpen, Check, ChevronDown, ChevronRight, CircleDashed, Clapperboard, Component, Eye, FileText, Hash, History, Image as ImageIcon, LayoutTemplate, Loader, Loader2, LoaderCircle, LoaderPinwheel, Package, Plus, Settings, ShieldAlert, Square, Trash2, UserRound, WandSparkles, Workflow, X } from "lucide-react";
import { ui, type PluginAgentApprovalRequest, type PluginAgentApprovalResponse, type PluginApp, type PluginReference, type PluginReferenceCandidate } from "narraleaf-studio/plugin";
import {
    MAX_MESSAGE_ATTACHMENTS,
    MAX_MESSAGE_IMAGES,
    MAX_MESSAGE_TEXT_CHARS,
    attachmentDataUrl,
    clipboardFiles,
    formatAttachmentSize,
    readAttachmentFile,
    type AttachmentError,
} from "./attachments";
import { Markdown } from "./markdown";
import { SIDECHAT_REASONING_LABEL_KEYS, useSidechatTranslator, type SidechatMessageKey, type SidechatTranslator } from "./messages";
import type { SidechatActivity, SidechatToolCall, SidechatTurnView } from "./conversation";
import type { SidechatSessionSummary } from "./history";
import {
    cacheHitPercent,
    type SidechatError,
    type SidechatModelConfig,
    type SidechatReasoningLevel,
    type SidechatUserAttachment,
    type SidechatUserReference,
} from "./providers";
import { SIDECHAT_DISPLAY_MODES, type SidechatDisplayMode, type SidechatEntry, type SidechatProviderConfig, type SidechatSession, type SidechatSnapshot } from "./session";
import { SettingsDialog } from "./SidechatSettings";
import { filterReferenceCandidates, mentionAt, referenceKey, SidechatReferenceStore } from "./references";

/**
 * The conversation, in the right dock.
 *
 * The panel draws a snapshot from {@link SidechatSession} and holds nothing else, so what it shows
 * is what the session says, including the outcome of every tool call, which comes from the host
 * and not from anything this component decides.
 *
 * What the author is told is kept to what they need to act: the state of a call, a failure in
 * words, and how much the conversation cost. For this built-in plugin, main draws a write question
 * as an approval card in this chat and waits for a one-time answer; main still owns the pending
 * write and only runs it when the answer is `allow`. Other plugins keep Studio's native window.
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
        : tool.state === "awaiting_approval"
            ? tr.t("toolAwaitingApproval")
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
                    : tool.state === "awaiting_approval"
                        ? <ShieldAlert className="h-3 w-3 text-warning" />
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

/** One write question from main. The card only collects the answer; main still owns the write. */
function ApprovalCard({
    approval,
    title,
    tr,
    onRespond,
}: {
    approval: PluginAgentApprovalRequest;
    title: string;
    tr: SidechatTranslator;
    onRespond: (response: PluginAgentApprovalResponse) => Promise<boolean>;
}) {
    const [mode, setMode] = useState<"actions" | "correct">("actions");
    const [correction, setCorrection] = useState("");
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState<"allowed" | "denied" | "corrected" | null>(null);
    const [failed, setFailed] = useState(false);

    const respond = async (decision: PluginAgentApprovalResponse["decision"], text?: string) => {
        if (busy || result !== null) {
            return;
        }
        setBusy(true);
        setFailed(false);
        const ok = await onRespond({
            approvalId: approval.approvalId,
            decision,
            ...(text !== undefined ? { correction: text } : {}),
        });
        setBusy(false);
        if (!ok) {
            setFailed(true);
            return;
        }
        setResult(decision === "allow" ? "allowed" : decision === "deny" ? "denied" : "corrected");
    };

    const resultLabel = result === "allowed"
        ? tr.t("allowedContinuing")
        : result === "denied"
            ? tr.t("denied")
            : result === "corrected"
                ? tr.t("correctionSent")
                : "";

    return (
        <div
            className="min-w-0 rounded-md border border-warning/40 bg-warning/5 p-2.5"
            data-sidechat-approval={approval.approvalId}
            aria-busy={busy}
        >
            <div className="flex min-w-0 items-start gap-2">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
                <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium text-fg">{tr.t("approvalTitle")}</div>
                    <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-2xs leading-4 text-fg-subtle">
                        <span className="text-fg-muted">{title}</span>
                        <span>{tr.t("approvalProject", { project: approval.project })}</span>
                    </div>
                    {approval.summary ? (
                        <div className="mt-1 break-words text-xs leading-5 text-fg">{approval.summary}</div>
                    ) : null}
                    {approval.detail ? (
                        <div className="mt-2">
                            <div className="mb-1 text-2xs text-fg-subtle">{tr.t("approvalProposed")}</div>
                            <pre
                                className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md border border-edge bg-fill-subtle px-2 py-1.5 font-mono text-2xs leading-4 text-fg"
                                tabIndex={0}
                            >
                                {approval.detail}
                            </pre>
                        </div>
                    ) : null}
                    {result ? (
                        <div
                            className={"mt-2 flex items-center gap-1.5 text-xs " + (result === "allowed" ? "text-success" : "text-fg-muted")}
                            role="status"
                            data-sidechat-approval-result={result}
                        >
                            {result === "allowed"
                                ? <Check className="h-3.5 w-3.5 shrink-0" aria-hidden />
                                : result === "denied"
                                    ? <X className="h-3.5 w-3.5 shrink-0" aria-hidden />
                                    : <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden />}
                            <span>{resultLabel}</span>
                        </div>
                    ) : mode === "correct" ? (
                        <div className="mt-2 flex min-w-0 flex-col gap-2">
                            <ui.TextArea
                                size="sm"
                                rows={3}
                                fullWidth
                                maxLength={4000}
                                value={correction}
                                placeholder={tr.t("correctionPlaceholder")}
                                aria-label={tr.t("correctionPlaceholder")}
                                onChange={event => setCorrection(event.target.value)}
                                autoFocus
                            />
                            <div className="flex items-center justify-end gap-1.5">
                                <ui.Button
                                    variant="ghost"
                                    size="sm"
                                    disabled={busy}
                                    onClick={() => {
                                        setMode("actions");
                                        setFailed(false);
                                    }}
                                >
                                    {tr.t("back")}
                                </ui.Button>
                                <ui.Button
                                    variant="primary"
                                    size="sm"
                                    disabled={busy || correction.trim() === ""}
                                    onClick={() => void respond("correct", correction.trim())}
                                >
                                    {tr.t("sendCorrection")}
                                </ui.Button>
                            </div>
                        </div>
                    ) : (
                        <div className="mt-2 flex flex-wrap items-center justify-end gap-1.5">
                            <ui.Button variant="secondary" size="sm" disabled={busy} onClick={() => void respond("deny")}>
                                {tr.t("deny")}
                            </ui.Button>
                            <ui.Button variant="secondary" size="sm" disabled={busy} onClick={() => setMode("correct")}>
                                {tr.t("correct")}
                            </ui.Button>
                            <ui.Button variant="primary" size="sm" disabled={busy} onClick={() => void respond("allow")}>
                                {tr.t("allow")}
                            </ui.Button>
                        </div>
                    )}
                    {failed ? (
                        <div className="mt-1 text-2xs leading-4 text-danger" role="status">
                            {tr.t("approvalFailed")}
                        </div>
                    ) : null}
                </div>
            </div>
        </div>
    );
}

/** The last visible stretch of streaming text, kept to one line. */
function previewLine(text: string, limit = 72): string {
    const line = text.replace(/\s+/g, " ").trim();
    if (line.length <= limit) {
        return line;
    }
    return `…${line.slice(-(limit - 1))}`;
}

/** What the closed process line says after the turn stops running. */
function finishedSummary(view: SidechatTurnView, tr: SidechatTranslator): string | null {
    if (view.state === "streaming") {
        return null;
    }
    if (view.tools.length > 0) {
        return tr.t("toolCallCount", { count: view.tools.length });
    }
    return view.state === "done" ? tr.t("completed") : null;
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
    startedAt = null,
    durationMs,
}: {
    text: string;
    tr: SidechatTranslator;
    defaultOpen: boolean;
    /** When the exchange being drawn started, while it is still running. */
    startedAt?: number | null;
    /** How long the exchange ran, once the turn has ended. */
    durationMs?: number;
}) {
    const [open, setOpen] = useState(defaultOpen);
    const seconds = useElapsedSeconds(startedAt) ?? (durationMs !== undefined ? Math.max(0, Math.floor(durationMs / 1000)) : null);
    const title = open
        ? tr.t("thinking")
        : tr.t("thinkingPreview", { preview: previewLine(text) });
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
                className="flex w-full min-w-0 items-center gap-1 rounded-md px-2 py-1 text-left text-2xs leading-4 text-fg-subtle hover:text-fg-muted"
            >
                {open
                    ? <ChevronDown className="h-3 w-3 shrink-0" aria-hidden />
                    : <ChevronRight className="h-3 w-3 shrink-0" aria-hidden />}
                <span className="min-w-0 flex-1 truncate">{title}</span>
                {seconds !== null ? (
                    <span className="shrink-0 tabular-nums" data-sidechat-thinking-elapsed="">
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

function toolPreview(tools: readonly SidechatToolCall[]): string {
    const active = [...tools].reverse().find(tool => tool.state === "running" || tool.state === "awaiting_approval");
    return (active ?? tools[tools.length - 1])?.title ?? "";
}

/** All tool calls of a folded step, with the latest one named on the closed header. */
function ToolCallsBlock({
    tools,
    tr,
    defaultOpen,
}: {
    tools: readonly SidechatToolCall[];
    tr: SidechatTranslator;
    defaultOpen: boolean;
}) {
    const [open, setOpen] = useState(defaultOpen);
    const title = open
        ? tr.t("toolCalls")
        : tr.t("toolsPreview", { preview: previewLine(toolPreview(tools), 64) });
    return (
        <div
            className="min-w-0 rounded-md border border-edge bg-fill-subtle"
            data-sidechat-tools=""
            data-sidechat-tools-open={open ? "true" : "false"}
        >
            <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen(value => !value)}
                className="flex w-full min-w-0 items-center gap-1 rounded-md px-2 py-1 text-left text-2xs leading-4 text-fg-subtle hover:text-fg-muted"
            >
                {open
                    ? <ChevronDown className="h-3 w-3 shrink-0" aria-hidden />
                    : <ChevronRight className="h-3 w-3 shrink-0" aria-hidden />}
                <span className="min-w-0 flex-1 truncate">{title}</span>
            </button>
            {open ? (
                <div className="flex min-w-0 flex-col gap-1.5 border-t border-edge px-2 py-1.5">
                    {tools.map(tool => <ToolRow key={tool.id} tool={tool} tr={tr} />)}
                </div>
            ) : null}
        </div>
    );
}

/** One completed turn summary above the answer. */
function TurnSummaryLine({ label, count }: { label: string; count: number }) {
    return (
        <div
            className="flex min-w-0 items-center text-2xs leading-4 text-fg-subtle"
            data-sidechat-turn-summary=""
            data-sidechat-tool-count={count}
        >
            <span className="min-w-0 truncate">{label}</span>
        </div>
    );
}

/** The compact list of resources a completed turn edited. */
function ModifiedItemsCard({ items, tr }: { items: readonly string[]; tr: SidechatTranslator }) {
    const [expanded, setExpanded] = useState(false);
    const visible = expanded ? items : items.slice(0, 3);
    const hidden = items.length - 3;
    return (
        <div
            className="min-w-0 overflow-hidden rounded-lg border border-edge bg-surface"
            data-sidechat-edits=""
            data-sidechat-edit-count={items.length}
        >
            <div className="flex min-w-0 items-center gap-2 px-2.5 py-2">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-fill-subtle text-fg-muted" aria-hidden>
                    <FileText className="h-3.5 w-3.5" />
                </span>
                <span className="min-w-0 truncate text-xs font-medium text-fg">
                    {tr.t("editedItems", { count: items.length })}
                </span>
            </div>
            <div className="border-t border-edge">
                {visible.map((item, index) => (
                    <div
                        key={`${item}:${index}`}
                        className="truncate border-t border-edge px-2.5 py-1.5 text-2xs text-fg-muted first:border-t-0"
                        data-tip={item}
                        data-sidechat-edited-item=""
                    >
                        {item}
                    </div>
                ))}
            </div>
            {items.length > 3 ? (
                <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => setExpanded(value => !value)}
                    className="flex w-full items-center gap-1 border-t border-edge px-2.5 py-1.5 text-left text-2xs text-fg-muted hover:bg-fill hover:text-fg focus:outline-none focus-visible:ring-1 focus-visible:ring-primary"
                >
                    <span>{expanded ? tr.t("showFewerItems") : tr.t("showMoreItems", { count: hidden })}</span>
                    <ChevronDown className={"h-3 w-3 shrink-0 transition-transform " + (expanded ? "rotate-180" : "")} aria-hidden />
                </button>
            ) : null}
        </div>
    );
}

/** One collapsed line in minimal mode; clicking it reveals the folded thinking and tool blocks. */
function MinimalProcess({
    view,
    tr,
    startedAt = null,
}: {
    view: SidechatTurnView;
    tr: SidechatTranslator;
    /** When the exchange being drawn started, while it is still running. */
    startedAt?: number | null;
}) {
    const [open, setOpen] = useState(false);
    const thinking = view.thinking.trim();
    const plainTools = view.tools.filter(tool => !(tool.state === "awaiting_approval" && tool.approval));
    const canExpand = thinking !== "" || plainTools.length > 0;
    const parts: string[] = [];
    if (thinking !== "") {
        parts.push(tr.t("thinkingPreview", { preview: previewLine(thinking, 56) }));
    }
    if (view.tools.length > 0) {
        parts.push(tr.t("toolCallCount", { count: view.tools.length }));
    }
    const finalSummary = finishedSummary(view, tr);
    const label = finalSummary ?? (parts.length > 0 ? parts.join(" · ") : tr.t(ACTIVITY_KEYS[view.activity]));
    return (
        <>
            {canExpand ? (
                <button
                    type="button"
                    aria-expanded={open}
                    data-sidechat-minimal=""
                    data-sidechat-minimal-open={open ? "true" : "false"}
                    onClick={() => setOpen(value => !value)}
                    className="flex w-full min-w-0 items-center gap-1 rounded-md px-1 py-1 text-left text-2xs leading-4 text-fg-subtle hover:bg-fill hover:text-fg-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-primary"
                >
                    <span className="min-w-0 flex-1 truncate">{label}</span>
                    {open
                        ? <ChevronDown className="h-3 w-3 shrink-0" aria-hidden />
                        : <ChevronRight className="h-3 w-3 shrink-0" aria-hidden />}
                </button>
            ) : (
                <div className="min-w-0 px-1 py-1 text-2xs leading-4 text-fg-subtle" data-sidechat-minimal="">
                    <span className="block truncate">{label}</span>
                </div>
            )}
            {open && canExpand ? (
                <div className="flex min-w-0 flex-col gap-2" data-sidechat-minimal-expanded="">
                    {thinking !== ""
                        ? (
                            <ThinkingBlock
                                text={view.thinking}
                                tr={tr}
                                defaultOpen={false}
                                startedAt={view.state === "streaming" ? startedAt : null}
                                durationMs={view.durationMs}
                            />
                        )
                        : null}
                    {plainTools.length > 0
                        ? <ToolCallsBlock tools={plainTools} tr={tr} defaultOpen={false} />
                        : null}
                </div>
            ) : null}
        </>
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
    displayMode,
    onRespondApproval,
    startedAt = null,
}: {
    view: SidechatTurnView;
    tr: SidechatTranslator;
    displayMode: SidechatDisplayMode;
    onRespondApproval: (response: PluginAgentApprovalResponse) => Promise<boolean>;
    /** When the exchange being drawn started; null for a turn that is not running. */
    startedAt?: number | null;
}) {
    // While a card is waiting for the author, the activity spinner would claim the model is still
    // calling a tool. The card itself is the state to read until an answer is sent.
    const approvalTools = view.tools.filter(tool => tool.state === "awaiting_approval" && tool.approval);
    const plainTools = view.tools.filter(tool => !(tool.state === "awaiting_approval" && tool.approval));
    const awaitingApproval = approvalTools.length > 0;
    const thinking = view.thinking.trim() !== "";
    const hasProcess = thinking || view.tools.length > 0;
    const finalSummary = finishedSummary(view, tr);
    const modified = Array.from(new Set(view.tools.flatMap(tool => tool.targets ?? [])));
    const approvalCards = approvalTools.map(tool => tool.approval ? (
        <ApprovalCard
            key={`${tool.id}:${tool.approval.approvalId}`}
            approval={tool.approval}
            title={tool.title}
            tr={tr}
            onRespond={onRespondApproval}
        />
    ) : null);
    return (
        <div className="flex min-w-0 flex-col gap-2" aria-busy={view.state === "streaming"} data-sidechat-turn-state={view.state} data-sidechat-display-mode={displayMode}>
            {displayMode === "detailed" ? (
                <>
                    {thinking ? (
                        <ThinkingBlock
                            text={view.thinking}
                            tr={tr}
                            defaultOpen
                            startedAt={view.state === "streaming" ? startedAt : null}
                            durationMs={view.durationMs}
                        />
                    ) : null}
                    {view.tools.map(tool => tool.state === "awaiting_approval" && tool.approval
                        ? (
                            <ApprovalCard
                                key={`${tool.id}:${tool.approval.approvalId}`}
                                approval={tool.approval}
                                title={tool.title}
                                tr={tr}
                                onRespond={onRespondApproval}
                            />
                        )
                        : <ToolRow key={tool.id} tool={tool} tr={tr} />)}
                </>
            ) : displayMode === "standard" ? (
                <>
                    {thinking ? (
                        <ThinkingBlock
                            text={view.thinking}
                            tr={tr}
                            defaultOpen={false}
                            startedAt={view.state === "streaming" ? startedAt : null}
                            durationMs={view.durationMs}
                        />
                    ) : null}
                    {approvalCards}
                    {plainTools.length > 0 ? <ToolCallsBlock tools={plainTools} tr={tr} defaultOpen={false} /> : null}
                </>
            ) : (
                <>
                    {view.state === "streaming" || hasProcess || finalSummary !== null
                        ? <MinimalProcess view={view} tr={tr} startedAt={startedAt} />
                        : null}
                    {approvalCards}
                </>
            )}
            {displayMode !== "minimal" && finalSummary !== null ? (
                <TurnSummaryLine label={finalSummary} count={view.tools.length} />
            ) : null}
            {view.state !== "streaming" && modified.length > 0 ? <ModifiedItemsCard items={modified} tr={tr} /> : null}
            {view.text ? <Markdown text={view.text} /> : null}
            {view.state === "streaming" && displayMode !== "minimal" && startedAt !== null && !awaitingApproval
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
    displayMode,
    onRespondApproval,
}: {
    entry: SidechatEntry;
    tr: SidechatTranslator;
    displayMode: SidechatDisplayMode;
    onRespondApproval: (response: PluginAgentApprovalResponse) => Promise<boolean>;
}) {
    if (entry.kind === "user") {
        const attachments = entry.attachments ?? [];
        const references = entry.references ?? [];
        return (
            <div className="min-w-0 rounded-md bg-fill-subtle px-2 py-1.5">
                {entry.text !== "" ? <Markdown text={entry.text} /> : null}
                {references.length > 0 ? <MessageReferences references={references} withTopMargin={entry.text !== ""} /> : null}
                {attachments.length > 0 ? <MessageAttachments attachments={attachments} tr={tr} withTopMargin={entry.text !== "" || references.length > 0} /> : null}
            </div>
        );
    }
    return (
        <AgentTurn
            view={entry.view}
            tr={tr}
            displayMode={displayMode}
            onRespondApproval={onRespondApproval}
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

const ATTACHMENT_ERROR_KEYS: Record<AttachmentError, SidechatMessageKey> = {
    unsupported: "attachmentUnsupported",
    too_large: "attachmentTooLarge",
    unreadable: "attachmentReadFailed",
    limit: "attachmentLimit",
    image_limit: "attachmentImageLimit",
    text_limit: "attachmentTextLimit",
};

type AttachmentNotice = { key: SidechatMessageKey; params: Record<string, string | number> };

function attachmentMeta(attachment: SidechatUserAttachment, tr: SidechatTranslator): string {
    const size = attachment.omitted ? tr.t("attachmentUnavailable") : formatAttachmentSize(attachment.size);
    return attachment.truncated ? `${size} · ${tr.t("attachmentTruncatedShort")}` : size;
}

/** A pending attachment in the composer; an image previews before it is sent. */
function ComposerAttachment({
    attachment,
    tr,
    onRemove,
}: {
    attachment: SidechatUserAttachment;
    tr: SidechatTranslator;
    onRemove: () => void;
}) {
    const removeLabel = tr.t("removeAttachment", { name: attachment.name });
    if (attachment.kind === "image" && !attachment.omitted && attachment.content !== "") {
        return (
            <div
                className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-edge bg-fill-subtle"
                data-sidechat-draft-attachment="image"
            >
                <img src={attachmentDataUrl(attachment)} alt={attachment.name} className="h-full w-full object-cover" />
                <button
                    type="button"
                    aria-label={removeLabel}
                    data-tip={removeLabel}
                    onClick={onRemove}
                    className="absolute right-0.5 top-0.5 grid h-4 w-4 place-items-center rounded-full border border-edge-strong bg-surface-overlay text-fg shadow-sm hover:bg-fill-strong focus:outline-none focus-visible:ring-1 focus-visible:ring-primary"
                >
                    <X className="h-2.5 w-2.5" aria-hidden />
                </button>
            </div>
        );
    }
    return (
        <div
            className="flex max-w-full min-w-0 items-center gap-1.5 rounded-lg border border-edge bg-fill-subtle px-2 py-1.5"
            data-sidechat-draft-attachment={attachment.kind}
        >
            <span className="shrink-0 text-fg-muted" aria-hidden>
                {attachment.kind === "image" ? <ImageIcon className="h-3.5 w-3.5" /> : <FileText className="h-3.5 w-3.5" />}
            </span>
            <span className="min-w-0">
                <span className="block max-w-44 truncate text-2xs text-fg">{attachment.name}</span>
                <span className="block text-2xs leading-4 text-fg-subtle">{attachmentMeta(attachment, tr)}</span>
            </span>
            <button
                type="button"
                aria-label={removeLabel}
                data-tip={removeLabel}
                onClick={onRemove}
                className="ml-0.5 grid h-5 w-5 shrink-0 place-items-center rounded text-fg-subtle hover:bg-fill hover:text-fg focus:outline-none focus-visible:ring-1 focus-visible:ring-primary"
            >
                <X className="h-3 w-3" aria-hidden />
            </button>
        </div>
    );
}

/** Attachments in a sent user message: images are shown whole, other files as chips. */
function MessageAttachments({
    attachments,
    tr,
    withTopMargin,
}: {
    attachments: readonly SidechatUserAttachment[];
    tr: SidechatTranslator;
    withTopMargin: boolean;
}) {
    return (
        <div
            className={"flex min-w-0 flex-wrap gap-1.5 " + (withTopMargin ? "mt-1.5" : "")}
            data-sidechat-user-attachments=""
        >
            {attachments.map((attachment, index) => {
                if (attachment.kind === "image" && !attachment.omitted && attachment.content !== "") {
                    return (
                        <img
                            key={`${attachment.name}:${index}`}
                            src={attachmentDataUrl(attachment)}
                            alt={attachment.name}
                            data-tip={attachment.name}
                            className="max-h-48 max-w-full rounded-md border border-edge object-contain"
                            data-sidechat-user-attachment="image"
                        />
                    );
                }
                return (
                    <div
                        key={`${attachment.name}:${index}`}
                        className="flex max-w-full min-w-0 items-center gap-1.5 rounded-md border border-edge bg-surface px-2 py-1.5 text-2xs"
                        data-sidechat-user-attachment={attachment.kind}
                    >
                        <span className="shrink-0 text-fg-muted" aria-hidden>
                            {attachment.kind === "image" ? <ImageIcon className="h-3.5 w-3.5" /> : <FileText className="h-3.5 w-3.5" />}
                        </span>
                        <span className="min-w-0">
                            <span className="block max-w-52 truncate text-fg">{attachment.name}</span>
                            <span className="block text-fg-subtle">{attachmentMeta(attachment, tr)}</span>
                        </span>
                    </div>
                );
            })}
        </div>
    );
}

const REFERENCE_KIND_KEYS: Record<PluginReference["kind"], SidechatMessageKey> = {
    story: "referenceKindStory",
    scene: "referenceKindScene",
    line: "referenceKindLine",
    surface: "referenceKindSurface",
    component: "referenceKindComponent",
    blueprint: "referenceKindBlueprint",
    character: "referenceKindCharacter",
    asset: "referenceKindAsset",
    text: "referenceKindText",
};

function referenceIcon(reference: Pick<PluginReference, "kind">) {
    switch (reference.kind) {
        case "story":
            return <BookOpen className="h-3.5 w-3.5" aria-hidden />;
        case "scene":
            return <Clapperboard className="h-3.5 w-3.5" aria-hidden />;
        case "line":
            return <Hash className="h-3.5 w-3.5" aria-hidden />;
        case "surface":
            return <LayoutTemplate className="h-3.5 w-3.5" aria-hidden />;
        case "component":
            return <Component className="h-3.5 w-3.5" aria-hidden />;
        case "blueprint":
            return <Workflow className="h-3.5 w-3.5" aria-hidden />;
        case "character":
            return <UserRound className="h-3.5 w-3.5" aria-hidden />;
        case "asset":
            return <Package className="h-3.5 w-3.5" aria-hidden />;
        case "text":
            return <FileText className="h-3.5 w-3.5" aria-hidden />;
    }
}

function referenceKindLabel(reference: PluginReference, tr: SidechatTranslator): string {
    return tr.t(REFERENCE_KIND_KEYS[reference.kind]);
}

/** One explicit or automatic reference in the composer: one line, icon + name + remove. */
function ComposerReference({
    reference,
    tr,
    onRemove,
}: {
    reference: PluginReference;
    tr: SidechatTranslator;
    onRemove: () => void;
}) {
    const removeLabel = tr.t("removeAttachment", { name: reference.name });
    return (
        <div
            className="flex max-w-full min-w-0 items-center gap-1 rounded-lg border border-edge bg-fill-subtle px-2 py-1.5"
            data-sidechat-draft-reference={reference.kind}
            title={reference.subtitle ? `${reference.name} · ${reference.subtitle}` : reference.name}
        >
            <span className="shrink-0 text-fg-muted" aria-hidden>
                {referenceIcon(reference)}
            </span>
            <span className="max-w-52 min-w-0 truncate whitespace-nowrap text-2xs text-fg">{reference.name}</span>
            <button
                type="button"
                aria-label={removeLabel}
                data-tip={removeLabel}
                onClick={onRemove}
                className="ml-0.5 grid h-5 w-5 shrink-0 place-items-center rounded text-fg-subtle hover:bg-fill hover:text-fg focus:outline-none focus-visible:ring-1 focus-visible:ring-primary"
            >
                <X className="h-3 w-3" aria-hidden />
            </button>
        </div>
    );
}

/** References in a sent user message: the same one-line chip, without a remove control. */
function MessageReferences({
    references,
    withTopMargin,
}: {
    references: readonly SidechatUserReference[];
    withTopMargin: boolean;
}) {
    return (
        <div
            className={"flex min-w-0 flex-wrap gap-1.5 " + (withTopMargin ? "mt-1.5" : "")}
            data-sidechat-user-references=""
        >
            {references.map((reference, index) => (
                <div
                    key={`${referenceKey(reference)}:${index}`}
                    className="flex max-w-full min-w-0 items-center gap-1 rounded-md border border-edge bg-surface px-2 py-1 text-2xs"
                    data-sidechat-user-reference={reference.kind}
                    title={reference.subtitle ? `${reference.name} · ${reference.subtitle}` : reference.name}
                >
                    <span className="shrink-0 text-fg-muted" aria-hidden>
                        {referenceIcon(reference)}
                    </span>
                    <span className="max-w-52 min-w-0 truncate whitespace-nowrap text-fg">{reference.name}</span>
                </div>
            ))}
        </div>
    );
}

function compactTokenCount(tokens: number): string {
    if (tokens >= 1_000_000) {
        return `${Number((tokens / 1_000_000).toFixed(1))}M`;
    }
    if (tokens >= 1_000) {
        const value = tokens / 1_000;
        return `${value >= 100 ? Math.round(value) : Number(value.toFixed(1))}K`;
    }
    return String(Math.max(0, Math.round(tokens)));
}

export type SidechatContextUsage = {
    /** Tokens placed in the window by the newest model turn: input plus output. */
    used: number;
    /** Input tokens reported for that turn, including cached reads. */
    input: number;
    /** Input tokens served from a provider cache. */
    cached: number;
    /** normalized cached / input hit rate, clamped to 100%. */
    cachePercent: number;
};

/** The newest model turn's window usage and cache hit rate. */
export function contextUsageOf(entries: readonly SidechatEntry[]): SidechatContextUsage {
    for (let index = entries.length - 1; index >= 0; index -= 1) {
        const entry = entries[index];
        if (entry.kind === "agent" && entry.view.usage) {
            const { input, output, cached } = entry.view.usage;
            return {
                used: input + output,
                input,
                cached,
                cachePercent: cacheHitPercent({ input, cached }),
            };
        }
    }
    return { used: 0, input: 0, cached: 0, cachePercent: 0 };
}

/** How many tokens the newest model turn put in the context window. */
export function contextTokensUsed(entries: readonly SidechatEntry[]): number {
    return contextUsageOf(entries).used;
}

function contextWindowLabel(
    tr: SidechatTranslator,
    used: number,
    limit: number,
    cachePercent: number,
): { label: string; percent: number; ratio: number } {
    const ratio = limit > 0 ? Math.max(0, used / limit) : 0;
    const percent = Math.round(ratio * 100);
    return {
        ratio,
        percent,
        label: tr.t("contextWindow", {
            used: compactTokenCount(used),
            limit: compactTokenCount(limit),
            percent,
            cache: cachePercent,
        }),
    };
}

/** The ring left of the model name: part of the context window in use. */
function ContextMeter({ used, limit, cachePercent, tr }: { used: number; limit: number; cachePercent: number; tr: SidechatTranslator }) {
    const { ratio, percent, label } = contextWindowLabel(tr, used, limit, cachePercent);
    const filled = Math.min(1, ratio);
    const radius = 5.5;
    const circumference = 2 * Math.PI * radius;
    const tone = ratio >= 0.9 ? "text-danger" : ratio >= 0.75 ? "text-warning" : "text-fg-subtle";
    return (
        <span
            className={"inline-flex shrink-0 " + tone}
            data-tip={label}
            role="img"
            aria-label={label}
            data-sidechat-context-used={used}
            data-sidechat-context-limit={limit}
            data-sidechat-context-percent={percent}
            data-sidechat-context-cache={cachePercent}
        >
            <svg viewBox="0 0 16 16" className="h-4 w-4 -rotate-90" aria-hidden>
                <circle cx="8" cy="8" r={radius} fill="none" stroke="currentColor" strokeWidth="2" opacity="0.22" />
                {filled > 0 ? (
                    <circle
                        cx="8"
                        cy="8"
                        r={radius}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeDasharray={`${circumference * filled} ${circumference}`}
                        strokeLinecap="round"
                    />
                ) : null}
            </svg>
        </span>
    );
}

function ContextUsageSummary({ used, limit, cachePercent, tr }: { used: number; limit: number; cachePercent: number; tr: SidechatTranslator }) {
    const total = Math.max(0, Math.round(limit));
    const current = Math.max(0, Math.round(used));
    const remaining = Math.max(0, total - current);
    const { percent, label } = contextWindowLabel(tr, current, total, cachePercent);
    return (
        <div
            className="mb-1 rounded-md border border-edge bg-fill-subtle px-2 py-1.5"
            data-sidechat-context-summary=""
            data-sidechat-context-total={total}
            data-sidechat-context-used={current}
            data-sidechat-context-remaining={remaining}
            data-sidechat-context-percent={percent}
            data-sidechat-context-cache={cachePercent}
        >
            <span className="block text-2xs leading-4 text-fg-muted">{label}</span>
        </div>
    );
}

type ModelEntry = {
    provider: SidechatProviderConfig;
    model: SidechatModelConfig;
    label: string;
};

function providerDisplayName(provider: SidechatProviderConfig, tr: SidechatTranslator): string {
    return provider.name.trim() || (provider.protocol === "anthropic" ? tr.t("protocolAnthropic") : tr.t("protocolOpenai"));
}

type HoveredModel = { providerId: string; modelId: string };
type ModelMenuPosition = { left: number; bottom: number; width: number; maxHeight: number };
type ReasoningFlyoutPosition = { left: number; top: number; width: number };

const REASONING_FLYOUT_CLOSE_MS = 180;

/**
 * The upward model menu, with a hover flyout for the hovered model's reasoning strength.
 *
 * The trigger carries the context ring, model name and current strength so the composer stays a
 * single compact row. Both menus are portaled to the document so a narrow dock or the panel's own
 * overflow cannot clip them. Moving from a model row into its flyout is held open briefly so the
 * pointer can cross the gap between the two panels.
 */
function ModelMenu({
    entries,
    activeProvider,
    activeModel,
    contextUsed,
    contextCachePercent,
    running,
    tr,
    onSelectModel,
    onSelectModelReasoning,
    onManage,
}: {
    entries: readonly ModelEntry[];
    activeProvider: SidechatProviderConfig;
    activeModel: SidechatModelConfig;
    contextUsed: number;
    contextCachePercent: number;
    running: boolean;
    tr: SidechatTranslator;
    onSelectModel: (providerId: string, modelId: string) => void;
    onSelectModelReasoning: (providerId: string, modelId: string, level: SidechatReasoningLevel) => void;
    onManage: () => void;
}) {
    const [open, setOpen] = useState(false);
    const [position, setPosition] = useState<ModelMenuPosition | null>(null);
    const [hovered, setHovered] = useState<HoveredModel | null>(null);
    const [flyout, setFlyout] = useState<ReasoningFlyoutPosition | null>(null);
    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const menuRef = useRef<HTMLDivElement | null>(null);
    const flyoutRef = useRef<HTMLDivElement | null>(null);
    const closeTimer = useRef<number | null>(null);

    const cancelFlyoutClose = () => {
        if (closeTimer.current !== null) {
            window.clearTimeout(closeTimer.current);
            closeTimer.current = null;
        }
    };

    const hideFlyout = () => {
        cancelFlyoutClose();
        setHovered(null);
        setFlyout(null);
    };

    const closeMenu = (restoreFocus = false) => {
        cancelFlyoutClose();
        setOpen(false);
        setHovered(null);
        setFlyout(null);
        if (restoreFocus) {
            triggerRef.current?.focus();
        }
    };

    const scheduleFlyoutClose = () => {
        cancelFlyoutClose();
        closeTimer.current = window.setTimeout(() => {
            closeTimer.current = null;
            setHovered(null);
            setFlyout(null);
        }, REASONING_FLYOUT_CLOSE_MS);
    };

    const showFlyout = (entry: ModelEntry, row: HTMLElement) => {
        cancelFlyoutClose();
        setHovered({ providerId: entry.provider.id, modelId: entry.model.id });
        const menu = menuRef.current;
        if (!menu) {
            return;
        }
        const menuRect = menu.getBoundingClientRect();
        const rowRect = row.getBoundingClientRect();
        const width = Math.max(176, Math.min(224, window.innerWidth - 16));
        const gap = 6;
        const toRight = menuRect.right + gap;
        const toLeft = menuRect.left - width - gap;
        const left = toRight + width <= window.innerWidth - 8 ? toRight : Math.max(8, toLeft);
        const estimatedHeight = 52 + Math.max(1, entry.model.reasoningLevels.length) * 34;
        const top = Math.max(8, Math.min(rowRect.top, window.innerHeight - estimatedHeight - 8));
        setFlyout({ left, top, width });
    };

    useLayoutEffect(() => {
        if (!open || running) {
            return;
        }
        const update = () => {
            const rect = triggerRef.current?.getBoundingClientRect();
            if (!rect) {
                return;
            }
            const width = Math.max(180, Math.min(288, window.innerWidth - 16));
            const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
            const bottom = Math.max(8, window.innerHeight - rect.top + 8);
            const maxHeight = Math.max(180, Math.min(520, rect.top - 16));
            setPosition({ left, bottom, width, maxHeight });
        };
        update();
        const closeOnResize = () => closeMenu();
        window.addEventListener("resize", closeOnResize);
        return () => window.removeEventListener("resize", closeOnResize);
    }, [open, running]);

    useEffect(() => () => {
        if (closeTimer.current !== null) {
            window.clearTimeout(closeTimer.current);
            closeTimer.current = null;
        }
    }, []);

    useEffect(() => {
        if (!open || running) {
            return;
        }
        const closeOutside = (event: PointerEvent) => {
            const target = event.target as Node | null;
            if (
                target
                && (
                    triggerRef.current?.contains(target)
                    || menuRef.current?.contains(target)
                    || flyoutRef.current?.contains(target)
                )
            ) {
                return;
            }
            closeMenu();
        };
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key !== "Escape") {
                return;
            }
            closeMenu(true);
        };
        const closeOnBlur = () => closeMenu();
        document.addEventListener("pointerdown", closeOutside, true);
        document.addEventListener("keydown", closeOnEscape);
        window.addEventListener("blur", closeOnBlur);
        return () => {
            document.removeEventListener("pointerdown", closeOutside, true);
            document.removeEventListener("keydown", closeOnEscape);
            window.removeEventListener("blur", closeOnBlur);
        };
    }, [open, running]);

    const groups: Array<{ provider: SidechatProviderConfig; models: ModelEntry[] }> = [];
    for (const entry of entries) {
        const last = groups[groups.length - 1];
        if (last?.provider.id === entry.provider.id) {
            last.models.push(entry);
        } else {
            groups.push({ provider: entry.provider, models: [entry] });
        }
    }
    const hoveredEntry = hovered
        ? entries.find(entry => entry.provider.id === hovered.providerId && entry.model.id === hovered.modelId) ?? null
        : null;

    return (
        <>
            <button
                ref={triggerRef}
                type="button"
                disabled={running}
                aria-label={tr.t("model")}
                aria-haspopup="menu"
                aria-expanded={open && !running}
                data-sidechat-model-menu=""
                onClick={() => {
                    if (open) {
                        closeMenu();
                    } else {
                        setOpen(true);
                    }
                }}
                className="flex min-w-0 items-center gap-1.5 rounded-full px-1.5 py-1 text-left text-xs text-fg transition-colors hover:bg-fill focus:outline-none focus-visible:ring-1 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50"
            >
                <ContextMeter used={contextUsed} limit={activeModel.contextLength} cachePercent={contextCachePercent} tr={tr} />
                <span className="min-w-0 truncate font-medium">{activeModel.name.trim() || activeModel.id}</span>
                {activeModel.reasoningLevels.length > 0 ? (
                    <span className="shrink-0 text-2xs text-fg-subtle" data-sidechat-reasoning-label="">
                        {tr.t(SIDECHAT_REASONING_LABEL_KEYS[activeModel.reasoningLevel])}
                    </span>
                ) : null}
            </button>
            {open && !running && position ? createPortal(
                <div
                    ref={menuRef}
                    role="menu"
                    aria-label={tr.t("model")}
                    data-sidechat-model-menu-panel=""
                    className="fixed z-[1000] flex flex-col overflow-hidden rounded-lg border border-edge-strong bg-surface-raised p-1.5 shadow-lg"
                    style={{ left: position.left, bottom: position.bottom, width: position.width, maxHeight: position.maxHeight }}
                    onFocus={cancelFlyoutClose}
                    onBlur={event => {
                        const next = event.relatedTarget as Node | null;
                        if (next && (menuRef.current?.contains(next) || flyoutRef.current?.contains(next))) {
                            return;
                        }
                        scheduleFlyoutClose();
                    }}
                >
                    <ContextUsageSummary used={contextUsed} limit={activeModel.contextLength} cachePercent={contextCachePercent} tr={tr} />
                    <div
                        className="min-h-0 flex-1 overflow-y-auto"
                        onScroll={() => {
                            if (hovered) {
                                hideFlyout();
                            }
                        }}
                    >
                        {groups.map(group => (
                            <div key={group.provider.id} className="pb-0.5">
                                <div className="truncate px-2 pb-1 pt-1.5 text-2xs text-fg-subtle">
                                    {providerDisplayName(group.provider, tr)}
                                </div>
                                {group.models.map(entry => {
                                    const active = entry.provider.id === activeProvider.id && entry.model.id === activeModel.id;
                                    const showingReasoning = hovered?.providerId === entry.provider.id && hovered.modelId === entry.model.id;
                                    return (
                                        <button
                                            key={`${entry.provider.id}:${entry.model.id}`}
                                            type="button"
                                            role="menuitemradio"
                                            aria-checked={active}
                                            aria-haspopup="menu"
                                            aria-expanded={showingReasoning}
                                            data-sidechat-model-option={entry.model.id}
                                            onClick={() => {
                                                onSelectModel(entry.provider.id, entry.model.id);
                                                closeMenu();
                                            }}
                                            onMouseEnter={event => showFlyout(entry, event.currentTarget)}
                                            onMouseLeave={scheduleFlyoutClose}
                                            onFocus={event => showFlyout(entry, event.currentTarget)}
                                            onBlur={scheduleFlyoutClose}
                                            className={"flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors focus:bg-fill focus:outline-none " + (active ? "bg-fill text-fg" : "text-fg-muted hover:bg-fill hover:text-fg")}
                                        >
                                            <span className="grid h-3.5 w-3.5 shrink-0 place-items-center text-primary" aria-hidden>
                                                {active ? <Check className="h-3 w-3" /> : null}
                                            </span>
                                            <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        ))}
                    </div>
                    <div className="mt-1 border-t border-edge pt-1">
                        <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                                closeMenu();
                                onManage();
                            }}
                            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-fg-muted transition-colors hover:bg-fill hover:text-fg focus:bg-fill focus:outline-none"
                        >
                            <Settings className="h-3.5 w-3.5 shrink-0" aria-hidden />
                            <span>{tr.t("manageModels")}</span>
                        </button>
                    </div>
                </div>,
                document.body,
            ) : null}
            {open && !running && flyout && hoveredEntry ? createPortal(
                <div
                    ref={flyoutRef}
                    role="menu"
                    aria-label={tr.t("reasoningLevel")}
                    data-sidechat-reasoning-flyout=""
                    data-sidechat-reasoning-for={`${hoveredEntry.provider.id}:${hoveredEntry.model.id}`}
                    className="fixed z-[1001] flex flex-col rounded-lg border border-edge-strong bg-surface-raised p-1.5 shadow-lg"
                    style={{ left: flyout.left, top: flyout.top, width: flyout.width }}
                    onMouseEnter={cancelFlyoutClose}
                    onMouseLeave={scheduleFlyoutClose}
                    onFocus={cancelFlyoutClose}
                    onBlur={event => {
                        const next = event.relatedTarget as Node | null;
                        if (!next || !event.currentTarget.contains(next)) {
                            scheduleFlyoutClose();
                        }
                    }}
                >
                    <div className="flex items-center justify-between gap-2 px-2 pb-1.5 pt-1">
                        <span className="min-w-0 flex-1 truncate text-2xs font-medium text-fg-muted">{tr.t("reasoningLevel")}</span>
                        <span className="min-w-0 max-w-[55%] truncate text-2xs text-fg-subtle">{hoveredEntry.label}</span>
                    </div>
                    <div role="group" aria-label={tr.t("reasoningLevel")} className="flex flex-col gap-0.5">
                        {hoveredEntry.model.reasoningLevels.map(level => {
                            const selected = hoveredEntry.model.reasoningLevel === level;
                            return (
                                <button
                                    key={level}
                                    type="button"
                                    role="menuitemradio"
                                    aria-checked={selected}
                                    disabled={running}
                                    data-sidechat-reasoning-option={level}
                                    onClick={() => {
                                        onSelectModelReasoning(hoveredEntry.provider.id, hoveredEntry.model.id, level);
                                        closeMenu();
                                    }}
                                    className={"flex min-h-8 w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors focus:bg-fill focus:outline-none disabled:cursor-not-allowed disabled:opacity-40 " + (selected ? "bg-fill text-fg" : "text-fg-muted hover:bg-fill hover:text-fg")}
                                >
                                    <span className="min-w-0 truncate">{tr.t(SIDECHAT_REASONING_LABEL_KEYS[level])}</span>
                                    {selected ? <Check className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden /> : null}
                                </button>
                            );
                        })}
                    </div>
                    {hoveredEntry.model.reasoningLevels.length === 0 ? (
                        <div className="px-2 pb-1 pt-1.5 text-2xs leading-4 text-fg-subtle">{tr.t("reasoningDisabledHint")}</div>
                    ) : null}
                </div>,
                document.body,
            ) : null}
        </>
    );
}

const DISPLAY_MODE_LABEL_KEYS: Record<SidechatDisplayMode, SidechatMessageKey> = {
    detailed: "displayDetailed",
    standard: "displayStandard",
    minimal: "displayMinimal",
};

const DISPLAY_MODE_HINT_KEYS: Record<SidechatDisplayMode, SidechatMessageKey> = {
    detailed: "displayDetailedHint",
    standard: "displayStandardHint",
    minimal: "displayMinimalHint",
};

type DisplayMenuPosition = { left: number; top: number; width: number; maxHeight: number };

/** The header's display-mode button and its three-choice popover. */
function DisplayMenu({
    value,
    disabled,
    tr,
    onChange,
}: {
    value: SidechatDisplayMode;
    disabled: boolean;
    tr: SidechatTranslator;
    onChange: (mode: SidechatDisplayMode) => void;
}) {
    const [open, setOpen] = useState(false);
    const [position, setPosition] = useState<DisplayMenuPosition | null>(null);
    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const menuRef = useRef<HTMLDivElement | null>(null);

    const close = (restoreFocus = false) => {
        setOpen(false);
        if (restoreFocus) {
            triggerRef.current?.focus();
        }
    };

    useLayoutEffect(() => {
        if (!open || disabled) {
            return;
        }
        const update = () => {
            const rect = triggerRef.current?.getBoundingClientRect();
            if (!rect) {
                return;
            }
            const width = Math.max(220, Math.min(272, window.innerWidth - 16));
            const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
            const top = Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 224));
            setPosition({ left, top, width, maxHeight: Math.max(160, window.innerHeight - top - 8) });
        };
        update();
        window.addEventListener("resize", update);
        return () => window.removeEventListener("resize", update);
    }, [open, disabled]);

    useEffect(() => {
        if (!open || disabled) {
            return;
        }
        const closeOutside = (event: PointerEvent) => {
            const target = event.target as Node | null;
            if (target && (triggerRef.current?.contains(target) || menuRef.current?.contains(target))) {
                return;
            }
            close();
        };
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key !== "Escape") {
                return;
            }
            event.stopPropagation();
            close(true);
        };
        const closeOnBlur = () => close();
        document.addEventListener("pointerdown", closeOutside, true);
        document.addEventListener("keydown", closeOnEscape);
        window.addEventListener("blur", closeOnBlur);
        return () => {
            document.removeEventListener("pointerdown", closeOutside, true);
            document.removeEventListener("keydown", closeOnEscape);
            window.removeEventListener("blur", closeOnBlur);
        };
    }, [open, disabled]);

    return (
        <>
            <ui.IconButton
                ref={triggerRef}
                size="sm"
                aria-label={tr.t("displaySettings")}
                data-tip={tr.t("displaySettings")}
                aria-haspopup="menu"
                aria-expanded={open && !disabled}
                disabled={disabled}
                className={open ? "bg-fill" : undefined}
                onClick={() => setOpen(previous => !previous)}
            >
                <Eye className="h-3.5 w-3.5" aria-hidden />
            </ui.IconButton>
            {open && !disabled && position ? createPortal(
                <div
                    ref={menuRef}
                    role="menu"
                    aria-label={tr.t("displaySettings")}
                    data-sidechat-display-menu=""
                    className="fixed z-[1000] flex flex-col overflow-y-auto rounded-lg border border-edge-strong bg-surface-raised p-1.5 shadow-lg"
                    style={position}
                >
                    <div className="px-2 pb-1 pt-1 text-2xs font-medium text-fg-muted">
                        {tr.t("displaySettings")}
                    </div>
                    {SIDECHAT_DISPLAY_MODES.map(mode => {
                        const active = mode === value;
                        return (
                            <button
                                key={mode}
                                type="button"
                                role="menuitemradio"
                                aria-checked={active}
                                data-sidechat-display-option={mode}
                                onClick={() => {
                                    onChange(mode);
                                    close(true);
                                }}
                                className={"flex w-full min-w-0 items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors focus:bg-fill focus:outline-none " + (active ? "bg-fill text-fg" : "text-fg-muted hover:bg-fill hover:text-fg")}
                            >
                                <span className="mt-0.5 grid h-3.5 w-3.5 shrink-0 place-items-center text-primary" aria-hidden>
                                    {active ? <Check className="h-3 w-3" /> : null}
                                </span>
                                <span className="min-w-0 flex-1">
                                    <span className="block text-xs font-medium">{tr.t(DISPLAY_MODE_LABEL_KEYS[mode])}</span>
                                    <span className="block text-2xs leading-4 text-fg-subtle">{tr.t(DISPLAY_MODE_HINT_KEYS[mode])}</span>
                                </span>
                            </button>
                        );
                    })}
                </div>,
                document.body,
            ) : null}
        </>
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

export function SidechatPanel({
    app,
    session,
    references,
}: {
    app: PluginApp;
    session: SidechatSession;
    references: SidechatReferenceStore;
}) {
    const tr = useSidechatTranslator(app);
    const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot);
    const referenceSnapshot = useSyncExternalStore(references.subscribe, references.getSnapshot);

    // Read stored state only after the panel is first opened. Repeated mounts are harmless because
    // the session keeps its first load promise.
    useEffect(() => {
        void session.load();
    }, [session]);

    const [draft, setDraft] = useState("");
    const [attachments, setAttachments] = useState<SidechatUserAttachment[]>([]);
    const [attachmentBusy, setAttachmentBusy] = useState(false);
    const [attachmentError, setAttachmentError] = useState<AttachmentNotice | null>(null);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [historyOpen, setHistoryOpen] = useState(false);
    const [pendingDelete, setPendingDelete] = useState<SidechatSessionSummary | null>(null);
    const [permissionBusy, setPermissionBusy] = useState(false);
    const [caret, setCaret] = useState(0);
    const [mentionIndex, setMentionIndex] = useState(0);
    const [mentionDismissed, setMentionDismissed] = useState(false);
    const [referenceCandidates, setReferenceCandidates] = useState<PluginReferenceCandidate[]>([]);
    const [referenceCandidatesLoading, setReferenceCandidatesLoading] = useState(false);
    const fileInput = useRef<HTMLInputElement | null>(null);
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    const referencePickerRef = useRef<HTMLDivElement | null>(null);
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

    const mention = mentionDismissed ? null : mentionAt(draft, caret);
    const mentionOpen = mention !== null;
    const mentionQuery = mention?.query ?? "";
    const filteredReferenceCandidates = useMemo(
        () => filterReferenceCandidates(referenceCandidates, mentionQuery),
        [referenceCandidates, mentionQuery],
    );
    const activeCandidateIndex = filteredReferenceCandidates.length === 0
        ? 0
        : Math.min(mentionIndex, filteredReferenceCandidates.length - 1);
    const selectedCandidate = filteredReferenceCandidates[activeCandidateIndex];

    // Refresh the catalogue when the picker opens, so a story or asset created since the panel was
    // mounted is offered without the author reopening the panel.
    useEffect(() => {
        if (!mentionOpen) {
            return;
        }
        let cancelled = false;
        setReferenceCandidatesLoading(true);
        let request: Promise<PluginReferenceCandidate[]>;
        try {
            request = app.services.references.list();
        } catch {
            request = Promise.resolve([]);
        }
        void request
            .then(items => {
                if (!cancelled) {
                    setReferenceCandidates(items);
                }
            })
            .catch(() => {
                if (!cancelled) {
                    setReferenceCandidates([]);
                }
            })
            .finally(() => {
                if (!cancelled) {
                    setReferenceCandidatesLoading(false);
                }
            });
        return () => {
            cancelled = true;
        };
    }, [app, mentionOpen]);

    useEffect(() => {
        setMentionIndex(0);
    }, [mentionQuery]);

    // Keep the highlighted candidate in view when the author walks the list with the arrow keys.
    useEffect(() => {
        if (!mentionOpen) {
            return;
        }
        const active = referencePickerRef.current?.querySelector<HTMLElement>('[data-sidechat-reference-candidate-active="true"]');
        active?.scrollIntoView?.({ block: "nearest" });
    }, [mentionOpen, activeCandidateIndex, filteredReferenceCandidates.length]);

    const selectReference = (candidate: PluginReferenceCandidate) => {
        if (!mention) {
            return;
        }
        const { key: _key, ...reference } = candidate;
        const before = draft.slice(0, mention.start);
        const after = draft.slice(mention.end);
        const nextDraft = before + after;
        const nextCaret = before.length;
        references.add(reference);
        setDraft(nextDraft);
        setCaret(nextCaret);
        setMentionDismissed(false);
        const focus = () => {
            const element = textareaRef.current;
            if (!element) {
                return;
            }
            element.focus();
            element.setSelectionRange(nextCaret, nextCaret);
        };
        if (typeof requestAnimationFrame === "function") {
            requestAnimationFrame(focus);
        } else {
            setTimeout(focus, 0);
        }
    };

    const send = () => {
        const text = draft;
        const files = attachments;
        const quoted = referenceSnapshot.visible;
        if (
            snapshot.running
            || attachmentBusy
            || !snapshot.configured
            || (text.trim() === "" && files.length === 0 && quoted.length === 0)
        ) {
            return;
        }
        setDraft("");
        setCaret(0);
        setAttachments([]);
        setAttachmentError(null);
        setMentionDismissed(false);
        references.clearManual();
        void session.send(text, files, quoted);
    };

    const addFiles = async (files: readonly File[]) => {
        if (snapshot.running || attachmentBusy || files.length === 0) {
            return;
        }
        setAttachmentBusy(true);
        setAttachmentError(null);
        const next = [...attachments];
        let images = next.filter(attachment => attachment.kind === "image").length;
        let textChars = next
            .filter(attachment => attachment.kind === "file")
            .reduce((count, attachment) => count + attachment.content.length, 0);
        let error: AttachmentNotice | null = null;
        try {
            for (const [index, file] of files.entries()) {
                if (next.length >= MAX_MESSAGE_ATTACHMENTS) {
                    error = { key: "attachmentLimit", params: { count: MAX_MESSAGE_ATTACHMENTS } };
                    break;
                }
                const result = await readAttachmentFile(file, index);
                if (!result.ok) {
                    error = { key: ATTACHMENT_ERROR_KEYS[result.error], params: { name: result.name } };
                    continue;
                }
                const attachment = result.attachment;
                if (attachment.kind === "image") {
                    if (images >= MAX_MESSAGE_IMAGES) {
                        error = { key: "attachmentImageLimit", params: { count: MAX_MESSAGE_IMAGES } };
                        continue;
                    }
                    images += 1;
                } else {
                    if (textChars + attachment.content.length > MAX_MESSAGE_TEXT_CHARS) {
                        error = { key: "attachmentTextLimit", params: { count: MAX_MESSAGE_TEXT_CHARS } };
                        continue;
                    }
                    textChars += attachment.content.length;
                }
                next.push(attachment);
            }
            setAttachments(next);
        } finally {
            setAttachmentError(error);
            setAttachmentBusy(false);
        }
    };

    const removeAttachment = (index: number) => {
        setAttachments(previous => previous.filter((_, position) => position !== index));
        setAttachmentError(null);
    };

    const removeReference = (reference: PluginReference) => {
        const key = referenceKey(reference);
        const active = referenceSnapshot.active;
        if (active && !referenceSnapshot.activeDismissed && referenceKey(active) === key) {
            references.dismissActive();
        }
        // A reference can be both the automatic chip and an explicit one; removing the chip
        // removes it from both lists for now.
        references.remove(key);
    };

    const streaming = snapshot.entries.find(entry => entry.kind === "agent" && entry.view.state === "streaming");
    const settled = snapshot.entries.filter(entry => entry.kind === "user" || entry.view.state !== "streaming");
    const activeTitle = snapshot.sessions.find(summary => summary.id === snapshot.activeId)?.title ?? "";
    const activeProvider = snapshot.settings.providers.find(provider => provider.id === snapshot.settings.activeProviderId);
    const activeModel = activeProvider?.models.find(model => model.id === snapshot.settings.activeModelId);
    const modelEntries: ModelEntry[] = snapshot.settings.providers.flatMap(provider => provider.models.map(model => ({
        provider,
        model,
        label: model.name.trim() || model.id,
    })));
    const contextUsage = contextUsageOf(snapshot.entries);
    const contextUsed = contextUsage.used;
    const imageInputUnsupported = activeModel !== undefined
        && !activeModel.supportsImage
        && attachments.some(attachment => attachment.kind === "image");
    const respondApproval = (response: PluginAgentApprovalResponse) => session.respondApproval(response);
    const changePermission = async (value: string) => {
        const full = value === "full";
        if (!snapshot.ready || full === snapshot.fullAccess || permissionBusy) {
            return;
        }
        setPermissionBusy(true);
        try {
            await session.setFullAccess(full);
        } finally {
            setPermissionBusy(false);
        }
    };
    // A conversation gets its title from its first message, which is saved when the turn ends: until
    // then it has an id and no name. A new conversation shows its label rather than leaving the
    // heading blank.
    const heading = snapshot.activeId ? activeTitle || tr.t("historyUntitled") : tr.t("historyNew");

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
                    <ui.IconButton
                        size="sm"
                        aria-label={tr.t("settings")}
                        data-tip={tr.t("settings")}
                        disabled={!snapshot.ready}
                        onClick={() => {
                            if (snapshot.ready) {
                                setSettingsOpen(true);
                            }
                        }}
                    >
                        <Settings className="h-3.5 w-3.5" />
                    </ui.IconButton>
                    <DisplayMenu
                        value={snapshot.displayMode}
                        disabled={!snapshot.ready}
                        tr={tr}
                        onChange={mode => {
                            void session.savePreferences({ displayMode: mode });
                        }}
                    />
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
                            className="h-full border-0"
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
                                        key={entry.kind === "user" ? entry.id : `${entry.view.id}:${snapshot.displayMode}`}
                                        entry={entry}
                                        tr={tr}
                                        displayMode={snapshot.displayMode}
                                        onRespondApproval={respondApproval}
                                    />
                                ))}
                            </div>
                            {streaming && streaming.kind === "agent" ? (
                                <div aria-live="off" className="flex min-w-0 flex-col gap-2">
                                    <AgentTurn
                                        key={snapshot.displayMode}
                                        view={streaming.view}
                                        tr={tr}
                                        displayMode={snapshot.displayMode}
                                        onRespondApproval={respondApproval}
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
                <div className="px-3 py-2">
                    {/* One rounded box like the reference composer: attachments and text above, the
                      * permission and model controls below, and every menu opening upward. */}
                    <div className="relative rounded-2xl border border-edge-strong bg-surface shadow-sm transition-colors focus-within:border-primary/60">
                        {mentionOpen ? (
                            <div
                                ref={referencePickerRef}
                                id="sidechat-reference-picker"
                                role="listbox"
                                aria-label={tr.t("referencePickerAria")}
                                data-sidechat-reference-picker=""
                                className="absolute inset-x-0 bottom-full z-30 mb-1.5 flex max-h-64 min-w-0 flex-col overflow-y-auto rounded-xl border border-edge-strong bg-surface-raised p-1 shadow-lg"
                            >
                                {referenceCandidatesLoading && referenceCandidates.length === 0 ? (
                                    <div className="flex items-center gap-1.5 px-2 py-2 text-2xs text-fg-subtle" role="status">
                                        <Loader2 className="h-3 w-3 shrink-0 animate-spin" aria-hidden />
                                        <span>{tr.t("referencePickerLoading")}</span>
                                    </div>
                                ) : filteredReferenceCandidates.length === 0 ? (
                                    <div className="px-2 py-2 text-2xs text-fg-subtle" data-sidechat-reference-empty="">
                                        {tr.t("referenceNoMatches")}
                                    </div>
                                ) : filteredReferenceCandidates.map((candidate, index) => {
                                    const selected = index === activeCandidateIndex;
                                    return (
                                        <button
                                            key={candidate.key}
                                            id={`sidechat-reference-option-${index}`}
                                            type="button"
                                            role="option"
                                            aria-selected={selected}
                                            data-sidechat-reference-candidate={candidate.kind}
                                            data-sidechat-reference-candidate-active={selected ? "true" : undefined}
                                            onMouseDown={event => event.preventDefault()}
                                            onMouseEnter={() => setMentionIndex(index)}
                                            onClick={() => selectReference(candidate)}
                                            className={[
                                                "flex min-w-0 shrink-0 items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors focus:outline-none",
                                                selected ? "bg-fill text-fg" : "text-fg-muted hover:bg-fill hover:text-fg",
                                            ].join(" ")}
                                        >
                                            <span className="shrink-0 text-fg-muted" aria-hidden>
                                                {referenceIcon(candidate)}
                                            </span>
                                            <span className="min-w-0 flex-1 truncate text-xs">{candidate.name}</span>
                                            <span className="max-w-[45%] shrink-0 truncate text-2xs text-fg-subtle">
                                                {candidate.subtitle
                                                    ? `${referenceKindLabel(candidate, tr)} · ${candidate.subtitle}`
                                                    : referenceKindLabel(candidate, tr)}
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                        ) : null}
                        {referenceSnapshot.visible.length > 0 || attachments.length > 0 || attachmentError !== null || imageInputUnsupported ? (
                            <div className="flex min-w-0 flex-col gap-1.5 px-3 pt-3">
                                {referenceSnapshot.visible.length > 0 || attachments.length > 0 ? (
                                    <div className="flex min-w-0 flex-wrap gap-2" data-sidechat-draft-attachments="">
                                        {referenceSnapshot.visible.map(reference => (
                                            <ComposerReference
                                                key={referenceKey(reference)}
                                                reference={reference}
                                                tr={tr}
                                                onRemove={() => removeReference(reference)}
                                            />
                                        ))}
                                        {attachments.map((attachment, index) => (
                                            <ComposerAttachment
                                                key={`${attachment.name}:${index}`}
                                                attachment={attachment}
                                                tr={tr}
                                                onRemove={() => removeAttachment(index)}
                                            />
                                        ))}
                                    </div>
                                ) : null}
                                {imageInputUnsupported ? (
                                    <div className="text-2xs leading-4 text-warning" data-sidechat-image-warning="">
                                        {tr.t("imageInputUnsupportedHint")}
                                    </div>
                                ) : null}
                                {attachmentError ? (
                                    <div
                                        className="text-2xs leading-4 text-danger"
                                        role="alert"
                                        data-sidechat-attachment-error={attachmentError.key}
                                    >
                                        {tr.t(attachmentError.key, attachmentError.params)}
                                    </div>
                                ) : null}
                            </div>
                        ) : null}
                        <textarea
                            ref={textareaRef}
                            rows={1}
                            value={draft}
                            placeholder={tr.t("composerPlaceholder")}
                            aria-label={tr.t("composerAria")}
                            aria-controls={mentionOpen ? "sidechat-reference-picker" : undefined}
                            aria-activedescendant={mentionOpen && selectedCandidate ? `sidechat-reference-option-${activeCandidateIndex}` : undefined}
                            onChange={event => {
                                setDraft(event.target.value);
                                setCaret(event.target.selectionStart ?? event.target.value.length);
                                setMentionDismissed(false);
                            }}
                            onClick={event => setCaret(event.currentTarget.selectionStart ?? event.currentTarget.value.length)}
                            onSelect={event => setCaret(event.currentTarget.selectionStart ?? event.currentTarget.value.length)}
                            onPaste={event => {
                                const files = clipboardFiles(event.clipboardData);
                                if (files.length === 0 || snapshot.running || attachmentBusy) {
                                    return;
                                }
                                // A pasted screenshot or file is an attachment, not text in the box.
                                event.preventDefault();
                                void addFiles(files);
                            }}
                            onKeyDown={event => {
                                // Enter belongs to the candidate window while an input method is
                                // composing, so a half-converted line is never sent.
                                const composing = event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229;
                                if (mentionOpen && !composing) {
                                    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                                        if (filteredReferenceCandidates.length > 0) {
                                            event.preventDefault();
                                            const delta = event.key === "ArrowDown" ? 1 : -1;
                                            setMentionIndex(current =>
                                                (Math.min(current, filteredReferenceCandidates.length - 1) + delta + filteredReferenceCandidates.length)
                                                % filteredReferenceCandidates.length);
                                        }
                                        return;
                                    }
                                    if (event.key === "Escape") {
                                        event.preventDefault();
                                        setMentionDismissed(true);
                                        return;
                                    }
                                    if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab") {
                                        if (selectedCandidate) {
                                            event.preventDefault();
                                            selectReference(selectedCandidate);
                                            return;
                                        }
                                        if (event.key === "Tab") {
                                            return;
                                        }
                                    }
                                }
                                if (event.key === "Enter" && !event.shiftKey && !composing) {
                                    event.preventDefault();
                                    send();
                                }
                            }}
                            // Grows with the message up to a few lines, then scrolls. `field-sizing`
                            // is the browser's own measurement, so the box is right on the first
                            // paint rather than after an effect has run.
                            className="block max-h-40 min-h-10 w-full resize-none overflow-y-auto bg-transparent px-3.5 pb-1 pt-3 text-xs leading-5 text-fg placeholder:text-fg-subtle focus:outline-none [field-sizing:content]"
                        />
                        <div className="flex min-w-0 items-center gap-1.5 px-2.5 pb-2.5">
                            <input
                                ref={fileInput}
                                type="file"
                                multiple
                                className="hidden"
                                aria-hidden="true"
                                tabIndex={-1}
                                onChange={event => {
                                    const files = event.currentTarget.files ? Array.from(event.currentTarget.files) : [];
                                    event.currentTarget.value = "";
                                    if (files.length > 0) {
                                        void addFiles(files);
                                    }
                                }}
                            />
                            <ui.IconButton
                                variant="ghost"
                                size="sm"
                                className="shrink-0"
                                aria-label={tr.t("attachFiles")}
                                data-tip={tr.t("attachFiles")}
                                disabled={snapshot.running || attachmentBusy}
                                onClick={() => fileInput.current?.click()}
                            >
                                {attachmentBusy
                                    ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                                    : <Plus className="h-4 w-4" aria-hidden />}
                            </ui.IconButton>
                            <ui.Select
                                className="min-w-0 max-w-40 shrink"
                                variant="ghost"
                                size="sm"
                                menuPlacement="above"
                                portalMenu
                                ariaLabel={tr.t("permission")}
                                value={snapshot.fullAccess ? "full" : "ask"}
                                disabled={!snapshot.ready || snapshot.running || permissionBusy}
                                options={[
                                    { value: "ask", label: tr.t("permissionAsk") },
                                    { value: "full", label: tr.t("permissionFull") },
                                ]}
                                onChange={value => {
                                    if (typeof value === "string") {
                                        void changePermission(value);
                                    }
                                }}
                            />
                            <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-1 pl-1">
                                {activeProvider && activeModel && modelEntries.length > 0 ? (
                                    <ModelMenu
                                        entries={modelEntries}
                                        activeProvider={activeProvider}
                                        activeModel={activeModel}
                                        contextUsed={contextUsed}
                                        contextCachePercent={contextUsage.cachePercent}
                                        running={snapshot.running}
                                        tr={tr}
                                        onSelectModel={(providerId, modelId) => {
                                            void session.setActiveModel(providerId, modelId);
                                        }}
                                        onSelectModelReasoning={(providerId, modelId, level) => {
                                            void session.setModelSelection(providerId, modelId, level);
                                        }}
                                        onManage={() => {
                                            if (snapshot.ready) {
                                                setSettingsOpen(true);
                                            }
                                        }}
                                    />
                                ) : (
                                    <ui.Button
                                        variant="ghost"
                                        size="sm"
                                        className="min-w-0 justify-start px-1.5"
                                        data-tip={tr.t("settingsTitle")}
                                        disabled={!snapshot.ready}
                                        onClick={() => {
                                            if (snapshot.ready) {
                                                setSettingsOpen(true);
                                            }
                                        }}
                                    >
                                        <WandSparkles className="h-3 w-3 shrink-0" aria-hidden />
                                        <span className="truncate text-2xs">{tr.t("configure")}</span>
                                    </ui.Button>
                                )}
                                {snapshot.running ? (
                                    <ui.IconButton
                                        variant="secondary"
                                        size="sm"
                                        className="shrink-0 rounded-full"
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
                                        className="shrink-0 rounded-full"
                                        aria-label={tr.t("send")}
                                        data-tip={tr.t("send")}
                                        disabled={!snapshot.configured || attachmentBusy || (draft.trim() === "" && attachments.length === 0 && referenceSnapshot.visible.length === 0)}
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

            {settingsOpen && snapshot.ready ? (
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
