import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CaseSensitive, Regex, Replace, WholeWord } from "lucide-react";
import { useWorkspace } from "../../context";
import { useRegistry } from "../../registry";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils/cn";
import { ToolbarButton } from "@/lib/components/elements/ToolbarButton";
import { CONTROL_SIZE_CLASS } from "@/lib/components/elements/controlSize";
import { TooltipGroup } from "@/lib/tooltip";
import { useFreezeGuard } from "@/apps/workspace/components/ui/freezeGuard";
import { useTextFieldUndo } from "@/apps/workspace/hooks/useTextFieldUndo";
import { useShortcutLabels } from "@/apps/workspace/hooks/useShortcutLabels";
import { Services } from "@/lib/workspace/services/services";
import type { UIService } from "@/lib/workspace/services/core/UIService";
import type { StoryService } from "@/lib/workspace/services/story/StoryService";
import { SearchService } from "@/lib/workspace/services/search/SearchService";
import { parseSearchQuery } from "@/lib/workspace/services/search/searchIndexModel";
import type { ParsedSearchQuery, SearchGroup, SearchGroupResult } from "@/lib/workspace/services/search/searchIndexModel";
import { compileMatcher, type CompiledMatcher } from "@/lib/workspace/services/search/textMatcher";
import {
    applyStoryReplace,
    planForEdit,
    planStoryReplace,
    type ReplacePlan,
    type StoryReplaceEdit,
} from "@/lib/workspace/services/search/storyReplace";
import { segmentPlainText } from "@/apps/workspace/modules/story/scene-editor/storyFindReplace";
import type { TranslationKey } from "@shared/i18n";
import type { WorkspaceContext } from "@/lib/workspace/services/services";
import { SearchBox } from "../assets/components/SearchBox";
import { jumpToSearchTarget } from "./searchJump";
import { SEARCH_FOCUS_REQUEST_EVENT, consumeSearchFocusRequest } from "./searchFocusRequest";

const QUERY_DEBOUNCE_MS = 150;

/** The undo step a replace leaves behind, whether it swept the project or rewrote one row. */
const REPLACE_HISTORY_LABEL = { key: "workspace.history.entry.replaceText" as TranslationKey };

/**
 * An option that is ON, in the accent rather than `ToolbarButton`'s neutral fill - the same
 * treatment the scene find bar gives the same three switches, so they read as one control set.
 */
const ACTIVE_TOGGLE_CLASS = "bg-primary/15 text-primary";

type PlannedReplace = {
    value: ReplacePlan;
    context: WorkspaceContext;
    parsed: ParsedSearchQuery;
    matcher: CompiledMatcher;
    replacement: string;
    results: SearchGroupResult[];
    nonce: number;
};

export const SEARCH_GROUP_TITLE_KEYS: Record<SearchGroup, TranslationKey> = {
    scene: "workspace.shell.search.groups.scene" as TranslationKey,
    story: "workspace.shell.search.groups.story" as TranslationKey,
    character: "workspace.shell.search.groups.character" as TranslationKey,
    uiSurface: "workspace.shell.search.groups.uiSurface" as TranslationKey,
    blueprint: "workspace.shell.search.groups.blueprint" as TranslationKey,
    asset: "workspace.shell.search.groups.asset" as TranslationKey,
    storyText: "workspace.shell.search.groups.storyText" as TranslationKey,
    uiText: "workspace.shell.search.groups.uiText" as TranslationKey,
    variable: "workspace.shell.search.groups.variable" as TranslationKey,
    uiTextKey: "workspace.shell.search.groups.uiTextKey" as TranslationKey,
    blueprintNode: "workspace.shell.search.groups.blueprintNode" as TranslationKey,
};

/**
 * Render a hit's text with every matched range emphasized. Ranges arrive sorted and non-overlapping
 * (see `normalizeRanges`); an empty list renders the text plain.
 *
 * Used for both lines of a row. A row whose term is only in its context line has nothing marked in
 * its title, and without the second line marked the row reads as a result that does not match.
 */
export function renderHighlightedText(text: string, ranges: ReadonlyArray<readonly [number, number]>) {
    if (ranges.length === 0) {
        return text;
    }
    const parts: React.ReactNode[] = [];
    let cursor = 0;
    ranges.forEach(([start, end], index) => {
        if (start > cursor) {
            parts.push(text.slice(cursor, start));
        }
        parts.push(
            <span key={index} className="font-semibold text-fg">
                {text.slice(start, end)}
            </span>,
        );
        cursor = end;
    });
    if (cursor < text.length) {
        parts.push(text.slice(cursor));
    }
    return (
        <>
            {parts.map((part, index) => (
                <Fragment key={index}>{part}</Fragment>
            ))}
        </>
    );
}

/** Index a plan by the block each edit belongs to, so a result row can find its own rewrite. */
function editKey(storyId: string, sceneId: string, blockId: string): string {
    return `${storyId}/${sceneId}/${blockId}`;
}

/**
 * Global project search panel (left dock): one input over the whole project index — story prose,
 * variable names, UI text keys — with grouped results and click-to-jump. Entity *names* are quick
 * open's job (Ctrl+P); this panel is for finding content.
 *
 * Groups act as filter chips once more than one kind of thing matched, and each group's trailing
 * count expands it in place. The index itself lives in {@link SearchService}; this panel only
 * queries and renders.
 *
 * # Replace
 *
 * The replace field turns the same query into a project-wide rewrite of story prose, planned by
 * `services/search/storyReplace` and applied as one undo step in each scene it touched, plus one in
 * this panel that takes those back together. Three things about it are load bearing:
 *
 *  - **the button counts occurrences, not rows and not visible rows.** Groups cap at 20 (500
 *    expanded) because the list renders eagerly, and one line can contain the query twice. A button
 *    reading "Replace all 20" over a query that will change 340 things is a number the author acts
 *    on, and it is a lie. It comes from `plan.occurrences`, computed over the uncapped candidate set.
 *  - **planning is opt-in.** The replace row is folded away behind the replace switch, and nothing
 *    here runs while it is, so an author who only ever searches pays for nothing.
 *  - **no confirmation dialog.** Undo is the safety net: one press in this panel takes the replace
 *    back in every scene (`SearchUndoKeybindings`), and one press in a scene takes it back there, as
 *    the newest step of that scene's own history.
 */
export function SearchPanel() {
    const { t, tn } = useTranslation();
    const shortcuts = useShortcutLabels();
    const { context } = useWorkspace();
    const { openEditorTab, setPanelVisibility } = useRegistry();
    const freeze = useFreezeGuard();
    const [query, setQuery] = useState("");
    const [building, setBuilding] = useState(true);
    // An index that failed to build answers every query with nothing, which read as "no matches".
    const [indexFailed, setIndexFailed] = useState(false);
    const [results, setResults] = useState<SearchGroupResult[]>([]);
    const [activeGroups, setActiveGroups] = useState<SearchGroup[]>([]);
    const [expandedGroups, setExpandedGroups] = useState<SearchGroup[]>([]);
    const [replacement, setReplacement] = useState("");
    const [caseSensitive, setCaseSensitive] = useState(false);
    const [wholeWord, setWholeWord] = useState(false);
    const [useRegex, setUseRegex] = useState(false);
    /**
     * Whether the replace row is showing.
     *
     * Searching is the common errand and replacing is the rare one, so the panel opens as a search
     * box and nothing else; the switch at the end of the row brings the second row in. It doubles as
     * the opt-in signal for planning: planning walks the index and rewrites segments, and doing that
     * on every keystroke of every search - including the searches that were only ever going to be
     * read - is exactly the cost the index's precomputed haystacks exist to avoid. Opening the row
     * counts, rather than typing in it, so replacing a word with nothing stays reachable.
     */
    const [showReplace, setShowReplace] = useState(false);
    const [planned, setPlanned] = useState<PlannedReplace | null>(null);
    /** Bumped after an apply attempt, so a rejected or completed plan is recomputed. */
    const [planNonce, setPlanNonce] = useState(0);
    const queryRef = useRef(query);
    queryRef.current = query;
    const queryInputRef = useRef<HTMLInputElement | null>(null);
    const resultsRef = useRef<HTMLDivElement | null>(null);
    const expandedRef = useRef(expandedGroups);
    expandedRef.current = expandedGroups;

    /**
     * Ctrl+Z in either box is that box's own text undo, and nothing else's. The browser's one stack
     * for the whole page put the replace box's typing back while the caret was in the search box;
     * with focus on the panel itself, Ctrl+Z is the replace's undo (`SearchUndoKeybindings`).
     */
    const attachQueryUndo = useTextFieldUndo(query, setQuery);
    const attachReplacementUndo = useTextFieldUndo(replacement, setReplacement);
    const attachQueryInput = useCallback((element: HTMLInputElement | null) => {
        queryInputRef.current = element;
        attachQueryUndo(element);
    }, [attachQueryUndo]);

    /**
     * Take the caret when ⇧⌘F asks for it - on mount for a request that arrived while this panel
     * was still hidden, and on the event for every request after that.
     *
     * The existing query is selected rather than cleared: pressing the shortcut again to search for
     * something else should let the author type straight over it, while one that was pressed to
     * come back and read the results is not destroyed by having done so.
     */
    useEffect(() => {
        const focusQuery = () => {
            const input = queryInputRef.current;
            if (input) {
                input.focus();
                input.select();
            }
        };
        if (consumeSearchFocusRequest()) {
            focusQuery();
        }
        const onRequest = () => {
            consumeSearchFocusRequest();
            focusQuery();
        };
        window.addEventListener(SEARCH_FOCUS_REQUEST_EVENT, onRequest);
        return () => window.removeEventListener(SEARCH_FOCUS_REQUEST_EVENT, onRequest);
    }, []);

    const searchService = context ? context.services.get<SearchService>(Services.Search) : null;

    const parsed = useMemo(() => parseSearchQuery(query), [query]);
    const refined = caseSensitive || wholeWord || useRegex;
    /**
     * One matcher per (query, options) change, and never one per row or per entry.
     *
     * It is compiled from `parsed.text` rather than the raw query so that `scene:` and `speaker:`
     * keep narrowing the scope instead of being looked for in the prose.
     */
    const matcher = useMemo(
        () => compileMatcher(parsed.text, { caseSensitive, wholeWord, regex: useRegex }),
        [parsed.text, caseSensitive, wholeWord, useRegex],
    );
    const plan = showReplace && planned?.context === context && planned.parsed === parsed
        && planned.matcher === matcher && planned.replacement === replacement
        && planned.results === results && planned.nonce === planNonce
        ? planned.value
        : null;
    // Only handed to the query when the author asked for refined matching. With all three off this
    // stays undefined and `querySearchIndex` runs the term path it always has.
    const queryMatcherRef = useRef(refined ? matcher : undefined);
    queryMatcherRef.current = refined ? matcher : undefined;

    const runQuery = useCallback(() => {
        if (!searchService) {
            return;
        }
        setResults(searchService.search(queryRef.current, {
            expandedGroups: expandedRef.current,
            matcher: queryMatcherRef.current,
        }));
    }, [searchService]);

    // Build the index on first mount (idempotent), then keep results live as slices rebuild.
    useEffect(() => {
        if (!searchService) {
            return;
        }
        let mounted = true;
        searchService
            .ensureReady()
            .then(() => {
                if (mounted) {
                    setBuilding(false);
                    setIndexFailed(false);
                    runQuery();
                }
            })
            .catch(error => {
                console.warn("[Search] could not build the index", error);
                if (mounted) {
                    setBuilding(false);
                    setIndexFailed(true);
                }
            });
        const unsubscribe = searchService.onIndexChanged(runQuery);
        return () => {
            mounted = false;
            unsubscribe();
        };
    }, [searchService, runQuery]);

    useEffect(() => {
        const timer = setTimeout(runQuery, QUERY_DEBOUNCE_MS);
        return () => clearTimeout(timer);
    }, [query, matcher, refined, runQuery]);

    // A new query is a new question: stop carrying the previous one's chips and expansions.
    // The group chips the author picked stay picked as the query is refined - typing one more
    // letter used to throw them away. Expansions are per result list and go with it.
    useEffect(() => {
        setExpandedGroups([]);
    }, [query]);

    /**
     * Plan the replace, on the same debounce the query runs on.
     *
     * `results` is in the dependency list rather than `query`, which is what keeps the plan honest
     * after a write: the index rebuilds, results are re-published, and the plan is recomputed against
     * the document as it now stands.
     */
    useEffect(() => {
        if (!context || !showReplace || !parsed.text) {
            setPlanned(null);
            return;
        }
        const timer = setTimeout(() => {
            setPlanned({
                value: planStoryReplace(context, { matcher, replacement, filters: parsed.filters }),
                context, parsed, matcher, replacement, results, nonce: planNonce,
            });
        }, QUERY_DEBOUNCE_MS);
        return () => clearTimeout(timer);
    }, [context, showReplace, parsed, matcher, replacement, results, planNonce]);

    const handleJump = useCallback(
        (target: Parameters<typeof jumpToSearchTarget>[0]) => {
            jumpToSearchTarget(target, { openEditorTab, setPanelVisibility, context });
        },
        [openEditorTab, setPanelVisibility, context],
    );

    /**
     * Say what Replace all changed, and which key takes it back.
     *
     * The rows it rewrote leave the list as they change, and most of them are in scenes the author
     * is not looking at, so without this the only trace of the sweep is an emptier panel. The detail
     * line is where the panel's Ctrl+Z is told: the one moment it is about to be wanted.
     */
    const announceReplace = useCallback(
        (done: ReplacePlan) => {
            if (!context) {
                return;
            }
            const first = done.edits[0];
            let scene: string | undefined;
            if (done.sceneCount === 1 && first) {
                try {
                    scene = context.services.get<StoryService>(Services.Story)
                        .getStoryDocument(first.storyId).scenes[first.sceneId]?.name;
                } catch {
                    scene = undefined;
                }
            }
            const message = scene !== undefined
                ? tn("workspace.shell.search.replacedInScene", done.occurrences, { scene })
                : tn("workspace.shell.search.replacedInScenes", done.occurrences, { scenes: done.sceneCount });
            context.services.get<UIService>(Services.UI).showNotification(message, "info", {
                detail: t("workspace.shell.search.replacedUndoHint", { key: shortcuts.forBinding("search.undo") ?? "" }),
            });
        },
        [context, shortcuts, t, tn],
    );

    const applyPlan = useCallback(
        (target: ReplacePlan | null, announce = false) => {
            if (!context || !target) {
                return;
            }
            const applied = applyStoryReplace(context, target, REPLACE_HISTORY_LABEL);
            setPlanNonce(nonce => nonce + 1);
            if (applied && announce) {
                announceReplace(target);
            }
        },
        [announceReplace, context],
    );

    /**
     * "Replace all" across the project asks first, with the count: it was the one write in the panel
     * that reached every scene on a single click, with only a toast afterwards to say it had.
     */
    const confirmReplaceAll = useCallback(async (target: ReplacePlan | null) => {
        if (!context || !target) {
            return;
        }
        const confirmed = await context.services.get<UIService>(Services.UI).showDestructiveConfirm(
            t("workspace.shell.search.replaceAllConfirm", { count: target.occurrences }),
            t("workspace.shell.search.replaceAllConfirmDetail"),
            t("workspace.shell.search.replaceAll"),
        );
        if (confirmed) {
            applyPlan(target, true);
        }
    }, [applyPlan, context, t]);

    const toggleGroup = useCallback((group: SearchGroup) => {
        setActiveGroups(current =>
            current.includes(group) ? current.filter(name => name !== group) : [...current, group],
        );
    }, []);

    const expandGroup = useCallback((group: SearchGroup) => {
        setExpandedGroups(current => (current.includes(group) ? current : [...current, group]));
    }, []);

    /**
     * Flipping a matching switch must not take the caret out of the field the switch belongs to -
     * the author is mid-query, and pressing a button inside the field would otherwise blur it.
     * Keyboard focus is unaffected; only the pointer's default is suppressed.
     */
    const keepQueryFocus = useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
        event.preventDefault();
    }, []);

    // Expanding re-queries with a higher cap for that group.
    useEffect(() => {
        if (expandedGroups.length > 0) {
            runQuery();
        }
    }, [expandedGroups, runQuery]);

    // Chips reflect everything that matched; the filter is applied to what gets rendered, so the
    // per-group totals stay honest regardless of which chips are on.
    const visibleResults = useMemo(
        () => (activeGroups.length === 0 ? results : results.filter(group => activeGroups.includes(group.group))),
        [results, activeGroups],
    );

    const editsByBlock = useMemo(() => {
        const map = new Map<string, StoryReplaceEdit>();
        for (const edit of plan?.edits ?? []) {
            map.set(editKey(edit.storyId, edit.sceneId, edit.blockId), edit);
        }
        return map;
    }, [plan]);

    const trimmed = query.trim();
    const invalidPattern = matcher.error !== undefined;
    const replaceReady = !!plan && plan.applicable;
    const replaceTitle = plan && !plan.applicable && plan.failures.length > 0
        ? t("workspace.shell.search.replaceStale")
        : t("workspace.shell.search.replaceAll");

    return (
        <div className="flex h-full flex-col">
            <div className="shrink-0 space-y-1.5 px-3 pt-3 pb-2">
                {/*
                 * The panel is 240px wide at its narrowest and 320 by default, so the switches are
                 * on the dense scale and the strip carrying them wraps under the field rather than
                 * eating into it: below about 290px of panel the field takes a line of its own.
                 * The field states its own floor - what a query has to stay readable in - and the
                 * strip is what gives way, because a switch you set once is worth less room than
                 * the text you are typing.
                 */}
                <div className="flex flex-wrap items-center gap-1.5">
                    <SearchBox
                        value={query}
                        onChange={setQuery}
                        inputRef={attachQueryInput}
                        size="sm"
                        placeholder={t("workspace.shell.search.placeholder")}
                        className="min-w-[7.5rem] flex-1"
                        // Down from the query goes into the results, as it does in the command palette.
                        onArrowDown={() => {
                            const first = resultsRef.current?.querySelector<HTMLButtonElement>("button[data-search-hit]");
                            first?.focus();
                        }}
                    />
                    <TooltipGroup className="flex shrink-0 items-center gap-1.5">
                        <ToolbarButton
                            size="sm"
                            onClick={() => setCaseSensitive(value => !value)}
                            onMouseDown={keepQueryFocus}
                            data-tip={t("workspace.shell.search.caseSensitive")}
                            aria-label={t("workspace.shell.search.caseSensitive")}
                            aria-pressed={caseSensitive}
                            active={caseSensitive}
                            className={cn(caseSensitive && ACTIVE_TOGGLE_CLASS)}
                        >
                            <CaseSensitive className="h-3.5 w-3.5" />
                        </ToolbarButton>
                        <ToolbarButton
                            size="sm"
                            onClick={() => setWholeWord(value => !value)}
                            onMouseDown={keepQueryFocus}
                            data-tip={t("workspace.shell.search.wholeWord")}
                            aria-label={t("workspace.shell.search.wholeWord")}
                            aria-pressed={wholeWord}
                            active={wholeWord}
                            className={cn(wholeWord && ACTIVE_TOGGLE_CLASS)}
                        >
                            <WholeWord className="h-3.5 w-3.5" />
                        </ToolbarButton>
                        <ToolbarButton
                            size="sm"
                            onClick={() => setUseRegex(value => !value)}
                            onMouseDown={keepQueryFocus}
                            data-tip={t("workspace.shell.search.regex")}
                            aria-label={t("workspace.shell.search.regex")}
                            aria-pressed={useRegex}
                            active={useRegex}
                            className={cn(useRegex && ACTIVE_TOGGLE_CLASS)}
                        >
                            <Regex className="h-3.5 w-3.5" />
                        </ToolbarButton>
                        {/*
                         * The rule separates the three switches that decide what matches from the
                         * one that decides what the panel shows, which is the difference an author
                         * cannot read off four identical squares.
                         */}
                        <span className="mx-0.5 h-4 w-px bg-edge" aria-hidden />
                        <ToolbarButton
                            size="sm"
                            onClick={() => setShowReplace(value => !value)}
                            data-tip={t("workspace.shell.search.toggleReplace")}
                            aria-label={t("workspace.shell.search.toggleReplace")}
                            aria-pressed={showReplace}
                            aria-expanded={showReplace}
                            active={showReplace}
                            className={cn(showReplace && ACTIVE_TOGGLE_CLASS)}
                        >
                            <Replace className="h-3.5 w-3.5" />
                        </ToolbarButton>
                    </TooltipGroup>
                </div>
                {showReplace && (
                    // Same shape as the row above it, on the same scale: the field states a floor
                    // and the button beside it wraps under rather than squeezing it away.
                    <div className="flex flex-wrap items-center gap-1.5">
                        <input
                            ref={attachReplacementUndo}
                            // Autofocused: the only way this row appears is the author asking for it.
                            autoFocus
                            value={replacement}
                            onChange={event => setReplacement(event.target.value)}
                            placeholder={t("workspace.shell.search.replacePlaceholder")}
                            aria-label={t("workspace.shell.search.replacePlaceholder")}
                            {...freeze.writes()}
                            className={cn(
                                "min-w-[7.5rem] flex-1 rounded-md border border-edge bg-fill-subtle text-fg outline-none placeholder:text-fg-subtle",
                                "focus:border-primary disabled:opacity-50 disabled:cursor-not-allowed",
                                CONTROL_SIZE_CLASS.sm,
                            )}
                        />
                        <button
                            type="button"
                            onClick={() => void confirmReplaceAll(plan)}
                            {...freeze.writes(!replaceReady, replaceTitle)}
                            className={cn(
                                "inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-md",
                                "border border-edge bg-fill-subtle text-fg-muted transition-colors",
                                "hover:bg-fill hover:text-fg disabled:opacity-50 disabled:cursor-not-allowed",
                                CONTROL_SIZE_CLASS.sm,
                            )}
                        >
                            {t("workspace.shell.search.replaceAll")}
                            {plan && plan.occurrences > 0 ? (
                                <span className="ml-1.5 tabular-nums text-fg-subtle">{plan.occurrences}</span>
                            ) : null}
                        </button>
                    </div>
                )}
                {invalidPattern && (
                    <div className="text-2xs text-danger">{t("workspace.shell.search.invalidPattern")}</div>
                )}
            </div>

            {results.length > 1 && (
                <div className="flex shrink-0 flex-wrap gap-1 px-3 pb-2">
                    {results.map(group => {
                        const active = activeGroups.includes(group.group);
                        return (
                            <button
                                key={group.group}
                                type="button"
                                onClick={() => toggleGroup(group.group)}
                                aria-pressed={active}
                                // `py-1`, not the half step: a chip is a target as much as a label,
                                // and two pixels of padding put it under the height a pointer can
                                // comfortably find in a wrapped row of them.
                                className={cn(
                                    "rounded-full border px-2.5 py-1 text-2xs transition-colors",
                                    active
                                        ? "border-primary/50 bg-primary/10 text-fg"
                                        : "border-edge-subtle text-fg-subtle hover:border-edge hover:text-fg-muted",
                                )}
                            >
                                {t(SEARCH_GROUP_TITLE_KEYS[group.group])}
                                <span className="ml-1 tabular-nums text-fg-subtle">{group.total}</span>
                            </button>
                        );
                    })}
                </div>
            )}

            <div ref={resultsRef} className="min-h-0 flex-1 overflow-y-auto pb-2">
                {building ? (
                    <div className="px-3 py-4 text-sm text-fg-subtle">{t("workspace.shell.search.building")}</div>
                ) : indexFailed && results.length === 0 ? (
                    <div className="px-3 py-4 text-sm text-danger">{t("workspace.shell.search.indexFailed")}</div>
                ) : trimmed && results.length === 0 ? (
                    <div className="px-3 py-4 text-sm text-fg-subtle">{t("workspace.shell.search.empty")}</div>
                ) : !trimmed ? (
                    // Nothing typed yet. Without this the panel fell through to an empty result list
                    // and painted nothing at all, so the one state the author sees FIRST was the only
                    // one with no words in it.
                    <div className="px-3 py-4 text-sm text-fg-subtle">{t("workspace.shell.search.idle")}</div>
                ) : (
                    visibleResults.map(group => (
                        <div key={group.group}>
                            <div className="px-3 pt-3 pb-1 text-2xs text-fg-muted">
                                {t(SEARCH_GROUP_TITLE_KEYS[group.group])}
                            </div>
                            {group.hits.map(hit => {
                                const target = hit.entry.target;
                                const edit = target.kind === "storyBlock"
                                    ? editsByBlock.get(editKey(target.storyId, target.sceneId, target.blockId))
                                    : undefined;
                                return (
                                    <div key={hit.entry.id} className="group relative">
                                        <button
                                            type="button"
                                            data-search-hit=""
                                            onClick={() => handleJump(hit.entry.target)}
                                            onKeyDown={event => {
                                                // Up and down move between results once the list has the keyboard.
                                                if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
                                                event.preventDefault();
                                                const hits = Array.from(resultsRef.current?.querySelectorAll<HTMLButtonElement>("button[data-search-hit]") ?? []);
                                                const index = hits.indexOf(event.currentTarget);
                                                const next = hits[index + (event.key === "ArrowDown" ? 1 : -1)];
                                                if (next) next.focus();
                                                else if (event.key === "ArrowUp") queryInputRef.current?.focus();
                                            }}
                                            className={cn(
                                                "block w-full px-3 py-1.5 text-left transition-colors hover:bg-fill-subtle",
                                                edit && "pr-10",
                                            )}
                                        >
                                            <div className="flex min-w-0 items-baseline gap-2 text-sm text-fg-muted">
                                                <span className="truncate">
                                                    {renderHighlightedText(hit.entry.text, hit.titleRanges)}
                                                </span>
                                                {edit && (
                                                    <>
                                                        <span className="shrink-0 text-fg-subtle" aria-hidden>→</span>
                                                        <span className="truncate text-fg">
                                                            {segmentPlainText(edit.after).trim()}
                                                        </span>
                                                    </>
                                                )}
                                                {(hit.entry.count ?? 1) > 1 && (
                                                    <span className="shrink-0 text-2xs text-fg-subtle">
                                                        {t("workspace.shell.search.occurrences", { count: hit.entry.count! })}
                                                    </span>
                                                )}
                                            </div>
                                            {hit.entry.detail && (
                                                <div className="truncate text-xs text-fg-subtle">
                                                    {renderHighlightedText(hit.entry.detail, hit.detailRanges)}
                                                </div>
                                            )}
                                        </button>
                                        {edit && (
                                            <ToolbarButton
                                                size="sm"
                                                onClick={() => plan && applyPlan(planForEdit(edit, plan.sourceRevision))}
                                                aria-label={t("workspace.shell.search.replaceRow")}
                                                {...freeze.writes(false, t("workspace.shell.search.replaceRow"))}
                                                // Centred on the row by pinning both edges
                                                // (`inset-y-0`) and letting `my-auto` split the
                                                // leftover height, rather than `top-1/2` and a
                                                // translate back. Centring by margin is a layout
                                                // fact rather than a displacement, so the button
                                                // sits right whatever its height turns out to be,
                                                // and its `transform` is left free.
                                                className="absolute inset-y-0 right-2 my-auto opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
                                            >
                                                <Replace className="h-3.5 w-3.5" />
                                            </ToolbarButton>
                                        )}
                                    </div>
                                );
                            })}
                            {group.total > group.hits.length && !expandedGroups.includes(group.group) && (
                                <button
                                    type="button"
                                    onClick={() => expandGroup(group.group)}
                                    className="block w-full px-3 py-1 text-left text-xs text-fg-subtle transition-colors hover:bg-fill-subtle hover:text-fg-muted"
                                >
                                    {t("workspace.shell.search.more", { count: group.total - group.hits.length })}
                                </button>
                            )}
                            {group.total > group.hits.length && expandedGroups.includes(group.group) && (
                                // Expanded and still capped: say what to do, rather than repeat a
                                // "N more" that can no longer be clicked.
                                <div className="px-3 py-1 text-xs text-fg-subtle">
                                    {t("workspace.shell.search.moreRefine", { count: group.total - group.hits.length })}
                                </div>
                            )}
                        </div>
                    ))
                )}
            </div>
        </div>
    );
}
