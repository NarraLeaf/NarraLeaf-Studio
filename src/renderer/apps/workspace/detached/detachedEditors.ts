import type { EditorLayout } from "@/apps/workspace/registry/types";
import type { BlueprintEntryTabPayload } from "../modules/blueprint-lite/blueprintEntryTabId";

/**
 * Editors that have left the tab strip and are living in a window of their own.
 *
 * Held in a module-level store rather than in `UIStore` alongside the tabs, because a detached
 * editor is deliberately NOT part of the editor layout: it has no group, no neighbours, no place in
 * the tab order, and the session file must not try to restore one (a restored workspace with a
 * popup it cannot re-parent is worse than a restored tab). What it does keep is its tab id, which
 * is how it goes back to being a tab and how view state that is keyed by tab id - the graph
 * viewport, the member panel - survives the round trip.
 *
 * An entry names its kind so the host knows which editor to draw and where closing the window takes
 * the author back to.
 */
export type DetachedBlueprintEditor = {
    kind: "blueprint";
    /** The id the tab had, and gets back. Also the popup window's key. */
    tabId: string;
    /** Window title. */
    title: string;
    /** The name the tab strip gave it, restored with it. */
    tabTitle: string;
    payload: BlueprintEntryTabPayload;
};

/** What the interface editor needs to show a surface, or a component definition, again. */
export type UiSurfaceEditorPayload = { surfaceId?: string; componentId?: string };

export type DetachedUiSurfaceEditor = {
    kind: "uiSurface";
    /** The id the tab had, and gets back. Also the popup window's key. */
    tabId: string;
    /** Window title. */
    title: string;
    /** The name the tab strip gave it, restored with it. */
    tabTitle: string;
    payload: UiSurfaceEditorPayload;
};

export type DetachedEditor = DetachedBlueprintEditor | DetachedUiSurfaceEditor;

let detached: readonly DetachedEditor[] = [];
const listeners = new Set<() => void>();

function notify(): void {
    for (const listener of [...listeners]) {
        listener();
    }
}

export function subscribeDetachedEditors(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function readDetachedEditors(): readonly DetachedEditor[] {
    return detached;
}

export function isEditorDetached(tabId: string): boolean {
    return detached.some(entry => entry.tabId === tabId);
}

/**
 * Move an editor out of the workspace.
 *
 * Idempotent on the tab id: asking twice for the same editor updates what the window shows rather
 * than opening a second window on it, which is what a navigation to an already-detached blueprint
 * (a diagnostic, a widget's Edit blueprint) has to do.
 */
export function detachEditor(entry: DetachedEditor): void {
    const existing = detached.find(item => item.tabId === entry.tabId);
    detached = existing
        ? detached.map(item => (item.tabId === entry.tabId ? entry : item))
        : [...detached, entry];
    notify();
}

/**
 * Update what a detached blueprint editor would be restored as.
 *
 * A docked editor keeps its view state (which graph is open, which node is focused) in its tab's
 * payload; detached, there is no tab to write to, so it writes here instead and the state survives
 * the trip back. No-op for an editor that is not detached, and for every kind whose payload is not
 * view state (an interface editor's surface/component never changes under it).
 */
export function updateDetachedEditorPayload(tabId: string, payload: BlueprintEntryTabPayload): boolean {
    const existing = detached.find(item => item.tabId === tabId);
    if (!existing || existing.kind !== "blueprint") {
        return false;
    }
    detached = detached.map(item =>
        item.tabId === tabId && item.kind === "blueprint" ? { ...item, payload } : item,
    );
    notify();
    return true;
}

/**
 * Rename a detached editor - the subject was renamed while its window was open.
 *
 * Both names travel: the window title follows the document now, and the tab this editor returns to
 * carries the same name as one that had stayed docked.
 */
export function updateDetachedEditorTitle(tabId: string, title: string): boolean {
    const existing = detached.find(item => item.tabId === tabId);
    if (!existing) {
        return false;
    }
    detached = detached.map(item => (item.tabId === tabId ? { ...item, title, tabTitle: title } : item));
    notify();
    return true;
}

/** Forget a detached editor. The caller decides whether it becomes a tab again. */
export function releaseDetachedEditor(tabId: string): DetachedEditor | null {
    const entry = detached.find(item => item.tabId === tabId) ?? null;
    if (!entry) {
        return null;
    }
    detached = detached.filter(item => item.tabId !== tabId);
    notify();
    return entry;
}

/** The group a tab lives in, or null when no group holds it. */
export function findEditorGroupIdForTab(layout: Readonly<EditorLayout>, tabId: string): string | null {
    if ("tabs" in layout) {
        return layout.tabs.some(tab => tab.id === tabId) ? layout.id : null;
    }
    return findEditorGroupIdForTab(layout.first, tabId) ?? findEditorGroupIdForTab(layout.second, tabId);
}

/** The tab strip's own name for a tab, so a detached editor can be restored under it. */
export function findEditorTabTitle(layout: Readonly<EditorLayout>, tabId: string): string | null {
    if ("tabs" in layout) {
        return layout.tabs.find(tab => tab.id === tabId)?.title ?? null;
    }
    return findEditorTabTitle(layout.first, tabId) ?? findEditorTabTitle(layout.second, tabId);
}
