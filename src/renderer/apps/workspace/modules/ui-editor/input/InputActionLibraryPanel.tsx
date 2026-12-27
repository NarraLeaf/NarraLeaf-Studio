import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent } from "react";
import { FilePlus2, MoreVertical, Plus } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { ToolbarButton } from "@/lib/components/elements/ToolbarButton";
import {
    UI_INPUT_ACTION_BLANK_PRESET_ID,
    UI_INPUT_ACTION_PRESETS,
    type UIInputActionDef,
    type UIInputBinding,
} from "@shared/types/ui-editor/inputAction";
import { UI_NAVIGATION_SLOTS, type UINavigationSlot } from "@shared/types/ui-editor/navigation";
import type { UIDocumentService } from "@/lib/workspace/services/ui-editor/UIDocumentService";
import { navigationSlotName, navigationSlotNames } from "@/lib/ui-editor/inputActionNames";
import { Select, type SelectOption } from "@/lib/components/elements/Select";
import type { UIService } from "@/lib/workspace/services/core/UIService";
import { ContextMenu, type ContextMenuDef, useContextMenu } from "@/lib/components/elements/ContextMenu";
import { createInputDialog } from "@/lib/components/dialogs";
import { useTranslation } from "@/lib/i18n";
import { HelpTrigger } from "@/lib/help";
import { useFreezeGuard } from "../../../components/ui/freezeGuard";
import { StackSection } from "../../../components/ui/SectionStack";
import { InputBindingList } from "./InputBindingList";
import { interfaceDocumentFreezeScope } from "../uiFreezeScope";
import { onInputActionPanelFocus } from "./inputActionPanelFocus";
import { answeredActionIdsForSelection, scrollRowIntoListView } from "../panel/selectionHighlights";
import { useSelectionHighlight } from "../panel/useSelectionHighlight";

/** How long the section, or the one action asked for, stays marked after a request to show it. */
const FOCUS_FLASH_MS = 1600;

type InputActionLibraryPanelProps = {
    documentService: UIDocumentService | null;
    uiService: UIService | null;
    /** Whether the section is open; the rail remembers it per project (`useRailSections`). */
    open: boolean;
    /** Open or close the section - a request to show an action opens it this way. */
    onOpenChange: (open: boolean) => void;
};

/** How many interfaces answer each action, in one pass over the document. */
function countAnsweringSurfaces(documentService: UIDocumentService | null): Record<string, number> {
    if (!documentService) {
        return {};
    }
    const counts: Record<string, number> = {};
    for (const surface of documentService.getDocument().surfaces) {
        for (const enablement of surface.actions ?? []) {
            counts[enablement.actionId] = (counts[enablement.actionId] ?? 0) + 1;
        }
    }
    return counts;
}

/**
 * The project's input vocabulary, beside the interfaces that answer it.
 *
 * Here rather than in a panel of its own because it is the same kind of thing as the Component
 * Library directly below it: a project-level table with no canvas, read by every interface, edited
 * in one place. An author who has just written "click here means advance" on a page finds the word
 * "advance" defined one section down the same rail.
 *
 * The actions live here and only here: an interface says whether it answers one, not what it is.
 * Folded on a project that has never opened it, like the library above it (see `railSections.ts`):
 * the interface list is what the rail is for. Somebody who needs an action from elsewhere - the
 * inspector's Input section - opens it through `requestInputActionPanelFocus`.
 */
export function InputActionLibraryPanel({ documentService, uiService, open, onOpenChange }: InputActionLibraryPanelProps) {
    const { t, tn } = useTranslation();
    // Browsable while frozen, as the component library is: reading the vocabulary costs nothing,
    // and only creating, renaming, rebinding and deleting are off.
    const freeze = useFreezeGuard(interfaceDocumentFreezeScope());
    // Read by the focus listener, which subscribes once.
    const onOpenChangeRef = useRef(onOpenChange);
    onOpenChangeRef.current = onOpenChange;
    const [highlighted, setHighlighted] = useState(false);
    const [actions, setActions] = useState<UIInputActionDef[]>([]);
    const { menuState, showMenu, hideMenu } = useContextMenu();
    const [menuItems, setMenuItems] = useState<ContextMenuDef>([]);
    const inputDialog = useMemo(() => (uiService ? createInputDialog(uiService) : null), [uiService]);
    /**
     * The actions the interface being looked at answers - its Input section's list, drawn here as a
     * frame on each row. See `answeredActionIdsForSelection` for why that, and not anything about
     * the selected element, is what an action is relevant to.
     */
    const answeredHere = useSelectionHighlight(uiService, documentService, answeredActionIdsForSelection);
    /** The one action somebody asked for by name, marked for a moment on top of its frame. */
    const [flashId, setFlashId] = useState<string | null>(null);
    const listRef = useRef<HTMLDivElement | null>(null);
    const rowRefs = useRef(new Map<string, HTMLDivElement>());
    /** A row that has to be brought into view once the render that shows it has landed. */
    const scrollTargetRef = useRef<string | null>(null);

    useEffect(() => {
        if (!documentService) {
            setActions([]);
            return undefined;
        }
        const refresh = () => setActions(Object.values(documentService.getInputActions()));
        refresh();
        return documentService.onDocumentChanged(refresh);
    }, [documentService]);

    // Which intent fills each navigation slot. The slots are the focus system's and fixed; the
    // intents are the project's, and any of them can fill one (see `navigation.ts`).
    const slotActions = useMemo(() => {
        const out: Partial<Record<UINavigationSlot, UIInputActionDef>> = {};
        for (const action of actions) {
            if (action.navigationSlot && !out[action.navigationSlot]) {
                out[action.navigationSlot] = action;
            }
        }
        return out;
    }, [actions]);
    const slotOptions = useMemo<SelectOption[]>(
        () => [
            { value: "", label: t("uiEditor.inputActions.navigationNone") },
            ...actions.map(action => ({ value: action.id, label: action.name })),
        ],
        [actions, t],
    );
    const emptySlots = UI_NAVIGATION_SLOTS.filter(slot => !slotActions[slot]).length;

    // `actions` is a fresh array on every document change, so this recounts exactly as often as the
    // numbers can move and no more.
    const answeredCounts = useMemo(() => countAnsweringSurfaces(documentService), [actions, documentService]);

    // Somebody on the other side of the workspace has said they need an action, or asked where one
    // is. Open, and mark the section - or bring that one action into view and mark it - for long
    // enough to be found: the request means "where is this", so answering it silently would be the
    // same as not answering. Opening is all it takes to come into view: the rail never scrolls, and
    // every section's header stays on screen however the height is shared.
    useEffect(() => onInputActionPanelFocus(actionId => {
        onOpenChangeRef.current(true);
        if (actionId) {
            scrollTargetRef.current = actionId;
            setFlashId(actionId);
            window.setTimeout(() => {
                setFlashId(current => (current === actionId ? null : current));
            }, FOCUS_FLASH_MS);
        } else {
            setHighlighted(true);
            window.setTimeout(() => setHighlighted(false), FOCUS_FLASH_MS);
        }
    }), []);

    // Following the selection: when the interface being looked at changes, the first action it
    // answers comes into view if the list has it scrolled away. Keyed on the set's identity, which
    // only changes when its contents do. Declared before the layout effect that scrolls, so both run
    // in the same commit and in this order.
    useLayoutEffect(() => {
        const first = actions.find(action => answeredHere.has(action.id));
        if (first) {
            scrollTargetRef.current = first.id;
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [answeredHere]);

    useLayoutEffect(() => {
        const targetId = scrollTargetRef.current;
        if (!targetId || !open) {
            return;
        }
        const list = listRef.current;
        const row = rowRefs.current.get(targetId);
        if (!list || !row) {
            return;
        }
        scrollTargetRef.current = null;
        scrollRowIntoListView(list, row);
    });

    /**
     * Create one action, starting from a preset.
     *
     * The preset fills in the name and the bindings and is then spent: what it laid down is edited
     * from the row like anything else, and nothing records that it was used. Blank is on the same
     * list rather than being a different button, because picking a starting point is one decision.
     */
    const handleCreate = useCallback(
        async (presetId: string) => {
            if (!documentService) {
                return;
            }
            const preset = UI_INPUT_ACTION_PRESETS.find(entry => entry.id === presetId);
            const suggestedName = preset && preset.id !== "blank"
                ? t(`uiEditor.inputActions.presets.${preset.id}` as never)
                : t("uiEditor.naming.inputAction", { index: actions.length + 1 });
            const name = inputDialog
                ? await inputDialog.show({
                      title: t("uiEditor.inputActions.createTitle"),
                      initialValue: suggestedName,
                      required: true,
                      maxLength: 100,
                  })
                : suggestedName;
            if (!name) {
                return;
            }
            documentService.createInputAction(name, preset?.bindings ?? []);
        },
        [actions.length, documentService, inputDialog, t],
    );

    const openCreateMenu = useCallback(
        (event: MouseEvent<HTMLButtonElement>) => {
            event.stopPropagation();
            const rows = UI_INPUT_ACTION_PRESETS.map(preset => ({
                id: `preset:${preset.id}`,
                label: t(`uiEditor.inputActions.presets.${preset.id}` as never),
                // Blank carries a picture and the templates do not: it is the row that lays nothing
                // down, and the mark is what keeps it from reading as one more template whose name
                // happens to be Blank.
                ...(preset.id === UI_INPUT_ACTION_BLANK_PRESET_ID
                    ? { icon: <FilePlus2 className="h-4 w-4" aria-hidden /> }
                    : {}),
                onClick: () => {
                    hideMenu();
                    void handleCreate(preset.id);
                },
            }));
            setMenuItems([rows[0]!, { id: "preset-separator", separator: true }, ...rows.slice(1)]);
            showMenu(event);
        },
        [handleCreate, hideMenu, showMenu, t],
    );

    const handleRename = useCallback(
        async (action: UIInputActionDef) => {
            if (!documentService || !inputDialog) {
                return;
            }
            const name = await inputDialog.showRenameDialog(action.name, "inputAction");
            if (name) {
                documentService.renameInputAction(action.id, name);
            }
        },
        [documentService, inputDialog],
    );

    const handleDelete = useCallback(
        async (action: UIInputActionDef) => {
            if (!documentService) {
                return;
            }
            const answered = answeredCounts[action.id] ?? 0;
            if (answered > 0 && uiService) {
                const confirmed = await uiService.showDestructiveConfirm(
                    t("uiEditor.inputActions.deleteConfirm", { name: action.name }),
                    tn("uiEditor.inputActions.deleteDetail", answered),
                    t("common.delete"),
                );
                if (!confirmed) {
                    return;
                }
            }
            documentService.deleteInputAction(action.id);
        },
        [answeredCounts, documentService, t, tn, uiService],
    );

    const openActionMenu = useCallback(
        (event: MouseEvent<HTMLButtonElement | HTMLDivElement>, action: UIInputActionDef) => {
            event.preventDefault();
            event.stopPropagation();
            setMenuItems([
                {
                    id: "rename",
                    label: t("uiEditor.inputActions.rename"),
                    ...freeze.menuRow(),
                    onClick: () => {
                        hideMenu();
                        void handleRename(action);
                    },
                },
                { id: "sep", separator: true },
                {
                    id: "delete",
                    label: t("uiEditor.inputActions.delete"),
                    ...freeze.menuRow(),
                    onClick: () => {
                        hideMenu();
                        void handleDelete(action);
                    },
                },
            ]);
            showMenu(event);
        },
        [freeze, handleDelete, handleRename, hideMenu, showMenu, t],
    );

    const setBindings = useCallback(
        (action: UIInputActionDef, bindings: UIInputBinding[]) => {
            documentService?.setInputActionBindings(action.id, bindings);
        },
        [documentService],
    );

    const renderRow = (action: UIInputActionDef) => {
        const name = action.name;
        // The slot the intent fills, unless its own name already says it - the starter project names
        // its navigation intents after their slots.
        const slotName = action.navigationSlot ? navigationSlotName(action.navigationSlot, t) : null;
        const slotTag = slotName && slotName !== action.name ? slotName : null;
        return (
            <div
                key={action.id}
                ref={node => {
                    if (node) {
                        rowRefs.current.set(action.id, node);
                    } else {
                        rowRefs.current.delete(action.id);
                    }
                }}
                data-input-action-id={action.id}
                data-canvas-highlight={answeredHere.has(action.id) ? "true" : undefined}
                className={cn(
                    "group rounded-md border border-edge bg-fill-subtle px-2 py-2 transition-colors",
                    // The same frame the component library draws round the
                    // definition behind a selected instance.
                    answeredHere.has(action.id) && "border-primary ring-1 ring-inset ring-primary",
                    flashId === action.id && "bg-primary/15",
                )}
                onContextMenu={event => openActionMenu(event, action)}
            >
                <div className="flex items-center gap-2">
                    <div
                        className="min-w-0 flex-1 truncate text-left text-xs font-medium text-fg"
                        data-tip={name}
                    >
                        {name}
                    </div>
                    {slotTag && (
                        <span
                            className="shrink-0 truncate rounded-md bg-fill px-1.5 py-0.5 text-2xs text-fg-muted"
                            data-tip={t("uiEditor.inputActions.navigationTag", { slot: slotTag })}
                        >
                            {slotTag}
                        </span>
                    )}
                    <span className="shrink-0 text-2xs text-fg-subtle">
                        {tn("uiEditor.inputActions.answered", answeredCounts[action.id] ?? 0)}
                    </span>
                    <button
                        type="button"
                        className="grid h-6 w-6 place-items-center rounded-md text-fg-muted hover:bg-fill hover:text-fg"
                        onClick={event => openActionMenu(event, action)}
                        data-tip={t("uiEditor.inputActions.actionOptions")}
                        aria-label={t("uiEditor.inputActions.actionOptions")}
                    >
                        <MoreVertical className="h-3.5 w-3.5" aria-hidden />
                    </button>
                </div>
                <div className="mt-2">
                    <InputBindingList
                        bindings={action.bindings}
                        onChange={bindings => setBindings(action, bindings)}
                    />
                </div>
            </div>
        );
    };

    return (
        <StackSection
            sectionId="inputActions"
            title={t("uiEditor.inputActions.title")}
            count={actions.length}
            actions={
                <ToolbarButton
                    size="xs"
                    onClick={openCreateMenu}
                    {...freeze.writes(!documentService, t("uiEditor.inputActions.create"))}
                    aria-label={t("uiEditor.inputActions.create")}
                >
                    <Plus className="h-4 w-4" aria-hidden />
                </ToolbarButton>
            }
            bodyClassName={cn("transition-colors", highlighted && "bg-primary/5")}
            data-help-topic="inputActions"
        >
            {/* The section's own scroller: it gets every pixel the section is given, and a
                wheel that reaches its end stops there. */}
            <div ref={listRef} className="nl-scroll-lane min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain py-2 pl-2">
                {actions.length === 0 ? (
                    <div className="rounded-md border border-dashed border-edge px-3 py-4 text-center text-xs text-fg-subtle">
                        {t("uiEditor.inputActions.empty")}
                    </div>
                ) : (
                    actions.map(renderRow)
                )}
                {/* The focus system's operations, in their fixed order, each filled by one of the
                    intents above - or by none, and then the game has no such operation. Its own
                    topic and `?`: whether the game can be played without a mouse is decided here,
                    and nothing in the rows says so. */}
                <div className="space-y-2" data-help-topic="focusNavigation">
                    <div className="group/help flex items-center justify-between gap-2 px-1 pt-2">
                        <span className="min-w-0 truncate text-2xs text-fg-muted">
                            {t("uiEditor.inputActions.navigationTitle")}
                        </span>
                        <HelpTrigger topic="focusNavigation" className="-my-1 h-5 w-5" />
                    </div>
                    <div className="space-y-1 rounded-md border border-edge bg-fill-subtle px-2 py-2">
                        {UI_NAVIGATION_SLOTS.map(slot => {
                            const slotName = navigationSlotName(slot, t);
                            const filledBy = slotActions[slot];
                            return (
                                <div key={slot} className="flex items-center gap-2" data-navigation-slot={slot}>
                                    <div className="min-w-0 flex-1 truncate text-xs text-fg" data-tip={slotName}>
                                        {slotName}
                                    </div>
                                    <Select
                                        className="w-36 shrink-0"
                                        fullWidth
                                        size="sm"
                                        options={slotOptions}
                                        value={filledBy?.id ?? ""}
                                        portalMenu
                                        ariaLabel={slotName}
                                        readOnly={!documentService || freeze.frozen}
                                        onChange={value => {
                                            const actionId = String(value);
                                            if (actionId) {
                                                documentService?.setInputActionNavigationSlot(actionId, slot);
                                            } else if (filledBy) {
                                                documentService?.setInputActionNavigationSlot(filledBy.id, null);
                                            }
                                        }}
                                    />
                                </div>
                            );
                        })}
                        {emptySlots > 0 && (
                            <ToolbarButton
                                size="xs"
                                className="mt-1 w-full justify-center"
                                onClick={() => documentService?.fillEmptyNavigationSlots(navigationSlotNames(t))}
                                {...freeze.writes(!documentService, t("uiEditor.inputActions.fillNavigationSlots"))}
                                aria-label={t("uiEditor.inputActions.fillNavigationSlots")}
                            >
                                {t("uiEditor.inputActions.fillNavigationSlots")}
                            </ToolbarButton>
                        )}
                    </div>
                </div>
            </div>
            <ContextMenu
                items={menuItems}
                position={menuState.position}
                visible={menuState.visible}
                onClose={hideMenu}
            />
        </StackSection>
    );
}
