import React, { useEffect, useLayoutEffect, useState, useCallback, useMemo, useRef } from "react";
import { X, Circle, Plus, Search } from "lucide-react";
import { useRegistry } from "../../registry";
import { useWorkspace } from "../../context";
import { EditorGroup as EditorGroupType } from "../../registry/types";
import { Services } from "@/lib/workspace/services/services";
import { UIService } from "@/lib/workspace/services/core/UIService";
import { FocusArea } from "@/lib/workspace/services/ui";
import type { FocusContext } from "@/lib/workspace/services/ui/types";
import { useKeybinding, contextual, whenEditorTabsFocused, useMaxActiveEditors } from "../../hooks";
import { useContextMenu, type ContextMenuDef } from "@/lib/components/elements/ContextMenu";
import { ShortcutContextMenu } from "../ui/ShortcutContextMenu";
import { HostVisibility } from "@/lib/components/layout";
import { hasClosedTabs, reopenLastClosedTab } from "../../session/workspaceClosedTabsStore";
import { useEditorGroupDrop } from "./useEditorGroupDrop";
import { EditorGroupDropOverlay } from "./EditorGroupDropOverlay";
import { EditedAsset } from "../ui/editedAsset";
import { editorSubjectOf } from "../../modules/lint/problemsScope";
import { TeamTabPeers } from "../../modules/team/TeamEditingPeers";
import { tabStripRevealScrollLeft } from "./tabStripReveal";
import { tabStripOverflow, type StripOverflow } from "./tabStripOverflow";
import {
    EDITOR_TAB_DRAG_MIME,
    beginEditorTabDrag,
    encodeEditorTabDragPayload,
    endEditorTabDrag,
} from "@/apps/workspace/dnd/editorTabDragContract";
import { WorkspacePanelErrorBoundary } from "../WorkspacePanelErrorBoundary";
import { useWorkspaceReloadGeneration } from "@/lib/workspace/hooks/useWorkspaceReloadGeneration";
import { useTranslation } from "@/lib/i18n";
import { EDITOR_TAB_BODY_ATTRIBUTE } from "../../hooks/previewTabPromotion";
import { useShortcutLabels } from "../../hooks/useShortcutLabels";
import { QUICK_OPEN_BINDING_ID } from "./QuickOpenPicker";

/** The one asset a tab edits, or null for a tab about anything else. */
function assetOf(tab: { id: string; payload?: unknown }): string | null {
    const subject = editorSubjectOf(tab);
    return subject?.kind === "asset" ? subject.assetId : null;
}

/** The tab menu's rows that a key also runs, by row id, so each row prints its chord. */
const TAB_MENU_SHORTCUTS: Readonly<Record<string, string>> = {
    close: "editor.close-tab",
    "split-right": "editor-split-right",
    "split-down": "editor-split-down",
    "reopen-closed": "workspace-reopen-closed-tab",
};

/** px of breathing room left beside the active tab when it is scrolled into view. */
const TAB_REVEAL_MARGIN = 12;

interface EditorGroupProps {
    group: EditorGroupType;
}

/**
 * Editor group component
 * Displays tabs and active editor content
 * Manages focus state and visual focus indicator
 */
export function EditorGroup({ group }: EditorGroupProps) {
    const { t } = useTranslation();
    const { closeEditorTab, closeEditorTabs, setActiveEditorTab, editorLayout } = useRegistry();
    const { context, recovery } = useWorkspace();
    const shortcuts = useShortcutLabels();
    // True when THIS group owns the active editor focus — either the editor body (a tab is
    // focused) or its tab strip. Drives the accent edge on this group's active tab so the whole
    // workspace shows exactly one "globally active" tab.
    const [isEditorGroupActive, setIsEditorGroupActive] = useState(false);
    const [selectedTabIds, setSelectedTabIds] = useState<Set<string>>(() => new Set());
    // The tab currently being dragged out of this strip, ghosted so its old slot reads as vacated
    // while the caret shows where it would land.
    const [draggingTabId, setDraggingTabId] = useState<string | null>(null);
    const rangeAnchorTabIdRef = useRef<string | null>(null);
    // Which edges of the tab strip currently clip a tab. The strip draws no scrollbar, so these
    // drive the short fades that are the only thing saying the row continues past an edge.
    const [stripOverflow, setStripOverflow] = useState<StripOverflow>({ left: false, right: false });
    const stripContentRef = useRef<HTMLDivElement | null>(null);
    const { dropTargetProps, stripRef, zone: dropZone, insertion } = useEditorGroupDrop(group);

    const activeTab = group.tabs.find((tab) => tab.id === group.focus);

    const maxActiveEditors = useMaxActiveEditors();
    // Part of every mounted tab's key. A working-tree reload replaces the documents under these tabs,
    // so a tab whose scene/graph/asset is gone has to re-resolve rather than keep rendering what it
    // loaded before; see useWorkspaceReloadGeneration. A tab that reads its own subject is left out of
    // it (`survivesReload`).
    const reloadGeneration = useWorkspaceReloadGeneration(context);

    // Keep-alive: keep up to `maxActiveEditors` most-recently-active tabs mounted (hidden with
    // display:none) so their DOM scroll position, focus, and in-memory state survive a tab switch
    // instead of being reconstructed on a cold remount. The active tab is always mounted; the
    // least-recently-active tabs beyond the cap are unmounted and cold-restore when reopened.
    const [mru, setMru] = useState<string[]>(() => (group.focus ? [group.focus] : []));

    useEffect(() => {
        setMru((prev) => {
            const existing = new Set(group.tabs.map((t) => t.id));
            const ordered: string[] = [];
            const seen = new Set<string>();
            for (const id of [group.focus, ...prev]) {
                if (id && existing.has(id) && !seen.has(id)) {
                    seen.add(id);
                    ordered.push(id);
                }
            }
            if (ordered.length === prev.length && ordered.every((id, i) => id === prev[i])) {
                return prev;
            }
            return ordered;
        });
    }, [group.focus, group.tabs]);

    const mountedTabIds = useMemo(() => {
        const set = new Set<string>();
        if (group.focus) {
            set.add(group.focus);
        }
        for (const id of mru) {
            if (set.size >= maxActiveEditors) {
                break;
            }
            set.add(id);
        }
        return set;
    }, [group.focus, mru, maxActiveEditors]);

    const tabIds = useMemo(() => new Set(group.tabs.map((t) => t.id)), [group.tabs]);
    const closeTabShortcut = "mod+w";

    // Drop stale selection entries when tabs change
    useEffect(() => {
        setSelectedTabIds((prev) => {
            const next = new Set([...prev].filter((id) => tabIds.has(id)));
            return next.size === prev.size && [...next].every((id) => prev.has(id)) ? prev : next;
        });
        if (rangeAnchorTabIdRef.current && !tabIds.has(rangeAnchorTabIdRef.current)) {
            rangeAnchorTabIdRef.current = group.focus;
        }
    }, [group.tabs, group.focus, tabIds]);

    useEffect(() => {
        if (!context) return;

        const uiService = context.services.get<UIService>(Services.UI);

        const sync = (focusContext: FocusContext) => {
            const bodyFocused =
                focusContext.area === FocusArea.Editor &&
                focusContext.targetId !== undefined &&
                tabIds.has(focusContext.targetId);
            const tabStripFocused =
                focusContext.area === FocusArea.EditorTabs &&
                focusContext.targetId === group.id;
            setIsEditorGroupActive(bodyFocused || tabStripFocused);
        };

        sync(uiService.focus.getFocus());

        return uiService.focus.onFocusChange(sync);
    }, [context, group.id, tabIds]);

    // Keep the active tab visible. When focus lands on a tab scrolled out of an overflowing strip
    // - after a command, the quick-switcher, or a close that reactivated a neighbour - reveal it so
    // the user never has to scroll the strip by hand to find where they are. Also runs on tab-count
    // changes, since a freshly opened active tab is appended past the right edge. useLayoutEffect so
    // the strip is already positioned before the first paint, avoiding a visible scroll jump.
    useLayoutEffect(() => {
        const strip = stripRef.current;
        if (!strip || !group.focus) {
            return;
        }
        const header = Array.from(
            strip.querySelectorAll<HTMLElement>("[data-editor-tab-id]"),
        ).find((el) => el.dataset.editorTabId === group.focus);
        if (!header) {
            return;
        }
        const stripRect = strip.getBoundingClientRect();
        const headerRect = header.getBoundingClientRect();
        const next = tabStripRevealScrollLeft(
            { scrollLeft: strip.scrollLeft, clientWidth: strip.clientWidth, scrollWidth: strip.scrollWidth },
            { offsetLeft: headerRect.left - stripRect.left + strip.scrollLeft, width: headerRect.width },
            TAB_REVEAL_MARGIN,
        );
        if (next !== null) {
            strip.scrollLeft = next;
        }
    }, [group.focus, group.tabs.length, stripRef]);

    // Keep the overflow fades in step with the strip. `scroll` covers the wheel and the reveal
    // above; the observers cover the things that change the fit without scrolling - the pane being
    // resized, a tab opening or closing, a title arriving after its editor loaded. State is written
    // only when the pair actually flips, so dragging a splitter does not re-render the strip on
    // every frame.
    useEffect(() => {
        const strip = stripRef.current;
        if (!strip) {
            setStripOverflow((prev) => (prev.left || prev.right ? { left: false, right: false } : prev));
            return;
        }

        const sync = () => {
            const next = tabStripOverflow(strip);
            setStripOverflow((prev) =>
                prev.left === next.left && prev.right === next.right ? prev : next,
            );
        };

        sync();
        strip.addEventListener("scroll", sync, { passive: true });
        const observer = new ResizeObserver(sync);
        observer.observe(strip);
        if (stripContentRef.current) {
            observer.observe(stripContentRef.current);
        }

        return () => {
            strip.removeEventListener("scroll", sync);
            observer.disconnect();
        };
    }, [group.tabs.length, stripRef]);

    const focusTabStrip = useCallback(() => {
        if (!context) return;
        const uiService = context.services.get<UIService>(Services.UI);
        uiService.focus.setFocus(FocusArea.EditorTabs, group.id);
    }, [context, group.id]);

    // The "+" at the end of the strip opens Quick Open, which is where anything that has a tab is
    // picked by name. A recovery window has no Quick Open, and draws no "+".
    const openQuickOpen = useCallback(() => {
        if (!context) return;
        focusTabStrip();
        context.services.get<UIService>(Services.UI).keybindings.trigger(QUICK_OPEN_BINDING_ID);
    }, [context, focusTabStrip]);
    const quickOpenLabel = t("workspace.shell.quickOpen.title");
    const quickOpenShortcut = shortcuts.forBinding(QUICK_OPEN_BINDING_ID);

    const handleCloseTab = (tabId: string, e: React.MouseEvent) => {
        e.stopPropagation();
        closeEditorTab(tabId, group.id);
    };

    // ---- Tab context menu (close others / to the right / all, reopen closed) ----

    const { menuState, showMenu, hideMenu } = useContextMenu();
    const [menuTabId, setMenuTabId] = useState<string | null>(null);

    const handleTabContextMenu = (tabId: string, e: React.MouseEvent) => {
        e.stopPropagation();
        setMenuTabId(tabId);
        showMenu(e);
    };

    // Split actions on the clicked tab (the palette commands act on the focused one instead).
    const splitGroup = useCallback(
        (direction: "horizontal" | "vertical", tabId: string) => {
            if (!context) return;
            context.services.get<UIService>(Services.UI).getStore().splitEditorGroup(group.id, direction, tabId);
        },
        [context, group.id],
    );
    const closeOtherGroups = useCallback(() => {
        if (!context) return;
        context.services.get<UIService>(Services.UI).getStore().closeOtherEditorGroups(group.id);
    }, [context, group.id]);
    // "I am staying here": the gesture that keeps a preview tab from being taken over by the next
    // thing the author clicks. The other half of the rule lives in the editors themselves, which
    // promote their own tab as soon as an edit lands in it.
    const keepTabOpen = useCallback(
        (tabId: string) => {
            if (!context) return;
            context.services.get<UIService>(Services.UI).getStore().promoteEditorTab(tabId, group.id);
        },
        [context, group.id],
    );
    const hasSplit = !("tabs" in editorLayout);

    const tabMenuItems = useMemo<ContextMenuDef>(() => {
        const tabs = group.tabs;
        const targetIndex = tabs.findIndex((tab) => tab.id === menuTabId);
        if (targetIndex < 0) {
            return [];
        }
        const target = tabs[targetIndex];
        const closableIds = (list: typeof tabs) => list.filter((tab) => tab.closable !== false).map((tab) => tab.id);
        const others = closableIds(tabs.filter((_, index) => index !== targetIndex));
        const toRight = closableIds(tabs.slice(targetIndex + 1));
        const all = closableIds(tabs);

        return [
            ...(target.preview
                ? [
                      {
                          id: "keep-open",
                          label: t("workspace.shell.tabMenu.keepOpen"),
                          onClick: () => keepTabOpen(target.id),
                      },
                      { separator: true as const, id: "sep-keep-open" },
                  ]
                : []),
            {
                id: "close",
                label: t("workspace.shell.tabMenu.close"),
                disabled: target.closable === false,
                onClick: () => closeEditorTab(target.id, group.id),
            },
            {
                id: "close-others",
                label: t("workspace.shell.tabMenu.closeOthers"),
                disabled: others.length === 0,
                onClick: () => closeEditorTabs(others, group.id),
            },
            {
                id: "close-right",
                label: t("workspace.shell.tabMenu.closeToRight"),
                disabled: toRight.length === 0,
                onClick: () => closeEditorTabs(toRight, group.id),
            },
            {
                id: "close-all",
                label: t("workspace.shell.tabMenu.closeAll"),
                disabled: all.length === 0,
                onClick: () => closeEditorTabs(all, group.id),
            },
            { separator: true, id: "sep-split" },
            {
                id: "split-right",
                label: t("workspace.shell.tabMenu.splitRight"),
                // Splitting moves this tab out of its group; with only one tab that would leave
                // an empty pane behind, so the group needs a second tab to stay behind.
                disabled: !context || tabs.length < 2,
                onClick: () => splitGroup("horizontal", target.id),
            },
            {
                id: "split-down",
                label: t("workspace.shell.tabMenu.splitDown"),
                disabled: !context || tabs.length < 2,
                onClick: () => splitGroup("vertical", target.id),
            },
            {
                id: "close-split",
                label: t("workspace.shell.tabMenu.closeSplit"),
                disabled: !context || !hasSplit,
                onClick: () => closeOtherGroups(),
            },
            { separator: true, id: "sep-reopen" },
            {
                id: "reopen-closed",
                label: t("workspace.shell.tabMenu.reopenClosed"),
                disabled: !hasClosedTabs() || !context,
                onClick: () => {
                    if (!context) {
                        return;
                    }
                    reopenLastClosedTab(context, context.services.get<UIService>(Services.UI));
                },
            },
        ];
    }, [
        closeEditorTab,
        closeEditorTabs,
        context,
        group.id,
        group.tabs,
        keepTabOpen,
        menuTabId,
        t,
        splitGroup,
        closeOtherGroups,
        hasSplit,
    ]);

    // The tab this strip itself made current last, so the effect below can tell a click here from a
    // tab brought forward by anything else (an asset opened from its panel, a search hit, Ctrl+Tab).
    const stripActivatedTabIdRef = useRef<string | null>(null);

    const activateTabFromStrip = useCallback((tabId: string) => {
        stripActivatedTabIdRef.current = tabId;
        setActiveEditorTab(tabId, group.id);
        focusTabStrip();
    }, [focusTabStrip, group.id, setActiveEditorTab]);

    // A selection made on the strip belongs to the tab that was current when it was made. Once some
    // other tab is brought forward from outside the strip, the selection is dropped: left in place,
    // a plain click's one-tab selection kept painting that tab as selected beside the new current
    // one, and the strip's close shortcut would have closed the old tab instead of the one in view.
    useEffect(() => {
        if (!group.focus || group.focus === stripActivatedTabIdRef.current) {
            return;
        }
        stripActivatedTabIdRef.current = null;
        rangeAnchorTabIdRef.current = group.focus;
        setSelectedTabIds(prev => (prev.size === 0 ? prev : new Set()));
    }, [group.focus]);

    const selectSingleTab = (tabId: string) => {
        setSelectedTabIds(new Set([tabId]));
        rangeAnchorTabIdRef.current = tabId;
        activateTabFromStrip(tabId);
    };

    const handleTabClick = (tabId: string, e: React.MouseEvent) => {
        e.stopPropagation();

        const idx = group.tabs.findIndex((t) => t.id === tabId);
        if (idx < 0) {
            return;
        }

        if (e.shiftKey && rangeAnchorTabIdRef.current != null) {
            const a = group.tabs.findIndex((t) => t.id === rangeAnchorTabIdRef.current);
            const from = Math.min(a, idx);
            const to = Math.max(a, idx);
            const range = new Set(group.tabs.slice(from, to + 1).map((t) => t.id));
            setSelectedTabIds(range);
            activateTabFromStrip(tabId);
            return;
        }

        if (e.ctrlKey || e.metaKey) {
            setSelectedTabIds((prev) => {
                const next = new Set(prev);
                if (next.has(tabId)) {
                    next.delete(tabId);
                } else {
                    next.add(tabId);
                }
                return next;
            });
            activateTabFromStrip(tabId);
            rangeAnchorTabIdRef.current = tabId;
            return;
        }

        selectSingleTab(tabId);
    };

    const handleEditorBodyClick = () => {
        if (!context || !group.focus) return;
        const uiService = context.services.get<UIService>(Services.UI);
        const current = uiService.focus.getFocus();
        if (current.area !== FocusArea.Editor || current.targetId !== group.focus) {
            setActiveEditorTab(group.focus, group.id);
        }
    };

    const handleCloseActiveTab = useCallback(() => {
        if (group.focus) {
            const tab = group.tabs.find((t) => t.id === group.focus);
            if (tab && tab.closable !== false) {
                closeEditorTab(group.focus, group.id);
            }
        }
    }, [group.focus, group.tabs, group.id, closeEditorTab]);

    const handleCloseTabStripSelection = useCallback(() => {
        const closableSelected = [...selectedTabIds].filter((id) => {
            const t = group.tabs.find((x) => x.id === id);
            return t && t.closable !== false;
        });
        if (closableSelected.length > 0) {
            closeEditorTabs(closableSelected, group.id);
            setSelectedTabIds(new Set());
            return;
        }
        if (group.focus) {
            const t = group.tabs.find((x) => x.id === group.focus);
            if (t && t.closable !== false) {
                closeEditorTab(group.focus, group.id);
            }
        }
    }, [selectedTabIds, group.tabs, group.focus, group.id, closeEditorTabs, closeEditorTab]);

    const whenGroupEditorBodyFocused = useMemo(
        () =>
            contextual(
                (ctx) =>
                    ctx.area === FocusArea.Editor &&
                    ctx.targetId !== undefined &&
                    tabIds.has(ctx.targetId)
            ),
        [tabIds]
    );

    // Close shortcut: tab strip closes multi-selection (or active if none selected)
    useKeybinding({
        id: `editor-group-${group.id}-close-tabs-strip`,
        // Registration is per group; the catalog id is what the palette and any rebind key on - and
        // it is the SAME id the editor-body registration below uses, because the two are one command
        // at two scopes rather than two commands sharing a chord. Their `when` predicates are
        // disjoint, so a single entry can never be ambiguous about which one a keypress reaches.
        catalogId: "editor.close-tab",
        key: closeTabShortcut,
        description: "Close selected editor tabs",
        handler: handleCloseTabStripSelection,
        when: whenEditorTabsFocused(group.id),
        enabled: group.tabs.length > 0,
    });

    // Close shortcut: editor body closes active tab only
    useKeybinding({
        id: `editor-group-${group.id}-close-tab-editor-body`,
        catalogId: "editor.close-tab",
        key: closeTabShortcut,
        description: "Close active editor tab",
        handler: handleCloseActiveTab,
        when: whenGroupEditorBodyFocused,
        enabled: group.tabs.length > 0,
    });

    // The accent edge now lives on the single globally-active TAB, not on the whole group chrome,
    // so the group frame stays neutral.
    return (
        <div
            {...dropTargetProps}
            className="relative h-full flex flex-col border border-transparent border-b-edge transition-colors"
        >
            {/* Tab Bar */}
            {group.tabs.length > 0 && (
                // The strip is chrome on a 36px row, so it hides its scrollbar (`nl-no-scrollbar`)
                // rather than spend 8px of height on a gutter under the tabs — at this scale the
                // thumb is nearly as wide as the strip and says little. What it replaces the thumb
                // with is a short fade at each clipped edge: a mask on the scroller (`nl-edge-fade`),
                // which fades the tabs themselves and so holds on the wallpaper's clear frame too.
                <div className="nl-frame-surface relative bg-surface-sunken border-b border-edge">
                    <div
                        ref={stripRef}
                        className="nl-no-scrollbar nl-edge-fade relative overflow-x-auto outline-none"
                        data-fade-start={stripOverflow.left ? "" : undefined}
                        data-fade-end={stripOverflow.right ? "" : undefined}
                        tabIndex={0}
                        onMouseDown={(e) => {
                            e.stopPropagation();
                            focusTabStrip();
                        }}
                        onFocus={() => focusTabStrip()}
                        // The strip took focus but answered no key. Left and Right step through the
                        // tabs, Home and End go to either end - a tab list's keys.
                        onKeyDown={(e) => {
                            if (e.target !== e.currentTarget || group.tabs.length === 0) {
                                return;
                            }
                            const index = Math.max(0, group.tabs.findIndex(tab => tab.id === group.focus));
                            let next: number | null = null;
                            if (e.key === "ArrowRight") next = Math.min(group.tabs.length - 1, index + 1);
                            else if (e.key === "ArrowLeft") next = Math.max(0, index - 1);
                            else if (e.key === "Home") next = 0;
                            else if (e.key === "End") next = group.tabs.length - 1;
                            if (next !== null) {
                                e.preventDefault();
                                selectSingleTab(group.tabs[next].id);
                            }
                        }}
                        onWheel={(e) => {
                            e.preventDefault();
                            e.currentTarget.scrollLeft += e.deltaY;
                        }}
                    >
                        <div ref={stripContentRef} className="relative flex items-stretch">
                            {insertion && (
                                <span
                                    className="pointer-events-none absolute top-0 bottom-0 z-[2] w-0.5 -translate-x-1/2 bg-primary"
                                    style={{ left: insertion.offset }}
                                    aria-hidden
                                />
                            )}
                            {group.tabs.map((tab) => {
                                const isActive = tab.id === group.focus;
                                const isSelected = selectedTabIds.has(tab.id);
                                // The single globally-active tab: this group's current tab AND this
                                // group owns editor focus. It gets the accent edge; every group's
                                // current tab gets the low-contrast themed fill.
                                const isGloballyActive = isActive && isEditorGroupActive;
                                const closable = tab.closable !== false;

                                return (
                                    <div
                                        key={tab.id}
                                        data-editor-tab-id={tab.id}
                                        draggable
                                        onDragStart={(e) => {
                                            e.stopPropagation();
                                            e.dataTransfer.effectAllowed = "move";
                                            e.dataTransfer.setData(
                                                EDITOR_TAB_DRAG_MIME,
                                                encodeEditorTabDragPayload(tab.id, group.id),
                                            );
                                            e.dataTransfer.setData("text/plain", String(tab.title));
                                            beginEditorTabDrag({ tabId: tab.id, groupId: group.id });
                                            setDraggingTabId(tab.id);
                                        }}
                                        onDragEnd={() => {
                                            endEditorTabDrag();
                                            setDraggingTabId(null);
                                        }}
                                        className={`
                                            nl-drag-source
                                            group relative flex items-center gap-2 px-3 h-9 border-r border-edge cursor-default
                                            transition-colors
                                            ${draggingTabId === tab.id ? "opacity-40" : ""}
                                            ${
                                                isGloballyActive
                                                    ? "bg-primary/[0.15] text-fg"
                                                    : isActive
                                                      ? "bg-primary/[0.08] text-fg"
                                                      : isSelected
                                                        ? "bg-fill text-fg"
                                                        : "nl-frame-surface bg-surface-sunken text-fg-muted hover:bg-surface hover:text-fg"
                                            }
                                        `}
                                        onClick={(e) => handleTabClick(tab.id, e)}
                                        onDoubleClick={(e) => {
                                            e.stopPropagation();
                                            keepTabOpen(tab.id);
                                        }}
                                        onContextMenu={(e) => handleTabContextMenu(tab.id, e)}
                                        onAuxClick={(e) => {
                                            // Middle click closes, the muscle memory every browser/IDE trains.
                                            if (e.button === 1 && closable) {
                                                handleCloseTab(tab.id, e);
                                            }
                                        }}
                                    >
                                        {isGloballyActive && (
                                            <span
                                                className="pointer-events-none absolute inset-x-0 top-0 z-[1] h-0.5 bg-primary"
                                                aria-hidden
                                            />
                                        )}
                                        {tab.icon && <span className="w-4 h-4 flex-shrink-0">{tab.icon}</span>}

                                        {/* A preview tab underlines its title with dots: the mark for "this is not
                                            settled yet", and the only thing separating a tab that will be taken
                                            over from one that will not. Not italics, the usual editor mark,
                                            because Chinese and Japanese titles have no true italic and only lean. */}
                                        {/* Capped and truncated, with the whole title on hover: a long scene
                                            or file name used to stretch one tab across the strip. */}
                                        <span
                                            className={`max-w-60 truncate text-sm whitespace-nowrap ${tab.preview ? "underline decoration-dotted decoration-fg-subtle underline-offset-4" : ""}`}
                                            data-tip={String(tab.title)}
                                        >
                                            {String(tab.title)}
                                        </span>
                                        {/* Who else on the team has this document open. */}
                                        <TeamTabPeers tab={tab} />

                                        {/* One slot for the unsaved dot and the close button, the
                                            two things a tab says about itself after its name. They
                                            share it rather than sit side by side: a dirty tab is
                                            then no wider than a clean one, and the strip fits the
                                            same number of tabs either way. At rest the dot is what
                                            shows; hovering swaps in the close button, which is the
                                            only moment it is wanted. */}
                                        {(closable || tab.modified) && (
                                            <span className="relative flex h-4 w-4 flex-shrink-0 items-center justify-center">
                                                {tab.modified && (
                                                    <Circle
                                                        // Inherits the tab's own foreground rather
                                                        // than wearing the accent: the dot marks one
                                                        // fact about a tab the author is already
                                                        // looking at, and an accent-coloured one
                                                        // outshouts the title beside it.
                                                        className={`h-2 w-2 fill-current transition-opacity ${closable ? "group-hover:opacity-0" : ""}`}
                                                        aria-hidden
                                                    />
                                                )}
                                                {closable && (
                                                    <button
                                                        type="button"
                                                        onClick={(e) => handleCloseTab(tab.id, e)}
                                                        className={`
                                                            absolute inset-0 cursor-default rounded-md flex items-center justify-center transition
                                                            ${isActive ? "hover:bg-fill-strong" : "hover:bg-fill"}
                                                            ${isActive && !tab.modified ? "" : "opacity-0 group-hover:opacity-100"}
                                                        `}
                                                        aria-label={t("workspace.shell.closeTab", { name: String(tab.title) })}
                                                    >
                                                        <X className="w-3 h-3" />
                                                    </button>
                                                )}
                                            </span>
                                        )}
                                    </div>
                                );
                            })}
                            {recovery ? null : (
                                <button
                                    type="button"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        openQuickOpen();
                                    }}
                                    className="flex cursor-default items-center justify-center w-9 h-9 flex-shrink-0 text-fg-subtle hover:text-fg hover:bg-surface transition-colors"
                                    aria-label={quickOpenLabel}
                                    data-tip={quickOpenLabel}
                                    data-tip-shortcut={quickOpenShortcut}
                                >
                                    <Plus className="w-4 h-4" />
                                </button>
                            )}
                        </div>
                    </div>
                    <ShortcutContextMenu
                        shortcuts={TAB_MENU_SHORTCUTS}
                        items={tabMenuItems}
                        position={menuState.position}
                        visible={menuState.visible}
                        onClose={hideMenu}
                    />
                </div>
            )}

            {/* Editor Content with payload support. Every editor tab sizes itself to h-full and
                brings its own scroller, so this host must never scroll: a scrollbar here steals ~8px
                of client width from the tab, which re-clamps any absolutely-positioned overlay inside
                it, which removes the scrollbar again — a self-sustaining oscillation that ends with
                Chrome's ResizeObserver loop guard stranding the overlay outside its container. */}
            <div
                className="flex-1 min-h-0 overflow-hidden outline-none"
                tabIndex={-1}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={handleEditorBodyClick}
            >
                {group.tabs.map((tab) => {
                    if (!mountedTabIds.has(tab.id)) {
                        return null;
                    }
                    const isActive = tab.id === group.focus;
                    return (
                        <div
                            key={tab.survivesReload ? tab.id : `${tab.id}:${reloadGeneration}`}
                            className="h-full w-full"
                            style={{ display: isActive ? undefined : "none" }}
                            aria-hidden={isActive ? undefined : true}
                            // Lets an edit be traced back to the tab it was made in from the event
                            // that made it (see `previewTabPromotion`).
                            {...{ [EDITOR_TAB_BODY_ATTRIBUTE]: tab.id }}
                        >
                            <WorkspacePanelErrorBoundary
                                regionLabel={String(tab.title)}
                                isolationKey={tab.id}
                            >
                                {/* A kept-alive tab keeps its popups too, and a popup portalled to
                                    the body is not inside the box that just went `display: none`.
                                    This is how it learns to put itself away. */}
                                <HostVisibility visible={isActive}>
                                    <EditedAsset assetId={assetOf(tab)}>
                                        <tab.component tabId={tab.id} payload={tab.payload} active={isActive} />
                                    </EditedAsset>
                                </HostVisibility>
                            </WorkspacePanelErrorBoundary>
                        </div>
                    );
                })}
                {!activeTab && (
                    <div className="h-full flex flex-col items-center justify-center gap-3 text-fg-subtle">
                        <p>{t("workspace.shell.noActiveEditor")}</p>
                        {recovery ? null : (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    openQuickOpen();
                                }}
                                className="flex items-center gap-2 px-3 h-9 rounded-md border border-edge text-sm text-fg-muted hover:text-fg hover:bg-surface transition-colors"
                                data-tip={quickOpenLabel}
                                data-tip-shortcut={quickOpenShortcut}
                            >
                                <Search className="w-4 h-4" />
                                <span>{quickOpenLabel}</span>
                            </button>
                        )}
                    </div>
                )}
            </div>

            <EditorGroupDropOverlay zone={dropZone} />
        </div>
    );
}
