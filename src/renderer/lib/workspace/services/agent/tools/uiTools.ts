/**
 * The interface tools that are not the `.ui` text format: `ui_selection`, `ui_patch`,
 * `ui_screenshot`, the template store, and the brand palette.
 *
 * Comments in English per project convention.
 */

import { createElement, type ReactElement } from "react";
import { getInterface } from "@/lib/app/bridge";
import { translate } from "@/lib/i18n";
import { anchorComponentId, anchorSurfaceId } from "@shared/blueprint/ownerShape";
import type { BlueprintDocument } from "@shared/types/blueprint/document";
import type { UIGraphService } from "../../ui-editor/UIGraphService";
import type { UIComponentDefinition, UIDocument, UIElement, UISurface } from "@shared/types/ui-editor/document";
import type { LiveUIParts } from "@shared/live/uiParts";
import { readUIComponentEditorSurfaceComponentId } from "@shared/types/ui-editor/componentInstanceKey";
import { parseBrandLink } from "@shared/brand/brandLink";
import { normalizeProjectFontStack } from "@shared/types/typography";
import { applyUITemplate } from "@/apps/workspace/modules/ui-editor/panel/templates/applyUITemplate";
import { AssetType } from "../../assets/assetTypes";
import type { Asset, AssetSource } from "../../assets/types";
import { Services, type WorkspaceContext } from "../../services";
import type { UIDocumentService } from "../../ui-editor/UIDocumentService";
import type { UIEditorStateService } from "../../ui-editor/UIEditorStateService";
import type { UIRuntimeBridgeService } from "../../ui-editor/UIRuntimeBridgeService";
import { cssFamilyForAssetId } from "../../ui-editor/UIEditorFontFaceService";
import type { BrandService } from "../../brand/BrandService";
import {
    answerJson,
    readOptionalBoolean,
    readOptionalInteger,
    readOptionalRecord,
    readOptionalString,
    readOptionalStringArray,
    readString,
    refuse,
    type AgentToolHandler,
} from "../agentCall";
import { AGENT_HISTORY_LABEL, assetsService, listAssets, resolveAsset, resolveComponent, resolveSurface, resolveSurfaceOrComponent } from "../agentLookups";
import { applyUiPatch, readUiPatchOps, type UIPatchTarget } from "../uiPatch";
import { awaitLanded, writeForAgent } from "../awaitLanded";
import { countNodes } from "@/lib/blueprint-cli/core";
import { listUiSubtree, resolveUiElementRef, uiElementPath, type UIElementPool } from "../uiElementRefs";
import { designRectFromClientRects, drawnBounds, planScreenshot, type ClientBox, type DrawnBox, type ScreenshotRect } from "../screenshotGeometry";
import { blobToDataUrl, rasterizeElement } from "../domRaster";
import { OffscreenCapture, waitForOffscreenPage } from "../offscreenCapture";
import { AssetLoadTrackerContext } from "@/lib/ui-editor/runtime/assetLoadTracker";
import { AssetResolutionReporterContext } from "@/lib/ui-editor/runtime/useAssetResolutionReport";
import { WidgetRuntimeStateProvider } from "@/lib/ui-editor/runtime/appearance/WidgetRuntimeStateContext";
import { FORCEABLE_UI_STATES, ForcedStateStore, forcedStateElementIds, type ForceableUIState } from "../forcedStateStore";

function uiDocumentService(ctx: WorkspaceContext): UIDocumentService {
    return ctx.services.get<UIDocumentService>(Services.UIDocument);
}

function describeElement(pool: UIElementPool, element: UIElement) {
    return {
        id: element.id,
        name: element.name ?? null,
        type: element.type,
        path: uiElementPath(pool, element),
        layout: element.layout,
        props: element.props ?? {},
    };
}

// ── ui_selection ─────────────────────────────────────────────────────────────────────────────────

export const uiSelection: AgentToolHandler = async (_args, { ctx }) => {
    const selection = ctx.services.get<UIEditorStateService>(Services.UIEditorState).getSelection();
    const document = uiDocumentService(ctx).getDocument();
    if (selection.type === "element") {
        const componentId = readUIComponentEditorSurfaceComponentId(selection.data.surfaceId);
        const component = componentId ? resolveComponent(document, componentId) : undefined;
        const surface = componentId ? undefined : document.surfaces.find(item => item.id === selection.data.surfaceId);
        const pool: UIElementPool = component ? component.elements : document.elements;
        return answerJson({
            ...(component ? { component: { id: component.id, name: component.name } } : {}),
            ...(surface ? { surface: { id: surface.id, name: surface.name } } : {}),
            elements: selection.data.elementIds.map(id => pool[id]).filter(Boolean).map(element => describeElement(pool, element)),
        });
    }
    if (selection.type === "scene") {
        const componentId = readUIComponentEditorSurfaceComponentId(selection.data);
        const component = componentId ? resolveComponent(document, componentId) : undefined;
        const surface = componentId ? undefined : document.surfaces.find(item => item.id === selection.data);
        return answerJson({
            ...(component ? { component: { id: component.id, name: component.name } } : {}),
            ...(surface ? { surface: { id: surface.id, name: surface.name } } : {}),
            elements: [],
        }, "A page is selected, with no element in it.");
    }
    return answerJson({ elements: [] }, "Nothing is selected in the interface editor.");
};

// ── ui_patch ─────────────────────────────────────────────────────────────────────────────────────

/** The revision an agent compares against for a page or component. */
export function uiContentRevision(ctx: WorkspaceContext, target: UIPatchTarget): number {
    const uidoc = uiDocumentService(ctx);
    return target.kind === "surface" ? uidoc.getSurfaceContentRevision(target.surfaceId) : uidoc.getComponentContentRevision(target.componentId);
}

/** Said to the agent when a team project's write has not come back within the wait. */
export const UI_WRITE_NOT_LANDED =
    "The edit could not be confirmed within 10 seconds. Call ui_show to see what landed before writing again.";

/**
 * Wait until the server's effects of `sent` (from `collectSinkWrites`) have landed, answering whether
 * they did within the wait. Nothing to wait for - not a team project - is true at once. In a team
 * project the document moves only when the effects come back, so a revision read before then is the
 * old one, and the next write that carries it is refused as stale.
 */
export function awaitUiWritesLanded(ctx: WorkspaceContext, sent: readonly LiveUIParts[]): Promise<boolean> {
    const uidoc = uiDocumentService(ctx);
    return sent.length === 0
        ? Promise.resolve(true)
        : awaitLanded(() => uidoc.sinkWritesLanded(sent), listener => uidoc.onDocumentChanged(listener));
}

/** Refuse a write against a page or component that changed since the agent read it. */
export function assertUiRevision(ctx: WorkspaceContext, target: UIPatchTarget, baseRevision: number | undefined): void {
    if (baseRevision === undefined) {
        return;
    }
    const current = uiContentRevision(ctx, target);
    if (current !== baseRevision) {
        throw refuse(
            "stale_revision",
            `The page changed since you read it (revision ${baseRevision}, now ${current}).`,
            "Call ui_show again and redo the edit against what it prints.",
        );
    }
}

export const uiPatch: AgentToolHandler = async (args, { ctx, request, follow }) => {
    const ref = readString(args, "surface");
    const ops = readUiPatchOps(args.ops);
    const baseRevision = readOptionalInteger(args, "baseRevision");
    const dryRun = readOptionalBoolean(args, "dryRun") ?? false;
    const uidoc = uiDocumentService(ctx);
    const found = resolveSurfaceOrComponent(uidoc.getDocument(), ref);
    const target: UIPatchTarget = found.kind === "surface"
        ? { kind: "surface", surfaceId: found.surface.id }
        : { kind: "component", componentId: found.component.id };
    const name = found.kind === "surface" ? found.surface.name : found.component.name;
    follow.describeCall(request.callId, name);
    assertUiRevision(ctx, target, baseRevision);

    // Blueprints that hold nodes, before the patch: deleting an element takes its blueprints with it,
    // and an agent that is not told so goes looking for them afterwards.
    const blueprintsBefore = dryRun ? null : wiredBlueprints(ctx);
    const { result: { result: outcome, sent, refused: locallyRefused }, landed: answered, refused } = await writeForAgent(
        ctx,
        () => uidoc.collectSinkWrites(() => applyUiPatch(uidoc, target, ops, AGENT_HISTORY_LABEL, { dryRun })),
    );
    if (locallyRefused) {
        throw refuse("unavailable", `The team session refused the edit to "${name}".`, "Check UI edit access and wait for synchronization before retrying.");
    }
    if (refused) {
        throw refuse("unavailable", `The team server refused the edit to "${name}".`, "Call ui_show to read the current page before retrying.");
    }
    const landed = answered && await awaitUiWritesLanded(ctx, sent);
    const applied = ops.length - outcome.skipped.length;
    // Said in the sentence, not only in the JSON: "Applied 25" when one of them did nothing is the
    // count an agent believes.
    const skippedLine = outcome.skipped.length > 0
        ? ` Skipped ${outcome.skipped.length} that would change nothing: ${outcome.skipped.map(item => `ops[${item.op}] (${item.kind}) ${item.reason}`).join("; ")}.`
        : "";
    const warningLine = outcome.warnings.length > 0 ? ` Warning: ${outcome.warnings.join("; ")}.` : "";
    const notes = {
        ...(outcome.skipped.length > 0 ? { skipped: outcome.skipped } : {}),
        ...(outcome.warnings.length > 0 ? { warnings: outcome.warnings } : {}),
    };
    if (dryRun) {
        return answerJson(
            { revision: uiContentRevision(ctx, target), dryRun: true, wouldCreate: outcome.created, wouldDelete: outcome.deleted, ...notes },
            `${applied} of ${ops.length} operation(s) on "${name}" check out and change something.${skippedLine}${warningLine} Nothing was written; send the same call without dryRun to apply it.`,
        );
    }
    if (applied === 0) {
        return answerJson(
            { revision: uiContentRevision(ctx, target), created: [], deleted: [], ...notes },
            `Nothing changed on "${name}": every operation would leave it as it is, so no undo step was recorded.${skippedLine}`,
        );
    }
    follow.noteWrite(target.kind === "surface"
        ? { kind: "surface", surfaceId: target.surfaceId, name, elementIds: outcome.touched }
        : { kind: "component", componentId: target.componentId, name, elementIds: outcome.touched });

    const createdContainer = outcome.created.some(item => item.type === "nl.container" || item.type === "nl.image");
    const blueprintsAfter = wiredBlueprints(ctx);
    const deletedBlueprints = [...(blueprintsBefore ?? new Map()).entries()]
        .filter(([id]) => !blueprintsAfter.has(id))
        .map(([id, blueprintName]) => ({ id, name: blueprintName }));
    return answerJson(
        {
            revision: uiContentRevision(ctx, target),
            created: outcome.created,
            deleted: outcome.deleted,
            ...(deletedBlueprints.length > 0 ? { deletedBlueprints } : {}),
            ...notes,
        },
        `Applied ${applied} operation(s) to "${name}" as one undo step.${skippedLine}${warningLine}`
            + (landed ? "" : ` ${UI_WRITE_NOT_LANDED}`)
            + (deletedBlueprints.length > 0
                ? ` The deleted elements took ${deletedBlueprints.length} blueprint(s) with them: ${deletedBlueprints.map(item => `"${item.name}"`).join(", ")}.`
                : "")

            + (createdContainer
                ? " New containers and images start with a white fill: set `appearance` props (copy them from a transparent element via ui_show) or the fill will cover what is behind it."
                : ""),
    );
};

/** Id to name of every blueprint that holds at least one node. */
function wiredBlueprints(ctx: WorkspaceContext): Map<string, string> {
    const document = ctx.services.get<UIGraphService>(Services.UIGraph).getDocument().blueprintDocument;
    return new Map(Object.values(document.blueprints ?? {})
        .filter(blueprint => countNodes(blueprint) > 0)
        .map(blueprint => [blueprint.id, blueprint.name]));
}

// ── ui_screenshot ────────────────────────────────────────────────────────────────────────────────

function componentDesignSize(component: UIComponentDefinition): { width: number; height: number } {
    const root = component.elements[component.rootElementId];
    return {
        width: Math.max(1, Math.round(component.previewMeta?.width ?? root?.layout.width ?? 160)),
        height: Math.max(1, Math.round(component.previewMeta?.height ?? root?.layout.height ?? 88)),
    };
}

/**
 * A screenshot is a still, so a video is drawn as its poster (or a placeholder box with a play mark
 * where it has none): said every time one is on the page, so a missing animation is not mistaken
 * for a broken video.
 */
function describeVideoStills(videos: readonly { label: string; shownAs: "poster" | "placeholder" | "frame" }[]): string {
    if (videos.length === 0) {
        return "";
    }
    const placeholders = videos.filter(video => video.shownAs === "placeholder").map(video => video.label);
    return "Video elements are shown as their poster, not playing"
        + (placeholders.length > 0 ? `; a grey placeholder with a play mark stands in where there is no readable poster (${listForSummary(placeholders)}) - set posterAssetId to see a still.` : ".");
}

/** The drawn element nodes carry their id under one of these: editable drawings and preview drawings. */
const ELEMENT_ID_SELECTOR = "[data-ui-element-id], [data-ui-preview-element-id]";

function clientBox(node: Element): ClientBox {
    const rect = node.getBoundingClientRect();
    return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
}

function clipsContents(node: Element): boolean {
    const style = getComputedStyle(node);
    return style.overflowX !== "visible" || style.overflowY !== "visible" || (style.clipPath !== "" && style.clipPath !== "none");
}

/** The element's drawn subtree, for {@link drawnBounds}: what it draws, not just its own box. */
function measureDrawn(node: Element): DrawnBox {
    return { box: clientBox(node), clips: clipsContents(node), children: [...node.children].map(measureDrawn) };
}

function boxAsRect(box: ClientBox): { left: number; top: number; width: number; height: number } {
    return { left: box.left, top: box.top, width: box.right - box.left, height: box.bottom - box.top };
}

/** An element's box from its layout alone, walking up the parents: the fallback when it was not drawn with an id. */
function layoutRect(pool: UIElementPool, element: UIElement): ScreenshotRect {
    let x = 0;
    let y = 0;
    let current: UIElement | undefined = element;
    while (current && current.parentId) {
        x += current.layout.x ?? 0;
        y += current.layout.y ?? 0;
        current = pool[current.parentId];
    }
    return { x, y, width: element.layout.width ?? 0, height: element.layout.height ?? 0 };
}

const FONT_FORMATS: Record<string, string> = { woff2: "woff2", woff: "woff", ttf: "truetype", otf: "opentype" };

/** `@font-face` CSS carrying a project font's bytes, for a family the page names. */
async function fontFaceForFamily(ctx: WorkspaceContext, family: string): Promise<string | null> {
    if (!family.startsWith("nlEditorFont_")) {
        return null;
    }
    const asset = listAssets(ctx, [AssetType.Font]).find(item => cssFamilyForAssetId(item.id) === family);
    if (!asset) {
        return null;
    }
    const fetched = await assetsService(ctx).fetch(asset as Asset<AssetType, AssetSource>);
    const bytes = fetched.success ? (fetched.data as { data?: unknown } | undefined)?.data : null;
    if (!(bytes instanceof Uint8Array) && !Array.isArray(bytes)) {
        return null;
    }
    const format = FONT_FORMATS[(asset.ext ?? "").toLowerCase()];
    const dataUrl = await blobToDataUrl(new Blob([new Uint8Array(bytes as ArrayLike<number>)]));
    return `@font-face{font-family:"${family}";src:url(${dataUrl})${format ? ` format("${format}")` : ""};}`;
}

/** The page an un-targeted screenshot means: the one being edited, else the entry page. */
function defaultScreenshotTarget(ctx: WorkspaceContext, document: UIDocument): { surface?: UISurface; component?: UIComponentDefinition } {
    const selection = ctx.services.get<UIEditorStateService>(Services.UIEditorState).getSelection();
    const selectedSurfaceId = selection.type === "element" ? selection.data.surfaceId : selection.type === "scene" ? selection.data : null;
    if (selectedSurfaceId) {
        const componentId = readUIComponentEditorSurfaceComponentId(selectedSurfaceId);
        const component = componentId ? resolveComponent(document, componentId) : undefined;
        if (component) {
            return { component };
        }
        const surface = document.surfaces.find(item => item.id === selectedSurfaceId);
        if (surface) {
            return { surface };
        }
    }
    const entry = document.surfaces.find(item => item.id === document.entrySurfaceId) ?? document.surfaces[0];
    return { surface: entry };
}

export const uiScreenshot: AgentToolHandler = async (args, tool) => {
    const { ctx, request, follow, offscreen } = tool;
    const surfaceRef = readOptionalString(args, "surface");
    const componentRef = readOptionalString(args, "component");
    const elementRef = readOptionalString(args, "element");
    const maxSize = readOptionalInteger(args, "maxSize", { min: 64, max: 4096 }) ?? 1280;
    const stateArg = readOptionalString(args, "state");
    if (stateArg !== undefined && !FORCEABLE_UI_STATES.includes(stateArg as ForceableUIState)) {
        throw refuse("invalid_args", `\`state\` must be one of ${FORCEABLE_UI_STATES.join(", ")}.`);
    }
    if (stateArg !== undefined && !elementRef) {
        throw refuse("invalid_args", "`state` needs `element`: it shows that one element (and what is drawn inside it) in the state.");
    }
    const forcedState = stateArg as ForceableUIState | undefined;
    const document = uiDocumentService(ctx).getDocument();

    let surface: UISurface | undefined;
    let component: UIComponentDefinition | undefined;
    if (componentRef) {
        component = resolveComponent(document, componentRef);
        if (!component) {
            throw refuse("not_found", `No component "${componentRef}".`, "Call ui_surfaces for the component names.");
        }
    } else if (surfaceRef) {
        surface = resolveSurface(document, surfaceRef);
        if (!surface) {
            throw refuse("not_found", `No page "${surfaceRef}".`, "Call ui_surfaces for the page names.");
        }
    } else {
        ({ surface, component } = defaultScreenshotTarget(ctx, document));
    }
    if (!surface && !component) {
        throw refuse("not_found", "This project has no pages to look at.");
    }
    const name = surface?.name ?? component!.name;
    follow.describeCall(request.callId, name);

    const bridge = ctx.services.get<UIRuntimeBridgeService>(Services.RuntimeBridge);
    const design = surface ? { width: surface.designSize.width, height: surface.designSize.height } : componentDesignSize(component!);
    const rendered: ReactElement | null = surface
        ? bridge.renderSurface({ surfaceId: surface.id, hostAdapter: { host: surface.host }, editorChrome: false })
        : bridge.renderComponent({ componentId: component!.id, hostAdapter: { host: "app" }, editorChrome: false });
    if (!rendered) {
        throw refuse("unavailable", `"${name}" could not be rendered.`);
    }

    const pool: UIElementPool = surface ? document.elements : component!.elements;
    const rootId = surface ? surface.rootElementId : component!.rootElementId;
    let targetElement: UIElement | null = null;
    if (elementRef) {
        const found = resolveUiElementRef(pool, rootId, elementRef);
        if (found.kind !== "found") {
            throw refuse(found.kind === "ambiguous" ? "invalid_args" : "not_found", `Element "${elementRef}" ${found.kind === "ambiguous" ? "is ambiguous" : "is not on this page"}.`, "Name it by id (ui_show).");
        }
        targetElement = found.element;
    }

    // The page is drawn under a capture that hears every asset lookup start and end and every slot's
    // outcome, so the photograph waits for pictures still on their way and names the ones that failed.
    const capture = new OffscreenCapture(() => {
        const names: Record<string, string> = {};
        for (const asset of listAssets(ctx, [AssetType.Image, AssetType.Video])) {
            names[asset.id] = asset.name;
        }
        return names;
    });
    // A forced state is drawn through a runtime store that answers "is this hovered/pressed/…" with
    // yes for the target and its insides (see `ForcedStateStore`); nothing else on the page changes.
    const stateful = forcedState && targetElement
        ? createElement(
            WidgetRuntimeStateProvider,
            { externalStore: new ForcedStateStore(forcedStateElementIds(document, pool, targetElement.id), forcedState), children: rendered },
        )
        : rendered;
    const tracked = createElement(
        AssetLoadTrackerContext.Provider,
        { value: capture },
        createElement(AssetResolutionReporterContext.Provider, { value: capture.report }, stateful),
    );
    // The nearest element of this page's own pool: an element inside a placed component carries the
    // definition's id, which the page does not have, so the walk goes on up to the placement.
    const describe = (node: Element): string | null => {
        for (let at = node.closest(ELEMENT_ID_SELECTOR); at; at = at.parentElement?.closest(ELEMENT_ID_SELECTOR) ?? null) {
            const element = pool[at.getAttribute("data-ui-element-id") ?? at.getAttribute("data-ui-preview-element-id") ?? ""];
            if (element) {
                return uiElementPath(pool, element);
            }
        }
        return null;
    };

    let mounted;
    try {
        mounted = await offscreen.render(tracked, design.width, design.height);
    } catch (error) {
        throw refuse("unavailable", error instanceof Error ? error.message : String(error));
    }
    try {
        const readiness = await waitForOffscreenPage(mounted.box, capture, { describe });
        const page = mounted.box.firstElementChild as HTMLElement | null;
        if (!page) {
            throw refuse("unavailable", `"${name}" rendered nothing.`);
        }
        let crop: ScreenshotRect | null = null;
        if (targetElement) {
            const id = CSS.escape(targetElement.id);
            const node = page.querySelector<HTMLElement>(`[data-ui-element-id="${id}"], [data-ui-preview-element-id="${id}"]`);
            crop = node
                ? designRectFromClientRects(page.getBoundingClientRect(), boxAsRect(drawnBounds(measureDrawn(node))), design)
                : layoutRect(pool, targetElement);
        }
        const plan = planScreenshot(design, crop, maxSize);
        if (!plan) {
            throw refuse("unavailable", `Element "${elementRef}" is outside the page, so there is nothing to show.`);
        }
        const raster = await rasterizeElement({ node: page, design, plan, describe, resolveFontFace: family => fontFaceForFamily(ctx, family) });
        const elementCount = listUiSubtree(pool, rootId).length;
        const notDrawn = [...new Set([...capture.failedSlots(), ...raster.missing])];
        const summary = [
            `"${name}"${targetElement ? `, cropped to ${uiElementPath(pool, targetElement)}` : ""}${forcedState ? ` in the ${forcedState} state` : ""}: ${plan.width}x${plan.height} px`
                + ` (design ${design.width}x${design.height}, ${elementCount} elements).`,
            surface?.kind === "stageSurface" ? "Transparent areas are where the game stage shows through." : "",
            readiness.outstanding.length > 0
                ? `Photographed after ${Math.round(readiness.elapsedMs / 1000)}s with these still arriving, so they may be absent or half-drawn: ${listForSummary(readiness.outstanding)}.`
                : "",
            notDrawn.length > 0 ? `Not drawn: ${listForSummary(notDrawn)}.` : "",
            describeVideoStills(raster.videos),
        ].filter(Boolean).join(" ");
        return {
            ok: true,
            content: [
                { type: "image", mimeType: "image/png", data: raster.png },
                { type: "text", text: summary },
            ],
            structured: {
                surface: surface ? { id: surface.id, name: surface.name } : undefined,
                component: component ? { id: component.id, name: component.name } : undefined,
                element: targetElement ? { id: targetElement.id, path: uiElementPath(pool, targetElement) } : undefined,
                width: plan.width,
                height: plan.height,
                source: plan.source,
                ...(notDrawn.length > 0 ? { notDrawn } : {}),
                ...(raster.videos.length > 0 ? { videos: raster.videos } : {}),
                ...(readiness.outstanding.length > 0 ? { stillArriving: readiness.outstanding } : {}),
            },
        };
    } finally {
        mounted.release();
    }
};

/** A list for one line of the summary: the first dozen, then a count. */
function listForSummary(items: readonly string[]): string {
    const shown = items.slice(0, 12).join("; ");
    return items.length > 12 ? `${shown}; and ${items.length - 12} more` : shown;
}

// ── Templates ────────────────────────────────────────────────────────────────────────────────────

export const uiTemplates: AgentToolHandler = async () => {
    const result = await getInterface().uiTemplates.registryFetch();
    if (!result.success) {
        throw refuse("unavailable", `The template store could not be reached: ${result.error ?? "unknown error"}.`, "Check the network, or build the page with ui_patch instead.");
    }
    const index = result.data.index;
    return answerJson({
        templates: index.templates.map(template => ({
            id: template.id,
            name: template.name,
            description: template.description,
            categories: template.categories,
            theme: template.theme ?? null,
            placement: template.surface,
        })),
    }, "Store templates are layouts. A description says what a screen looks like, not what is wired: most carry no blueprints, so "
        + "their buttons, save slots, logs and sliders do nothing until you wire them. ui_template_apply reports what each page brought. "
        + "For a title, save/load, settings and log that already work, use ui_install_standard_screens.");
};

/** How much behaviour a page or a component definition carries: graphs with nodes, and bound props. */
export type WiringCount = { blueprints: number; boundProps: number };

/**
 * What each surface and component holds in logic: blueprints that have at least one node, and
 * props bound to something (a value blueprint, a list field, a page or component param).
 *
 * The honest half of a template's answer: a store description says what a screen looks like, and
 * only this says whether pressing anything on it does something.
 */
export function countWiring(
    document: UIDocument,
    blueprints: BlueprintDocument,
    surfaceIds: readonly string[],
    componentIds: readonly string[],
): { surfaces: Record<string, WiringCount>; components: Record<string, WiringCount> } {
    const hasNodes = (blueprint: BlueprintDocument["blueprints"][string]) =>
        [blueprint.graphs.events, blueprint.graphs.functions, blueprint.graphs.macros]
            .some(pool => Object.values(pool ?? {}).some(entry => Object.keys(entry?.graph?.nodes ?? {}).length > 0));
    const bound = (elements: Iterable<UIElement>) => {
        let count = 0;
        for (const element of elements) {
            count += Object.keys(element.valueBindings ?? {}).length;
        }
        return count;
    };
    const wired = Object.values(blueprints.blueprints ?? {}).filter(hasNodes);
    const surfaces: Record<string, WiringCount> = {};
    for (const surfaceId of surfaceIds) {
        const surface = document.surfaces.find(item => item.id === surfaceId);
        if (!surface) {
            continue;
        }
        surfaces[surfaceId] = {
            blueprints: wired.filter(blueprint => anchorSurfaceId(blueprint.owner) === surfaceId).length,
            boundProps: bound(listUiSubtree(document.elements, surface.rootElementId)),
        };
    }
    const components: Record<string, WiringCount> = {};
    for (const componentId of componentIds) {
        const component = (document.components ?? []).find(item => item.id === componentId);
        if (!component) {
            continue;
        }
        components[componentId] = {
            blueprints: wired.filter(blueprint => anchorComponentId(blueprint.owner) === componentId).length,
            boundProps: bound(Object.values(component.elements ?? {})),
        };
    }
    return { surfaces, components };
}

export const uiTemplateApply: AgentToolHandler = async (args, { ctx, request, follow }) => {
    // Named by the page it adds once it has, never by the template's id: the interface shows no ids.
    const templateId = readString(args, "template");
    const uidoc = uiDocumentService(ctx);
    const result = await applyUITemplate(templateId, uidoc);
    if (!result.ok) {
        throw refuse("unavailable", `The template could not be applied: ${result.error}.`);
    }
    const first = result.surfaces[0];
    if (first) {
        follow.describeCall(request.callId, first.name);
        follow.noteWrite({ kind: "surface", surfaceId: first.id, name: first.name });
    }
    const document = uidoc.getDocument();
    const wiring = countWiring(
        document,
        ctx.services.get<UIGraphService>(Services.UIGraph).getDocument().blueprintDocument,
        result.surfaces.map(surface => surface.id),
        result.components.map(component => component.id),
    );
    const unwired = result.surfaces.filter(surface => {
        const count = wiring.surfaces[surface.id];
        return !count || (count.blueprints === 0 && count.boundProps === 0);
    });
    const allUnwired = result.surfaces.length > 0
        && unwired.length === result.surfaces.length
        && result.components.every(component => (wiring.components[component.id]?.blueprints ?? 0) === 0 && (wiring.components[component.id]?.boundProps ?? 0) === 0);
    const lines = [
        `Added ${result.surfaces.length} page(s) and ${result.components.length} component(s) from the template, as new pages; the entry page did not change.`,
        allUnwired
            ? "None of it is wired: it carries no blueprints and no bound props, so its buttons do nothing, its slots and lists show no saves or history, and its sliders change nothing. Wire what you keep (blueprint_apply; ui_usage and blueprint_show on a working project show how), or use ui_install_standard_screens for screens that already work."
            : unwired.length > 0
                ? `Not wired (no blueprints, no bound props): ${unwired.map(surface => `"${surface.name}"`).join(", ")}. Their controls do nothing until you wire them (blueprint_apply).`
                : "Each page carries some logic; read it with blueprint_show before relying on it.",
        result.skippedSlots.length > 0
            ? `Skipped, because the project already fills these Game UI slots: ${result.skippedSlots.join(", ")}.`
            : "",
        "To make one of these pages the game's first, use ui_page_set_entry; delete pages you no longer need with ui_page_delete.",
    ].filter(Boolean);
    return answerJson({
        surfaces: result.surfaces.map(surface => ({
            id: surface.id,
            name: surface.name,
            kind: surface.kind,
            blueprints: wiring.surfaces[surface.id]?.blueprints ?? 0,
            boundProps: wiring.surfaces[surface.id]?.boundProps ?? 0,
        })),
        components: result.components.map(component => ({
            id: component.id,
            name: component.name,
            blueprints: wiring.components[component.id]?.blueprints ?? 0,
            boundProps: wiring.components[component.id]?.boundProps ?? 0,
        })),
        skippedSlots: result.skippedSlots,
        assetsSkipped: result.assetsSkipped,
    }, lines.join("\n"));
};

// ── Brand ────────────────────────────────────────────────────────────────────────────────────────

function describeBrand(brand: BrandService, ctx: WorkspaceContext) {
    const palette = brand.getPalette();
    const fonts = assetsService(ctx).getAssets()[AssetType.Font] ?? {};
    return {
        colors: brand.listColors().map(color => ({
            id: color.id,
            name: color.name ?? null,
            value: color.value,
            resolved: palette.resolveCss(color.id),
            builtin: color.builtin === true,
            link: `nlbrand:${color.id}`,
        })),
        fonts: brand.listFonts().map(font => ({ assetId: font.assetId, name: fonts[font.assetId]?.name ?? null, locales: font.locales ?? [] })),
    };
}

export const brandGet: AgentToolHandler = async (_args, { ctx }) => {
    return answerJson(describeBrand(ctx.services.get<BrandService>(Services.Brand), ctx));
};

export const brandSet: AgentToolHandler = async (args, { ctx, request, follow }) => {
    const colors = readOptionalRecord(args, "colors");
    const fonts = readOptionalStringArray(args, "fonts");
    if (!colors && !fonts) {
        throw refuse("invalid_args", "Give `colors`, `fonts` or both.");
    }
    // The palette has no name of its own; the log names it the way a comparison does.
    follow.describeCall(request.callId, translate("documentDiff.name.brand"));
    const brand = ctx.services.get<BrandService>(Services.Brand);

    // Checked whole before anything is written.
    const colorEntries = Object.entries(colors ?? {});
    for (const [id, value] of colorEntries) {
        if (typeof value !== "string" || !value.trim()) {
            throw refuse("invalid_args", `colors.${id} must be a CSS colour or an nlbrand: link.`);
        }
        if (parseBrandLink(`nlbrand:${id}`)?.id !== id) {
            throw refuse("invalid_args", `"${id}" is not a palette id: use lower-case words, at most one dot (e.g. \`accent\` or \`title.shadow\`).`);
        }
        const trimmed = value.trim();
        if (!parseBrandLink(trimmed) && typeof CSS !== "undefined" && !CSS.supports("color", trimmed)) {
            throw refuse("invalid_args", `colors.${id}: "${trimmed}" is not a CSS colour.`);
        }
    }
    const fontIds = (fonts ?? []).map(ref => resolveAsset(ctx, ref, AssetType.Font).id);

    const added: string[] = [];
    const updated: string[] = [];
    for (const [id, value] of colorEntries) {
        const trimmed = (value as string).trim();
        if (brand.getColor(id)) {
            brand.updateColor(id, { value: trimmed });
            updated.push(id);
        } else if (brand.adoptColors([{ id, value: trimmed }]) > 0) {
            added.push(id);
        }
    }
    if (fonts) {
        // Not `replaceDocument`: that writes this window's copy alone, behind a team server's back.
        brand.setFontStack(normalizeProjectFontStack(fontIds.map(assetId => ({ assetId }))));
    }
    // In a team project the palette moves when the server's effects come back.
    const written = [...added, ...updated];
    await awaitLanded(() => !brand.hasEditsInFlight(written, Boolean(fonts)), listener => {
        const offColors = brand.onColorsChanged(listener);
        const offFonts = brand.onFontsChanged(listener);
        return () => {
            offColors();
            offFonts();
        };
    });
    return answerJson(
        { added, updated, ...describeBrand(brand, ctx) },
        `Palette: ${added.length} added, ${updated.length} changed${fonts ? `; font stack set to ${fontIds.length} font(s)` : ""}.`,
    );
};

