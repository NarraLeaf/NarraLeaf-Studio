import { ModuleAction } from "@/apps/workspace/modules";
import { EventEmitter } from "./EventEmitter";
import { KeybindingService } from "./KeybindingService";
import { Keybinding } from "./types";
import type { UIElementSelection } from "@shared/types/ui-editor/selection";
import type { UISurfaceId } from "@shared/types/ui-editor/document";
import type { AssetSet } from "@shared/types/assetSet";
import type { Asset } from "../assets/types";
import type { Character } from "../character/Character";
import type { StoryBlockSelection } from "@/apps/workspace/modules/story/scene-editor/storySelection";
import type {
    StoryMotionAssetSelection,
    StoryMotionKeyframeSelection,
} from "@/apps/workspace/modules/story-motion/storyMotionTypes";
import type { ComparisonElementSelection } from "@/lib/vcs/compare/comparisonSelection";
import {
    Notification,
    ActionBarItem,
    PanelDefinition,
    PanelPosition,
    EditorTab,
    Dialog,
    StatusBarItem,
    FocusContext,
} from "./types";
import {
    ActionDefinition,
    ActionGroup,
    ActionMenuItem,
    ActionSubmenu,
    EditorLayout,
    EditorGroup,
    EditorSplit,
    EditorTabDefinition,
    ActionSeparator,
} from "@/apps/workspace/registry/types";
import type {
    PluginTextEditorActionDef,
    PluginTextEditorLanguageDef,
    PluginTextEditorPreviewDef,
} from "./textEditorContributions";

/**
 * Hard floor/ceiling for a split ratio - a backstop against a zero-width pane, not a usability
 * limit. Small enough that the sash's pixel minimum always binds first, at any window size.
 */
export const EDITOR_SPLIT_RATIO_EPSILON = 0.02;

/**
 * What the app considers "the thing the inspector is about".
 *
 * One member per kind, discriminated by `type`: testing it narrows `data` to exactly what the editor
 * that published the selection put there, so no consumer has to cast and none can read a payload
 * belonging to a different kind. Members are literals rather than a shared enum because each one is
 * owned by that editor (see `storyMotionKeyframe` / `storyBlock`) - the store names the kinds and
 * imports the shapes, type-only, from wherever they are authored.
 *
 * Anything that has to handle every kind must `switch` on `type` and end in
 * {@link assertSelectionHandled}, so ADDING a member here fails the build at every such site instead
 * of compiling into silence.
 */
export type SelectionState =
    | { type: null; data: null }
    | { type: "asset"; data: Asset }
    | { type: "assetSet"; data: AssetSet }
    | { type: "character"; data: Character }
    /**
     * An element of one half of a version comparison, carried whole rather than by id.
     *
     * The only member whose payload is the subject itself instead of an address into the live
     * project: every other kind names something the workspace holds right now, and this one names
     * something at a version that has already happened. See `lib/vcs/compare/comparisonSelection.ts`.
     */
    | { type: "comparisonElement"; data: ComparisonElementSelection }
    | { type: "element"; data: UIElementSelection }
    /** A surface id, or a component editor's pseudo-surface id (`component-editor:<id>`). */
    | { type: "scene"; data: UISurfaceId }
    | { type: "storyMotion"; data: StoryMotionAssetSelection }
    | { type: "storyMotionKeyframe"; data: StoryMotionKeyframeSelection }
    | { type: "storyBlock"; data: StoryBlockSelection };

/** The one member of {@link SelectionState} a given `type` picks out. */
export type SelectionOfType<TType extends SelectionState["type"]> = Extract<SelectionState, { type: TType }>;

/**
 * The `default:` arm of a switch over a selection's `type`.
 *
 * Unreachable while every member is handled - which is the point: the moment one is not, its member
 * type reaches here and fails to be a `never`, naming the site that forgot it.
 */
export function assertSelectionHandled(selection: never): never {
    throw new Error(`Unhandled selection: ${JSON.stringify(selection)}`);
}

/**
 * Whether a UI surface element is the subject.
 *
 * Nothing more than the discriminant now - the shape check it used to carry is what the union
 * guarantees. It stays a function because the game runtime swaps this module for a shim that answers
 * a constant `false`: there is no editor selection out there, and the runtime's state service hands
 * back `null` rather than a `SelectionState` at all.
 */
export function isUIElementSelection(selection: SelectionState): selection is SelectionOfType<"element"> {
    return selection.type === "element";
}

/**
 * UI state
 */
export interface UIState {
    notifications: Notification[];
    actionBarItems: ActionBarItem[];
    panels: PanelDefinition[];
    /** User-defined panel ordering per position (panel ids). Overrides the static `order` field. */
    panelOrder: Record<string, string[]>;
    /** Panel ids folded into a dock's collapse group, per position (see sidebarPanelGroup.ts). */
    collapsedPanels: Record<string, string[]>;
    panelVisibility: Record<string, boolean>;
    dialogs: Dialog[];
    statusBarItems: StatusBarItem[];
    activeDialogId: string | null;
    actions: ActionDefinition[];
    actionGroups: ActionGroup[];
    editorLayout: EditorLayout;
    selection: SelectionState;
    /** Plugin contributions to the built-in text editor; see `textEditorContributions`. */
    textEditorLanguages: PluginTextEditorLanguageDef[];
    textEditorPreviews: PluginTextEditorPreviewDef[];
    textEditorActions: PluginTextEditorActionDef[];
}

/**
 * UI state change events
 */
export interface UIStateEvents {
    notificationAdded: Notification;
    notificationRemoved: string; // notification id
    notificationUpdated: Notification;
    
    actionBarItemAdded: ActionBarItem;
    actionBarItemRemoved: string; // item id
    actionBarItemUpdated: ActionBarItem;
    
    panelRegistered: PanelDefinition;
    panelUnregistered: string; // panel id
    panelVisibilityChanged: { panelId: string; visible: boolean };
    panelOrderChanged: { position: string; order: string[] };
    collapsedPanelsChanged: { position: string; collapsed: string[] };
    
    dialogOpened: Dialog;
    dialogClosed: string; // dialog id
    
    statusBarItemAdded: StatusBarItem;
    statusBarItemRemoved: string; // item id
    statusBarItemUpdated: StatusBarItem;
    
    // Action and ActionGroup events
    actionRegistered: ActionDefinition;
    actionUnregistered: string; // action id
    actionUpdated: ActionDefinition;
    
    actionGroupRegistered: ActionGroup;
    actionGroupUnregistered: string; // group id
    actionGroupUpdated: ActionGroup;
    
    // EditorLayout events
    editorLayoutChanged: EditorLayout;
    editorTabOpenedInGroup: { tab: EditorTabDefinition; groupId: string; activated: boolean };
    editorTabClosedInGroup: { tabId: string; groupId: string };
    editorTabActivatedInGroup: { tabId: string; groupId: string };
    
    stateChanged: Partial<UIState>;
    selectionChanged: SelectionState;
}

export interface EditorTabFocusTarget {
    tabId: string;
    groupId: string;
}

interface EditorTabFocusEntry extends EditorTabFocusTarget {
    key: string;
}

/**
 * Central UI state store with event emission
 */
export class UIStore {
    private state: UIState;
    private events: EventEmitter<UIStateEvents>;
    private keybindingService?: KeybindingService;
    private kbDisposers: Map<string, () => void> = new Map();
    private editorTabFocusHistory: string[] = [];

    constructor() {
        this.state = {
            notifications: [],
            actionBarItems: [],
            panels: [],
            panelOrder: {},
            collapsedPanels: {},
            panelVisibility: {},
            dialogs: [],
            statusBarItems: [],
            activeDialogId: null,
            actions: [],
            actionGroups: [],
            editorLayout: {
                id: "main",
                tabs: [],
                focus: null,
            },
            selection: { type: null, data: null },
            textEditorLanguages: [],
            textEditorPreviews: [],
            textEditorActions: [],
        };
        this.events = new EventEmitter<UIStateEvents>();
    }

    /** Inject KeybindingService (called by UIService after construction) */
    public setKeybindingService(kb: KeybindingService) {
        this.keybindingService = kb;
    }

    /**
     * Get event emitter
     */
    public getEvents(): EventEmitter<UIStateEvents> {
        return this.events;
    }

    /**
     * Get current state (immutable snapshot)
     */
    public getState(): Readonly<UIState> {
        return { ...this.state };
    }

    // === Selection ===
    public setSelection(selection: SelectionState): void {
        this.state.selection = selection;
        this.events.emit("selectionChanged", selection);
        this.events.emit("stateChanged", { selection });
    }

    public getSelection(): SelectionState {
        return this.state.selection;
    }

    // === Notifications ===

    public addNotification(notification: Notification): void {
        this.state.notifications.push(notification);
        this.events.emit("notificationAdded", notification);
        this.events.emit("stateChanged", { notifications: [...this.state.notifications] });
    }

    public removeNotification(id: string): void {
        this.state.notifications = this.state.notifications.filter(n => n.id !== id);
        this.events.emit("notificationRemoved", id);
        this.events.emit("stateChanged", { notifications: [...this.state.notifications] });
    }

    public updateNotification(notification: Notification): void {
        const index = this.state.notifications.findIndex(n => n.id === notification.id);
        if (index >= 0) {
            this.state.notifications[index] = notification;
            this.events.emit("notificationUpdated", notification);
            this.events.emit("stateChanged", { notifications: [...this.state.notifications] });
        }
    }

    public getNotifications(): Notification[] {
        return [...this.state.notifications];
    }

    // === Action Bar Items ===

    public addActionBarItem(item: ActionBarItem): void {
        // Remove existing item with same id
        this.state.actionBarItems = this.state.actionBarItems.filter(i => i.id !== item.id);
        this.state.actionBarItems.push(item);
        // Sort by order
        this.state.actionBarItems.sort((a, b) => (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER));
        this.events.emit("actionBarItemAdded", item);
        this.events.emit("stateChanged", { actionBarItems: [...this.state.actionBarItems] });
    }

    public removeActionBarItem(id: string): void {
        this.state.actionBarItems = this.state.actionBarItems.filter(i => i.id !== id);
        this.events.emit("actionBarItemRemoved", id);
        this.events.emit("stateChanged", { actionBarItems: [...this.state.actionBarItems] });
    }

    public updateActionBarItem(item: ActionBarItem): void {
        const index = this.state.actionBarItems.findIndex(i => i.id === item.id);
        if (index >= 0) {
            this.state.actionBarItems[index] = item;
            this.state.actionBarItems.sort((a, b) => (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER));
            this.events.emit("actionBarItemUpdated", item);
            this.events.emit("stateChanged", { actionBarItems: [...this.state.actionBarItems] });
        }
    }

    public getActionBarItems(): ActionBarItem[] {
        return [...this.state.actionBarItems];
    }

    // === Panels ===

    public registerPanel<TPayload = any>(panel: PanelDefinition<TPayload>): void {
        // Remove existing panel with same id
        this.state.panels = this.state.panels.filter(p => p.id !== panel.id);
        this.state.panels.push(panel as PanelDefinition<any>);
        // First registration wins the sequence number, so a plugin that unregisters and registers
        // again on reload keeps its place among panels with the same static `order`.
        if (!this.panelSequence.has(panel.id)) {
            this.panelSequence.set(panel.id, this.panelSequence.size);
        }
        // Sort by user-defined order (if any), falling back to the static `order` field
        this.sortPanels();
        // Set default visibility
        if (panel.defaultVisible !== false && !(panel.id in this.state.panelVisibility)) {
            this.state.panelVisibility[panel.id] = true;
        }
        this.events.emit("panelRegistered", panel as PanelDefinition<any>);
        this.events.emit("stateChanged", { panels: [...this.state.panels] });
    }

    public unregisterPanel(id: string): void {
        this.state.panels = this.state.panels.filter(p => p.id !== id);
        delete this.state.panelVisibility[id];
        this.events.emit("panelUnregistered", id);
        this.events.emit("stateChanged", { panels: [...this.state.panels] });
    }

    public updatePanelPayload<TPayload = any>(panelId: string, payload: TPayload): void {
        const panel = this.state.panels.find(p => p.id === panelId);
        if (panel) {
            panel.payload = payload;
            this.events.emit("stateChanged", { panels: [...this.state.panels] });
        }
    }

    public setPanelVisibility(panelId: string, visible: boolean): void {
        this.state.panelVisibility[panelId] = visible;
        this.events.emit("panelVisibilityChanged", { panelId, visible });
        this.events.emit("stateChanged", { panelVisibility: { ...this.state.panelVisibility } });
    }

    public togglePanelVisibility(panelId: string): void {
        const visible = !this.state.panelVisibility[panelId];
        this.setPanelVisibility(panelId, visible);
    }

    /**
     * Put every panel of a dock area back to the visibility it registered with, so nothing in that
     * dock is hidden by a choice the author has since forgotten making.
     *
     * Deliberately silent on `panelVisibilityChanged`: that event means "the author asked for this
     * panel", and the dock answers it by opening the panel and expanding the sidebar. Restoring
     * several at once would run that once per panel and leave the author looking at whichever one
     * came last, instead of at the panel they had open. The rails read visibility off `stateChanged`
     * and update either way.
     */
    public resetPanelVisibility(position: PanelPosition): void {
        let changed = false;
        for (const panel of this.state.panels) {
            if (panel.position !== position) {
                continue;
            }
            changed = changed || this.state.panelVisibility[panel.id] === false;
            // Mirror what registration does: a panel is listed as visible unless it asked not to be,
            // and one that did is simply absent from the map (which the rails read as visible too).
            if (panel.defaultVisible !== false) {
                this.state.panelVisibility[panel.id] = true;
            } else {
                delete this.state.panelVisibility[panel.id];
            }
        }
        if (changed) {
            this.events.emit("stateChanged", { panelVisibility: { ...this.state.panelVisibility } });
        }
    }

    public getPanels(): PanelDefinition[] {
        return [...this.state.panels];
    }

    public getPanelVisibility(): Record<string, boolean> {
        return { ...this.state.panelVisibility };
    }

    /** Fixed grouping of positions so `state.panels` stays partitioned by dock area. */
    private static readonly POSITION_RANK: Record<string, number> = {
        [PanelPosition.Left]: 0,
        [PanelPosition.Right]: 1,
        [PanelPosition.Bottom]: 2,
    };

    /**
     * Registration sequence per panel id, the final tie-break of the static order. Without it two
     * panels with the same `order` (or none) would sort by whatever sequence they happened to be in,
     * so dropping an override would leave them where the drag put them and the "default" order
     * would depend on history rather than on the registrations.
     */
    private readonly panelSequence = new Map<string, number>();

    /**
     * The static ordering of two panels in the same dock area: the `order` field, then registration
     * sequence. This is what a dock shows when the user has never reordered it, and what a reset
     * returns it to.
     */
    private compareStaticOrder(a: PanelDefinition, b: PanelDefinition): number {
        const byOrder = (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER);
        if (byOrder !== 0) {
            return byOrder;
        }
        return (this.panelSequence.get(a.id) ?? 0) - (this.panelSequence.get(b.id) ?? 0);
    }

    /**
     * Sort `state.panels` in place: grouped by position, then by the user-defined order override
     * for that position (if present), falling back to the static order. Panels not listed in an
     * override are appended after the listed ones, keeping their static sequence.
     */
    private sortPanels(): void {
        const rank = (position: string) => UIStore.POSITION_RANK[position] ?? Number.MAX_SAFE_INTEGER;
        this.state.panels.sort((a, b) => {
            const ra = rank(a.position);
            const rb = rank(b.position);
            if (ra !== rb) {
                return ra - rb;
            }
            const override = this.state.panelOrder[a.position];
            if (override) {
                const ia = override.indexOf(a.id);
                const ib = override.indexOf(b.id);
                const oa = ia === -1 ? Number.MAX_SAFE_INTEGER : ia;
                const ob = ib === -1 ? Number.MAX_SAFE_INTEGER : ib;
                if (oa !== ob) {
                    return oa - ob;
                }
            }
            return this.compareStaticOrder(a, b);
        });
    }

    /**
     * The ids a dock area would show with no user-defined ordering, in static order. Lets a rail
     * tell whether a reset would change anything before offering one.
     */
    public getDefaultPanelOrder(position: PanelPosition): string[] {
        return this.state.panels
            .filter(panel => panel.position === position)
            .sort((a, b) => this.compareStaticOrder(a, b))
            .map(panel => panel.id);
    }

    /**
     * Set the user-defined ordering for a dock area (list of panel ids, first shown first).
     * Reorders the panels and notifies subscribers.
     */
    public setPanelOrder(position: PanelPosition, orderedIds: string[]): void {
        this.state.panelOrder = { ...this.state.panelOrder, [position]: [...orderedIds] };
        this.sortPanels();
        this.events.emit("panelOrderChanged", { position, order: [...orderedIds] });
        this.events.emit("stateChanged", { panels: [...this.state.panels] });
    }

    /**
     * Drop the user-defined ordering for a dock area so its panels fall back to their static
     * order. Subscribers see it as an order change with an empty list, which is also what the
     * persisted setting stores for "nothing overridden".
     */
    public resetPanelOrder(position: PanelPosition): void {
        const { [position]: _dropped, ...rest } = this.state.panelOrder;
        this.state.panelOrder = rest;
        this.sortPanels();
        this.events.emit("panelOrderChanged", { position, order: [] });
        this.events.emit("stateChanged", { panels: [...this.state.panels] });
    }

    public getPanelOrder(): Record<string, string[]> {
        const copy: Record<string, string[]> = {};
        for (const [position, ids] of Object.entries(this.state.panelOrder)) {
            copy[position] = [...ids];
        }
        return copy;
    }

    /**
     * Fold a set of panels into a dock's collapse group (list of panel ids). Membership is
     * independent of visibility and of the order override: a collapsed panel keeps its slot in the
     * order, it is just rendered inside the group's flyout instead of directly on the rail.
     */
    public setCollapsedPanels(position: PanelPosition, panelIds: string[]): void {
        this.state.collapsedPanels = { ...this.state.collapsedPanels, [position]: [...panelIds] };
        this.events.emit("collapsedPanelsChanged", { position, collapsed: [...panelIds] });
        this.events.emit("stateChanged", { collapsedPanels: { ...this.state.collapsedPanels } });
    }

    public getCollapsedPanels(): Record<string, string[]> {
        const copy: Record<string, string[]> = {};
        for (const [position, ids] of Object.entries(this.state.collapsedPanels)) {
            copy[position] = [...ids];
        }
        return copy;
    }

    // === Text editor contributions ===
    //
    // Three flat, id-keyed lists, deliberately as dumb as the panel list above: every mutation goes
    // out on `stateChanged`, so the open text tabs pick it up through the same hook mechanism every
    // other UI registry uses.
    //
    // The order is registration order, and it carries meaning:
    // `TextEditorContributionService.languageForExtension` resolves a contested extension by taking
    // the first entry that claims it. Re-registering an id does not replace it in place - it drops
    // the old entry and appends the new one - so a plugin that re-registers moves itself behind
    // everyone else and hands a contested extension to whoever is now in front.

    public registerTextEditorLanguage(def: PluginTextEditorLanguageDef): void {
        this.state.textEditorLanguages = [
            ...this.state.textEditorLanguages.filter(entry => entry.id !== def.id),
            def,
        ];
        this.events.emit("stateChanged", { textEditorLanguages: [...this.state.textEditorLanguages] });
    }

    public unregisterTextEditorLanguage(id: string): void {
        this.state.textEditorLanguages = this.state.textEditorLanguages.filter(entry => entry.id !== id);
        this.events.emit("stateChanged", { textEditorLanguages: [...this.state.textEditorLanguages] });
    }

    public getTextEditorLanguages(): PluginTextEditorLanguageDef[] {
        return [...this.state.textEditorLanguages];
    }

    public registerTextEditorPreview(def: PluginTextEditorPreviewDef): void {
        this.state.textEditorPreviews = [
            ...this.state.textEditorPreviews.filter(entry => entry.id !== def.id),
            def,
        ];
        this.events.emit("stateChanged", { textEditorPreviews: [...this.state.textEditorPreviews] });
    }

    public unregisterTextEditorPreview(id: string): void {
        this.state.textEditorPreviews = this.state.textEditorPreviews.filter(entry => entry.id !== id);
        this.events.emit("stateChanged", { textEditorPreviews: [...this.state.textEditorPreviews] });
    }

    public getTextEditorPreviews(): PluginTextEditorPreviewDef[] {
        return [...this.state.textEditorPreviews];
    }

    public registerTextEditorAction(def: PluginTextEditorActionDef): void {
        this.state.textEditorActions = [
            ...this.state.textEditorActions.filter(entry => entry.id !== def.id),
            def,
        ];
        this.events.emit("stateChanged", { textEditorActions: [...this.state.textEditorActions] });
    }

    public unregisterTextEditorAction(id: string): void {
        this.state.textEditorActions = this.state.textEditorActions.filter(entry => entry.id !== id);
        this.events.emit("stateChanged", { textEditorActions: [...this.state.textEditorActions] });
    }

    public getTextEditorActions(): PluginTextEditorActionDef[] {
        return [...this.state.textEditorActions];
    }

    // === Editor Tabs ===
    //
    // Tabs live in `editorLayout`, the group tree the tab strip renders. The methods here are for
    // callers holding a tab id and nothing else - an editor reporting its own edit knows which tab
    // it is, not which pane it has since been dragged into - so each one finds the owning group and
    // hands over to the group-aware method further down.

    /** The group holding this tab, searched across every pane. */
    private findGroupWithTab(tabId: string): EditorGroup | null {
        return this.collectGroups().find(group => group.tabs.some(tab => tab.id === tabId)) ?? null;
    }

    public closeEditorTab(tabId: string): void {
        const group = this.findGroupWithTab(tabId);
        if (group) {
            this.closeEditorTabInGroup(tabId, group.id);
        }
    }

    public setActiveEditorTab(tabId: string): void {
        const group = this.findGroupWithTab(tabId);
        if (group) {
            this.setActiveEditorTabInGroup(tabId, group.id);
        }
    }

    /**
     * Write fields onto an open tab in place, wherever in the layout it sits.
     *
     * This is what puts the unsaved dot on a tab: an editor calls `EditorService.setModified`, which
     * lands here. The update is skipped outright when every field already holds the value asked for,
     * because the callers are typing paths - a text editor reports `modified` on every keystroke,
     * and re-emitting the layout for each one would re-render the whole strip for no change.
     *
     * Returns whether an open tab was found, so a caller can tell "not open" from "already so".
     */
    public updateEditorTab(tabId: string, updates: Partial<Omit<EditorTab, "id">>): boolean {
        const group = this.findGroupWithTab(tabId);
        const current = group?.tabs.find(tab => tab.id === tabId) as Record<string, unknown> | undefined;
        if (!group || !current) {
            return false;
        }

        const entries = Object.entries(updates);
        if (entries.every(([key, value]) => current[key] === value)) {
            return true;
        }

        this.state.editorLayout = this.updateGroup(this.state.editorLayout, group.id, target => ({
            ...target,
            tabs: target.tabs.map(tab => (tab.id === tabId ? { ...tab, ...updates } : tab)),
        }));

        this.events.emit("editorLayoutChanged", this.state.editorLayout);
        this.events.emit("stateChanged", { editorLayout: this.state.editorLayout });
        return true;
    }

    /** Every open tab, in strip order, across all split groups. */
    public getEditorTabs(): EditorTab[] {
        return this.collectGroups().flatMap(group => group.tabs);
    }

    /**
     * The tab editor focus is on - the group's own focus, resolved through the focus history so a
     * split answers with the pane the author is actually in rather than whichever pane comes first
     * in the tree. Falls back to the first group's focus for the moment after a layout restore, when
     * tabs exist but nothing has been focused yet.
     */
    public getActiveEditorTabId(): string | null {
        return this.getPreferredEditorTabFocusTarget()?.tabId
            ?? this.findGroup(this.state.editorLayout)?.focus
            ?? null;
    }

    // === Dialogs ===

    public openDialog(dialog: Dialog): void {
        // Remove existing dialog with same id
        this.state.dialogs = this.state.dialogs.filter(d => d.id !== dialog.id);
        this.state.dialogs.push(dialog);
        this.state.activeDialogId = dialog.id;
        this.events.emit("dialogOpened", dialog);
        this.events.emit("stateChanged", {
            dialogs: [...this.state.dialogs],
            activeDialogId: this.state.activeDialogId,
        });
    }

    public closeDialog(id: string): void {
        const dialog = this.state.dialogs.find(d => d.id === id);
        this.state.dialogs = this.state.dialogs.filter(d => d.id !== id);
        if (this.state.activeDialogId === id) {
            this.state.activeDialogId = this.state.dialogs.length > 0
                ? this.state.dialogs[this.state.dialogs.length - 1].id
                : null;
        }
        this.events.emit("dialogClosed", id);
        this.events.emit("stateChanged", {
            dialogs: [...this.state.dialogs],
            activeDialogId: this.state.activeDialogId,
        });
        
        // Call onClose callback
        if (dialog?.onClose) {
            dialog.onClose();
        }
    }

    public getDialogs(): Dialog[] {
        return [...this.state.dialogs];
    }

    public getActiveDialogId(): string | null {
        return this.state.activeDialogId;
    }

    // === Status Bar Items ===

    public addStatusBarItem(item: StatusBarItem): void {
        // Remove existing item with same id
        this.state.statusBarItems = this.state.statusBarItems.filter(i => i.id !== item.id);
        this.state.statusBarItems.push(item);
        // Sort by priority
        this.state.statusBarItems.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
        this.events.emit("statusBarItemAdded", item);
        this.events.emit("stateChanged", { statusBarItems: [...this.state.statusBarItems] });
    }

    public removeStatusBarItem(id: string): void {
        this.state.statusBarItems = this.state.statusBarItems.filter(i => i.id !== id);
        this.events.emit("statusBarItemRemoved", id);
        this.events.emit("stateChanged", { statusBarItems: [...this.state.statusBarItems] });
    }

    public updateStatusBarItem(item: StatusBarItem): void {
        const index = this.state.statusBarItems.findIndex(i => i.id === item.id);
        if (index >= 0) {
            this.state.statusBarItems[index] = item;
            this.state.statusBarItems.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
            this.events.emit("statusBarItemUpdated", item);
            this.events.emit("stateChanged", { statusBarItems: [...this.state.statusBarItems] });
        }
    }

    public getStatusBarItems(): StatusBarItem[] {
        return [...this.state.statusBarItems];
    }

    // === Actions ===

    public registerAction(action: ActionDefinition): void {
        // Remove existing action with same id
        this.state.actions = this.state.actions.filter(a => a.id !== action.id);
        this.state.actions.push(action);
        // Sort by order
        this.state.actions.sort((a, b) => (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER));
        // Auto keybinding registration
        this.registerKeybindingForAction(action);
        this.events.emit("actionRegistered", action);
        this.events.emit("stateChanged", { actions: [...this.state.actions] });
    }

    public unregisterAction(id: string): void {
        this.state.actions = this.state.actions.filter(a => a.id !== id);
        this.events.emit("actionUnregistered", id);
        this.events.emit("stateChanged", { actions: [...this.state.actions] });
        // Dispose keybinding if exists
        const d = this.kbDisposers.get(id);
        if (d) {
            d();
            this.kbDisposers.delete(id);
        }
    }

    public updateAction(action: ActionDefinition): void {
        this.updateActions([action]);
    }

    /** Put these in place of the actions that hold their ids, and say so once for all of them. */
    public updateActions(actions: readonly ActionDefinition[]): void {
        const updated = actions.filter(action => {
            const index = this.state.actions.findIndex(a => a.id === action.id);
            if (index < 0) {
                return false;
            }
            this.state.actions[index] = action;
            return true;
        });
        if (updated.length === 0) {
            return;
        }
        this.state.actions.sort((a, b) => (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER));
        for (const action of updated) {
            this.registerKeybindingForAction(action);
            this.events.emit("actionUpdated", action);
        }
        this.events.emit("stateChanged", { actions: [...this.state.actions] });
    }

    public getActions(): ActionDefinition[] {
        return [...this.state.actions];
    }

    // === Action Groups ===

    public registerActionGroup(group: ActionGroup): void {
        // Remove existing group with same id
        this.state.actionGroups = this.state.actionGroups.filter(g => g.id !== group.id);
        this.state.actionGroups.push(group);
        // Sort by order
        this.state.actionGroups.sort((a, b) => (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER));

        // === Auto keybinding registration for group actions ===
        for (const action of UIStore.flattenGroupActions(group)) {
            if ("separator" in action) continue;
            this.registerKeybindingForAction(action, group.id);
        }

        this.events.emit("actionGroupRegistered", group);
        this.events.emit("stateChanged", { actionGroups: [...this.state.actionGroups] });
    }

    public unregisterActionGroup(id: string): void {
        this.state.actionGroups = this.state.actionGroups.filter(g => g.id !== id);
        this.events.emit("actionGroupUnregistered", id);
        this.events.emit("stateChanged", { actionGroups: [...this.state.actionGroups] });
        for (const aid of Array.from(this.kbDisposers.keys())) {
            if (aid.startsWith(`${id}-`)) {
                const dispose = this.kbDisposers.get(aid);
                dispose?.();
                this.kbDisposers.delete(aid);
            }
        }
    }

    public updateActionGroup(group: ActionGroup): void {
        this.updateActionGroups([group]);
    }

    /** {@link updateActions}, for groups. */
    public updateActionGroups(groups: readonly ActionGroup[]): void {
        const updated = groups.filter(group => {
            const index = this.state.actionGroups.findIndex(g => g.id === group.id);
            if (index < 0) {
                return false;
            }
            this.state.actionGroups[index] = group;
            return true;
        });
        if (updated.length === 0) {
            return;
        }
        this.state.actionGroups.sort((a, b) => (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER));
        for (const group of updated) {
            this.events.emit("actionGroupUpdated", group);
        }
        this.events.emit("stateChanged", { actionGroups: [...this.state.actionGroups] });
    }

    public getActionGroups(): ActionGroup[] {
        return [...this.state.actionGroups];
    }

    // === Editor Layout ===

    /** Replace the group node with the given id by an arbitrary layout subtree. */
    private replaceGroupNode(
        layout: EditorLayout,
        groupId: string,
        replacement: (group: EditorGroup) => EditorLayout,
    ): EditorLayout {
        if ("tabs" in layout) {
            return layout.id === groupId ? replacement(layout) : layout;
        }
        return {
            ...layout,
            first: this.replaceGroupNode(layout.first, groupId, replacement),
            second: this.replaceGroupNode(layout.second, groupId, replacement),
        };
    }

    /** All groups in the layout, first/left before second/right. */
    private collectGroups(layout: EditorLayout = this.state.editorLayout): EditorGroup[] {
        if ("tabs" in layout) {
            return [layout];
        }
        return [...this.collectGroups(layout.first), ...this.collectGroups(layout.second)];
    }

    /** A group/split id not used anywhere in the current layout. */
    private nextLayoutNodeId(prefix: string): string {
        const used = new Set<string>();
        const visit = (layout: EditorLayout) => {
            used.add(layout.id);
            if (!("tabs" in layout)) {
                visit(layout.first);
                visit(layout.second);
            }
        };
        visit(this.state.editorLayout);
        for (let index = 1; ; index++) {
            const candidate = `${prefix}-${index}`;
            if (!used.has(candidate)) {
                return candidate;
            }
        }
    }

    /**
     * Split a group: its active tab moves into a fresh group placed beside it ("horizontal" puts
     * the new group to the right, "vertical" below). The moved tab keeps focus, now in the new
     * group.
     *
     * Needs two tabs to be meaningful: splitting a single-tab group would move the only tab out
     * and leave an empty pane sitting on half the editor area - exactly the state
     * {@link pruneEmptyEditorGroups} exists to undo. Enforced here rather than only at the call
     * sites so the chord, the palette command and the tab menu cannot disagree.
     */
    public splitEditorGroup(groupId: string, direction: "horizontal" | "vertical", tabId?: string): boolean {
        const group = this.findGroup(this.state.editorLayout, groupId);
        if (!group || group.tabs.length < 2) {
            return false;
        }
        // `tabId` is the tab a context menu was opened on; commands and chords have no click
        // target and split the focused tab instead.
        const movedTab =
            (tabId ? group.tabs.find((tab) => tab.id === tabId) : undefined) ??
            group.tabs.find((tab) => tab.id === group.focus) ??
            group.tabs[group.tabs.length - 1];
        const newGroupId = this.nextLayoutNodeId("group");
        const splitId = this.nextLayoutNodeId("split");

        this.state.editorLayout = this.replaceGroupNode(this.state.editorLayout, groupId, (target) => {
            const remaining = target.tabs.filter((tab) => tab.id !== movedTab.id);
            return {
                id: splitId,
                direction,
                ratio: 0.5,
                first: {
                    ...target,
                    tabs: remaining,
                    // Keep the source pane on its own tab when that tab stayed behind; when the
                    // active tab is the one being split off, ensureEditorGroupHasValidFocus below
                    // falls the pane back to the tab it most recently showed.
                    focus: remaining.some((tab) => tab.id === target.focus) ? target.focus : null,
                },
                second: { id: newGroupId, tabs: [movedTab], focus: movedTab.id },
            };
        });

        this.ensureEditorGroupHasValidFocus(groupId);
        this.recordEditorTabFocus(newGroupId, movedTab.id);
        this.events.emit("editorLayoutChanged", this.state.editorLayout);
        this.events.emit("stateChanged", { editorLayout: this.state.editorLayout });
        return true;
    }

    /**
     * Insert a fresh empty group beside `targetGroupId`, returning its id. "before" puts the new
     * group left/above the target, "after" right/below.
     *
     * Does not emit - the caller is mid-operation and emits once its own work is done. The caller
     * MUST also put something in the returned group: an empty pane renders as half the editor area
     * showing nothing, and {@link pruneEmptyEditorGroups} only runs on close.
     */
    private insertEmptyGroupBeside(
        targetGroupId: string,
        direction: "horizontal" | "vertical",
        side: "before" | "after",
    ): string | null {
        if (!this.findGroup(this.state.editorLayout, targetGroupId)) {
            return null;
        }
        const newGroupId = this.nextLayoutNodeId("group");
        const splitId = this.nextLayoutNodeId("split");
        const created: EditorGroup = { id: newGroupId, tabs: [], focus: null };

        this.state.editorLayout = this.replaceGroupNode(this.state.editorLayout, targetGroupId, (group) => ({
            id: splitId,
            direction,
            ratio: 0.5,
            first: side === "before" ? created : group,
            second: side === "before" ? group : created,
        }));

        return newGroupId;
    }

    /**
     * Split a group to receive dropped content, returning the new empty group's id.
     *
     * Unlike {@link splitEditorGroup} there is no two-tab requirement: the content lands from
     * outside (the assets panel), so the target group never gives a tab up. The caller must open
     * something in the returned group - see {@link insertEmptyGroupBeside}.
     */
    public splitEditorGroupForDrop(
        targetGroupId: string,
        direction: "horizontal" | "vertical",
        side: "before" | "after",
    ): string | null {
        const newGroupId = this.insertEmptyGroupBeside(targetGroupId, direction, side);
        if (!newGroupId) {
            return null;
        }
        this.events.emit("editorLayoutChanged", this.state.editorLayout);
        this.events.emit("stateChanged", { editorLayout: this.state.editorLayout });
        return newGroupId;
    }

    /**
     * Move a tab to `toGroupId` at `index` (appended when omitted). Same-group moves reorder.
     *
     * The tab object travels as-is, so its payload and modified flag survive; the React subtree is
     * still remounted, since the tab lands under a different group component.
     */
    public moveEditorTabToGroup(
        tabId: string,
        fromGroupId: string,
        toGroupId: string,
        index?: number,
    ): boolean {
        const from = this.findGroup(this.state.editorLayout, fromGroupId);
        if (!from) {
            return false;
        }
        const currentIndex = from.tabs.findIndex((tab) => tab.id === tabId);
        if (currentIndex < 0) {
            return false;
        }
        if (fromGroupId === toGroupId) {
            // Dropping a tab onto either side of where it already sits is a no-op. Bailing keeps
            // an accidental nudge from remounting the editor for an identical layout.
            const insertAt = index ?? from.tabs.length;
            if (insertAt === currentIndex || insertAt === currentIndex + 1) {
                return false;
            }
        }
        return this.relocateEditorTab(tabId, fromGroupId, toGroupId, index);
    }

    /**
     * Move a tab into a new pane split off `targetGroupId` - the drag-to-split landing.
     *
     * Splitting a group's *own* only tab off itself is rejected for the same reason
     * {@link splitEditorGroup} needs two tabs: the source would empty out and immediately collapse
     * back, so the whole gesture would be an expensive no-op.
     */
    public moveEditorTabToNewSplit(
        tabId: string,
        fromGroupId: string,
        targetGroupId: string,
        direction: "horizontal" | "vertical",
        side: "before" | "after",
    ): boolean {
        const from = this.findGroup(this.state.editorLayout, fromGroupId);
        if (!from?.tabs.some((tab) => tab.id === tabId)) {
            return false;
        }
        if (fromGroupId === targetGroupId && from.tabs.length < 2) {
            return false;
        }
        const newGroupId = this.insertEmptyGroupBeside(targetGroupId, direction, side);
        if (!newGroupId) {
            return false;
        }
        return this.relocateEditorTab(tabId, fromGroupId, newGroupId, undefined);
    }

    /** Detach a tab from one group and re-attach it to another, focused. Emits on success. */
    private relocateEditorTab(
        tabId: string,
        fromGroupId: string,
        toGroupId: string,
        index: number | undefined,
    ): boolean {
        const from = this.findGroup(this.state.editorLayout, fromGroupId);
        const found = from?.tabs.find((tab) => tab.id === tabId);
        if (!from || !found || !this.findGroup(this.state.editorLayout, toGroupId)) {
            return false;
        }
        // Arranging a tab is keeping it: a preview dragged into another group, or into a pane of
        // its own, stops being the slot the next preview would take over.
        const moved = found.preview ? { ...found, preview: false } : found;

        // A same-group index was measured against the list *including* the dragged tab, so once the
        // tab is pulled out every position past it shifts down by one.
        const currentIndex = from.tabs.findIndex((tab) => tab.id === tabId);
        const insertAt =
            index !== undefined && fromGroupId === toGroupId && index > currentIndex ? index - 1 : index;

        this.state.editorLayout = this.updateGroup(this.state.editorLayout, fromGroupId, (group) => ({
            ...group,
            tabs: group.tabs.filter((tab) => tab.id !== tabId),
            focus: group.focus === tabId ? null : group.focus,
        }));

        this.state.editorLayout = this.updateGroup(this.state.editorLayout, toGroupId, (group) => {
            // Filter again: the same tab id can be open in two groups, and a move must merge into
            // the destination's copy rather than duplicate it.
            const tabs = group.tabs.filter((tab) => tab.id !== tabId);
            const at = insertAt === undefined ? tabs.length : Math.max(0, Math.min(insertAt, tabs.length));
            tabs.splice(at, 0, moved);
            return { ...group, tabs, focus: tabId };
        });

        this.pruneEmptyEditorGroups();
        this.ensureEditorGroupHasValidFocus(fromGroupId);
        this.recordEditorTabFocus(toGroupId, tabId);

        this.events.emit("editorLayoutChanged", this.state.editorLayout);
        this.events.emit("stateChanged", { editorLayout: this.state.editorLayout });
        return true;
    }

    /**
     * Collapse the layout to a single group: every other group's tabs append into the kept group
     * (nothing is closed - "close other groups" merges, it does not discard work).
     */
    public closeOtherEditorGroups(keepGroupId: string): boolean {
        const keep = this.findGroup(this.state.editorLayout, keepGroupId);
        if (!keep) {
            return false;
        }
        const groups = this.collectGroups();
        if (groups.length < 2) {
            return false;
        }

        const merged: EditorGroup = { ...keep, tabs: [...keep.tabs] };
        const knownIds = new Set(merged.tabs.map((tab) => tab.id));
        for (const group of groups) {
            if (group.id === keepGroupId) {
                continue;
            }
            for (const tab of group.tabs) {
                if (!knownIds.has(tab.id)) {
                    knownIds.add(tab.id);
                    merged.tabs.push(tab);
                }
            }
        }
        if (!merged.focus || !merged.tabs.some((tab) => tab.id === merged.focus)) {
            merged.focus = merged.tabs[merged.tabs.length - 1]?.id ?? null;
        }

        this.state.editorLayout = UIStore.withSinglePreviewTab(merged);
        this.pruneEditorTabFocusHistory();
        if (merged.focus) {
            this.recordEditorTabFocus(merged.id, merged.focus);
        }
        this.events.emit("editorLayoutChanged", this.state.editorLayout);
        this.events.emit("stateChanged", { editorLayout: this.state.editorLayout });
        return true;
    }

    /**
     * Drop split panes that no longer hold an editor. Closing the last tab of one side of a split
     * would otherwise leave an empty pane with a bare tab strip sitting on half the editor area;
     * the split exists to show two editors, so it collapses back to the surviving side. The root
     * group is kept even when empty - that is the "no tabs open" drop zone.
     */
    private pruneEmptyEditorGroups(): void {
        const prune = (layout: EditorLayout): EditorLayout => {
            if ("tabs" in layout) {
                return layout;
            }
            const first = prune(layout.first);
            const second = prune(layout.second);
            const isEmptyGroup = (node: EditorLayout) => "tabs" in node && node.tabs.length === 0;
            if (isEmptyGroup(first)) {
                return second;
            }
            if (isEmptyGroup(second)) {
                return first;
            }
            return first === layout.first && second === layout.second ? layout : { ...layout, first, second };
        };
        this.state.editorLayout = prune(this.state.editorLayout);
    }

    private findGroup(layout: EditorLayout, groupId?: string): EditorGroup | null {
        if ("tabs" in layout) {
            return !groupId || layout.id === groupId ? layout : null;
        }
        return this.findGroup(layout.first, groupId) || this.findGroup(layout.second, groupId);
    }

    /**
     * A group id that definitely exists: the named one, else the first group in the layout.
     *
     * Callers hold group ids across time (a restored session, a queued open, a pane that has since
     * been closed), so a stale id must land somewhere real rather than address a group that is
     * gone - reading `.id` off a split root yields `undefined`, and every update then silently
     * matches nothing.
     */
    private resolveGroupId(groupId?: string): string {
        const named = this.findGroup(this.state.editorLayout, groupId);
        if (named) {
            return named.id;
        }
        const first = this.findGroup(this.state.editorLayout);
        return first?.id ?? (this.state.editorLayout as EditorGroup).id;
    }

    /** Update the split node with the given id, leaving the rest of the tree alone. */
    private updateSplit(
        layout: EditorLayout,
        splitId: string,
        updater: (split: EditorSplit) => EditorSplit,
    ): EditorLayout {
        if ("tabs" in layout) {
            return layout;
        }
        if (layout.id === splitId) {
            return updater(layout);
        }
        return {
            ...layout,
            first: this.updateSplit(layout.first, splitId, updater),
            second: this.updateSplit(layout.second, splitId, updater),
        };
    }

    /**
     * Resize a split. `ratio` is the first/left/top side's share of the axis.
     *
     * The bound here is deliberately loose - it exists only to stop a pane reaching literal zero,
     * where it would render a tab strip too thin to grab and drag back. The *meaningful* minimum is
     * a pixel one and belongs to the sash, which is the only caller that knows how wide the
     * container actually is. Tightening this to something like 10% would silently override that:
     * on a 2560px editor area it would forbid any pane under 256px, which is not a limit anyone
     * asked for. See EDITOR_MIN_PANE_PX in editorSplitResize.ts for the real constraint.
     */
    public setEditorSplitRatio(splitId: string, ratio: number): boolean {
        if (!Number.isFinite(ratio)) {
            return false;
        }
        const clamped = Math.min(1 - EDITOR_SPLIT_RATIO_EPSILON, Math.max(EDITOR_SPLIT_RATIO_EPSILON, ratio));
        let changed = false;

        this.state.editorLayout = this.updateSplit(this.state.editorLayout, splitId, (split) => {
            if (split.ratio === clamped) {
                return split;
            }
            changed = true;
            return { ...split, ratio: clamped };
        });

        if (!changed) {
            return false;
        }
        this.events.emit("editorLayoutChanged", this.state.editorLayout);
        this.events.emit("stateChanged", { editorLayout: this.state.editorLayout });
        return true;
    }

    /**
     * Install a whole layout tree - the session restore path, and the only caller that should use
     * it. Everything else mutates through the targeted operations above so the focus history and
     * empty-pane invariants stay intact; this rebuilds them from scratch instead.
     */
    public restoreEditorLayout(layout: EditorLayout): void {
        this.state.editorLayout = layout;
        this.pruneEmptyEditorGroups();
        for (const group of this.collectGroups()) {
            this.state.editorLayout = this.updateGroup(
                this.state.editorLayout,
                group.id,
                UIStore.withSinglePreviewTab,
            );
        }
        for (const group of this.collectGroups()) {
            this.ensureEditorGroupHasValidFocus(group.id);
        }
        this.editorTabFocusHistory = [];
        for (const group of this.collectGroups()) {
            if (group.focus) {
                this.recordEditorTabFocus(group.id, group.focus);
            }
        }
        this.events.emit("editorLayoutChanged", this.state.editorLayout);
        this.events.emit("stateChanged", { editorLayout: this.state.editorLayout });
    }

    private updateGroup(
        layout: EditorLayout,
        groupId: string,
        updater: (group: EditorGroup) => EditorGroup
    ): EditorLayout {
        if ("tabs" in layout) {
            return layout.id === groupId ? updater(layout) : layout;
        }
        return {
            ...layout,
            first: this.updateGroup(layout.first, groupId, updater),
            second: this.updateGroup(layout.second, groupId, updater),
        };
    }

    private getEditorTabFocusKey(groupId: string, tabId: string): string {
        return `${groupId}:${tabId}`;
    }

    private collectEditorTabFocusEntries(layout: EditorLayout = this.state.editorLayout): EditorTabFocusEntry[] {
        const entries: EditorTabFocusEntry[] = [];

        const visit = (node: EditorLayout) => {
            if ("tabs" in node) {
                for (const tab of node.tabs) {
                    entries.push({
                        key: this.getEditorTabFocusKey(node.id, tab.id),
                        tabId: tab.id,
                        groupId: node.id,
                    });
                }
                return;
            }

            visit(node.first);
            visit(node.second);
        };

        visit(layout);
        return entries;
    }

    private pruneEditorTabFocusHistory(entries: readonly EditorTabFocusEntry[] = this.collectEditorTabFocusEntries()): void {
        const validKeys = new Set(entries.map((entry) => entry.key));
        const seen = new Set<string>();
        const pruned: string[] = [];

        for (const key of this.editorTabFocusHistory) {
            if (!validKeys.has(key) || seen.has(key)) {
                continue;
            }
            seen.add(key);
            pruned.push(key);
        }

        this.editorTabFocusHistory = pruned;
    }

    private recordEditorTabFocus(groupId: string, tabId: string): void {
        const entries = this.collectEditorTabFocusEntries();
        const key = this.getEditorTabFocusKey(groupId, tabId);

        if (!entries.some((entry) => entry.key === key)) {
            this.pruneEditorTabFocusHistory(entries);
            return;
        }

        this.editorTabFocusHistory = [
            key,
            ...this.editorTabFocusHistory.filter((existingKey) => existingKey !== key),
        ];
        this.pruneEditorTabFocusHistory(entries);
    }

    private getPreferredEditorTabFocusTarget(
        entries: readonly EditorTabFocusEntry[] = this.collectEditorTabFocusEntries()
    ): EditorTabFocusTarget | null {
        this.pruneEditorTabFocusHistory(entries);
        const byKey = new Map(entries.map((entry) => [entry.key, entry]));
        const entry = this.editorTabFocusHistory
            .map((key) => byKey.get(key))
            .find((candidate): candidate is EditorTabFocusEntry => Boolean(candidate));

        return entry ? { tabId: entry.tabId, groupId: entry.groupId } : null;
    }

    /**
     * The tab a given group most recently showed and still holds, or null when none of that
     * group's tabs is in the focus history. Unlike {@link getPreferredEditorTabFocusTarget} the
     * result is confined to one group - the caller wants the pane's *own* last tab, not whichever
     * tab happens to be globally most recent.
     */
    private getPreferredTabIdInGroup(
        groupId: string,
        entries: readonly EditorTabFocusEntry[] = this.collectEditorTabFocusEntries()
    ): string | null {
        this.pruneEditorTabFocusHistory(entries);
        const byKey = new Map(entries.map((entry) => [entry.key, entry]));
        for (const key of this.editorTabFocusHistory) {
            const entry = byKey.get(key);
            if (entry && entry.groupId === groupId) {
                return entry.tabId;
            }
        }
        return null;
    }

    private setEditorGroupFocus(target: EditorTabFocusTarget): boolean {
        let didSetFocus = false;

        this.state.editorLayout = this.updateGroup(this.state.editorLayout, target.groupId, (group) => {
            if (!group.tabs.some((tab) => tab.id === target.tabId)) {
                return group;
            }

            didSetFocus = true;
            return { ...group, focus: target.tabId };
        });

        return didSetFocus;
    }

    private ensureEditorGroupHasValidFocus(groupId: string): void {
        this.state.editorLayout = this.updateGroup(this.state.editorLayout, groupId, (group) => {
            if (group.focus && group.tabs.some((tab) => tab.id === group.focus)) {
                return group;
            }
            if (group.tabs.length === 0) {
                return { ...group, focus: null };
            }

            // Prefer the tab this pane most recently showed - so moving or closing the active tab
            // reveals the last one the user was on here, not whichever tab sits at the end of the
            // strip. Falls back to that last tab when nothing in this pane is in the history.
            const preferred = this.getPreferredTabIdInGroup(groupId);
            const focus =
                preferred && group.tabs.some((tab) => tab.id === preferred)
                    ? preferred
                    : group.tabs[group.tabs.length - 1].id;
            return { ...group, focus };
        });
    }

    /**
     * The tab editor focus most recently sat on, and the group holding it.
     *
     * For callers that have to answer "which editor is the author working in" while focus is
     * somewhere that is not an editor - the property inspector writes into the editor behind it,
     * and so does a panel command.
     */
    public getLastFocusedEditorTab(): EditorTabFocusTarget | null {
        return this.getPreferredEditorTabFocusTarget();
    }

    public getEditorTabFocusHistoryKeys(): string[] {
        this.pruneEditorTabFocusHistory();
        return [...this.editorTabFocusHistory];
    }

    public openEditorTabInGroup<TPayload = any>(tab: EditorTabDefinition<TPayload>, groupId?: string, activate: boolean = true, index?: number): void {
        const targetGroup = this.findGroup(this.state.editorLayout, groupId);
        const targetId = this.resolveGroupId(groupId);
        /** The preview tab this open took the place of, so its close can be announced below. */
        let replacedTabId: string | null = null;

        this.state.editorLayout = this.updateGroup(this.state.editorLayout, targetId, (group) => {
            // Check if tab already exists
            const existingIndex = group.tabs.findIndex((t) => t.id === tab.id);
            if (existingIndex >= 0) {
                // Update existing tab with new payload. A tab that is already an ordinary one stays
                // ordinary: whatever made it so - an edit, a double click - outranks the navigation
                // that reached it again, and an open that asks for an ordinary tab promotes the
                // preview it lands on.
                const kept = group.tabs[existingIndex];
                const updatedTabs = [...group.tabs];
                updatedTabs[existingIndex] = {
                    ...(tab as EditorTabDefinition<any>),
                    preview: Boolean(kept.preview && tab.preview),
                };
                return { ...group, tabs: updatedTabs, focus: activate ? tab.id : group.focus };
            }
            // A new preview takes the slot of the preview already in this group rather than adding
            // to the strip - one group, one preview tab.
            const previewIndex = tab.preview ? group.tabs.findIndex((t) => t.preview) : -1;
            if (previewIndex >= 0) {
                const replaced = group.tabs[previewIndex];
                replacedTabId = replaced.id;
                const updatedTabs = [...group.tabs];
                updatedTabs[previewIndex] = tab as EditorTabDefinition<any>;
                // The replacement inherits the slot, so it inherits the focus that was on it -
                // otherwise a non-activating open would leave the group pointing at a tab that is
                // no longer there.
                const focus = activate || group.focus === replaced.id ? tab.id : group.focus;
                return { ...group, tabs: updatedTabs, focus };
            }
            // Add new tab - at `index` when given (reopening a closed tab puts it
            // back where it was), appended otherwise.
            const updatedTabs = [...group.tabs];
            const insertAt = index === undefined ? updatedTabs.length : Math.max(0, Math.min(index, updatedTabs.length));
            updatedTabs.splice(insertAt, 0, tab as EditorTabDefinition<any>);
            const newGroup = { ...group, tabs: updatedTabs };
            return activate ? { ...newGroup, focus: tab.id } : newGroup;
        });

        if (activate) {
            this.recordEditorTabFocus(targetId, tab.id);
        } else {
            this.pruneEditorTabFocusHistory();
        }

        if (replacedTabId) {
            this.events.emit("editorTabClosedInGroup", { tabId: replacedTabId, groupId: targetId });
        }
        this.events.emit("editorTabOpenedInGroup", { tab: tab as EditorTabDefinition<any>, groupId: targetId, activated: activate });
        this.events.emit("editorLayoutChanged", this.state.editorLayout);
        this.events.emit("stateChanged", { editorLayout: this.state.editorLayout });
    }

    /**
     * Turn a preview tab into an ordinary one, and answer whether it was a preview.
     *
     * The only direction this flag travels. Called by everything that means "I am staying here":
     * a double click on the tab, dragging it, "Keep open", and an edit landing in the editor it
     * holds.
     */
    public promoteEditorTab(tabId: string, groupId?: string): boolean {
        // Without a named group the tab is looked for across the layout rather than assumed to be
        // in the first one: the editor that reports its own edit knows its tab id and nothing else.
        const group = groupId
            ? this.findGroup(this.state.editorLayout, groupId)
            : this.collectGroups().find((candidate) => candidate.tabs.some((tab) => tab.id === tabId));
        if (!group?.tabs.some((tab) => tab.id === tabId && tab.preview)) {
            return false;
        }
        const targetId = group.id;

        this.state.editorLayout = this.updateGroup(this.state.editorLayout, targetId, (target) => ({
            ...target,
            tabs: target.tabs.map((tab) => (tab.id === tabId ? { ...tab, preview: false } : tab)),
        }));

        this.events.emit("editorLayoutChanged", this.state.editorLayout);
        this.events.emit("stateChanged", { editorLayout: this.state.editorLayout });
        return true;
    }

    /** The group's preview tab, if it holds one. */
    public getPreviewEditorTabId(groupId?: string): string | null {
        const group = this.findGroup(this.state.editorLayout, this.resolveGroupId(groupId));
        return group?.tabs.find((tab) => tab.preview)?.id ?? null;
    }

    /**
     * At most one preview tab per group: the first keeps the flag, the rest become ordinary tabs.
     *
     * Enforced where whole groups arrive at once rather than through an open - a restored session,
     * two panes merging - because the invariant belongs to the group, not to the path that filled
     * it.
     */
    private static withSinglePreviewTab(group: EditorGroup): EditorGroup {
        let seen = false;
        let changed = false;
        const tabs = group.tabs.map((tab) => {
            if (!tab.preview) {
                return tab;
            }
            if (!seen) {
                seen = true;
                return tab;
            }
            changed = true;
            return { ...tab, preview: false };
        });
        return changed ? { ...group, tabs } : group;
    }

    public updateEditorTabPayload<TPayload = any>(tabId: string, payload: TPayload, groupId?: string): void {
        const targetGroup = this.findGroup(this.state.editorLayout, groupId);
        const targetId = this.resolveGroupId(groupId);

        this.state.editorLayout = this.updateGroup(this.state.editorLayout, targetId, (group) => {
            const tabIndex = group.tabs.findIndex((t) => t.id === tabId);
            if (tabIndex >= 0) {
                const updatedTabs = [...group.tabs];
                updatedTabs[tabIndex] = { ...updatedTabs[tabIndex], payload };
                return { ...group, tabs: updatedTabs };
            }
            return group;
        });

        this.events.emit("editorLayoutChanged", this.state.editorLayout);
        this.events.emit("stateChanged", { editorLayout: this.state.editorLayout });
    }

    public closeEditorTabInGroup(tabId: string, groupId?: string): EditorTabFocusTarget | null {
        const targetGroup = this.findGroup(this.state.editorLayout, groupId);
        const targetId = this.resolveGroupId(groupId);
        const closedActiveTab = targetGroup?.focus === tabId;

        this.state.editorLayout = this.updateGroup(this.state.editorLayout, targetId, (group) => {
            const tabs = group.tabs.filter((t) => t.id !== tabId);
            let activeTabId = group.focus;

            // Active replacement is selected after MRU pruning so it can span groups.
            if (activeTabId === tabId) {
                activeTabId = null;
            }

            return { ...group, tabs, focus: activeTabId };
        });
        this.pruneEmptyEditorGroups();

        const entriesAfterClose = this.collectEditorTabFocusEntries();
        this.pruneEditorTabFocusHistory(entriesAfterClose);
        let focusTarget: EditorTabFocusTarget | null = null;

        if (closedActiveTab) {
            focusTarget = this.getPreferredEditorTabFocusTarget(entriesAfterClose);
            if (!focusTarget) {
                const groupAfterClose = this.findGroup(this.state.editorLayout, targetId);
                const fallbackTab = groupAfterClose?.tabs[groupAfterClose.tabs.length - 1];
                focusTarget = fallbackTab ? { tabId: fallbackTab.id, groupId: targetId } : null;
            }

            if (focusTarget) {
                if (focusTarget.groupId !== targetId) {
                    this.ensureEditorGroupHasValidFocus(targetId);
                }
                if (this.setEditorGroupFocus(focusTarget)) {
                    this.recordEditorTabFocus(focusTarget.groupId, focusTarget.tabId);
                }
            }
        } else {
            this.ensureEditorGroupHasValidFocus(targetId);
        }

        this.events.emit("editorTabClosedInGroup", { tabId, groupId: targetId });
        this.events.emit("editorLayoutChanged", this.state.editorLayout);
        this.events.emit("stateChanged", { editorLayout: this.state.editorLayout });

        return focusTarget;
    }

    /**
     * Close multiple tabs in one layout update. Emits one layout change and one close event per removed tab.
     */
    public closeEditorTabsInGroup(tabIds: readonly string[], groupId?: string): EditorTabFocusTarget | null {
        const idSet = new Set(tabIds);
        if (idSet.size === 0) {
            return null;
        }

        const targetGroup = this.findGroup(this.state.editorLayout, groupId);
        const targetId = this.resolveGroupId(groupId);
        const groupSnapshot =
            targetGroup ?? (this.state.editorLayout as EditorGroup);
        const closedIds = groupSnapshot.tabs.filter((t) => idSet.has(t.id)).map((t) => t.id);
        if (closedIds.length === 0) {
            return null;
        }
        const closedActiveTab = Boolean(groupSnapshot.focus && idSet.has(groupSnapshot.focus));

        this.state.editorLayout = this.updateGroup(this.state.editorLayout, targetId, (group) => {
            const tabs = group.tabs.filter((t) => !idSet.has(t.id));
            let activeTabId = group.focus;

            if (activeTabId && idSet.has(activeTabId)) {
                activeTabId = null;
            } else if (activeTabId && !tabs.some((t) => t.id === activeTabId)) {
                activeTabId = null;
            }

            return { ...group, tabs, focus: activeTabId };
        });
        this.pruneEmptyEditorGroups();

        const entriesAfterClose = this.collectEditorTabFocusEntries();
        this.pruneEditorTabFocusHistory(entriesAfterClose);
        let focusTarget: EditorTabFocusTarget | null = null;

        if (closedActiveTab) {
            focusTarget = this.getPreferredEditorTabFocusTarget(entriesAfterClose);
            if (!focusTarget) {
                const groupAfterClose = this.findGroup(this.state.editorLayout, targetId);
                const fallbackTab = groupAfterClose?.tabs[groupAfterClose.tabs.length - 1];
                focusTarget = fallbackTab ? { tabId: fallbackTab.id, groupId: targetId } : null;
            }

            if (focusTarget) {
                if (focusTarget.groupId !== targetId) {
                    this.ensureEditorGroupHasValidFocus(targetId);
                }
                if (this.setEditorGroupFocus(focusTarget)) {
                    this.recordEditorTabFocus(focusTarget.groupId, focusTarget.tabId);
                }
            }
        } else {
            this.ensureEditorGroupHasValidFocus(targetId);
        }

        for (const tabId of closedIds) {
            this.events.emit("editorTabClosedInGroup", { tabId, groupId: targetId });
        }
        this.events.emit("editorLayoutChanged", this.state.editorLayout);
        this.events.emit("stateChanged", { editorLayout: this.state.editorLayout });

        return focusTarget;
    }

    public setActiveEditorTabInGroup(tabId: string, groupId: string): void {
        this.state.editorLayout = this.updateGroup(this.state.editorLayout, groupId, (group) => ({
            ...group,
            focus: tabId,
        }));

        this.recordEditorTabFocus(groupId, tabId);
        this.events.emit("editorTabActivatedInGroup", { tabId, groupId });
        this.events.emit("editorLayoutChanged", this.state.editorLayout);
        this.events.emit("stateChanged", { editorLayout: this.state.editorLayout });
    }

    public getEditorLayout(): Readonly<EditorLayout> {
        return this.state.editorLayout;
    }

    /**
     * Every open editor tab, ordered most-recently-focused first, across all split groups. Resolves
     * through the layout's own per-group focus history (the focus keys embed colon-bearing tab ids,
     * so they can only be resolved in here where the structured entries live). Tabs not yet in the
     * focus history - e.g. right after a layout restore - are appended in layout order so the list
     * is always complete.
     */
    public getEditorTabsByRecency(): EditorTab[] {
        const groups = this.collectGroups();
        const entriesByKey = new Map(this.collectEditorTabFocusEntries().map((entry) => [entry.key, entry]));
        const findTab = (groupId: string, tabId: string): EditorTab | undefined =>
            groups.find((group) => group.id === groupId)?.tabs.find((tab) => tab.id === tabId);

        const ordered: EditorTab[] = [];
        const seen = new Set<string>();
        for (const key of this.getEditorTabFocusHistoryKeys()) {
            const entry = entriesByKey.get(key);
            const tab = entry && findTab(entry.groupId, entry.tabId);
            if (tab && !seen.has(tab.id)) {
                ordered.push(tab);
                seen.add(tab.id);
            }
        }
        for (const group of groups) {
            for (const tab of group.tabs) {
                if (!seen.has(tab.id)) {
                    ordered.push(tab);
                    seen.add(tab.id);
                }
            }
        }
        return ordered;
    }

    /**
     * Flatten all ActionDefinition objects contained in an ActionGroup (recursively).
     */
    private static flattenGroupActions(group: ActionGroup): (ModuleAction | ActionSeparator)[] {
        const collected: (ModuleAction | ActionSeparator)[] = [];

        // Helper to recursively walk through menu items
        const walk = (item: ActionMenuItem | ActionDefinition): void => {
            // Skip separators
            if ((item as any).separator) {
                return;
            }

            // If submenu -> recurse
            if ("items" in item && Array.isArray((item as any).items)) {
                (item as ActionSubmenu).items.forEach(walk);
                return;
            }

            // Finally, it should be an ActionDefinition
            collected.push(item as ActionDefinition);
        };

        // Old flat list API
        if (group.actions) {
            group.actions.forEach((a) => collected.push(a));
        }

        // Hierarchical API
        if (group.items) {
            group.items.forEach(walk);
        }

        return collected;
    }

    /**
     * Register (or refresh) keybinding for an ActionDefinition
     * @param action the action definition
     * @param ownerPrefix optional prefix (e.g., group id) to make keybinding ids unique
     */
    private registerKeybindingForAction(action: ActionDefinition, ownerPrefix?: string) {
        if (!this.keybindingService || !action.shortcut) {
            return;
        }

        const kbKey = ownerPrefix ? `${ownerPrefix}-${action.id}` : action.id;

        // dispose previous if exist so we can refresh
        this.kbDisposers.get(kbKey)?.();

        const kb: Keybinding = {
            id: `action:${kbKey}`,
            key: action.shortcut,
            description: action.tooltip ?? action.label ?? action.id,
            handler: () => action.onClick(null as any),
            when: action.when,
            allowInEditable: action.allowInEditable,
        };
        const dispose = this.keybindingService.register(kb);
        this.kbDisposers.set(kbKey, dispose);
    }

    /**
     * Clear all state
     */
    public clear(): void {
        this.state = {
            notifications: [],
            actionBarItems: [],
            panels: [],
            panelOrder: {},
            collapsedPanels: {},
            panelVisibility: {},
            dialogs: [],
            statusBarItems: [],
            activeDialogId: null,
            actions: [],
            actionGroups: [],
            editorLayout: {
                id: "main",
                tabs: [],
                focus: null,
            },
            selection: { type: null, data: null },
            textEditorLanguages: [],
            textEditorPreviews: [],
            textEditorActions: [],
        };
        this.editorTabFocusHistory = [];
        this.events.clear();
    }
}
