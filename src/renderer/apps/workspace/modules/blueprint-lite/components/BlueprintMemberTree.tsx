import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type {
    Blueprint,
    BlueprintVariable,
    LiteralValue,
} from "@shared/types/blueprint/document";
import { listBlueprintEventIds } from "@shared/blueprint/blueprintEventOrder";
import { listScriptLayers } from "@shared/blueprint/blueprintLayers";
import { factoryLayerNameKey } from "@shared/types/ui-editor/ownerLabels";
import { BlueprintLayerKindBadge } from "./BlueprintLayerKindBadge";
import type { VariableRegistryEntry } from "@shared/types/variables/registry";
import { requestNamedRename } from "@/apps/workspace/modules/refactor/renameRequests";
import type { LocalBlueprintService } from "@/lib/workspace/services/ui-editor/LocalBlueprintService";
import type { VariableRegistryService } from "@/lib/workspace/services/variables/VariableRegistryService";
import type { BlueprintEditorGraphView } from "../state/useBlueprintEditorState";
import type { BlueprintGraphEditorDiagnostic } from "@/lib/workspace/services/ui-editor/blueprint/graphValidation";
import { ContextMenu, type ContextMenuDef, useContextMenu } from "@/lib/components/elements/ContextMenu";
import { BlueprintLiteralValueControl } from "./BlueprintLiteralValueControl";
import { useWorkspace } from "@/apps/workspace/context";
import { useFreezeGuard, type FreezeGuard } from "@/apps/workspace/components/ui/freezeGuard";
import { BLUEPRINT_MEMBER_TREE_PATHS } from "@shared/documents/specs/uiEditorPaths";
import { Services } from "@/lib/workspace/services/services";
import { UIService } from "@/lib/workspace/services/ui";
import { createInputDialog } from "@/lib/components/dialogs";
import { GLOBAL_MAIN_OWNER_KEY } from "@/lib/workspace/services/ui-editor/blueprint/ownerKeys";
import { BlueprintVariableDialogContent, type BlueprintVariableDialogValue } from "./BlueprintVariableDialogContent";
import { ChevronDown, ChevronRight, LibraryBig, Plus, Save, Trash2 } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import type { UseTranslation } from "@/lib/i18n";
import { isImeKeyEvent } from "@/lib/utils/imeComposition";
import { cn } from "@/lib/utils/cn";
import { formatBlueprintValueTypeLabel } from "@/lib/ui-editor/blueprint-nodes/structTypeLabels";

const FIELD_INPUT =
    "w-full rounded-md border border-edge-strong bg-fill-subtle px-2 py-1 text-2xs text-fg outline-none transition-colors focus:border-primary";

type Props = {
    blueprint: Blueprint;
    blueprintId: string;
    /** Bumps when blueprint / uigraphs document mutates (keeps member lists in sync with in-place object updates). */
    blueprintDocumentRevision: number;
    graphView: BlueprintEditorGraphView | null;
    diagnostics: BlueprintGraphEditorDiagnostic[];
    localBp: LocalBlueprintService;
    surfaceId?: string;
    widgetElementType?: string;
    variableGroupOpenState?: Partial<Record<BlueprintVariableGroupKey, boolean>>;
    onVariableGroupOpenChange?: (groupKey: BlueprintVariableGroupKey, open: boolean) => void;
    onSelectLayer: (layerId: string) => void;
    onAddLayer: () => void | Promise<void>;
    /** Opens the template library, which adds a layer from a template. */
    onOpenTemplateLibrary?: () => void;
    onDeleteLayer: (layerId: string) => void;
};

export type BlueprintVariableGroupKey = "page" | "global" | "persistent";

type VariableGroup = {
    key: BlueprintVariableGroupKey;
    label: string;
    scopeLabel: string;
    blueprintId: string;
    blueprint: Blueprint;
    defaultOpen: boolean;
    accentClass: string;
    emptyText: string;
};

/**
 * A layer's name as this panel shows it and starts a rename from: a layer Studio seeded reads as the
 * title of the event that starts it (see `factoryLayerNameKey`), any other as its own name.
 */
function shownLayerName(id: string, name: string | undefined, t: UseTranslation["t"]): string | undefined {
    const key = factoryLayerNameKey(id, name);
    return key ? t(key) : name;
}

function countForGraph(
    diagnostics: BlueprintGraphEditorDiagnostic[],
    kind: "event" | "function",
    graphId: string,
): { errors: number; warnings: number } {
    let errors = 0;
    let warnings = 0;
    for (const d of diagnostics) {
        const t = d.target;
        if (!t || (t.kind !== "graph" && t.kind !== "node") || t.graphKind !== kind || t.graphId !== graphId) {
            continue;
        }
        if (d.severity === "error") {
            errors += 1;
        } else if (d.severity === "warning") {
            warnings += 1;
        }
    }
    return { errors, warnings };
}

function CollapsibleSection({
    title,
    titleIcon,
    defaultOpen,
    open,
    onOpenChange,
    action,
    children,
}: {
    title: string;
    titleIcon?: ReactNode;
    defaultOpen: boolean;
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    action?: ReactNode;
    children: ReactNode;
}) {
    const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
    const actualOpen = open ?? uncontrolledOpen;
    const setOpen = (next: boolean) => {
        if (open === undefined) {
            setUncontrolledOpen(next);
        }
        onOpenChange?.(next);
    };

    return (
        <section className="shrink-0">
            <div className="mb-1 flex items-center justify-between gap-2 text-2xs text-fg-muted">
                <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-1 text-left hover:text-fg-muted"
                    onClick={() => setOpen(!actualOpen)}
                >
                    {actualOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                    {titleIcon}
                    <span className="truncate">{title}</span>
                </button>
                {action}
            </div>
            {actualOpen ? children : null}
        </section>
    );
}

function BlueprintVariableRow({
    v,
    blueprintId,
    localBp,
    uiService,
    scopeLabel,
    accentClass,
    freeze,
}: {
    v: BlueprintVariable;
    blueprintId: string;
    localBp: LocalBlueprintService;
    uiService: UIService | null;
    scopeLabel: string;
    accentClass: string;
    /** The tree's guard, threaded down: everything a row offers rewrites the blueprint document. */
    freeze: FreezeGuard;
}) {
    const { t } = useTranslation();
    const [draftName, setDraftName] = useState(v.name);
    const cancelRenameRef = useRef(false);

    useEffect(() => {
        setDraftName(v.name);
    }, [v.id, v.name]);

    const commitName = useCallback(() => {
        if (cancelRenameRef.current) {
            cancelRenameRef.current = false;
            return;
        }
        const next = draftName.trim();
        if (!next) {
            setDraftName(v.name);
            return;
        }
        if (next !== v.name) {
            localBp.renameBlueprintVariable(blueprintId, v.id, next);
        }
    }, [blueprintId, draftName, localBp, v.id, v.name]);

    return (
        <div className="group rounded-md border border-edge bg-surface-sunken px-2 py-1.5 space-y-1.5">
            <div className="flex items-center justify-between gap-1">
                <div className="flex min-w-0 items-center gap-1.5">
                    <span className={`text-2xs ${accentClass}`}>{scopeLabel}</span>
                    {v.valueType ? (
                        <span className="truncate rounded-md border border-edge bg-fill-subtle px-1 py-0.5 font-mono text-2xs text-fg-muted">
                            {formatBlueprintValueTypeLabel(v.valueType, t)}
                        </span>
                    ) : null}
                </div>
                <button
                    type="button"
                    aria-label={t("blueprint.memberTree.deleteVariableLabel", { name: v.name })}
                    className="-m-0.5 rounded-md p-1 text-danger/90 opacity-0 transition-opacity hover:bg-danger/15 hover:text-danger group-hover:opacity-100 disabled:cursor-not-allowed disabled:group-hover:opacity-40"
                    // Deleting a variable rewrites the blueprint; on a frozen project the confirm
                    // dialog still appeared and the variable was still there afterwards.
                    {...freeze.writes(false, t("blueprint.memberTree.deleteVariableLabel", { name: v.name }))}
                    onClick={() => {
                        if (!uiService) {
                            return;
                        }
                        void (async () => {
                            const ok = await uiService.showDestructiveConfirm(
                                t("blueprint.memberTree.deleteVariableConfirm", { name: v.name }),
                                t("blueprint.memberTree.deleteVariableDetail"),
                                t("common.delete"),
                            );
                            if (ok) {
                                localBp.deleteBlueprintVariable(blueprintId, v.id);
                            }
                        })();
                    }}
                >
                    <Trash2 className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden />
                </button>
            </div>
            {/*
                Read-only rather than disabled while frozen: the name IS what the author opened an
                old revision to read, and a disabled input dims it past the point of reading. Typing
                into it renamed the variable and the rename was discarded on thaw.
            */}
            <input
                className={`${FIELD_INPUT} font-mono`}
                value={draftName}
                readOnly={freeze.frozen}
                data-tip={freeze.frozen ? freeze.reason : undefined} aria-label={freeze.frozen ? freeze.reason : undefined}
                onChange={e => setDraftName(e.target.value)}
                onBlur={commitName}
                onKeyDown={e => {
                    e.stopPropagation();
                    if (isImeKeyEvent(e)) {
                        return;
                    }
                    if (e.key === "Enter") {
                        e.preventDefault();
                        e.currentTarget.blur();
                    } else if (e.key === "Escape") {
                        e.preventDefault();
                        cancelRenameRef.current = true;
                        setDraftName(v.name);
                        e.currentTarget.blur();
                    }
                }}
            />
            <div>
                <div className="mb-0.5 text-2xs text-fg-subtle">{t("blueprint.memberTree.default")}</div>
                {/*
                    The clamp is around the default editor rather than inside it: the literal control
                    is a dumb type dropdown plus a value box with no notion of a freeze, and every
                    control in it writes. A `disabled` fieldset with `display: contents` takes no part
                    in layout and disables the lot per HTML, so a value type added later is covered
                    without anyone remembering this.
                */}
                <FreezeClamp frozen={freeze.frozen}>
                    <BlueprintLiteralValueControl
                        variant="inspector"
                        value={v.defaultValue ?? null}
                        onChange={next =>
                            localBp.setBlueprintVariableDefault(blueprintId, v.id, normalizeVariableDefault(next))
                        }
                    />
                </FreezeClamp>
            </div>
        </div>
    );
}

/**
 * The read-only clamp a frozen workspace puts around a default-value editor.
 *
 * `display: contents` so it is invisible to layout, and the browser's own `disabled` fieldset rather
 * than a prop on each control, for the reason `FieldRenderer` and `BlueprintFlowNode` give: a
 * subtree of writing controls stays covered no matter what is added to it later.
 */
function FreezeClamp({ frozen, children }: { frozen: boolean; children: ReactNode }) {
    if (!frozen) {
        return <>{children}</>;
    }
    return (
        <fieldset disabled aria-readonly style={{ display: "contents" }}>
            {children}
        </fieldset>
    );
}

function BlueprintPersistentVariableRow({
    v,
    historyBlueprintId,
    localBp,
    uiService,
    freeze,
}: {
    v: VariableRegistryEntry;
    historyBlueprintId: string;
    localBp: LocalBlueprintService;
    uiService: UIService | null;
    /** The tree's guard: a persistent variable is registry state, and the registry is project data. */
    freeze: FreezeGuard;
}) {
    const { t } = useTranslation();
    const [draftName, setDraftName] = useState(v.name);
    const cancelRenameRef = useRef(false);

    useEffect(() => {
        setDraftName(v.name);
    }, [v.id, v.name]);

    const commitName = useCallback(() => {
        if (cancelRenameRef.current) {
            cancelRenameRef.current = false;
            return;
        }
        const next = draftName.trim();
        if (!next) {
            setDraftName(v.name);
            return;
        }
        if (next !== v.name) {
            setDraftName(v.name);
            requestNamedRename(
                { kind: "variable", ref: { scope: "persistent", variableId: v.id } },
                next,
                () => localBp.renamePersistentVariable(historyBlueprintId, v.id, next),
            );
        }
    }, [draftName, historyBlueprintId, localBp, v.id, v.name]);

    return (
        <div className="group rounded-md border border-edge bg-surface-sunken px-2 py-1.5 space-y-1.5">
            <div className="flex items-center justify-between gap-1">
                <label htmlFor={`persistent-variable-name-${v.id}`} className="text-2xs text-fg-muted">
                    {t("common.name")}
                </label>
                <button
                    type="button"
                    aria-label={t("blueprint.memberTree.deletePersistentVariableLabel", { name: v.name })}
                    className="-m-0.5 rounded-md p-1 text-danger/90 opacity-0 transition-opacity hover:bg-danger/15 hover:text-danger group-hover:opacity-100 disabled:cursor-not-allowed disabled:group-hover:opacity-40"
                    // Deleting rewrites the variable registry, so it is refused while frozen -
                    // otherwise the confirm dialog ran and the entry survived it.
                    {...freeze.writes(
                        false,
                        t("blueprint.memberTree.deletePersistentVariableLabel", { name: v.name }),
                    )}
                    onClick={() => {
                        if (!uiService) {
                            return;
                        }
                        void (async () => {
                            const ok = await uiService.showDestructiveConfirm(
                                t("blueprint.memberTree.deletePersistentVariableConfirm", { name: v.name }),
                                t("blueprint.memberTree.deletePersistentVariableDetail"),
                                t("common.delete"),
                            );
                            if (ok) {
                                localBp.deletePersistentVariable(historyBlueprintId, v.id);
                            }
                        })();
                    }}
                >
                    <Trash2 className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden />
                </button>
            </div>
            {/* Read-only, not disabled, for the reason the page/global row gives: the name is here
                to be read, and typing into it renamed the entry and lost the rename on thaw. */}
            <input
                id={`persistent-variable-name-${v.id}`}
                className={`${FIELD_INPUT} font-mono`}
                value={draftName}
                readOnly={freeze.frozen}
                data-tip={freeze.frozen ? freeze.reason : undefined} aria-label={freeze.frozen ? freeze.reason : undefined}
                onChange={e => setDraftName(e.target.value)}
                onBlur={commitName}
                onKeyDown={e => {
                    e.stopPropagation();
                    if (isImeKeyEvent(e)) {
                        return;
                    }
                    if (e.key === "Enter") {
                        e.preventDefault();
                        e.currentTarget.blur();
                    } else if (e.key === "Escape") {
                        e.preventDefault();
                        cancelRenameRef.current = true;
                        setDraftName(v.name);
                        e.currentTarget.blur();
                    }
                }}
            />
            <div>
                <div className="mb-0.5 text-2xs text-fg-subtle">{t("blueprint.memberTree.default")}</div>
                <FreezeClamp frozen={freeze.frozen}>
                    <BlueprintLiteralValueControl
                        variant="inspector"
                        value={v.defaultValue ?? null}
                        onChange={next =>
                            localBp.setPersistentVariableDefault(
                                historyBlueprintId,
                                v.id,
                                normalizeVariableDefault(next),
                            )
                        }
                    />
                </FreezeClamp>
            </div>
        </div>
    );
}

/**
 * A graph layer's name, being edited where it is shown.
 *
 * The same contract as a variable's name field above: Enter or leaving the field keeps the name,
 * Escape puts the old one back, and an empty name is no rename. `onDone` is told whether a key ended
 * it, so the row can take focus back - the editor's shortcuts answer to where focus is, and a field
 * that vanished under the caret would leave it nowhere.
 */
function LayerNameField({
    initialName,
    ariaLabel,
    placeholder,
    onDone,
}: {
    initialName: string;
    ariaLabel: string;
    placeholder: string;
    onDone: (name: string | null, endedByKey: boolean) => void;
}) {
    const [draft, setDraft] = useState(initialName);
    // Enter blurs nothing, but the field unmounts right after it and React still delivers that
    // blur; the first ending is the one that counts.
    const doneRef = useRef(false);
    const finish = (name: string | null, endedByKey: boolean) => {
        if (doneRef.current) {
            return;
        }
        doneRef.current = true;
        onDone(name, endedByKey);
    };
    return (
        <input
            autoFocus
            // The row's own height, so the list does not shift when the field opens in it.
            className={cn(FIELD_INPUT, "h-6 min-w-0 flex-1 py-0 font-mono")}
            value={draft}
            maxLength={120}
            aria-label={ariaLabel}
            placeholder={placeholder}
            onFocus={e => e.currentTarget.select()}
            onChange={e => setDraft(e.target.value)}
            onBlur={() => finish(draft, false)}
            onKeyDown={e => {
                e.stopPropagation();
                if (isImeKeyEvent(e)) {
                    return;
                }
                if (e.key === "Enter") {
                    e.preventDefault();
                    finish(draft, true);
                } else if (e.key === "Escape") {
                    e.preventDefault();
                    finish(null, true);
                }
            }}
        />
    );
}

function sortedVariables(blueprint: Blueprint): BlueprintVariable[] {
    return Object.values(blueprint.members?.variables ?? {}).sort((a, b) => a.name.localeCompare(b.name));
}


function buildVariableGroups(
    input: {
        pageBlueprint?: Blueprint;
        pageBlueprintId?: string;
        globalBlueprint?: Blueprint;
        globalBlueprintId?: string;
    },
    t: UseTranslation["t"],
): VariableGroup[] {
    const groups: VariableGroup[] = [];
    const used = new Set<string>();

    const addGroup = (group: VariableGroup | null) => {
        if (!group || used.has(group.blueprintId)) {
            return;
        }
        used.add(group.blueprintId);
        groups.push(group);
    };

    addGroup(
        input.pageBlueprint && input.pageBlueprintId
            ? {
                  key: "page",
                  label: t("blueprint.memberTree.pageVariables"),
                  scopeLabel: t("blueprint.memberTree.pageScope"),
                  blueprintId: input.pageBlueprintId,
                  blueprint: input.pageBlueprint,
                  defaultOpen: false,
                  accentClass: "text-primary/80",
                  emptyText: t("blueprint.memberTree.pageEmpty"),
              }
            : null,
    );

    addGroup(
        input.globalBlueprint && input.globalBlueprintId
            ? {
                  key: "global",
                  label: t("blueprint.memberTree.globalVariables"),
                  scopeLabel: t("blueprint.memberTree.globalScope"),
                  blueprintId: input.globalBlueprintId,
                  blueprint: input.globalBlueprint,
                  defaultOpen: false,
                  accentClass: "text-binding/80",
                  emptyText: t("blueprint.memberTree.globalEmpty"),
              }
            : null,
    );

    return groups;
}

export function BlueprintMemberTree({
    blueprint,
    blueprintId,
    blueprintDocumentRevision,
    graphView,
    diagnostics,
    localBp,
    surfaceId,
    variableGroupOpenState,
    onVariableGroupOpenChange,
    onSelectLayer,
    onAddLayer,
    onOpenTemplateLibrary,
    onDeleteLayer,
}: Props) {
    const { t } = useTranslation();
    // Declaring a layer or a variable, and renaming or deleting one, write the blueprint document.
    // Selecting a layer to look at its graph does not.
    // Two documents, both needed: a layer is the blueprint's and a variable is the project
    // registry's, and one guard covers rows of each. See `BLUEPRINT_MEMBER_TREE_PATHS`.
    const freeze = useFreezeGuard(BLUEPRINT_MEMBER_TREE_PATHS);
    const { menuState, showMenu, hideMenu } = useContextMenu();
    const [menuLayerId, setMenuLayerId] = useState<string | null>(null);
    // The graph layer whose name is being edited in its row, entered by double-clicking the row.
    const [renamingLayerId, setRenamingLayerId] = useState<string | null>(null);
    const layerRowRefs = useRef(new Map<string, HTMLButtonElement>());
    const { context, isInitialized } = useWorkspace();

    const uiService = useMemo(() => {
        if (!isInitialized || !context) {
            return null;
        }
        return context.services.get<UIService>(Services.UI);
    }, [context, isInitialized]);

    // Persistent variables live in the M-VAR registry (its own service/file), so a persistent edit
    // does not bump `blueprintDocumentRevision`; subscribe to the registry to re-render on its changes.
    const variableRegistry = useMemo(() => {
        if (!isInitialized || !context) {
            return null;
        }
        return context.services.get<VariableRegistryService>(Services.VariableRegistry);
    }, [context, isInitialized]);
    const [registryRevision, setRegistryRevision] = useState(0);
    useEffect(() => {
        if (!variableRegistry) {
            return;
        }
        return variableRegistry.onRegistryChanged(() => setRegistryRevision(r => r + 1));
    }, [variableRegistry]);

    const inputDialog = useMemo(() => {
        if (!uiService) {
            return null;
        }
        return createInputDialog(uiService);
    }, [uiService]);

    const promptCreateVariable = useCallback(
        (group: VariableGroup): Promise<BlueprintVariableDialogValue | null> => {
            if (!uiService) {
                return Promise.resolve(null);
            }
            return new Promise(resolve => {
                let dialogId: string | null = null;
                let settled = false;
                const existingNames = sortedVariables(group.blueprint).map(v => v.name);
                const defaultVariableName = t("blueprint.memberTree.defaultVariableName");
                const selection: BlueprintVariableDialogValue = {
                    name: defaultVariableName,
                    valueType: "string",
                    defaultValue: "",
                    valid: true,
                };

                const safeResolve = (value: BlueprintVariableDialogValue | null) => {
                    if (settled) {
                        return;
                    }
                    settled = true;
                    resolve(value);
                };

                const closeDialog = () => {
                    if (dialogId) {
                        uiService.dialogs.close(dialogId);
                        dialogId = null;
                    }
                };

                const handleConfirm = () => {
                    if (!selection.valid) {
                        uiService.showNotification(t("blueprint.memberTree.createVariableInvalid"), "warning");
                        return;
                    }
                    safeResolve({ ...selection });
                    closeDialog();
                };

                const handleCancel = () => {
                    safeResolve(null);
                    closeDialog();
                };

                dialogId = uiService.dialogs.show({
                    title: t("blueprint.memberTree.createVariableTitle", { scope: group.scopeLabel }),
                    content: (
                        <BlueprintVariableDialogContent
                            defaultName={defaultVariableName}
                            existingNames={existingNames}
                            onChange={value => {
                                selection.name = value.name;
                                selection.valueType = value.valueType;
                                selection.defaultValue = value.defaultValue;
                                selection.valid = value.valid;
                            }}
                        />
                    ),
                    closable: true,
                    width: 420,
                    buttons: [
                        {
                            label: t("common.cancel"),
                            onClick: handleCancel,
                        },
                        {
                            label: t("common.create"),
                            primary: true,
                            onClick: handleConfirm,
                        },
                    ],
                    onClose: handleCancel,
                });
            });
        },
        [uiService, t],
    );

    const promptCreatePersistentVariable = useCallback(
        (existingNames: string[]): Promise<BlueprintVariableDialogValue | null> => {
            if (!uiService) {
                return Promise.resolve(null);
            }
            return new Promise(resolve => {
                let dialogId: string | null = null;
                let settled = false;
                const defaultPersistentName = t("blueprint.memberTree.defaultPersistentName");
                const selection: BlueprintVariableDialogValue = {
                    name: defaultPersistentName,
                    valueType: "string",
                    defaultValue: "",
                    valid: true,
                };

                const safeResolve = (value: BlueprintVariableDialogValue | null) => {
                    if (settled) {
                        return;
                    }
                    settled = true;
                    resolve(value);
                };

                const closeDialog = () => {
                    if (dialogId) {
                        uiService.dialogs.close(dialogId);
                        dialogId = null;
                    }
                };

                const handleConfirm = () => {
                    if (!selection.valid) {
                        uiService.showNotification(t("blueprint.memberTree.createPersistentInvalid"), "warning");
                        return;
                    }
                    safeResolve({ ...selection });
                    closeDialog();
                };

                const handleCancel = () => {
                    safeResolve(null);
                    closeDialog();
                };

                dialogId = uiService.dialogs.show({
                    title: t("blueprint.memberTree.createVariableTitle", {
                        scope: t("blueprint.memberTree.persistentScope"),
                    }),
                    content: (
                        <BlueprintVariableDialogContent
                            defaultName={defaultPersistentName}
                            existingNames={existingNames}
                            onChange={value => {
                                selection.name = value.name;
                                selection.valueType = value.valueType;
                                selection.defaultValue = value.defaultValue;
                                selection.valid = value.valid;
                            }}
                        />
                    ),
                    closable: true,
                    width: 420,
                    buttons: [
                        {
                            label: t("common.cancel"),
                            onClick: handleCancel,
                        },
                        {
                            label: t("common.create"),
                            primary: true,
                            onClick: handleConfirm,
                        },
                    ],
                    onClose: handleCancel,
                });
            });
        },
        [uiService, t],
    );

    const handleCreateVariable = useCallback(
        async (group: VariableGroup) => {
            const selection = await promptCreateVariable(group);
            if (!selection) {
                return;
            }
            localBp.createBlueprintVariable(group.blueprintId, {
                name: selection.name,
                valueType: selection.valueType,
                defaultValue: selection.defaultValue,
            });
            onVariableGroupOpenChange?.(group.key, true);
        },
        [localBp, onVariableGroupOpenChange, promptCreateVariable],
    );

    const handleCreatePersistentVariable = useCallback(async () => {
        const existingNames = localBp.listPersistentVariables().map(v => v.name);
        const selection = await promptCreatePersistentVariable(existingNames);
        if (!selection) {
            return;
        }
        localBp.createPersistentVariable(blueprintId, {
            name: selection.name,
            valueType: selection.valueType,
            defaultValue: selection.defaultValue,
        });
        onVariableGroupOpenChange?.("persistent", true);
    }, [blueprintId, localBp, onVariableGroupOpenChange, promptCreatePersistentVariable]);


    const blueprintDocument = localBp.getBlueprintDocument();
    const globalBlueprintId = blueprintDocument.ownerRecords[GLOBAL_MAIN_OWNER_KEY]?.blueprintId;
    const globalBlueprint = globalBlueprintId ? blueprintDocument.blueprints[globalBlueprintId] : undefined;
    const pageBlueprintId =
        blueprint.owner.kind === "surfaceMain"
            ? blueprintId
            : surfaceId
              ? localBp.getSurfaceMainBlueprintId(surfaceId)
              : undefined;
    const pageBlueprint = pageBlueprintId ? blueprintDocument.blueprints[pageBlueprintId] : undefined;

    const events = blueprint.graphs.events ?? {};
    // Not `Object.keys(events)`: that is the order the record happens to be in, and the
    // canonical writer sorts it. Both this list and `eventIds[0]` (which layer opens) have
    // to come off the same reconciliation or they will disagree about layer one.
    const eventIds = listBlueprintEventIds(blueprint.graphs);

    const variableGroups = useMemo(
        () =>
            buildVariableGroups(
                {
                    pageBlueprint,
                    pageBlueprintId,
                    globalBlueprint,
                    globalBlueprintId,
                },
                t,
            ),
        [
            blueprint,
            blueprintDocumentRevision,
            blueprintId,
            globalBlueprint,
            globalBlueprintId,
            pageBlueprint,
            pageBlueprintId,
            t,
        ],
    );
    const sortedPersistentList = useMemo(
        () => localBp.listPersistentVariables(),
        [localBp, registryRevision],
    );

    /**
     * Every file some layer of this project runs, other than the one this menu is about.
     *
     * Read off the document rather than off the disk: this is a repair for a reference, and the
     * files worth offering are the ones already in use somewhere - a file nothing runs is reached
     * by adding a layer, where the whole listing is shown.
     */
    const otherScriptFiles = useMemo(() => {
        const current = menuLayerId ? events[menuLayerId]?.script?.scriptRef : undefined;
        const refs = new Set<string>();
        for (const candidate of Object.values(blueprintDocument.blueprints ?? {})) {
            for (const { script } of listScriptLayers(candidate?.graphs)) {
                if (script.scriptRef !== current) {
                    refs.add(script.scriptRef);
                }
            }
        }
        return [...refs].sort();
    }, [blueprintDocument, events, menuLayerId]);

    const layerActive = (id: string) => graphView?.kind === "event" && graphView.graphId === id;

    const finishLayerRename = (id: string, name: string | null, endedByKey: boolean) => {
        setRenamingLayerId(null);
        const next = name?.trim() ?? "";
        if (next && next !== (shownLayerName(id, events[id]?.name, t) ?? "")) {
            // The same write the rename dialog makes, so it lands on the blueprint's undo stack.
            localBp.renameEventGraph(blueprintId, id, next);
        }
        if (endedByKey) {
            setTimeout(() => layerRowRefs.current.get(id)?.focus(), 0);
        }
    };

    const layerMenuItems: ContextMenuDef = useMemo(() => {
        if (!menuLayerId) {
            return [];
        }
        const layerScript = events[menuLayerId]?.script;
        if (layerScript) {
            return [
                {
                    id: "changeFile",
                    label: t("blueprint.script.changeFile"),
                    ...freeze.menuRow(),
                    submenu:
                        otherScriptFiles.length === 0
                            ? [{ id: "none", label: t("blueprint.script.changeFileEmpty"), disabled: true }]
                            : otherScriptFiles.map(ref => ({
                                  id: ref,
                                  label: ref,
                                  onClick: () => localBp.setLayerScriptRef(blueprintId, menuLayerId, ref),
                              })),
                },
                { id: "sep", separator: true },
                {
                    id: "delete",
                    // Removing the layer never removes the file: the disk owns a script from the
                    // moment it exists, and it stays listed in the scripts panel as one nothing runs.
                    label: t("blueprint.memberTree.deleteScriptLayer"),
                    ...freeze.menuRow(),
                    onClick: () => {
                        const id = menuLayerId;
                        hideMenu();
                        setMenuLayerId(null);
                        if (id) {
                            onDeleteLayer(id);
                        }
                    },
                },
            ];
        }
        return [
            {
                id: "rename",
                label: t("blueprint.memberTree.renameLayer"),
                ...freeze.menuRow(),
                onClick: () => {
                    const id = menuLayerId;
                    hideMenu();
                    setMenuLayerId(null);
                    if (!id || !inputDialog) {
                        return;
                    }
                    // Empty rather than the id when a layer has no name: the field is what the
                    // rename starts from, and starting it from a UUID invites naming it that.
                    const cur = shownLayerName(id, events[id]?.name, t) ?? "";
                    void inputDialog
                        .show({
                            title: t("blueprint.memberTree.renameLayerTitle"),
                            placeholder: t("blueprint.memberTree.layerNamePlaceholder"),
                            initialValue: cur,
                            required: true,
                            maxLength: 120,
                        })
                        .then(name => {
                            // Confirming the name as shown keeps the stored one, so a seeded layer
                            // is not renamed to the words it was only being shown with.
                            if (name != null && name !== cur) {
                                localBp.renameEventGraph(blueprintId, id, name);
                            }
                        });
                },
            },
            {
                id: "delete",
                label: t("blueprint.memberTree.deleteLayer"),
                ...freeze.menuRow(),
                onClick: () => {
                    const id = menuLayerId;
                    hideMenu();
                    setMenuLayerId(null);
                    if (!id || !uiService) {
                        return;
                    }
                    void (async () => {
                        const ok = await uiService.showDestructiveConfirm(
                            t("blueprint.memberTree.deleteLayerConfirm"),
                            t("blueprint.memberTree.deleteLayerDetail"),
                            t("common.delete"),
                        );
                        if (ok) {
                            onDeleteLayer(id);
                        }
                    })();
                },
            },
        ];
    }, [
        blueprintId,
        events,
        freeze,
        hideMenu,
        inputDialog,
        localBp,
        menuLayerId,
        onDeleteLayer,
        otherScriptFiles,
        uiService,
        t,
    ]);

    return (
        <div className="flex h-full min-h-0 flex-col gap-4 text-xs text-fg-muted">
            <section className="shrink-0">
                <div className="mb-1 flex items-center justify-between text-2xs text-fg-muted">
                    <span>{t("blueprint.memberTree.layers")}</span>
                    <span className="inline-flex items-center gap-2">
                        {onOpenTemplateLibrary ? (
                            // Browsing the library writes nothing, so it stays open on a frozen
                            // project; the Add inside it is what is refused.
                            <button
                                type="button"
                                className="inline-flex items-center text-fg-subtle hover:text-primary"
                                onClick={onOpenTemplateLibrary}
                                data-tip={t("blueprint.templateLibrary.open")}
                                aria-label={t("blueprint.templateLibrary.open")}
                            >
                                <LibraryBig className="h-3.5 w-3.5" />
                            </button>
                        ) : null}
                        <button
                            type="button"
                            className="inline-flex items-center gap-1 text-primary hover:text-primary/80 disabled:cursor-not-allowed disabled:opacity-40"
                            onClick={() => void onAddLayer()}
                            {...freeze.writes()}
                        >
                            <Plus className="h-3 w-3" />
                            {t("common.new")}
                        </button>
                    </span>
                </div>
                <ul className="space-y-0.5">
                    {eventIds.length === 0 ? (
                        <li className="text-fg-subtle">-</li>
                    ) : (
                        eventIds.map(id => {
                            const { errors, warnings } = countForGraph(diagnostics, "event", id);
                            const script = events[id]?.script;
                            if (!script && renamingLayerId === id) {
                                return (
                                    <li key={id} className="flex items-center gap-1.5">
                                        <LayerNameField
                                            initialName={shownLayerName(id, events[id]?.name, t) ?? ""}
                                            ariaLabel={t("blueprint.memberTree.renameLayerTitle")}
                                            placeholder={t("blueprint.memberTree.layerNamePlaceholder")}
                                            onDone={(name, endedByKey) => finishLayerRename(id, name, endedByKey)}
                                        />
                                        <BlueprintLayerKindBadge kind="graph" />
                                    </li>
                                );
                            }
                            return (
                                <li key={id} className="flex items-center gap-1.5">
                                    <button
                                        ref={el => {
                                            if (el) {
                                                layerRowRefs.current.set(id, el);
                                            } else {
                                                layerRowRefs.current.delete(id);
                                            }
                                        }}
                                        type="button"
                                        // The name truncates on its own and the problem count stays whole: on
                                        // one truncating line a long name took "2 errors" off the end with it.
                                        data-tip={script
                                            ? script.scriptRef.slice(script.scriptRef.lastIndexOf("/") + 1)
                                            : shownLayerName(id, events[id]?.name, t) ?? t("blueprint.memberTree.unnamedEvent")}
                                        className={`flex min-w-0 flex-1 items-center rounded-md px-2 py-1 text-left font-mono text-2xs ${
                                            layerActive(id)
                                                ? "bg-primary/15 text-fg"
                                                : "text-fg-muted hover:bg-fill-subtle"
                                        }`}
                                        onClick={() => onSelectLayer(id)}
                                        // A graph layer's name is the layer's own and is edited where
                                        // it is shown. A script layer is named by its file, which is
                                        // the disk's to rename, not this row's.
                                        onDoubleClick={() => {
                                            if (!script && !freeze.frozen) {
                                                setRenamingLayerId(id);
                                            }
                                        }}
                                        onContextMenu={e => {
                                            setMenuLayerId(id);
                                            showMenu(e);
                                        }}
                                    >
                                        {/* A script layer is named by its file. A name of its own
                                            would be a second thing to keep in step with the disk,
                                            and the file is what the author opens. */}
                                        <span className="min-w-0 truncate">
                                            {script
                                                ? script.scriptRef.slice(script.scriptRef.lastIndexOf("/") + 1)
                                                : shownLayerName(id, events[id]?.name, t) ?? t("blueprint.memberTree.unnamedEvent")}
                                        </span>
                                        {errors > 0 ? (
                                            <span className="ml-1 shrink-0 text-danger">{t("blueprint.memberTree.errorBadge", { count: errors })}</span>
                                        ) : warnings > 0 ? (
                                            <span className="ml-1 shrink-0 text-warning">{t("blueprint.memberTree.warningBadge", { count: warnings })}</span>
                                        ) : null}
                                    </button>
                                    <BlueprintLayerKindBadge kind={script ? "script" : "graph"} />
                                </li>
                            );
                        })
                    )}
                </ul>
            </section>

            <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto border-t border-edge-subtle pt-2">
                {variableGroups.map(group => {
                    const vars = sortedVariables(group.blueprint);
                    return (
                        <CollapsibleSection
                            key={`${group.key}:${group.blueprintId}`}
                            title={group.label}
                            defaultOpen={group.defaultOpen}
                            open={variableGroupOpenState?.[group.key] ?? group.defaultOpen}
                            onOpenChange={open => onVariableGroupOpenChange?.(group.key, open)}
                            action={
                                <button
                                    type="button"
                                    className="inline-flex items-center gap-1 text-primary hover:text-primary/80 disabled:cursor-not-allowed disabled:opacity-40"
                                    onClick={() => void handleCreateVariable(group)}
                                    {...freeze.writes()}
                                >
                                    <Plus className="h-3 w-3" />
                                    {t("common.new")}
                                </button>
                            }
                        >
                            <div className="space-y-2">
                                {vars.length === 0 ? <p className="text-fg-subtle">{group.emptyText}</p> : null}
                                {vars.map(v => (
                                    <BlueprintVariableRow
                                        key={v.id}
                                        v={v}
                                        blueprintId={group.blueprintId}
                                        localBp={localBp}
                                        uiService={uiService}
                                        scopeLabel={group.scopeLabel}
                                        accentClass={group.accentClass}
                                        freeze={freeze}
                                    />
                                ))}
                            </div>
                        </CollapsibleSection>
                    );
                })}

                <CollapsibleSection
                    title={t("blueprint.memberTree.persistentVariables")}
                    titleIcon={<Save className="h-3 w-3 shrink-0 text-current" aria-hidden />}
                    defaultOpen={false}
                    open={variableGroupOpenState?.persistent ?? false}
                    onOpenChange={open => onVariableGroupOpenChange?.("persistent", open)}
                    action={
                        <button
                            type="button"
                            className="inline-flex items-center gap-1 text-primary hover:text-primary/80 disabled:cursor-not-allowed disabled:opacity-40"
                            onClick={() => void handleCreatePersistentVariable()}
                            {...freeze.writes()}
                        >
                            <Plus className="h-3 w-3" />
                            {t("common.new")}
                        </button>
                    }
                >
                    <div className="space-y-2">
                        {sortedPersistentList.length === 0 ? <p className="text-fg-subtle">{t("blueprint.memberTree.persistentEmpty")}</p> : null}
                        {sortedPersistentList.map(v => (
                            <BlueprintPersistentVariableRow
                                key={v.id}
                                v={v}
                                historyBlueprintId={blueprintId}
                                localBp={localBp}
                                uiService={uiService}
                                freeze={freeze}
                            />
                        ))}
                    </div>
                </CollapsibleSection>
            </div>

            <ContextMenu items={layerMenuItems} position={menuState.position} visible={menuState.visible} onClose={hideMenu} />
        </div>
    );
}

function normalizeVariableDefault(next: unknown): LiteralValue | undefined {
    if (next === undefined) {
        return undefined;
    }
    if (next === null || typeof next === "string" || typeof next === "number" || typeof next === "boolean") {
        return next;
    }
    if (Array.isArray(next)) {
        return next.map(item => normalizeVariableJsonValue(item));
    }
    if (typeof next === "object") {
        const out: Record<string, LiteralValue> = {};
        for (const [key, value] of Object.entries(next as Record<string, unknown>)) {
            out[key] = normalizeVariableJsonValue(value);
        }
        return out;
    }
    return null;
}

function normalizeVariableJsonValue(value: unknown): LiteralValue {
    if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
        return value;
    }
    if (value === undefined) {
        return null;
    }
    if (Array.isArray(value)) {
        return value.map(item => normalizeVariableJsonValue(item));
    }
    if (typeof value === "object") {
        const out: Record<string, LiteralValue> = {};
        for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
            out[key] = normalizeVariableJsonValue(item);
        }
        return out;
    }
    return null;
}
