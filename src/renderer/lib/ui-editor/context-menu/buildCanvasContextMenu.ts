import { addElementState, canAddElementState } from "@/lib/ui-editor/widget-modules/shared/appearance/elementStates";
import { UIEditorStateService } from "@/lib/workspace/services/ui-editor/UIEditorStateService";
import type { ContextMenuDef } from "@/lib/components/elements/ContextMenu";
import { widgetModuleRegistry } from "@/lib/ui-editor/widget-modules/registryInstance";
import { buildInsertWidgetSubmenu } from "./insertWidgetMenuItems";
import { componentRootSwapMenuItem } from "./componentRootSwapMenu";
import { appendArrangeSubmenu } from "./appendArrangeSubmenu";
import { appendAlignSubmenu } from "./appendAlignSubmenu";
import type { BuildCanvasContextMenuInput } from "./types";
import { isSurfaceRootElement } from "@/lib/ui-editor/commands/uiEditorSelection";
import { translate } from "@/lib/i18n";

const ROOT = "nl.root";

export function buildCanvasContextMenu(input: BuildCanvasContextMenuInput): ContextMenuDef {
    const { menuSelection, hasClipboard, widgetModules, documentService, actions, canGroup, canAutoLayout, canUngroup, insertBlockedReason } = input;
    const items: ContextMenuDef = [];

    if (hasClipboard) {
        // Aimed at the spot right-clicked (into the container there), which is not what Cmd/Ctrl+V
        // does - so it says where it pastes, and carries no chord (`menuShortcutBindings`).
        items.push({
            id: "paste-here",
            label: translate("uiEditor.contextMenu.pasteHere"),
            onClick: () => {
                actions.hideMenu();
                actions.paste();
            },
        });
    }

    const insertSubmenu = buildInsertWidgetSubmenu(widgetModules, "insert-", type => {
        actions.hideMenu();
        actions.insertType(type);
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

    items.push({
        id: "select-all",
        label: translate("uiEditor.contextMenu.selectAll"),
        onClick: () => {
            actions.hideMenu();
            actions.selectAll();
        },
    });

    const layers = input.layersAtPoint ?? [];
    const selectLayer = input.selectLayer;
    if (layers.length > 1 && selectLayer) {
        const shallowest = Math.min(...layers.map(layer => layer.depth));
        items.push({
            id: "select-layer",
            label: translate("uiEditor.contextMenu.selectLayer"),
            submenu: layers.map(layer => ({
                id: `select-layer-${layer.elementId}`,
                // Indented by depth below the shallowest layer listed, so a container reads as the
                // parent of what is inside it; the selected one is marked as the outline marks it.
                label: `${"\u2003".repeat(Math.max(0, layer.depth - shallowest))}${layer.selected ? "\u2713 " : ""}${layer.label}`,
                onClick: () => {
                    actions.hideMenu();
                    selectLayer(layer.elementId);
                },
            })),
        });
    }

    if (!menuSelection || menuSelection.elementIds.length === 0) {
        return items;
    }

    items.push({ separator: true, id: "sep-edit" });

    // What can be copied, cut, duplicated or deleted: never the surface itself - a page's root, or a
    // component's frame in its own editor.
    const editableIds = menuSelection.elementIds.filter(id => {
        const el = input.document.elements[id];
        return el != null && !isSurfaceRootElement(el);
    });
    const hasEditable = editableIds.length > 0;
    // What can be named and shown or hidden: anything but a page's root, the frame included.
    const hasLayer = menuSelection.elementIds.some(id => {
        const el = input.document.elements[id];
        return el != null && el.type !== ROOT;
    });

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
        {
            id: "delete",
            label: translate("common.delete"),
            disabled: !hasEditable,
            onClick: () => {
                actions.hideMenu();
                actions.delete();
            },
        },
    );

    appendArrangeSubmenu(items, {
        document: input.document,
        surfaceId: input.surfaceId,
        menuSelection,
        hideMenu: actions.hideMenu,
        arrange: actions.arrange,
    });

    appendAlignSubmenu(items, {
        document: input.document,
        surfaceId: input.surfaceId,
        menuSelection,
        hideMenu: actions.hideMenu,
        align: actions.align,
    });

    if (menuSelection.elementIds.length === 1) {
        const only = menuSelection.elementIds[0];
        const el = input.document.elements[only];
        if (el) {
            items.push({
                id: "rename",
                label: translate("uiEditor.contextMenu.rename"),
                disabled: el.type === ROOT,
                onClick: () => {
                    actions.hideMenu();
                    actions.renamePrimary();
                },
            });
        }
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

    // The game's own visibility (the outline's eye only hides a layer on the canvas): offered the way
    // that would change something - Show for what is hidden, Hide for what is shown - rather than both
    // rows every time.
    const layerIds = menuSelection.elementIds.filter(id => {
        const el = input.document.elements[id];
        return el != null && el.type !== ROOT;
    });
    const someHidden = layerIds.some(id => input.document.elements[id]?.layout.visible === false);
    const someShown = layerIds.some(id => input.document.elements[id]?.layout.visible !== false);
    items.push({ separator: true, id: "sep-vis" });
    if (someHidden) {
        items.push({
            id: "show-selected",
            label: translate("uiEditor.contextMenu.showInGame"),
            disabled: !hasLayer,
            onClick: () => {
                actions.hideMenu();
                actions.setSelectedVisible(true);
            },
        });
    }
    if (someShown || !hasLayer) {
        items.push({
            id: "hide-selected",
            label: translate("uiEditor.contextMenu.hideInGame"),
            disabled: !hasLayer,
            onClick: () => {
                actions.hideMenu();
                actions.setSelectedVisible(false);
            },
        });
    }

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

    if (menuSelection.elementIds.length === 1) {
        const stateElement = input.document.elements[menuSelection.elementIds[0]];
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

    if (menuSelection.elementIds.length === 1) {
        const el = input.document.elements[menuSelection.elementIds[0]];
        if (el) {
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
