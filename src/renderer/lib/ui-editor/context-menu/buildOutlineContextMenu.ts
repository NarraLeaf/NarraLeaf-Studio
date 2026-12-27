import { addElementState, canAddElementState } from "@/lib/ui-editor/widget-modules/shared/appearance/elementStates";
import { UIEditorStateService } from "@/lib/workspace/services/ui-editor/UIEditorStateService";
import type { ContextMenuDef } from "@/lib/components/elements/ContextMenu";
import { widgetModuleRegistry } from "@/lib/ui-editor/widget-modules/registryInstance";
import { buildInsertWidgetSubmenu } from "./insertWidgetMenuItems";
import { componentRootSwapMenuItem } from "./componentRootSwapMenu";
import { appendArrangeSubmenu } from "./appendArrangeSubmenu";
import { appendAlignSubmenu } from "./appendAlignSubmenu";
import type { BuildOutlineContextMenuInput } from "./types";
import { isSurfaceRootElement } from "@/lib/ui-editor/commands/uiEditorSelection";
import { translate } from "@/lib/i18n";

const ROOT = "nl.root";

export function buildOutlineContextMenu(input: BuildOutlineContextMenuInput): ContextMenuDef {
    const {
        rowElement,
        menuSelection,
        hasClipboard,
        widgetModules,
        documentService,
        actions,
        canGroup,
        canAutoLayout,
        canUngroup,
        insertParentIdForRow,
        insertBlockedReason,
    } = input;

    const items: ContextMenuDef = [];

    if (hasClipboard) {
        items.push({
            id: "paste",
            label: translate("common.paste"),
            onClick: () => {
                actions.hideMenu();
                actions.paste();
            },
        });
        if (rowElement && insertParentIdForRow) {
            items.push({
                id: "paste-into",
                label: translate("uiEditor.contextMenu.pasteIntoContainer"),
                onClick: () => {
                    actions.hideMenu();
                    actions.pasteIntoParent(insertParentIdForRow);
                },
            });
        }
    }

    if (!rowElement) {
        const insertSubmenu = buildInsertWidgetSubmenu(widgetModules, "outline-blank-insert-", type => {
            actions.hideMenu();
            actions.insertChildInOutline(type);
        });
        if (insertSubmenu.length > 0) {
            items.push({
                id: "insert",
                label: translate("uiEditor.contextMenu.insert"),
                submenu: insertSubmenu,
                disabled: insertBlockedReason != null,
                tooltip: insertBlockedReason ?? undefined,
            });
        }
        items.push(
            {
                id: "select-all",
                label: translate("uiEditor.contextMenu.selectAll"),
                onClick: () => {
                    actions.hideMenu();
                    actions.selectAll();
                },
            },
            {
                id: "expand-all",
                label: translate("uiEditor.contextMenu.expandAll"),
                onClick: () => {
                    actions.hideMenu();
                    actions.expandAllBranches();
                },
            },
            {
                id: "collapse-all",
                label: translate("uiEditor.contextMenu.collapseAll"),
                onClick: () => {
                    actions.hideMenu();
                    actions.collapseAllBranches();
                },
            },
        );
        return items;
    }

    // A page's root has no name or visibility of its own; a component's frame has both.
    const isRoot = rowElement.type === ROOT;

    // Into the row itself, as the name says, and greyed out with the reason when the row takes no
    // children. It used to insert into the nearest container above a row that took none, so Insert
    // Child on a text input added a sibling - and in a component whose root is a text input, where
    // nothing above takes one, the row offered it anyway and the insert was refused.
    items.push({
        id: "insert-child",
        label: translate("uiEditor.contextMenu.insertChild"),
        submenu: buildInsertWidgetSubmenu(widgetModules, "outline-insert-", type => {
            actions.hideMenu();
            actions.insertChildInOutline(type);
        }),
        disabled: insertBlockedReason != null,
        tooltip: insertBlockedReason ?? undefined,
    });
    items.push({ separator: true, id: "sep-ins" });

    // Never the surface itself - a page's root, or a component's frame in its own editor.
    const editableIds = (menuSelection?.elementIds ?? []).filter(id => {
        const el = input.document.elements[id];
        return el != null && !isSurfaceRootElement(el);
    });
    const hasEditable = editableIds.length > 0;

    items.push(
        {
            id: "copy",
            label: translate("common.copy"),
            disabled: !hasEditable,
            onClick: () => {
                actions.hideMenu();
                actions.copy();
            },
        },
        {
            id: "cut",
            label: translate("common.cut"),
            disabled: !hasEditable,
            onClick: () => {
                actions.hideMenu();
                actions.cut();
            },
        },
        {
            id: "duplicate",
            label: translate("common.duplicate"),
            disabled: !hasEditable,
            onClick: () => {
                actions.hideMenu();
                actions.duplicate();
            },
        },
    );

    appendArrangeSubmenu(items, {
        document: input.document,
        surfaceId: input.surfaceId,
        menuSelection: menuSelection,
        hideMenu: actions.hideMenu,
        arrange: actions.arrange,
    });

    appendAlignSubmenu(items, {
        document: input.document,
        surfaceId: input.surfaceId,
        menuSelection: menuSelection,
        hideMenu: actions.hideMenu,
        align: actions.align,
    });

    items.push(
        { separator: true, id: "sep-row" },
        {
            id: "rename",
            label: translate("uiEditor.contextMenu.rename"),
            disabled: isRoot,
            onClick: () => {
                actions.hideMenu();
                actions.renamePrimary();
            },
        },
        {
            id: "toggle-visible",
            label: rowElement.layout.visible === false ? translate("common.show") : translate("common.hide"),
            disabled: isRoot,
            onClick: () => {
                actions.hideMenu();
                if (menuSelection && menuSelection.elementIds.length > 1) {
                    actions.setSelectedVisible(rowElement.layout.visible === false);
                } else {
                    documentService.updateElementLayout(rowElement.id, {
                        visible: rowElement.layout.visible === false ? true : false,
                    });
                }
            },
        },
    );

    if (hasEditable && menuSelection && menuSelection.elementIds.length > 1) {
        items.push(
            {
                id: "show-selected",
                label: translate("uiEditor.contextMenu.showSelected"),
                onClick: () => {
                    actions.hideMenu();
                    actions.setSelectedVisible(true);
                },
            },
            {
                id: "hide-selected",
                label: translate("uiEditor.contextMenu.hideSelected"),
                onClick: () => {
                    actions.hideMenu();
                    actions.setSelectedVisible(false);
                },
            },
        );
    }

    items.push(...componentRootSwapMenuItem(input.rootSwap, actions.hideMenu));

    if (input.allowAddToComponentLibrary !== false) {
        items.push({
            id: "add-to-component-library",
            label: translate("uiEditor.contextMenu.addToComponentLibrary"),
            disabled: !hasEditable,
            onClick: () => {
                actions.hideMenu();
                actions.addSelectionToComponentLibrary();
            },
        });
    }

    items.push({
        id: "delete",
        label: translate("common.delete"),
        disabled: !hasEditable,
        onClick: () => {
            actions.hideMenu();
            actions.delete();
        },
    });

    items.push(
        {
            id: "group",
            label: translate("uiEditor.contextMenu.group"),
            disabled: !canGroup,
            onClick: () => {
                actions.hideMenu();
                actions.groupSelection();
            },
        },
        {
            id: "auto-layout",
            label: translate("uiEditor.contextMenu.addAutoLayout"),
            disabled: !canAutoLayout,
            onClick: () => {
                actions.hideMenu();
                actions.autoLayoutSelection();
            },
        },
        {
            id: "ungroup",
            label: translate("uiEditor.contextMenu.ungroup"),
            disabled: !canUngroup,
            onClick: () => {
                actions.hideMenu();
                actions.ungroupSelection();
            },
        },
    );

    if (menuSelection?.elementIds.length === 1) {
        const stateElement = input.document.elements[menuSelection!.elementIds[0]];
        if (canAddElementState(input.document, stateElement)) {
            items.push({ separator: true, id: "sep-state" });
            items.push({
                id: "add-state",
                label: translate("uiEditor.contextMenu.addState"),
                onClick: () => {
                    actions.hideMenu();
                    addElementState(
                        documentService,
                        input.surfaceId,
                        stateElement.id,
                        UIEditorStateService.getInstance().getEnteredState()?.variantId ?? null,
                    );
                },
            });
        }
    }

    if (menuSelection?.elementIds.length === 1) {
        const el = input.document.elements[menuSelection.elementIds[0]];
        if (el && el.type !== ROOT) {
            const mod = widgetModuleRegistry.get(el.type);
            const extra = mod?.createContextMenuItems?.({
                element: el,
                documentService,
                surfaceId: input.surfaceId,
            });
            if (extra && extra.length > 0) {
                items.push({ separator: true, id: "sep-widget" });
                for (const x of extra) {
                    const prev = x.onClick;
                    items.push({
                        ...x,
                        onClick: () => {
                            actions.hideMenu();
                            prev?.();
                        },
                    });
                }
            }
        }
    }

    return items;
}
