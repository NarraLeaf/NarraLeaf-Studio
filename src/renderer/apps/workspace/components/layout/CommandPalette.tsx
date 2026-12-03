import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useWorkspace } from "../../context";
import { useKeybinding, useProjectDisplayName } from "../../hooks";
import { useShortcutLabels } from "../../hooks/useShortcutLabels";
import { useRegistry } from "../../registry";
import { Services } from "@/lib/workspace/services/services";
import { CommandService } from "@/lib/workspace/services/ui/CommandService";
import { SearchService } from "@/lib/workspace/services/search/SearchService";
import { UIService } from "@/lib/workspace/services/core/UIService";
import { formatKeybinding } from "@/lib/workspace/services/ui/KeybindingService";
import { isMacPlatform } from "@/lib/app/platform";
import { useTranslation } from "@/lib/i18n";
import type { TranslationKey } from "@shared/i18n";
import { QuickSwitchOverlay, type QuickListRow } from "./QuickSwitchOverlay";
import { isComposingText, isImeKeyEvent } from "@/lib/utils/imeComposition";
import { PALETTE_CARD_WIDTH_CLASS, usePaletteAnchorLeft } from "./paletteAnchor";
import { clampIndex, rankFuzzyList, wrapIndex } from "./fuzzyListModel";
import { buildEditorQuickSwitchOrder } from "./editorQuickSwitchModel";
import {
    isCommandPaletteBoxPresent,
    publishCommandPaletteSession,
    registerCommandPaletteBridge,
    subscribeCommandPaletteBoxPresence,
} from "./commandPaletteController";
import type { PaletteCommand } from "./commandPaletteModel";
import type { SearchGroup, SearchHit } from "@/lib/workspace/services/search/searchIndexModel";
import { jumpToSearchTarget } from "../../modules/search/searchJump";
import { renderHighlightedText, SEARCH_GROUP_TITLE_KEYS } from "../../modules/search/SearchPanel";
import { useFloatingLayer, useHostDocument } from "@/lib/components/layout";

/** VSCode-style mode prefix: a leading `>` means "commands"; anything else is a project search. */
const COMMAND_PREFIX = ">";

/** Category caption for commands that declare none, so browsing never has an unlabelled run. */
const UNCATEGORIZED_KEY = "workspace.shell.commandPalette.categoryOther" as TranslationKey;

/**
 * Render a command title with the fuzzy-matched characters emphasized. `positions` are indices
 * into `title` (from `rankFuzzyList`); an empty array (e.g. a category-only match) renders plainly.
 */
function highlightTitle(title: string, positions: number[]) {
    if (positions.length === 0) {
        return title;
    }
    const marked = new Set(positions);
    return (
        <>
            {Array.from(title).map((char, index) =>
                marked.has(index) ? (
                    <span key={index} className="font-semibold text-fg">
                        {char}
                    </span>
                ) : (
                    char
                ),
            )}
        </>
    );
}

/**
 * The command palette — VSCode-style dual mode over one shared overlay:
 *
 *  - Query starting with `>` lists every runnable command (aggregated by {@link CommandService})
 *    with fuzzy filtering. `mod+shift+p` opens here (the `>` is prefilled).
 *  - Any other query is a global project search over {@link SearchService} (story prose, variable
 *    names, UI text keys, blueprint node titles); Enter/click jumps to the hit. `mod+p` opens here.
 *
 * Deleting the `>` switches a command session into search and typing one switches back — the modes
 * are just readings of the query string, exactly like VSCode's Quick Open.
 */
export function CommandPalette() {
    const { t } = useTranslation();
    const shortcutLabels = useShortcutLabels();
    const { workspace, context } = useWorkspace();
    const projectName = useProjectDisplayName();
    // Subscribed so the command snapshot refreshes if actions change while the palette is open.
    const { actions, actionGroups, openEditorTab, setPanelVisibility, editorLayout, setActiveEditorTab } =
        useRegistry();
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [selectedIndex, setSelectedIndex] = useState(0);
    const [commands, setCommands] = useState<PaletteCommand[]>([]);
    const [indexBuilding, setIndexBuilding] = useState(false);
    // Kept apart from "no matches": a failed build answers every query with nothing.
    const [indexFailed, setIndexFailed] = useState(false);
    const [searchRevision, setSearchRevision] = useState(0);
    const isMac = isMacPlatform();

    const commandService = context ? context.services.get<CommandService>(Services.Command) : null;
    const searchService = context ? context.services.get<SearchService>(Services.Search) : null;

    const isCommandMode = query.startsWith(COMMAND_PREFIX);

    const openWith = useCallback((initialQuery: string) => {
        setOpen(true);
        setQuery(initialQuery);
        setSelectedIndex(0);
    }, []);

    // The title-bar box renders the session as a controlled input; keep it in sync.
    useEffect(() => {
        publishCommandPaletteSession({ open, query });
    }, [open, query]);

    // If the layout unmounts mid-session, tell the box the session is over.
    useEffect(() => {
        return () => publishCommandPaletteSession({ open: false, query: "" });
    }, []);

    // Latest open/query for the keybinding handlers (registered once; useKeybinding refs the
    // handler, so these stay fresh without re-registering per keystroke).
    const openRef = useRef(open);
    openRef.current = open;
    const queryRef = useRef(query);
    queryRef.current = query;
    // `close` is declared further down, beside the list it closes; the keybinding, the window blur
    // and the floating layer reach it through this.
    const closeRef = useRef<() => void>(() => setOpen(false));

    // Neither toggle lists itself as a command: the palette is its own entry point.
    useKeybinding({
        id: "workspace-command-palette",
        key: "mod+shift+p",
        handler: () => {
            // Re-pressing the shortcut for the mode you are already in closes the palette;
            // pressing the *other* shortcut switches modes in place.
            if (openRef.current && queryRef.current.startsWith(COMMAND_PREFIX)) {
                closeRef.current();
                return;
            }
            openWith(COMMAND_PREFIX);
        },
        allowInEditable: true,
    });

    // mod+p belongs to the Quick Open picker (QuickOpenPicker) — the palette's search mode stays
    // reachable through the title-bar box and by deleting the `>` prefix.

    // Snapshot the available commands when the palette opens (and if the registry changes while open).
    useEffect(() => {
        if (!open || !workspace || !commandService) {
            return;
        }
        setCommands(commandService.collect(workspace));
    }, [open, workspace, commandService, actions, actionGroups]);

    // Build the search index lazily the first time the palette enters search mode.
    useEffect(() => {
        if (!open || isCommandMode || !searchService) {
            return;
        }
        let mounted = true;
        if (!searchService.isReady()) {
            setIndexBuilding(true);
        }
        searchService
            .ensureReady()
            .then(() => {
                if (mounted) {
                    setIndexBuilding(false);
                    setIndexFailed(false);
                    setSearchRevision(revision => revision + 1);
                }
            })
            .catch(error => {
                console.warn("[CommandPalette] could not build the search index", error);
                if (mounted) {
                    setIndexBuilding(false);
                    setIndexFailed(true);
                }
            });
        const unsubscribe = searchService.onIndexChanged(() => setSearchRevision(revision => revision + 1));
        return () => {
            mounted = false;
            unsubscribe();
        };
    }, [open, isCommandMode, searchService]);

    // Dismiss when the window loses focus, mirroring the editor quick switch.
    useEffect(() => {
        if (!open) {
            return;
        }
        // An IME candidate window is a separate native window: it blurs us without the user ever
        // leaving the palette, so composing sessions are exempt.
        const handleBlur = () => {
            if (!isComposingText()) {
                closeRef.current();
            }
        };
        window.addEventListener("blur", handleBlur);
        return () => window.removeEventListener("blur", handleBlur);
    }, [open]);

    // Typing happens *in* the title-bar box; this card is only the candidate list, dropped under it.
    const anchorLeft = usePaletteAnchorLeft(open);

    // …unless the box is switched off in settings, in which case the card carries the input.
    const boxPresent = useSyncExternalStore(subscribeCommandPaletteBoxPresence, isCommandPaletteBoxPresent);
    const ownInputRef = useRef<HTMLInputElement>(null);
    const cardRef = useRef<HTMLDivElement>(null);
    const doc = useHostDocument();
    // A floating layer, so that closing gives focus back to the editor the palette was opened from
    // rather than dropping it to the page. Where the input is decides the rest. In the title-bar box
    // the input sits outside the card, and the box answers its own keys (Escape included) and closes
    // the session when it loses focus, so the layer only remembers where focus came from. In the
    // card's own input the palette is a trapped layer like Quick Open: focus goes into the field, Tab
    // stays there, and Escape is the layer's. The rows are walked by the arrows in the input, not by
    // focus, so the layer is given no item selector.
    useFloatingLayer({
        open,
        onClose: () => closeRef.current(),
        panelRef: cardRef,
        scope: boxPresent ? "none" : "trap",
        initialFocus: boxPresent ? false : ownInputRef,
    });
    useEffect(() => {
        if (!open || boxPresent) {
            return;
        }
        const frame = requestAnimationFrame(() => ownInputRef.current?.focus());
        return () => cancelAnimationFrame(frame);
    }, [open, boxPresent]);

    const commandFilter = isCommandMode ? query.slice(COMMAND_PREFIX.length).trim() : "";
    /**
     * With nothing typed, `>` is a *browse* of everything the workspace can do, so the list is
     * ordered by category and captioned. The moment a filter exists, relevance ordering is the
     * whole point and category runs would fight it — so captions are suppressed rather than
     * shuffling the ranked list back into category order.
     */
    const browsingCommands = isCommandMode && commandFilter.length === 0;

    const rankedCommands = useMemo(() => {
        if (!isCommandMode) {
            return [];
        }
        const ranked = rankFuzzyList(commands, commandFilter, command => [
            command.title,
            command.category ?? "",
        ]);
        if (commandFilter.length > 0) {
            return ranked;
        }
        // Stable sort by category only: within a category the collector's order is deliberate
        // (registered → actions → panels → keybindings) and worth preserving. Uncategorized
        // commands sink to the bottom — a section literally called "Other" leading the list is
        // the first thing that reads as disorganized.
        return ranked
            .map((entry, index) => ({ entry, index }))
            .sort((a, b) => {
                const left = a.entry.item.category;
                const right = b.entry.item.category;
                if (!left !== !right) {
                    return left ? -1 : 1;
                }
                const byCategory = (left ?? "").localeCompare(right ?? "");
                return byCategory !== 0 ? byCategory : a.index - b.index;
            })
            .map(({ entry }) => entry);
    }, [isCommandMode, commands, commandFilter]);

    const searchHits = useMemo(() => {
        if (isCommandMode || !open || !searchService || !query.trim()) {
            return [] as Array<{ group: SearchGroup; hit: SearchHit }>;
        }
        // searchRevision retriggers this after index (re)builds.
        void searchRevision;
        return searchService
            .search(query, { maxPerGroup: 10 })
            .flatMap(group => group.hits.map(hit => ({ group: group.group, hit })));
    }, [isCommandMode, open, searchService, query, searchRevision]);

    /**
     * Unified row model across the palette's three states: command list (`>` query), search
     * results (non-empty query), and the VSCode-style empty state — a "Show and Run Commands"
     * mode hint plus the recently used editor tabs.
     */
    interface PaletteRowModel {
        row: QuickListRow;
        run: () => void;
        /** True for rows that transform the query (mode hint) instead of finishing the session. */
        keepOpen?: boolean;
    }

    const rowModels = useMemo<PaletteRowModel[]>(() => {
        if (isCommandMode) {
            return rankedCommands.map(({ item, positions }) => ({
                row: {
                    key: item.id,
                    icon: item.icon,
                    section: browsingCommands ? (item.category ?? t(UNCATEGORIZED_KEY)) : undefined,
                    title: (
                        <span className="flex min-w-0 items-baseline gap-2">
                            <span className="truncate">{highlightTitle(item.title, positions)}</span>
                            {/* Redundant with the caption while browsing; the only locator while filtering. */}
                            {item.category && !browsingCommands && (
                                <span className="shrink-0 text-xs text-fg-subtle">{item.category}</span>
                            )}
                        </span>
                    ),
                    trailing: item.keybinding ? (
                        <span className="tabular-nums">{formatKeybinding(item.keybinding, isMac)}</span>
                    ) : undefined,
                },
                run: () => {
                    try {
                        const result = item.run();
                        if (result instanceof Promise) {
                            result.catch(error => reportCommandError(context, error));
                        }
                    } catch (error) {
                        reportCommandError(context, error);
                    }
                },
            }));
        }

        if (query.trim()) {
            return searchHits.map(({ group, hit }) => ({
                row: {
                    key: hit.entry.id,
                    // Results arrive grouped and ranked *within* each group, so a caption per group
                    // never fights the ordering — it just names what the run of rows is.
                    section: t(SEARCH_GROUP_TITLE_KEYS[group]),
                    title: (
                        <span className="flex min-w-0 items-baseline gap-2">
                            <span className="truncate">{renderHighlightedText(hit.entry.text, hit.titleRanges)}</span>
                            {hit.entry.detail && (
                                <span className="min-w-0 shrink truncate text-xs text-fg-subtle">
                                    {renderHighlightedText(hit.entry.detail, hit.detailRanges)}
                                </span>
                            )}
                        </span>
                    ),
                    trailing:
                        (hit.entry.count ?? 1) > 1
                            ? t("workspace.shell.search.occurrences", { count: hit.entry.count! })
                            : undefined,
                },
                run: () => {
                    jumpToSearchTarget(hit.entry.target, { openEditorTab, setPanelVisibility, context });
                },
            }));
        }

        // Empty state: the command-mode hint, then the recently used editor tabs (MRU first).
        const models: PaletteRowModel[] = [
            {
                row: {
                    key: "hint:commands",
                    title: (
                        <span className="flex min-w-0 items-baseline gap-2">
                            <span className="truncate">{t("workspace.shell.commandPalette.goToCommands")}</span>
                            <span className="shrink-0 text-xs text-fg-subtle">{COMMAND_PREFIX}</span>
                        </span>
                    ),
                    trailing: (
                        // The chord as bound now: a rebind in Settings used to leave this at ⇧⌘P.
                        <span className="tabular-nums">{shortcutLabels.forBinding("workspace-command-palette") ?? formatKeybinding("mod+shift+p", isMac)}</span>
                    ),
                },
                run: () => setQuery(COMMAND_PREFIX),
                keepOpen: true,
            },
        ];

        const mruKeys = context
            ? context.services.get<UIService>(Services.UI).getStore().getEditorTabFocusHistoryKeys()
            : [];
        const order = buildEditorQuickSwitchOrder(editorLayout, mruKeys, null);
        const showGroupId = order.groupCount > 1;
        for (const candidate of order.candidates.slice(0, 8)) {
            models.push({
                row: {
                    key: `tab:${candidate.key}`,
                    icon: candidate.tab.icon,
                    title: String(candidate.tab.title),
                    modified: candidate.tab.modified,
                    // The group by its place, not its internal id ("main", "group-2").
                    trailing: showGroupId ? t("workspace.shell.quickSwitch.group", { number: candidate.groupNumber }) : undefined,
                },
                run: () => setActiveEditorTab(candidate.tabId, candidate.groupId),
            });
        }
        return models;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        isCommandMode,
        browsingCommands,
        rankedCommands,
        query,
        searchHits,
        context,
        editorLayout,
        openEditorTab,
        setPanelVisibility,
        setActiveEditorTab,
        isMac,
        t,
    ]);

    const rowCount = rowModels.length;

    // Keep the selection inside the (re-filtered) list.
    useEffect(() => {
        setSelectedIndex(index => clampIndex(index, rowCount));
    }, [rowCount]);

    const close = useCallback(() => {
        // The title-bar box hears that the session is over only after this palette has re-rendered,
        // so when the layer closes its input still holds focus, and focus that is somewhere is not
        // given back. Letting go of it first is what sends focus back to the editor. Its blur closes
        // the session too, which is this same call again with nothing left to release.
        const active = doc.activeElement;
        if (active instanceof HTMLElement && active.closest("[data-titlebar-search-box]")) {
            active.blur();
        }
        setOpen(false);
    }, [doc]);
    closeRef.current = close;

    const commit = useCallback(
        (index: number) => {
            const model = rowModels[index];
            if (!model) {
                close();
                return;
            }
            if (model.keepOpen) {
                model.run();
                return;
            }
            close();
            model.run();
        },
        [rowModels, close],
    );

    // Keyboard forwarded from the title-bar input. Home/End are deliberately NOT intercepted —
    // in a real text box they move the caret.
    const handleInputKeyDown = useCallback(
        (event: React.KeyboardEvent<HTMLInputElement>) => {
            // While composing, Enter/Escape/arrows belong to the IME candidate list.
            if (isImeKeyEvent(event)) {
                return;
            }
            const handled = () => {
                event.preventDefault();
                // Keep navigation keys from also reaching the global keybinding service.
                event.stopPropagation();
            };
            switch (event.key) {
                case "ArrowDown":
                    handled();
                    setSelectedIndex(index => wrapIndex(index + 1, rowCount));
                    break;
                case "ArrowUp":
                    handled();
                    setSelectedIndex(index => wrapIndex(index - 1, rowCount));
                    break;
                case "Enter":
                    handled();
                    commit(selectedIndex);
                    break;
                case "Escape":
                    handled();
                    close();
                    break;
                default:
                    break;
            }
        },
        [rowCount, selectedIndex, commit, close],
    );

    // Wire the title-bar box to this session: it renders {open, query} and feeds back typing,
    // keys, and dismissal. Re-registered when the callbacks' dependencies change (cheap).
    useEffect(
        () =>
            registerCommandPaletteBridge({
                open: openWith,
                setQuery,
                handleKeyDown: handleInputKeyDown,
                close,
            }),
        [openWith, handleInputKeyDown, close],
    );

    if (!open) {
        return null;
    }

    const rows: QuickListRow[] = rowModels.map(model => model.row);

    const emptyText = isCommandMode
        ? t("workspace.shell.commandPalette.empty")
        : indexBuilding
            ? t("workspace.shell.search.building")
            : indexFailed
                ? t("workspace.shell.search.indexFailed")
                : query.trim()
                ? t("workspace.shell.search.empty")
                : t("workspace.shell.search.placeholder");

    return (
        <>
            {/* Click-away layer: sits below the overlay; the overlay's empty region is click-through.
                Dimmed slightly — enough to pull focus onto the palette without reading as a modal
                (dialogs use bg-black/60; this is deliberately much lighter). */}
            <div className="nl-window-content-layer z-[45] bg-black/15 animate-fade-in" onMouseDown={close} />
            <QuickSwitchOverlay
                zClassName="z-[46]"
                // Candidates only — typing happens in the title-bar box itself. Drop the list
                // flush under the title bar at the box's horizontal position.
                placementClassName={anchorLeft === null ? "items-start justify-center pt-1" : "items-start pt-1"}
                widthClassName={PALETTE_CARD_WIDTH_CLASS}
                cardStyle={anchorLeft === null ? undefined : { marginLeft: anchorLeft }}
                panelRef={cardRef}
                rows={rows}
                selectedIndex={selectedIndex}
                onCommit={commit}
                onHoverIndex={setSelectedIndex}
                ariaLabel={t("workspace.shell.commandPalette.title")}
                emptyText={emptyText}
                search={
                    boxPresent
                        ? undefined
                        : {
                              value: query,
                              placeholder: t("workspace.shell.search.titleBarPlaceholder", { name: projectName }),
                              ariaLabel: t("workspace.shell.commandPalette.title"),
                              onChange: setQuery,
                              onKeyDown: handleInputKeyDown,
                              inputRef: ownInputRef,
                          }
                }
            />
        </>
    );
}

function reportCommandError(
    context: ReturnType<typeof useWorkspace>["context"],
    error: unknown,
): void {
    if (context) {
        context.services.get<UIService>(Services.UI).showError(error instanceof Error ? error : String(error));
        return;
    }
    console.error("[CommandPalette] command failed:", error);
}
