/**
 * Variables panel (right sidebar). Always present, whether or not a story is open.
 *
 * The sections are split by OWNERSHIP, not by lifetime. The story document owns scene variables and
 * nothing else; the two project-level scopes - saved and global - live in the project variable
 * registry (`editor/variables.json`) and are created from here. Hence the order: the two scopes this
 * panel authors come first, and the scene scope - a read-only reflection of declaration rows the
 * author writes in the story with `/local` - comes last.
 *
 * That ownership split is also why the panel has two shapes. Saved and global are project resources
 * and render from the registry with no payload at all; the scene section needs a focused story, so
 * it appears only when a scene editor has published one (see `StorySceneEditorTab`), and is omitted
 * outright otherwise. Not an empty section, and not a line explaining its absence - a section that
 * cannot have content is not content.
 *
 * Project-level sections also include any matching declaration rows in the focused story. Those
 * story-owned rows open their declaration; registry-owned rows are edited in place.
 */

import { isImeKeyEvent } from "@/lib/utils/imeComposition";
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { ChevronDown, ChevronRight, HelpCircle, Plus, Trash2 } from "lucide-react";
import type { PanelComponentProps } from "../types";
import { useTranslation } from "@/lib/i18n";
import {
    CONTROL_SIZE_CLASS,
    CONTROL_SQUARE_CLASS,
    HintPopover,
    Select,
    type SelectOption,
} from "@/lib/components/elements";
import { ContextMenu, useContextMenu, type ContextMenuDef } from "@/lib/components/elements/ContextMenu";
import type { TranslationKey } from "@shared/i18n/catalog";
import { requestNamedRename, requestRename } from "../refactor/renameRequests";
import { VariableReferenceList } from "./VariableReferenceList";
import { cn } from "@/lib/utils/cn";
import { useWorkspace } from "@/apps/workspace/context";
import { useRegistry } from "@/apps/workspace/registry";
import { useFreezeGuard } from "@/apps/workspace/components/ui/freezeGuard";
import { Services } from "@/lib/workspace/services/services";
import { StoryService } from "@/lib/workspace/services/story/StoryService";
import type { UIService } from "@/lib/workspace/services/core/UIService";
import {
    LocalBlueprintService,
    VARIABLE_PANEL_HISTORY_SCOPE_ID,
} from "@/lib/workspace/services/ui-editor/LocalBlueprintService";
import { VariableRegistryService } from "@/lib/workspace/services/variables/VariableRegistryService";
import type {
    StoryDocument,
    StoryLiteralValue,
    StoryVariableRef,
    StoryVariableValueType,
} from "@shared/types/story";
import {
    declarationDefaultForType,
    findDeclarationBlock,
    savedVariableDefs,
    sceneVariableDefs,
    storyPersistentDefs,
} from "@shared/types/story";
import { formatBlueprintValueTypeLabel } from "@/lib/ui-editor/blueprint-nodes/structTypeLabels";
import type { VariableRegistryEntry } from "@shared/types/variables/registry";
import { buildMergedVariableView, type MergedPersistentEntry } from "@shared/variables/mergedPersistentView";
import { jumpToSearchTarget } from "../search/searchJump";
import { storyVariableReveal, type StoryVariablesPanelPayload } from "./storyVariablesPanelId";
import { usePanelRevealRequests } from "../search/panelRevealRequest";
import { REVEAL_MARK_MS } from "@/apps/workspace/components/ui/useTableRowReveal";
import { variableRegistryFreezeScope } from "./variablesFreezeScope";

const INPUT_CLASS = cn(
    CONTROL_SIZE_CLASS.sm,
    "w-full min-w-0 rounded-md border border-edge bg-surface-raised text-fg outline-none focus:border-primary/50",
);

/**
 * The two growing columns of a row - the name and the default - each sit in one of these.
 *
 * A wrapper rather than `flex-1` on the controls themselves: an input cannot shrink below its own
 * padding and border, so a flexed input starts 18px ahead of a flexed dropdown, and a boolean row
 * (dropdown default) laid its columns out 9px off the rows above and below it.
 */
const FIELD_SLOT_CLASS = "min-w-0 flex-1";

function formatDefault(value: StoryLiteralValue | undefined, valueType: StoryVariableValueType): string {
    if (value === undefined) return "";
    if (valueType === "json") return typeof value === "string" ? value : JSON.stringify(value);
    if (value === null) return "";
    return String(value);
}

function parseDefault(text: string, valueType: StoryVariableValueType): StoryLiteralValue {
    if (valueType === "json") {
        try {
            return JSON.parse(text) as StoryLiteralValue;
        } catch {
            return text;
        }
    }
    return text;
}

type VariableRow = { id: string; name: string; valueType: StoryVariableValueType; defaultValue?: StoryLiteralValue };

/**
 * The types a variable can be declared with, in the order the dropdown lists them. Both the read-only
 * rows and the dropdown name a type through `formatBlueprintValueTypeLabel`, the words a blueprint pin
 * reading the same variable uses.
 */
const VALUE_TYPES: readonly StoryVariableValueType[] = ["boolean", "number", "string", "json"];

function useValueTypeOptions(): SelectOption[] {
    const { t } = useTranslation();
    return useMemo(
        () =>
            VALUE_TYPES.map(valueType => ({
                value: valueType,
                label: formatBlueprintValueTypeLabel(valueType, t, "option"),
            })),
        [t],
    );
}

function VariableRowEditor(props: {
    row: VariableRow;
    onRename: (name: string) => void;
    onRetype: (valueType: StoryVariableValueType) => void;
    onDefault: (value: StoryLiteralValue) => void;
    onDelete: () => void;
    /** Whether the registry can carry a removal - see `VariableRegistryService.canDeleteEntry`. */
    removable: boolean;
}) {
    const { t } = useTranslation();
    // Scoped to the registry this panel writes, so a freeze that leaves that document writable does
    // not grey a row the author is meant to be editing.
    const freeze = useFreezeGuard(variableRegistryFreezeScope());
    const valueTypeOptions = useValueTypeOptions();
    const booleanOptions: SelectOption[] = useMemo(
        () => [
            { value: "true", label: t("storyVars.value.true") },
            { value: "false", label: t("storyVars.value.false") },
        ],
        [t],
    );
    const { removable } = props;
    // The name is a draft while the box has focus and is written once, on Enter or blur. Writing
    // every keystroke made a cleared box snap back (an empty name is refused) and swallowed letters
    // whenever a half-typed name collided with another variable, and each letter was its own undo.
    const [nameDraft, setNameDraft] = useState<string | null>(null);
    const revertNameRef = useRef(false);
    const [numberDraft, setNumberDraft] = useState<{ text: string; base: StoryLiteralValue | undefined } | null>(null);
    const displayedName = nameDraft ?? props.row.name;
    const commitName = () => {
        const draft = nameDraft;
        setNameDraft(null);
        if (revertNameRef.current) {
            revertNameRef.current = false;
            return;
        }
        const next = draft?.trim() ?? "";
        if (next && next !== props.row.name) {
            props.onRename(next);
        }
    };
    const displayedDefault = props.row.valueType === "number" && numberDraft && numberDraft.base === props.row.defaultValue
        ? numberDraft.text
        : formatDefault(props.row.defaultValue, props.row.valueType);
    return (
        <div className="flex items-center gap-1.5">
            {/* All three of these rewrite project data, and until this pass only the delete
                button beside them knew about the freeze: on a frozen project the author could rename
                a variable, retype it and edit its default, watch the row update, and lose all of it
                on thaw. `readOnly` rather than `disabled` on the two text boxes, matching what the
                inspector framework does with its own text fields - the name and the default are
                what the author came to READ, and a disabled input is dimmed past reading. */}
            {/* The name is what a row is found by, so it takes the larger share: a four-character name
                was cut in the panel at its default width. */}
            <div className={cn(FIELD_SLOT_CLASS, "flex-[1.25]")}>
                <input
                    className={INPUT_CLASS}
                    value={displayedName}
                    onChange={event => setNameDraft(event.target.value)}
                    onBlur={commitName}
                    onKeyDown={event => {
                        if (isImeKeyEvent(event)) return;
                        if (event.key === "Enter") {
                            event.preventDefault();
                            event.currentTarget.blur();
                        } else if (event.key === "Escape") {
                            event.preventDefault();
                            event.stopPropagation();
                            revertNameRef.current = true;
                            event.currentTarget.blur();
                        }
                    }}
                    readOnly={freeze.frozen}
                    data-tip={freeze.frozen ? freeze.reason : undefined}
                    aria-label={t("storyVars.row.nameAria")}
                />
            </div>
            <div className="w-20 shrink-0">
                <Select
                    options={valueTypeOptions}
                    value={props.row.valueType}
                    onChange={value => props.onRetype(String(value) as StoryVariableValueType)}
                    size="sm"
                    portalMenu
                    disabled={freeze.frozen}
                    fullWidth
                />
            </div>
            <div className={FIELD_SLOT_CLASS}>
                {props.row.valueType === "boolean" ? (
                    /* A boolean has two values, so it is picked rather than typed - in the words the
                       snapshot panel uses for the same values. As a text box it showed the code
                       spelling, and every keystroke re-read the box as "is it exactly `true`", so
                       typing the word letter by letter could never set it. Read-only rather than
                       disabled while frozen, for the reason the text boxes are. */
                    <Select
                        options={booleanOptions}
                        value={props.row.defaultValue === true ? "true" : props.row.defaultValue === false ? "false" : ""}
                        onChange={value => props.onDefault(value === "true")}
                        placeholder={t("storyVars.row.defaultPlaceholder")}
                        size="sm"
                        portalMenu
                        fullWidth
                        readOnly={freeze.frozen}
                        ariaLabel={t("storyVars.row.defaultAria")}
                    />
                ) : (
                    <input
                        className={INPUT_CLASS}
                        value={displayedDefault}
                        placeholder={t("storyVars.row.defaultPlaceholder")}
                        onChange={event => {
                            const text = event.target.value;
                            if (props.row.valueType === "number") {
                                const number = text.trim() ? Number(text) : NaN;
                                if (!Number.isFinite(number) || number === props.row.defaultValue) {
                                    setNumberDraft({ text, base: props.row.defaultValue });
                                    return;
                                }
                                setNumberDraft(null);
                                props.onDefault(number);
                                return;
                            }
                            props.onDefault(parseDefault(text, props.row.valueType));
                        }}
                        onBlur={() => setNumberDraft(null)}
                        readOnly={freeze.frozen}
                        data-tip={freeze.frozen ? freeze.reason : undefined}
                        aria-label={t("storyVars.row.defaultAria")}
                    />
                )}
            </div>
            <button
                type="button"
                className={cn(
                    CONTROL_SQUARE_CLASS.sm,
                    "flex items-center justify-center rounded-md text-fg-subtle hover:bg-fill hover:text-danger disabled:cursor-not-allowed disabled:opacity-40",
                )}
                onClick={props.onDelete}
                {...freeze.writes(
                    // ⚠ Off where the registry cannot carry a removal, and NOT because of the freeze:
                    // a team project leaves this document writable. Removing a variable also empties
                    // the blueprint nodes that named it, and a window holding no blueprint document
                    // cannot derive that sweep, so there the act is refused whole rather than half
                    // applied. See `VariableRegistryService.canDeleteEntry`.
                    !removable,
                    removable ? t("storyVars.row.delete") : t("storyVars.row.deleteUnavailable"),
                )}
            >
                <Trash2 className="h-3.5 w-3.5" />
            </button>
        </div>
    );
}

/**
 * A variable this panel does not own: it was declared as a row in the story, so the row is where it
 * is edited, and this is a way to get there.
 *
 * Nothing here says "click me". It is a `<button>`, so it carries the pointer cursor every other
 * clickable row in Studio carries, and hovering lifts it out of the muted palette the way the search
 * panel's hits do (fill behind it, the name up to full `text-fg`, the border from subtle to solid) -
 * three changes at once, which is what makes a static row read as a target. Nothing static
 * distinguishes it either: it is visibly not an input, and that IS the distinction from the editable
 * rows above it. The focus state is a border colour rather than a ring because `styles.css` kills
 * `box-shadow` on native buttons with `!important`, so a ring here would be dead code.
 */
export function VariableJumpRow(props: { name: string; valueType: StoryVariableValueType; onJump: () => void }) {
    const { t } = useTranslation();
    return (
        <button
            type="button"
            onClick={props.onJump}
            className={cn(
                CONTROL_SIZE_CLASS.sm,
                "flex w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-edge-subtle",
                "text-left text-fg-muted transition-colors duration-150",
                "hover:border-edge hover:bg-fill hover:text-fg focus:border-primary",
            )}
        >
            <span className="truncate">{props.name}</span>
            <span className="shrink-0 text-2xs text-fg-subtle">{formatBlueprintValueTypeLabel(props.valueType, t, "option")}</span>
        </button>
    );
}

/**
 * The chevron that opens a row's reads and writes. A row's own controls are the variable's fields, so
 * the references hang below the row rather than taking a column from it.
 */
function ReferenceToggle(props: { open: boolean; onToggle: () => void }) {
    const { t } = useTranslation();
    const Icon = props.open ? ChevronDown : ChevronRight;
    return (
        <button
            type="button"
            onClick={props.onToggle}
            aria-expanded={props.open}
            aria-label={t("refactor.refs.toggle" as TranslationKey)}
            data-tip={t("refactor.refs.toggle" as TranslationKey)}
            className={cn(CONTROL_SQUARE_CLASS.sm, "flex shrink-0 items-center justify-center rounded-md text-fg-subtle hover:bg-fill hover:text-fg")}
        >
            <Icon className="h-3.5 w-3.5" />
        </button>
    );
}

function SectionHeader(props: { title: string; hint: string; onAdd?: () => void }) {
    const { t } = useTranslation();
    // Declaring a variable writes project data. The hint popover beside it does not, and stays
    // open to a reader of a frozen project. Scoped to the registry, so a live session - which carries
    // creations - leaves the control working.
    const freeze = useFreezeGuard(variableRegistryFreezeScope());
    return (
        <div className="flex items-center justify-between">
            <div className="flex min-w-0 items-center gap-1">
                <div className="truncate text-xs font-medium text-fg">{props.title}</div>
                <HintPopover
                    text={props.hint}
                    icon={<HelpCircle className="h-3.5 w-3.5" />}
                    width={176}
                />
            </div>
            {props.onAdd ? (
                <button
                    type="button"
                    className="flex h-6 items-center gap-1 rounded-md border border-edge px-2 text-2xs text-fg-muted hover:border-primary/50 hover:text-fg disabled:cursor-not-allowed disabled:opacity-40"
                    onClick={props.onAdd}
                    {...freeze.writes()}
                >
                    <Plus className="h-3 w-3" /> {t("common.add")}
                </button>
            ) : null}
        </div>
    );
}

export function StoryVariablesPanel({ payload }: PanelComponentProps<StoryVariablesPanelPayload>) {
    const { t } = useTranslation();
    const { context, isInitialized } = useWorkspace();
    const { openEditorTab, setPanelVisibility } = useRegistry();
    const storyId = payload?.storyId;
    const sceneId = payload?.sceneId;

    const storyService = useMemo(
        () => (context && isInitialized ? context.services.get<StoryService>(Services.Story) : null),
        [context, isInitialized],
    );
    const blueprintService = useMemo(
        () => (context && isInitialized ? context.services.get<LocalBlueprintService>(Services.LocalBlueprint) : null),
        [context, isInitialized],
    );
    const registryService = useMemo(
        () =>
            context && isInitialized
                ? context.services.get<VariableRegistryService>(Services.VariableRegistry)
                : null,
        [context, isInitialized],
    );
    // Read per render rather than subscribed: it turns on whether the interface documents could be
    // read, which settles when the workspace opens.
    const removable = registryService?.canDeleteEntry() ?? true;

    const [document, setDocument] = useState<StoryDocument | null>(null);
    const [registryRows, setRegistryRows] = useState<{ saved: VariableRegistryEntry[]; persistent: VariableRegistryEntry[] }>(
        { saved: [], persistent: [] },
    );

    /**
     * The row a jump asked for - a search hit, a project check finding - and whether it has been
     * brought on screen yet. Marked until the mark expires, as every revealed row is.
     */
    const [revealed, setRevealed] = useState<{ variableId: string; token: number; scrolled: boolean } | null>(null);
    const revealToken = useRef(0);
    const rootRef = useRef<HTMLDivElement | null>(null);
    /** The rows whose reads and writes are open. */
    const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
    usePanelRevealRequests(storyVariableReveal, detail => {
        revealToken.current += 1;
        setRevealed({ variableId: detail.variableId, token: revealToken.current, scrolled: false });
        if (detail.references) {
            setExpanded(current => new Set(current).add(detail.variableId));
        }
    });

    const toggleExpanded = useCallback((variableId: string) => {
        setExpanded(current => {
            const next = new Set(current);
            if (!next.delete(variableId)) {
                next.add(variableId);
            }
            return next;
        });
    }, []);
    const rowMenu = useContextMenu();
    const [menuRow, setMenuRow] = useState<{ ref: StoryVariableRef; id: string } | null>(null);
    const openRowMenu = useCallback((event: ReactMouseEvent, ref: StoryVariableRef, id: string) => {
        setMenuRow({ ref, id });
        rowMenu.showMenu(event);
    }, [rowMenu]);
    const rowMenuItems: ContextMenuDef = menuRow ? [
        {
            id: "rename",
            label: t("refactor.menu.rename" as TranslationKey),
            onClick: () => requestRename({ kind: "variable", ref: menuRow.ref, storyId }),
        },
        {
            id: "references",
            label: t("refactor.menu.findReferences" as TranslationKey),
            onClick: () => setExpanded(current => new Set(current).add(menuRow.id)),
        },
    ] : [];

    useEffect(() => {
        if (!storyService || !storyId) {
            setDocument(null);
            return;
        }
        const read = () => {
            try {
                setDocument({ ...storyService.getStoryDocument(storyId) });
            } catch {
                setDocument(null);
            }
        };
        read();
        return storyService.onDocumentChanged(event => {
            if (event.storyId === storyId) setDocument({ ...event.document });
        });
    }, [storyService, storyId]);

    useEffect(() => {
        if (!blueprintService || !registryService) return;
        const read = () => {
            setRegistryRows({
                saved: blueprintService.listSavedVariables(),
                persistent: blueprintService.listPersistentVariables(),
            });
        };
        read();
        // The registry's own event, not the blueprint history one this panel used to watch. Every
        // registry mutation emits it, including the ones history coalesces or refuses to record - and
        // a refused edit is exactly when a controlled input must be re-rendered, or the box keeps
        // showing text the registry already rejected (an emptied name). Undo/redo restores the
        // registry through `replaceRegistry`, which emits it too, so one subscription covers both.
        return registryService.onRegistryChanged(read);
    }, [blueprintService, registryService]);

    // Both project-level scopes are the merged view: registry entries (authored here) unioned with
    // whatever declaration rows the story still carries for that scope.
    const savedRows: MergedPersistentEntry[] = useMemo(
        () =>
            buildMergedVariableView(registryRows.saved, document ? Object.values(savedVariableDefs(document)) : [])
                .entries,
        [registryRows.saved, document],
    );
    const persistentRows: MergedPersistentEntry[] = useMemo(
        () =>
            buildMergedVariableView(registryRows.persistent, document ? Object.values(storyPersistentDefs(document)) : [])
                .entries,
        [registryRows.persistent, document],
    );
    const sceneRows: VariableRow[] = useMemo(() => {
        if (!document || !sceneId) return [];
        const scene = document.scenes[sceneId];
        return scene ? Object.values(sceneVariableDefs(scene)) : [];
    }, [document, sceneId]);

    // Scrolled once its row is drawn: the registry is read in an effect, so a request that arrives
    // with the panel mounting can be a render ahead of the rows it names.
    useEffect(() => {
        if (!revealed || revealed.scrolled) {
            return;
        }
        const row = Array.from(rootRef.current?.querySelectorAll<HTMLElement>("[data-variable-id]") ?? [])
            .find(element => element.dataset.variableId === revealed.variableId);
        if (!row) {
            return;
        }
        row.scrollIntoView({ block: "center" });
        setRevealed({ ...revealed, scrolled: true });
    }, [revealed, savedRows, persistentRows, sceneRows]);

    const revealedToken = revealed?.token ?? null;
    useEffect(() => {
        if (revealedToken === null) {
            return;
        }
        const timer = window.setTimeout(() => {
            setRevealed(current => (current?.token === revealedToken ? null : current));
        }, REVEAL_MARK_MS);
        return () => window.clearTimeout(timer);
    }, [revealedToken]);

    /**
     * Open the declaration row that declares this variable.
     *
     * `variableId` is the declaration BLOCK id (that is what the v6 tables key by), so the lookup is
     * the same one every ref-to-row jump uses, and the navigation is the search panel's deep link
     * rather than a second way to open a scene editor at a block.
     */
    const jumpToDeclaration = useCallback(
        (variableId: string) => {
            if (!document) return;
            const found = findDeclarationBlock(document, variableId);
            if (!found) return;
            jumpToSearchTarget(
                {
                    kind: "storyBlock",
                    storyId: document.id,
                    sceneId: found.sceneId,
                    blockId: found.block.id,
                    storyName: document.name,
                    // The scene is the one the walk just found it in, so the fallback is unreachable;
                    // empty rather than invented, which lets the jump's own `sceneName || storyName`
                    // name the tab if it ever is reached.
                    sceneName: document.scenes[found.sceneId]?.name ?? "",
                },
                { openEditorTab, setPanelVisibility, context },
            );
        },
        [document, openEditorTab, setPanelVisibility, context],
    );

    /**
     * The new row, in view with its name selected, ready to be typed over. Adding one used to leave
     * focus on the button, with the row possibly below the fold of a long list.
     */
    const focusNewRow = useCallback((id: string) => {
        window.requestAnimationFrame(() => {
            const row = window.document.querySelector<HTMLElement>(`[data-variable-id="${CSS.escape(id)}"]`);
            row?.scrollIntoView({ block: "nearest" });
            const input = row?.querySelector<HTMLInputElement>("input");
            input?.focus();
            input?.select();
        });
    }, []);

    // The default each variable last had under each type, so a retype and back gives it back
    // instead of resetting it to the new type's starting value.
    const defaultsByTypeRef = useRef(new Map<string, Partial<Record<StoryVariableValueType, StoryLiteralValue>>>());

    const addSaved = useCallback(() => {
        // Created immediately, with the registry's own generated name and the simplest type there is;
        // the row that appears is the editor for it. A modal asking for a name first would be the
        // blueprint member tree's gesture, not this panel's - here every other row is edited in place.
        const created = blueprintService?.createSavedRegistryVariable(VARIABLE_PANEL_HISTORY_SCOPE_ID, {
            valueType: "boolean",
            defaultValue: false,
        });
        if (created) focusNewRow(created.id);
    }, [blueprintService, focusNewRow]);

    const addPersistent = useCallback(() => {
        const created = blueprintService?.createPersistentVariable(VARIABLE_PANEL_HISTORY_SCOPE_ID, {
            valueType: "boolean",
            defaultValue: false,
        });
        if (created) focusNewRow(created.id);
    }, [blueprintService, focusNewRow]);

    /**
     * Asks before a variable goes. The bin sat one click from the name box, and removing a variable
     * also empties every blueprint node that named it - a sweep through other documents that the
     * panel's own undo cannot be counted on to bring back whole.
     */
    const confirmRemove = useCallback(async (name: string, remove: () => void) => {
        const ui = context?.services.get<UIService>(Services.UI);
        if (!ui) return;
        const confirmed = await ui.showDestructiveConfirm(
            t("storyVars.row.deleteConfirm", { name }),
            t("storyVars.row.deleteDetail"),
            t("common.delete"),
        );
        if (confirmed) remove();
    }, [context, t]);

    /** One project-level row: editable when this panel owns it, a jump when the story does. */
    const renderProjectRow = (
        scope: "saved" | "persistent",
        entry: MergedPersistentEntry,
        edit: {
            rename: (id: string, name: string) => void;
            /**
             * Retype, and write the starting value the new type calls for, as ONE act.
             *
             * Not two calls. The two fields hold each other up, and inside a live session two
             * operations would be built one from the other's unapplied result - the second carrying
             * the old value type and undoing the retype everywhere.
             */
            retype: (id: string, valueType: StoryVariableValueType, defaultValue: StoryLiteralValue) => void;
            setDefault: (id: string, value: StoryLiteralValue) => void;
            remove: (id: string) => void;
        },
    ) => (
        // The row a jump lands on carries its id, and the mark while it lasts - drawn outside the row,
        // in the panel's padding, so it does not sit on the boxes' own borders.
        <div
            key={entry.storageKey}
            data-variable-id={entry.id}
            data-revealed={revealed?.variableId === entry.id ? "" : undefined}
            className={cn("rounded-md", revealed?.variableId === entry.id && "ring-1 ring-primary")}
            onContextMenu={event => openRowMenu(event, { scope, variableId: entry.id } as StoryVariableRef, entry.id)}
        >
            <div className="flex items-center gap-1">
                <ReferenceToggle open={expanded.has(entry.id)} onToggle={() => toggleExpanded(entry.id)} />
                <div className="min-w-0 flex-1">
                    {entry.source === "story" ? (
                        <VariableJumpRow
                            name={entry.name}
                            valueType={entry.valueType}
                            onJump={() => jumpToDeclaration(entry.id)}
                        />
                    ) : (
                        <VariableRowEditor
                            row={entry}
                            onRename={name => {
                                // Saved and persistent variables share one namespace in the story
                                // (`{name}`), so a name taken in either scope is refused here - the
                                // two used to be checked each against its own list only.
                                const taken = [...savedRows, ...persistentRows]
                                    .some(other => other.id !== entry.id && other.name === name);
                                if (taken) {
                                    context?.services.get<UIService>(Services.UI).showNotification(
                                        t("storyVars.row.nameTaken", { name }),
                                        "warning",
                                    );
                                    return;
                                }
                                requestNamedRename(
                                    { kind: "variable", ref: { scope, variableId: entry.id } as StoryVariableRef, storyId },
                                    name,
                                    () => edit.rename(entry.id, name),
                                );
                            }}
                            onRetype={valueType => {
                                const remembered = defaultsByTypeRef.current.get(entry.id) ?? {};
                                remembered[entry.valueType] = entry.defaultValue;
                                defaultsByTypeRef.current.set(entry.id, remembered);
                                const previous = remembered[valueType];
                                edit.retype(entry.id, valueType, previous !== undefined ? previous : declarationDefaultForType(valueType));
                            }}
                            onDefault={value => edit.setDefault(entry.id, value)}
                            onDelete={() => void confirmRemove(entry.name, () => edit.remove(entry.id))}
                            removable={removable}
                        />
                    )}
                </div>
            </div>
            {expanded.has(entry.id) ? (
                <VariableReferenceList variableRef={{ scope, variableId: entry.id } as StoryVariableRef} storyId={storyId} />
            ) : null}
        </div>
    );

    return (
        <div ref={rootRef} className="flex flex-col gap-4 overflow-y-auto p-3">
            <div className="flex flex-col gap-2">
                <SectionHeader title={t("storyVars.saved.title")} hint={t("storyVars.saved.hint")} onAdd={addSaved} />
                {/* An empty scope lists nothing. The + in the header above it is the action, and a
                    line saying the list is empty would only be describing the list. */}
                <div className="flex flex-col gap-1.5">
                    {savedRows.map(entry =>
                        renderProjectRow("saved", entry, {
                            rename: (id, name) =>
                                blueprintService?.renameSavedRegistryVariable(VARIABLE_PANEL_HISTORY_SCOPE_ID, id, name),
                            retype: (id, valueType, defaultValue) =>
                                blueprintService?.setSavedRegistryVariableValueType(
                                    VARIABLE_PANEL_HISTORY_SCOPE_ID,
                                    id,
                                    valueType,
                                    defaultValue,
                                ),
                            setDefault: (id, value) =>
                                blueprintService?.setSavedRegistryVariableDefault(VARIABLE_PANEL_HISTORY_SCOPE_ID, id, value),
                            remove: id => blueprintService?.deleteSavedRegistryVariable(VARIABLE_PANEL_HISTORY_SCOPE_ID, id),
                        }),
                    )}
                </div>
            </div>

            <div className="flex flex-col gap-2">
                <SectionHeader
                    title={t("storyVars.persistent.title")}
                    hint={t("storyVars.persistent.hint")}
                    onAdd={addPersistent}
                />
                <div className="flex flex-col gap-1.5">
                    {persistentRows.map(entry =>
                        renderProjectRow("persistent", entry, {
                            rename: (id, name) =>
                                blueprintService?.renamePersistentVariable(VARIABLE_PANEL_HISTORY_SCOPE_ID, id, name),
                            retype: (id, valueType, defaultValue) =>
                                blueprintService?.setPersistentVariableValueType(
                                    VARIABLE_PANEL_HISTORY_SCOPE_ID,
                                    id,
                                    valueType,
                                    defaultValue,
                                ),
                            setDefault: (id, value) =>
                                blueprintService?.setPersistentVariableDefault(VARIABLE_PANEL_HISTORY_SCOPE_ID, id, value),
                            remove: id => blueprintService?.deletePersistentVariable(VARIABLE_PANEL_HISTORY_SCOPE_ID, id),
                        }),
                    )}
                </div>
            </div>

            {/* Present only while a scene editor is focused: with no scene there is no scope, so the
                section has nothing to be empty ABOUT and is dropped rather than shown blank.

                No `+` even then: a scene variable is declared with `/local` in the scene itself,
                which is also the only place it can be edited - so every row here is a way back to
                that line. */}
            {storyId && sceneId ? (
                <div className="flex flex-col gap-2">
                    <SectionHeader title={t("storyVars.scene.title")} hint={t("storyVars.scene.hint")} />
                    <div className="flex flex-col gap-1.5">
                        {sceneRows.map(row => (
                            <div
                                key={row.id}
                                data-variable-id={row.id}
                                data-revealed={revealed?.variableId === row.id ? "" : undefined}
                                className={cn("rounded-md", revealed?.variableId === row.id && "ring-1 ring-primary")}
                                onContextMenu={event => openRowMenu(event, { scope: "scene", variableId: row.id }, row.id)}
                            >
                                <div className="flex items-center gap-1">
                                    <ReferenceToggle open={expanded.has(row.id)} onToggle={() => toggleExpanded(row.id)} />
                                    <div className="min-w-0 flex-1">
                                        <VariableJumpRow
                                            name={row.name}
                                            valueType={row.valueType}
                                            onJump={() => jumpToDeclaration(row.id)}
                                        />
                                    </div>
                                </div>
                                {expanded.has(row.id) ? (
                                    <VariableReferenceList variableRef={{ scope: "scene", variableId: row.id }} storyId={storyId} />
                                ) : null}
                            </div>
                        ))}
                    </div>
                </div>
            ) : null}
            {rowMenu.menuState.visible ? (
                <ContextMenu
                    items={rowMenuItems}
                    position={rowMenu.menuState.position}
                    visible
                    onClose={rowMenu.hideMenu}
                />
            ) : null}
        </div>
    );
}
