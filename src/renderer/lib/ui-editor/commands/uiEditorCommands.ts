import { isUIStructuralWidgetPart, type UIDocument, type UIElement } from "@shared/types/ui-editor/document";
import type { UIElementSelection } from "@shared/types/ui-editor/selection";
import { normalizeProjectPath } from "@shared/utils/recentProject";
import {
    aimAddAtElement,
    nextSiblingId,
    parentTakesNewElement,
    settleAddTarget,
    type UIEditorAddTarget,
} from "@/lib/ui-editor/tree/resolveAddTarget";
import type { UIDocumentService } from "@/lib/workspace/services/ui-editor/UIDocumentService";
import type { LocalBlueprintService } from "@/lib/workspace/services/ui-editor/LocalBlueprintService";
import type { UIEditorStateService } from "@/lib/workspace/services/ui-editor/UIEditorStateService";
import {
    buildUiEditorClipboardPayload,
    clearUiEditorClipboard,
    setUiEditorClipboard,
    type UIEditorClipboardPayload,
} from "./uiEditorClipboard";
import {
    importForeignUiAssets,
    publishUiClipboard,
    readUiClipboardEnvironment,
    reportForeignUiPaste,
    resolveUiPasteSource,
} from "./uiEditorClipboardBridge";
import {
    filterToEditableTopLevel,
    getContainersToUngroup,
    getSelectionPrimaryId,
    isSurfaceRootElement,
    selectSurfaceForProperties,
} from "./uiEditorSelection";
import { collectSubtreeElementIds } from "@/lib/workspace/services/ui-editor/uiDocumentTreeMove";
import { resolveSurfaceRootElementId } from "@/lib/ui-editor/runtime/resolveSurfaceRoot";
import type { Blueprint } from "@shared/types/blueprint/document";
import type { UIService } from "@/lib/workspace/services/core/UIService";

export type { UIEditorAddTarget };

function getWidgetMainBlueprintSnapshot(localBp: LocalBlueprintService, surfaceId: string, elementId: string): Blueprint | undefined {
    const bpId = localBp.getWidgetMainBlueprintId(surfaceId, elementId);
    if (!bpId) {
        return undefined;
    }
    const raw = localBp.getBlueprintDocument().blueprints[bpId];
    return raw ? (JSON.parse(JSON.stringify(raw)) as Blueprint) : undefined;
}

function getWidgetValueBlueprintSnapshot(
    localBp: LocalBlueprintService,
    surfaceId: string,
    elementId: string,
    propPath: string,
): Blueprint | undefined {
    const bpId = localBp.getWidgetValueBlueprintId(surfaceId, elementId, propPath);
    if (!bpId) {
        return undefined;
    }
    const raw = localBp.getBlueprintDocument().blueprints[bpId];
    return raw ? (JSON.parse(JSON.stringify(raw)) as Blueprint) : undefined;
}

function isElementInSubtree(document: UIDocument, elementId: string, rootId: string): boolean {
    let cur: string | null | undefined = elementId;
    while (cur) {
        if (cur === rootId) {
            return true;
        }
        cur = document.elements[cur]?.parentId ?? null;
    }
    return false;
}

function pickPasteAnchorTopLevelId(
    document: UIDocument,
    selection: UIElementSelection,
    topLevelIds: string[],
): string | null {
    const primaryId = getSelectionPrimaryId(selection);
    if (primaryId) {
        const primaryTop = topLevelIds.find(topId => isElementInSubtree(document, primaryId, topId));
        if (primaryTop) {
            return primaryTop;
        }
    }
    return topLevelIds[topLevelIds.length - 1] ?? null;
}

/**
 * What the last paste of a copy put down in each document, so that pressing Ctrl+V again pastes beside
 * those rather than into them.
 *
 * Pasting selects what it pasted. Everything an author copies most - a button, a panel - also takes
 * children, so the second paste of one copy used to land inside the first and the third inside that,
 * all in the same place, looking like a single button.
 */
const lastPastedRoots = new WeakMap<UIDocumentService, { copy: string; ids: Set<string> }>();

function topLevelElements(payload: UIEditorClipboardPayload): (UIElement | undefined)[] {
    return payload.topLevelElementIds.map(id => payload.elements[id]);
}

/** A copy's identity across pastes. A payload written before copies were identified has only its sources. */
function copyIdentity(payload: UIEditorClipboardPayload): string {
    return payload.copyId ?? payload.topLevelElementIds.join(" ");
}

function rememberPastedRoots(
    documentService: UIDocumentService,
    payload: UIEditorClipboardPayload,
    newRootIds: readonly string[],
): void {
    const copy = copyIdentity(payload);
    const last = lastPastedRoots.get(documentService);
    const ids = last?.copy === copy ? last.ids : new Set<string>();
    newRootIds.forEach(id => ids.add(id));
    lastPastedRoots.set(documentService, { copy, ids });
}

/** The elements pasting `payload` must go beside: what was copied, and what this copy already put down. */
function elementsPastedBeside(documentService: UIDocumentService, payload: UIEditorClipboardPayload): string[] {
    const last = lastPastedRoots.get(documentService);
    return last?.copy === copyIdentity(payload)
        ? [...payload.topLevelElementIds, ...last.ids]
        : payload.topLevelElementIds;
}

/**
 * Whether a paste aimed at `parent` would put a button inside a button.
 *
 * A button takes children - an icon, a badge - but a second button inside it answers the same press as
 * the first and sits on top of it. A paste aimed at a button carries no sign that this was meant, so a
 * copied button goes beside the one it was aimed at.
 */
function wouldNestButtons(parent: UIElement | undefined, added: readonly (Pick<UIElement, "type"> | undefined)[]): boolean {
    return parent?.type === "nl.button" && added.some(element => element?.type === "nl.button");
}

export function resolvePasteTargetAfterSelection(
    document: UIDocument,
    surfaceId: string,
    selection: UIElementSelection | null,
    /** The elements this paste goes beside rather than into (`elementsPastedBeside`). */
    besideElementIds: readonly string[] = [],
    /** The top-level elements being pasted. */
    added: readonly (Pick<UIElement, "type"> | undefined)[] = [],
): UIEditorAddTarget | null {
    const effectiveRootId = resolveSurfaceRootElementId(document, surfaceId);
    if (!effectiveRootId) {
        return null;
    }
    if (!selection || selection.surfaceId !== surfaceId || selection.elementIds.length === 0) {
        return { parentId: effectiveRootId, beforeChildId: null };
    }
    // One container selected: the paste goes into it, at the front, as a design tool pastes into the
    // selected frame. Not when that container is what was copied - pasting a panel with the panel
    // selected makes a second panel beside it, not one inside it.
    if (selection.elementIds.length === 1) {
        const selected = document.elements[selection.elementIds[0]];
        if (
            selected &&
            !besideElementIds.includes(selected.id) &&
            !wouldNestButtons(selected, added) &&
            selected.id !== effectiveRootId &&
            // A component's frame is the surface's own root here, which the code below already
            // resolves as the place a paste goes.
            !isSurfaceRootElement(selected) &&
            // Nor a part a widget built (a slider's handle): pasting is aimed at its widget, as
            // `aimAddAtElement` explains.
            !isUIStructuralWidgetPart(document, selected) &&
            parentTakesNewElement(document, selected) &&
            collectSubtreeElementIds(document, effectiveRootId).has(selected.id)
        ) {
            return { parentId: selected.id, beforeChildId: null };
        }
    }

    const allowed = collectSubtreeElementIds(document, effectiveRootId);
    // Pasted things go inside a component's frame, never beside it: with only the frame selected
    // there is no anchor, and the paste lands in the surface's root - which, in a component editor,
    // is the frame.
    const topLevelIds = filterToEditableTopLevel(document, selection.elementIds).filter(id => allowed.has(id));
    const anchorId = pickPasteAnchorTopLevelId(document, selection, topLevelIds);
    const anchor = anchorId ? document.elements[anchorId] : null;
    if (!anchor?.parentId) {
        return { parentId: effectiveRootId, beforeChildId: null };
    }

    const parent = document.elements[anchor.parentId];
    if (!parent || !allowed.has(parent.id)) {
        return { parentId: effectiveRootId, beforeChildId: null };
    }

    const sameParentTopIds = new Set(
        topLevelIds.filter(id => document.elements[id]?.parentId === parent.id),
    );
    let insertAfterIndex = -1;
    parent.childrenIds.forEach((childId, index) => {
        if (sameParentTopIds.has(childId)) {
            insertAfterIndex = Math.max(insertAfterIndex, index);
        }
    });
    if (insertAfterIndex < 0) {
        insertAfterIndex = parent.childrenIds.indexOf(anchor.id);
    }

    const beforeChildId =
        insertAfterIndex >= 0 && insertAfterIndex < parent.childrenIds.length - 1
            ? parent.childrenIds[insertAfterIndex + 1]
            : null;

    return { parentId: parent.id, beforeChildId };
}

/**
 * Snapshot a selection without touching either clipboard.
 *
 * Duplicate needs the same snapshot a copy makes and none of what a copy *means*: pressing Ctrl+D
 * used to fill the clipboard, which is invisible while the clipboard is this window's own and is
 * not once it is the machine's - the author's copied text would be gone for a gesture that never
 * claimed to take it.
 */
function snapshotSelection(
    documentService: UIDocumentService,
    localBp: LocalBlueprintService,
    surfaceId: string,
    selection: UIElementSelection | null,
    stamp?: { copyId?: string; source?: UIEditorClipboardPayload["source"] },
): UIEditorClipboardPayload | null {
    if (!selection || selection.surfaceId !== surfaceId || selection.elementIds.length === 0) {
        return null;
    }
    return buildUiEditorClipboardPayload({
        document: documentService.getDocument(),
        surfaceId,
        selectedElementIds: selection.elementIds,
        getWidgetMainBlueprint: (sid, eid) => getWidgetMainBlueprintSnapshot(localBp, sid, eid),
        getWidgetValueBlueprint: (sid, eid, propPath) =>
            getWidgetValueBlueprintSnapshot(localBp, sid, eid, propPath),
        ...(stamp ?? {}),
    });
}

/**
 * Copy the selection: into this window, and onto the machine's clipboard.
 *
 * The in-window copy is what the gesture returns on, so copying stays synchronous and a paste in
 * this same window is exactly the paste it has always been. Reaching the other project windows is
 * one round trip through the main process and is left to run on its own - see
 * `uiEditorClipboardBridge`.
 */
export function uiEditorCopySelection(
    documentService: UIDocumentService,
    localBp: LocalBlueprintService,
    surfaceId: string,
    selection: UIElementSelection | null,
): boolean {
    const environment = readUiClipboardEnvironment(documentService);
    // Without a project behind it there is nothing to stamp and nowhere to publish to, and the copy
    // stays what it was: this window's own.
    const copyId = environment?.uuidService?.generate();
    const payload = snapshotSelection(documentService, localBp, surfaceId, selection, environment && copyId
        ? {
            copyId,
            source: {
                // The identity key rather than the spelling the author opened the project by: it is
                // never shown, only compared, and the story clipboard's stamp carries the same form.
                path: normalizeProjectPath(environment.projectPath),
                identifier: environment.projectIdentifier,
                name: environment.projectName,
            },
        }
        : undefined);
    if (!payload) {
        return false;
    }
    setUiEditorClipboard(payload);
    if (environment && copyId) {
        publishUiClipboard(environment, payload);
    }
    return true;
}

export function uiEditorCutSelection(
    documentService: UIDocumentService,
    localBp: LocalBlueprintService,
    stateService: UIEditorStateService,
    surfaceId: string,
    selection: UIElementSelection | null,
    uiService?: UIService | null,
): boolean {
    const ok = uiEditorCopySelection(documentService, localBp, surfaceId, selection);
    if (!ok || !selection || selection.elementIds.length === 0) {
        return false;
    }
    const doc = documentService.getDocument();
    const tops = filterToEditableTopLevel(doc, selection.elementIds);
    if (tops.length === 0) {
        return false;
    }
    selectSurfaceForProperties(stateService, surfaceId, uiService);
    documentService.deleteElements(tops);
    return true;
}

/**
 * Write a payload into the surface and select what came out of it.
 *
 * The one place a clipboard payload becomes elements, whether it came from this window, from
 * another project's, or from the duplicate gesture that never went near a clipboard at all.
 *
 * `aim` is where the gesture pointed; the payload lands at the nearest place from there that takes
 * it (`settleAddTarget`). Every gesture used to hand its aim straight to the document, which
 * refused it without a word whenever the aim was inside a widget that holds only its own parts - so
 * Ctrl+V with a Slider's handle selected, or Ctrl+D on the handle, did nothing at all.
 */
function applyClipboardPayload(
    documentService: UIDocumentService,
    stateService: UIEditorStateService,
    surfaceId: string,
    aim: UIEditorAddTarget,
    payload: UIEditorClipboardPayload,
    placement: PastePlacement = { kind: "offset" },
): boolean {
    const target = settleAddTarget(
        documentService.getDocument(),
        surfaceId,
        aim,
        topLevelElements(payload),
    );
    if (!target) {
        return false;
    }
    let newRootIds: string[] = [];
    // The paste and where it is put down are one step: Ctrl+Z takes the copies away, not just their move.
    documentService.runSurfaceHistoryTransaction(surfaceId, () => {
        const pasted = documentService.pasteClipboardPayload(surfaceId, target.parentId, target.beforeChildId, payload);
        if (!pasted.ok || pasted.newRootIds.length === 0) {
            return;
        }
        newRootIds = pasted.newRootIds;
        const patches = placePastedRoots(
            documentService.getDocument(),
            payload,
            target.parentId,
            newRootIds,
            placement,
        );
        if (Object.keys(patches).length > 0) {
            documentService.updateElementLayouts(patches);
        }
    });
    if (newRootIds.length === 0) {
        return false;
    }
    rememberPastedRoots(documentService, payload, newRootIds);
    stateService.setUIElementSelection({
        editor: "ui",
        surfaceId,
        elementIds: newRootIds,
        primaryId: newRootIds[newRootIds.length - 1],
    });
    return true;
}

/**
 * Where pasted copies are put down.
 *
 * `offset`: at the originals' own coordinates, stepped down and to the right until none of them lies
 * exactly over an element of the same size already there. A copy laid over its source looked like
 * nothing had happened, and the next drag moved the copy while the author thought they were moving
 * the original; the same is true of a second copy laid over the first. `at`: the first copy's top-left on a point (the context menu's "Paste here"), the rest
 * keeping their places relative to it.
 */
type PastePlacement =
    | { kind: "offset" }
    | { kind: "at"; layoutFor: (parentId: string) => { x?: number; y?: number } | null };

const PASTE_OFFSET = 20;
/** Past this many copies in one place, one more on top is no harder to tell apart. */
const MAX_PASTE_STEPS = 200;

function placePastedRoots(
    document: UIDocument,
    payload: UIEditorClipboardPayload,
    parentId: string,
    newRootIds: readonly string[],
    placement: PastePlacement,
): Record<string, { x: number; y: number }> {
    const patches: Record<string, { x: number; y: number }> = {};
    const sources = topLevelElements(payload);
    if (placement.kind === "at") {
        const point = placement.layoutFor(parentId);
        const first = sources[0];
        if (!point || typeof point.x !== "number" || typeof point.y !== "number" || !first) {
            return patches;
        }
        const dx = point.x - (first.layout?.x ?? 0);
        const dy = point.y - (first.layout?.y ?? 0);
        sources.forEach((source, index) => {
            const copyId = newRootIds[index];
            if (copyId && source && typeof source.layout?.x === "number" && typeof source.layout?.y === "number") {
                patches[copyId] = { x: source.layout.x + dx, y: source.layout.y + dy };
            }
        });
        return patches;
    }
    const copies = new Set(newRootIds);
    const taken = (document.elements[parentId]?.childrenIds ?? [])
        .filter(id => !copies.has(id))
        .map(id => document.elements[id]?.layout);
    const isTaken = (offset: number) => sources.some(source => {
        const layout = source?.layout;
        return layout && taken.some(other =>
            other
            && other.width === layout.width
            && other.height === layout.height
            && Math.abs((other.x ?? 0) - ((layout.x ?? 0) + offset)) < 1
            && Math.abs((other.y ?? 0) - ((layout.y ?? 0) + offset)) < 1);
    });
    let steps = sources.some(source => source?.parentId === parentId) ? 1 : 0;
    while (steps < MAX_PASTE_STEPS && isTaken(steps * PASTE_OFFSET)) {
        steps += 1;
    }
    if (steps === 0) {
        return patches;
    }
    sources.forEach((source, index) => {
        const copyId = newRootIds[index];
        if (copyId && typeof source?.layout?.x === "number" && typeof source.layout?.y === "number") {
            patches[copyId] = { x: source.layout.x + steps * PASTE_OFFSET, y: source.layout.y + steps * PASTE_OFFSET };
        }
    });
    return patches;
}

/**
 * The whole of a paste, from wherever the payload turns out to be.
 *
 * Asynchronous because the machine's clipboard is held by the main process, and because a payload
 * from another project has its files imported before its elements are written - an asset that
 * arrives first makes its widget draw on the spot rather than after a second gesture.
 *
 * `resolveTarget` runs after those awaits rather than before them, against the document as it is by
 * then: a freeze, an undo or another editor's write can land while the clipboard is being read, and
 * a target picked before that could name an element the surface no longer has.
 */
async function pasteFromClipboard(
    documentService: UIDocumentService,
    stateService: UIEditorStateService,
    surfaceId: string,
    resolveTarget: (payload: UIEditorClipboardPayload) => UIEditorAddTarget | null,
    placement?: PastePlacement,
): Promise<boolean> {
    const source = await resolveUiPasteSource(documentService);
    if (!source || source.environment?.isFrozen()) {
        return false;
    }
    if (!source.foreign) {
        const target = resolveTarget(source.payload);
        return target ? applyClipboardPayload(documentService, stateService, surfaceId, target, source.payload, placement) : false;
    }
    const report = await importForeignUiAssets(source);
    // Elements written into a frozen workspace reach the in-memory document, are refused at the
    // file-system boundary, and are gone again when the thaw re-reads it: a paste that looked like
    // it worked right up until the workspace came back.
    if (report.frozen || source.environment?.isFrozen()) {
        return false;
    }
    const target = resolveTarget(source.payload);
    if (!target || !applyClipboardPayload(documentService, stateService, surfaceId, target, source.payload, placement)) {
        return false;
    }
    reportForeignUiPaste(documentService, source, report);
    return true;
}

export function uiEditorPaste(
    documentService: UIDocumentService,
    localBp: LocalBlueprintService,
    stateService: UIEditorStateService,
    surfaceId: string,
    input: {
        hitElementId?: string | null;
        primaryElementId?: string | null;
        /** "Paste here": the layout position in a given parent of the point the menu was opened on. */
        layoutAt?: (parentId: string) => { x?: number; y?: number } | null;
    },
): Promise<boolean> {
    void localBp;
    return pasteFromClipboard(
        documentService,
        stateService,
        surfaceId,
        payload => {
            const document = documentService.getDocument();
            const aim = aimAddAtElement(document, surfaceId, input.hitElementId, input.primaryElementId);
            const parent = aim ? document.elements[aim.parentId] : undefined;
            return parent?.parentId && wouldNestButtons(parent, topLevelElements(payload))
                ? { parentId: parent.parentId, beforeChildId: nextSiblingId(document, parent) }
                : aim;
        },
        input.layoutAt ? { kind: "at", layoutFor: input.layoutAt } : undefined,
    );
}

export function uiEditorPasteAfterSelection(
    documentService: UIDocumentService,
    localBp: LocalBlueprintService,
    stateService: UIEditorStateService,
    surfaceId: string,
    selection: UIElementSelection | null,
): Promise<boolean> {
    void localBp;
    return pasteFromClipboard(documentService, stateService, surfaceId, payload =>
        resolvePasteTargetAfterSelection(
            documentService.getDocument(),
            surfaceId,
            selection,
            elementsPastedBeside(documentService, payload),
            topLevelElements(payload),
        ));
}

/** Paste using an explicit parent (e.g. context menu on outline row). */
export function uiEditorPasteIntoParent(
    documentService: UIDocumentService,
    localBp: LocalBlueprintService,
    stateService: UIEditorStateService,
    surfaceId: string,
    targetParentId: string,
    beforeChildId: string | null = null,
): Promise<boolean> {
    void localBp;
    return pasteFromClipboard(documentService, stateService, surfaceId, () => ({ parentId: targetParentId, beforeChildId }));
}

export function uiEditorDuplicateSelection(
    documentService: UIDocumentService,
    localBp: LocalBlueprintService,
    stateService: UIEditorStateService,
    surfaceId: string,
    selection: UIElementSelection | null,
): boolean {
    if (!selection || selection.surfaceId !== surfaceId || selection.elementIds.length === 0) {
        return false;
    }
    const payload = snapshotSelection(documentService, localBp, surfaceId, selection);
    if (!payload) {
        return false;
    }
    const doc = documentService.getDocument();
    const tops = filterToEditableTopLevel(doc, selection.elementIds);
    if (tops.length === 0) {
        return false;
    }
    const first = doc.elements[tops[0]];
    const parentId = first?.parentId;
    if (!parentId) {
        return false;
    }
    const parent = doc.elements[parentId];
    if (!parent) {
        return false;
    }
    const lastTop = tops[tops.length - 1];
    const idx = parent.childrenIds.indexOf(lastTop);
    const beforeChildId = idx >= 0 && idx < parent.childrenIds.length - 1 ? parent.childrenIds[idx + 1] : null;
    return applyClipboardPayload(documentService, stateService, surfaceId, { parentId, beforeChildId }, payload);
}

/**
 * Copy the selection to where an Alt-drag dropped it, leaving the originals where they were.
 *
 * `positions` is where each dragged element ended up (its layout `x`/`y`, keyed by the original's id).
 * The copies go into the same parent, right after the last original, and are placed there; the
 * originals are not touched. One undo step takes the copies away again, and the copies are what is
 * selected afterwards - they are what the author was carrying, as in every design tool.
 *
 * Returns false (and writes nothing) when nothing in the selection can be copied.
 */
export function uiEditorDuplicateSelectionAt(
    documentService: UIDocumentService,
    localBp: LocalBlueprintService,
    stateService: UIEditorStateService,
    surfaceId: string,
    selection: UIElementSelection | null,
    positions: Readonly<Record<string, { x: number; y: number }>>,
): boolean {
    if (!selection || selection.surfaceId !== surfaceId || selection.elementIds.length === 0) {
        return false;
    }
    const payload = snapshotSelection(documentService, localBp, surfaceId, selection);
    if (!payload) {
        return false;
    }
    const doc = documentService.getDocument();
    const tops = filterToEditableTopLevel(doc, selection.elementIds);
    const parentId = tops.length > 0 ? doc.elements[tops[0]]?.parentId : null;
    const parent = parentId ? doc.elements[parentId] : null;
    if (!parentId || !parent) {
        return false;
    }
    const lastTop = tops[tops.length - 1];
    const idx = parent.childrenIds.indexOf(lastTop);
    const beforeChildId = idx >= 0 && idx < parent.childrenIds.length - 1 ? parent.childrenIds[idx + 1] : null;

    let newRootIds: string[] = [];
    documentService.runSurfaceHistoryTransaction(surfaceId, () => {
        const result = documentService.pasteClipboardPayload(surfaceId, parentId, beforeChildId, payload);
        if (!result.ok) {
            return;
        }
        newRootIds = result.newRootIds;
        const patches: Record<string, { x: number; y: number }> = {};
        payload.topLevelElementIds.forEach((sourceId, index) => {
            const copyId = result.newRootIds[index];
            const position = positions[sourceId];
            if (copyId && position) {
                patches[copyId] = { x: position.x, y: position.y };
            }
        });
        documentService.updateElementLayouts(patches);
    });
    if (newRootIds.length === 0) {
        return false;
    }
    stateService.setUIElementSelection({
        editor: "ui",
        surfaceId,
        elementIds: newRootIds,
        primaryId: newRootIds[newRootIds.length - 1],
    });
    return true;
}

export function uiEditorDeleteSelection(
    documentService: UIDocumentService,
    stateService: UIEditorStateService,
    surfaceId: string,
    selection: UIElementSelection | null,
    uiService?: UIService | null,
): boolean {
    if (!selection || selection.surfaceId !== surfaceId || selection.elementIds.length === 0) {
        return false;
    }
    const doc = documentService.getDocument();
    // A component's frame is not deleted - it is what every placement draws - and asking leaves the
    // selection where it was rather than clearing it for nothing.
    const tops = filterToEditableTopLevel(doc, selection.elementIds);
    if (tops.length === 0) {
        return false;
    }
    selectSurfaceForProperties(stateService, surfaceId, uiService);
    documentService.deleteElements(tops);
    return true;
}

/**
 * Group: wrap the selection in a new, invisible container that takes its place, and select it.
 *
 * Whatever was selected first, and whatever kind of element it is: the command creates the group
 * rather than reusing one of the selected elements as it. See `planGroupElements` for what can be
 * wrapped and how nothing on screen moves.
 */
export function uiEditorGroupSelection(
    documentService: UIDocumentService,
    stateService: UIEditorStateService,
    surfaceId: string,
    selection: UIElementSelection | null,
): boolean {
    if (!selection || selection.surfaceId !== surfaceId) {
        return false;
    }
    const groupId = documentService.groupElements(surfaceId, selection.elementIds);
    if (!groupId) {
        return false;
    }
    stateService.setUIElementSelection({
        editor: "ui",
        surfaceId,
        elementIds: [groupId],
        primaryId: groupId,
    });
    return true;
}

/**
 * Dissolve every group in the selection, and select what came out of them.
 *
 * The way back out of `uiEditorGroupSelection`. What stays selected is the selection with
 * each dissolved group replaced by its former children, filtered against the document afterwards so
 * that a nested group dissolved in the same pass does not leave a dead id behind. Ungrouping an
 * empty group leaves nothing to select, so the surface takes the properties panel as after a delete.
 */
export function uiEditorUngroupSelection(
    documentService: UIDocumentService,
    stateService: UIEditorStateService,
    surfaceId: string,
    selection: UIElementSelection | null,
    uiService?: UIService | null,
): boolean {
    if (!selection || selection.surfaceId !== surfaceId) {
        return false;
    }
    const containers = getContainersToUngroup(documentService.getDocument(), surfaceId, selection);
    if (containers.length === 0) {
        return false;
    }
    const dissolved = new Set(containers);
    const lifted = documentService.ungroupContainers(surfaceId, containers);

    const after = documentService.getDocument();
    const nextIds = [...new Set([...selection.elementIds.filter(id => !dissolved.has(id)), ...lifted])].filter(
        id => after.elements[id] != null,
    );
    if (nextIds.length === 0) {
        selectSurfaceForProperties(stateService, surfaceId, uiService);
        return true;
    }
    const previousPrimary = getSelectionPrimaryId(selection);
    stateService.setUIElementSelection({
        editor: "ui",
        surfaceId,
        elementIds: nextIds,
        primaryId:
            previousPrimary && nextIds.includes(previousPrimary)
                ? previousPrimary
                : nextIds[nextIds.length - 1],
    });
    return true;
}

export function uiEditorSelectAllInSurface(
    documentService: UIDocumentService,
    stateService: UIEditorStateService,
    surfaceId: string,
    uiService?: UIService | null,
): void {
    const doc = documentService.getDocument();
    const effectiveRootId = resolveSurfaceRootElementId(doc, surfaceId);
    if (!effectiveRootId) {
        return;
    }
    const root = doc.elements[effectiveRootId];
    if (!root) {
        return;
    }
    const allowed = collectSubtreeElementIds(doc, effectiveRootId);
    // Everything at the level the selection is at - the siblings of what is selected - or the top
    // level when nothing is, as in a design tool. It used to take every element at every depth, so a
    // container came selected with all of its own children, and Cmd+A then Cmd+Shift+G dissolved
    // every group on the page at once.
    const sel = stateService.getSelection();
    const selData = sel.type === "element" && sel.data.editor === "ui" && sel.data.surfaceId === surfaceId ? sel.data : null;
    const anchorId = selData ? selData.primaryId ?? selData.elementIds[selData.elementIds.length - 1] : null;
    const anchorParentId = anchorId ? doc.elements[anchorId]?.parentId ?? null : null;
    let levelParent = anchorParentId && allowed.has(anchorParentId) ? doc.elements[anchorParentId] : root;
    // In a component's editor the root holds only the frame: the level under it is the frame's.
    if (levelParent && levelParent.childrenIds.length === 1 && isSurfaceRootElement(doc.elements[levelParent.childrenIds[0]])) {
        levelParent = doc.elements[levelParent.childrenIds[0]];
    }
    const ids = (levelParent?.childrenIds ?? []).filter(id => {
        const el = doc.elements[id];
        return el != null && allowed.has(id) && !isSurfaceRootElement(el);
    });
    if (ids.length === 0) {
        selectSurfaceForProperties(stateService, surfaceId, uiService);
        return;
    }
    stateService.setUIElementSelection({
        editor: "ui",
        surfaceId,
        elementIds: ids,
        primaryId: ids[ids.length - 1],
    });
}

export function uiEditorClearClipboard(): void {
    clearUiEditorClipboard();
}
