/**
 * Blueprint selection as a PNG on the clipboard.
 *
 * The graph is rendered from the React Flow DOM rather than rebuilt as SVG: cards are ordinary
 * Tailwind/HTML with live controls, icons and asset previews, and a second renderer would drift from
 * what the author sees. The clone keeps the editor's stylesheets, strips canvas chrome and lays the
 * selected nodes out at 1:1 with padding, then draws the result through an SVG foreignObject at up
 * to 2x so text stays crisp at Retina sizes.
 *
 * Comments in English per project convention.
 */

import { getInterface } from "@/lib/app/bridge";
import { translate, translateN } from "@/lib/i18n";
import { BLUEPRINT_COMMENT_COLORS } from "@/lib/ui-editor/blueprint-comment-colors";
import type { UIService } from "@/lib/workspace/services/core/UIService";

const SVG_NS = "http://www.w3.org/2000/svg";
const BLUEPRINT_IMAGE_STYLE_ATTRIBUTE = "data-blueprint-image-styles";
const BLUEPRINT_IMAGE_STAGE_ATTRIBUTE = "data-blueprint-image-stage";

export const BLUEPRINT_IMAGE_PADDING = 32;
export const BLUEPRINT_IMAGE_PREFERRED_SCALE = 2;
export const BLUEPRINT_IMAGE_MAX_SIDE = 8192;
export const BLUEPRINT_IMAGE_MAX_PIXELS = 16_777_216;

/** A box in flow coordinates, or the union of several boxes. */
export type BlueprintImageRect = {
    x: number;
    y: number;
    width: number;
    height: number;
};

export type BlueprintImagePlanOptions = {
    padding?: number;
    preferredScale?: number;
    maxSide?: number;
    maxPixels?: number;
};

export type BlueprintImagePlan = {
    /** Design-pixel size of the picture, including padding. */
    width: number;
    height: number;
    padding: number;
    /** Output pixels per design pixel. */
    scale: number;
    outputWidth: number;
    outputHeight: number;
};

export type BlueprintImageStageOptions = BlueprintImagePlanOptions & {
    /** The live React Flow root (`.react-flow`) to clone. */
    root: HTMLElement;
    /** The graph-space box the picture covers. */
    bounds: BlueprintImageRect;
    /** Selected node ids; null or undefined means the whole graph. */
    nodeIds?: readonly string[] | null;
    /** Edge ids whose two endpoints are both included; null or undefined means every rendered edge. */
    edgeIds?: readonly string[] | null;
};

export type BlueprintImageStage = {
    /** A detached, design-sized wrapper carrying the cloned graph and the editor's styles. */
    stage: HTMLElement;
    /** The cloned `.react-flow` root inside {@link stage}. */
    root: HTMLElement;
    design: { width: number; height: number };
    plan: BlueprintImagePlan;
};

export type BlueprintImageRenderResult = {
    /** Base64 PNG bytes, without the data-URL prefix. */
    pngBase64: string;
    width: number;
    height: number;
};

export type CopyBlueprintNodesAsImageOptions = {
    canvasRoot: HTMLElement | null;
    bounds: BlueprintImageRect | null;
    nodeIds: readonly string[];
    edgeIds: readonly string[];
    uiService: UIService | null;
};

/** Every selector that belongs to the editor's canvas chrome rather than the graph itself. */
const CANVAS_CHROME_SELECTORS = [
    "[data-blueprint-canvas-toolbar]",
    ".react-flow__panel",
    ".react-flow__minimap",
    ".react-flow__controls",
    ".react-flow__attribution",
    ".react-flow__background",
    ".react-flow__selection",
    ".react-flow__nodesselection",
    ".react-flow__connectionline",
    ".react-flow__viewport-portal",
    ".react-flow__resize-control",
    ".react-flow__edgeupdater",
    ".react-flow__aria-live",
    ".react-flow__node-desc",
    ".react-flow__edge-desc",
].join(", ");

const INHERITED_ROOT_STYLE_PROPERTIES = [
    "color",
    "color-scheme",
    "direction",
    "font-family",
    "font-feature-settings",
    "font-kerning",
    "font-size",
    "font-style",
    "font-variant-numeric",
    "font-weight",
    "letter-spacing",
    "line-height",
    "text-rendering",
    "text-transform",
    "-webkit-font-smoothing",
] as const;

const STATIC_IMAGE_CSS = `
*, *::before, *::after {
  animation: none !important;
  transition: none !important;
  caret-color: transparent !important;
}
`;

/** The union of the boxes that have an area; null when there is nothing to draw. */
export function measureBlueprintImageBounds(boxes: readonly BlueprintImageRect[]): BlueprintImageRect | null {
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    let found = false;
    for (const box of boxes) {
        if (
            !Number.isFinite(box.x) ||
            !Number.isFinite(box.y) ||
            !Number.isFinite(box.width) ||
            !Number.isFinite(box.height) ||
            box.width <= 0 ||
            box.height <= 0
        ) {
            continue;
        }
        found = true;
        left = Math.min(left, box.x);
        top = Math.min(top, box.y);
        right = Math.max(right, box.x + box.width);
        bottom = Math.max(bottom, box.y + box.height);
    }
    if (!found) {
        return null;
    }
    return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * The output plan for a graph box: padding around the nodes, up to 2x density, and hard caps on
 * both the longer edge and the total pixel count so a very large graph still fits on a canvas.
 */
export function planBlueprintImage(
    bounds: BlueprintImageRect,
    options: BlueprintImagePlanOptions = {},
): BlueprintImagePlan {
    const padding = Math.max(0, options.padding ?? BLUEPRINT_IMAGE_PADDING);
    const preferredScale = Math.max(0.01, options.preferredScale ?? BLUEPRINT_IMAGE_PREFERRED_SCALE);
    const maxSide = Math.max(1, options.maxSide ?? BLUEPRINT_IMAGE_MAX_SIDE);
    const maxPixels = Math.max(1, options.maxPixels ?? BLUEPRINT_IMAGE_MAX_PIXELS);
    const width = Math.max(1, Math.ceil(Math.max(0, bounds.width) + padding * 2));
    const height = Math.max(1, Math.ceil(Math.max(0, bounds.height) + padding * 2));
    const scale = Math.min(
        preferredScale,
        maxSide / width,
        maxSide / height,
        Math.sqrt(maxPixels / (width * height)),
    );
    const safeScale = Math.max(0.01, scale);
    return {
        width,
        height,
        padding,
        scale: safeScale,
        outputWidth: Math.max(1, Math.floor(width * safeScale)),
        outputHeight: Math.max(1, Math.floor(height * safeScale)),
    };
}

/**
 * Build the detached picture DOM from the live React Flow root.
 *
 * The live canvas is never mutated: nodes and edges are filtered in the clone, the viewport is
 * re-anchored so the requested bounds sit inside the padding, and the theme's computed CSS custom
 * properties are copied onto the clone because an SVG image does not inherit the editor's `html`.
 */
export function prepareBlueprintImageStage(options: BlueprintImageStageOptions): BlueprintImageStage {
    const { root, bounds } = options;
    const doc = root.ownerDocument;
    const plan = planBlueprintImage(bounds, options);
    const design = { width: plan.width, height: plan.height };

    const clone = root.cloneNode(true) as HTMLElement;
    copyLiveFormValues(root, clone);
    replaceClonedCanvases(root, clone);
    stripCanvasChrome(clone);
    filterRenderedGraph(clone, options.nodeIds, options.edgeIds);

    const css = collectDocumentStyles(doc);
    applyRootPresentation(clone, root, doc, css, bounds, plan);

    const stage = doc.createElement("div");
    stage.setAttribute(BLUEPRINT_IMAGE_STAGE_ATTRIBUTE, "");
    stage.style.width = `${design.width}px`;
    stage.style.height = `${design.height}px`;
    stage.style.margin = "0";
    stage.style.padding = "0";
    stage.style.overflow = "hidden";
    stage.style.position = "relative";
    stage.style.backgroundColor = "transparent";

    const style = doc.createElement("style");
    style.setAttribute(BLUEPRINT_IMAGE_STYLE_ATTRIBUTE, "");
    style.textContent = `${css}\n${STATIC_IMAGE_CSS}`;
    stage.append(style, clone);

    return { stage, root: clone, design, plan };
}

/** Make local images, style URLs and font URLs self-contained, since an SVG image loads no files. */
export async function inlineBlueprintImageResources(stage: BlueprintImageStage): Promise<void> {
    const doc = stage.stage.ownerDocument;
    const origin = doc.defaultView?.location.origin ?? "";
    const cache = new Map<string, Promise<string | null>>();

    const styleElement = stage.stage.querySelector<HTMLStyleElement>(
        `style[${BLUEPRINT_IMAGE_STYLE_ATTRIBUTE}]`,
    );
    if (styleElement?.textContent) {
        styleElement.textContent = await inlineCssUrls(styleElement.textContent, cache, origin);
    }

    const tasks: Promise<void>[] = [];
    for (const snippet of Array.from(stage.root.querySelectorAll<HTMLStyleElement>("style"))) {
        const text = snippet.textContent;
        if (!text || !text.includes("url(")) {
            continue;
        }
        tasks.push(
            inlineCssUrls(text, cache, origin).then(next => {
                snippet.textContent = next;
            }),
        );
    }

    for (const image of Array.from(stage.root.querySelectorAll<HTMLImageElement>("img"))) {
        image.removeAttribute("srcset");
        image.removeAttribute("loading");
        const src = image.getAttribute("src");
        if (!src || src.startsWith("data:")) {
            continue;
        }
        tasks.push(
            readLocalResource(src, cache, origin).then(dataUrl => {
                if (dataUrl) {
                    image.setAttribute("src", dataUrl);
                } else {
                    image.removeAttribute("src");
                }
            }),
        );
    }

    for (const image of Array.from(stage.root.querySelectorAll<SVGImageElement>("image"))) {
        for (const attribute of ["href", "xlink:href"]) {
            const value = image.getAttribute(attribute);
            if (!value || value.startsWith("data:")) {
                continue;
            }
            tasks.push(
                readLocalResource(value, cache, origin).then(dataUrl => {
                    if (dataUrl) {
                        image.setAttribute(attribute, dataUrl);
                    } else {
                        image.removeAttribute(attribute);
                    }
                }),
            );
        }
    }

    for (const element of Array.from(stage.root.querySelectorAll<HTMLElement>("[style]"))) {
        const css = element.getAttribute("style");
        if (!css || !css.includes("url(")) {
            continue;
        }
        tasks.push(
            inlineCssUrls(css, cache, origin).then(next => {
                if (next !== css) {
                    element.setAttribute("style", next);
                }
            }),
        );
    }

    await Promise.all(tasks);
}

/** Draw the staged graph as an SVG image and encode it to a PNG on a 2D canvas. */
export async function rasterizeBlueprintImage(stage: BlueprintImageStage): Promise<BlueprintImageRenderResult> {
    await inlineBlueprintImageResources(stage);
    const markup = new XMLSerializer().serializeToString(stage.stage);
    const svg =
        `<svg xmlns="${SVG_NS}" width="${stage.plan.outputWidth}" height="${stage.plan.outputHeight}" ` +
        `viewBox="0 0 ${stage.design.width} ${stage.design.height}">` +
        `<foreignObject x="0" y="0" width="${stage.design.width}" height="${stage.design.height}">${markup}</foreignObject></svg>`;
    const image = await loadSvgImage(svg);
    const canvas = stage.stage.ownerDocument.createElement("canvas");
    canvas.width = stage.plan.outputWidth;
    canvas.height = stage.plan.outputHeight;
    const context = canvas.getContext("2d");
    if (!context) {
        throw new Error("No 2D canvas is available.");
    }
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/png");
    return {
        pngBase64: stripDataUrl(dataUrl),
        width: canvas.width,
        height: canvas.height,
    };
}

/** Render `nodeIds` and write the PNG to the platform clipboard, reporting either outcome. */
export async function copyBlueprintNodesAsImage(options: CopyBlueprintNodesAsImageOptions): Promise<boolean> {
    const { canvasRoot, bounds, nodeIds, edgeIds, uiService } = options;
    if (!canvasRoot || !bounds || nodeIds.length === 0) {
        uiService?.showNotification(translate("blueprint.imageCopy.failed"), "error");
        return false;
    }
    try {
        const stage = prepareBlueprintImageStage({ root: canvasRoot, bounds, nodeIds, edgeIds });
        const rendered = await rasterizeBlueprintImage(stage);
        const status = await getInterface().clipboard.writeImage(rendered.pngBase64);
        const stored = status.success && status.data.stored;
        uiService?.showNotification(
            stored ? translateN("blueprint.imageCopy.copied", nodeIds.length) : translate("blueprint.imageCopy.failed"),
            stored ? "info" : "error",
        );
        return stored;
    } catch (error) {
        console.warn("[blueprintImage] could not copy the blueprint image", error);
        uiService?.showNotification(translate("blueprint.imageCopy.failed"), "error");
        return false;
    }
}

function stripCanvasChrome(clone: HTMLElement): void {
    for (const element of Array.from(clone.querySelectorAll(CANVAS_CHROME_SELECTORS))) {
        element.remove();
    }
}

function filterRenderedGraph(
    clone: HTMLElement,
    nodeIds: readonly string[] | null | undefined,
    edgeIds: readonly string[] | null | undefined,
): void {
    const includedNodes = nodeIds != null ? new Set(nodeIds) : null;
    const includedEdges = edgeIds != null ? new Set(edgeIds) : null;

    for (const node of Array.from(clone.querySelectorAll<HTMLElement>(".react-flow__node"))) {
        const id = node.getAttribute("data-id");
        if (!id || (includedNodes && !includedNodes.has(id))) {
            node.remove();
            continue;
        }
        if (node.classList.contains("selected")) {
            node.classList.remove("selected");
            neutralizeCloneNodeSelection(node);
        }
    }

    for (const edge of Array.from(clone.querySelectorAll<SVGGElement>(".react-flow__edge"))) {
        const id = edge.getAttribute("data-id");
        if (includedEdges && (!id || !includedEdges.has(id))) {
            edge.closest("svg")?.remove();
            continue;
        }
        // A selected wire is painted in the selection colour by a stylesheet rule. The inline stroke
        // already carries its exec/data colour, so dropping the class keeps the blueprint palette.
        edge.classList.remove("selected");
        for (const interaction of Array.from(edge.querySelectorAll(".react-flow__edge-interaction"))) {
            interaction.remove();
        }
    }
}

/**
 * Remove the selection affordances React Flow and the node cards draw for the live editor. The
 * selection is only how the author chose what to copy; it should not become part of the picture.
 */
function neutralizeCloneNodeSelection(node: HTMLElement): void {
    const comment = node.querySelector<HTMLElement>("[data-blueprint-comment-color]");
    if (comment) {
        const color = BLUEPRINT_COMMENT_COLORS[comment.dataset.blueprintCommentColor ?? ""];
        if (color) {
            comment.style.borderColor = color.border;
            comment.style.removeProperty("box-shadow");
        }
    }
    for (const element of Array.from(node.querySelectorAll<HTMLElement>("[class]"))) {
        const classes = element.classList;
        const selectedCard =
            classes.contains("border-primary/80") ||
            classes.contains("border-binding/80") ||
            classes.contains("border-yellow-300/90");
        if (!selectedCard) {
            continue;
        }
        classes.remove(
            "border-primary/80",
            "ring-primary/40",
            "border-binding/80",
            "ring-binding/40",
            "border-yellow-300/90",
            "ring-yellow-500/45",
            "shadow-[0_0_20px_rgba(234,179,8,0.18)]",
            "ring-1",
        );
        classes.add("border-edge");
    }
}

function copyLiveFormValues(source: ParentNode, clone: ParentNode): void {
    const liveFields = Array.from(source.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input, textarea, select"));
    const clonedFields = Array.from(clone.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input, textarea, select"));
    if (liveFields.length !== clonedFields.length) {
        return;
    }
    liveFields.forEach((live, index) => {
        const target = clonedFields[index]!;
        if (live.tagName === "INPUT" && target.tagName === "INPUT") {
            const input = live as HTMLInputElement;
            const clonedInput = target as HTMLInputElement;
            if (input.type === "checkbox" || input.type === "radio") {
                if (input.checked) {
                    clonedInput.setAttribute("checked", "");
                } else {
                    clonedInput.removeAttribute("checked");
                }
            } else {
                clonedInput.setAttribute("value", input.value);
            }
        } else if (live.tagName === "TEXTAREA" && target.tagName === "TEXTAREA") {
            target.textContent = (live as HTMLTextAreaElement).value;
        } else if (live.tagName === "SELECT" && target.tagName === "SELECT") {
            const liveSelect = live as HTMLSelectElement;
            const clonedSelect = target as HTMLSelectElement;
            Array.from(clonedSelect.options).forEach((option, optionIndex) => {
                if (liveSelect.options[optionIndex]?.selected) {
                    option.setAttribute("selected", "");
                } else {
                    option.removeAttribute("selected");
                }
            });
        }
    });
}

function replaceClonedCanvases(source: ParentNode, clone: ParentNode): void {
    const liveCanvases = Array.from(source.querySelectorAll("canvas"));
    const clonedCanvases = Array.from(clone.querySelectorAll("canvas"));
    if (liveCanvases.length !== clonedCanvases.length) {
        return;
    }
    const doc = (clone as Node).ownerDocument ?? document;
    liveCanvases.forEach((live, index) => {
        const target = clonedCanvases[index];
        if (!target) {
            return;
        }
        try {
            const image = doc.createElement("img");
            const style = target.getAttribute("style");
            if (style) {
                image.setAttribute("style", style);
            }
            if (target.className) {
                image.setAttribute("class", String(target.className));
            }
            image.setAttribute("src", (live as HTMLCanvasElement).toDataURL("image/png"));
            target.replaceWith(image);
        } catch {
            // A tainted canvas stays where it is; the rest of the picture is still useful.
        }
    });
}

function applyRootPresentation(
    clone: HTMLElement,
    liveRoot: HTMLElement,
    doc: Document,
    css: string,
    bounds: BlueprintImageRect,
    plan: BlueprintImagePlan,
): void {
    const view = doc.defaultView;
    if (view) {
        const rootStyle = view.getComputedStyle(liveRoot);
        const rootCustomProperties = collectCustomPropertyNames(doc, css);
        const htmlStyle = view.getComputedStyle(doc.documentElement);
        for (const property of rootCustomProperties) {
            const value = rootStyle.getPropertyValue(property).trim() || htmlStyle.getPropertyValue(property).trim();
            if (value) {
                clone.style.setProperty(property, value);
            }
        }
        for (const property of INHERITED_ROOT_STYLE_PROPERTIES) {
            const value = rootStyle.getPropertyValue(property);
            if (value) {
                clone.style.setProperty(property, value);
            }
        }
    }

    clone.style.position = "relative";
    clone.style.left = "0";
    clone.style.top = "0";
    clone.style.width = `${plan.width}px`;
    clone.style.height = `${plan.height}px`;
    clone.style.minWidth = "0";
    clone.style.minHeight = "0";
    clone.style.maxWidth = "none";
    clone.style.maxHeight = "none";
    clone.style.margin = "0";
    clone.style.overflow = "hidden";
    clone.style.transform = "none";
    clone.style.backgroundColor = "transparent";
    clone.style.backgroundImage = "none";

    const viewport = clone.querySelector<HTMLElement>(".react-flow__viewport");
    if (viewport) {
        viewport.style.transform = `translate(${plan.padding - bounds.x}px, ${plan.padding - bounds.y}px) scale(1)`;
    }
}

function collectCustomPropertyNames(doc: Document, css: string): string[] {
    const names = new Set<string>();
    for (const match of css.matchAll(/(--[a-zA-Z0-9_-]+)\s*:/g)) {
        if (match[1]) {
            names.add(match[1]);
        }
    }
    for (const element of [doc.documentElement, doc.body]) {
        if (!element) {
            continue;
        }
        for (const property of Array.from(element.style)) {
            if (property.startsWith("--")) {
                names.add(property);
            }
        }
    }
    return [...names];
}

function collectDocumentStyles(doc: Document): string {
    const rules: string[] = [];
    const visited = new Set<CSSStyleSheet>();
    const visit = (sheet: CSSStyleSheet | null | undefined) => {
        if (!sheet || visited.has(sheet)) {
            return;
        }
        visited.add(sheet);
        let list: CSSRuleList;
        try {
            list = sheet.cssRules;
        } catch {
            return;
        }
        for (const rule of Array.from(list)) {
            if (typeof CSSImportRule !== "undefined" && rule instanceof CSSImportRule) {
                if (rule.styleSheet) {
                    visit(rule.styleSheet);
                    continue;
                }
            }
            rules.push(rule.cssText);
        }
    };
    for (const sheet of Array.from(doc.styleSheets)) {
        visit(sheet);
    }
    return rules.join("\n");
}

function stripDataUrl(dataUrl: string): string {
    const comma = dataUrl.indexOf(",");
    return comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
}

async function inlineCssUrls(
    css: string,
    cache: Map<string, Promise<string | null>>,
    origin: string,
): Promise<string> {
    const matches = [...css.matchAll(/url\((['"]?)(.*?)\1\)/g)];
    const replacements = new Map<string, string>();
    await Promise.all(
        matches.map(async match => {
            const full = match[0];
            const url = match[2]?.trim() ?? "";
            if (!url || url.startsWith("#") || url.startsWith("data:") || replacements.has(full)) {
                return;
            }
            const dataUrl = await readLocalResource(url, cache, origin);
            replacements.set(full, dataUrl ? `url("${dataUrl}")` : "none");
        }),
    );
    let next = css;
    for (const [from, to] of replacements) {
        next = next.split(from).join(to);
    }
    return next;
}

function readLocalResource(
    rawUrl: string,
    cache: Map<string, Promise<string | null>>,
    origin: string,
): Promise<string | null> {
    const url = rawUrl.trim().replace(/^["']|["']$/g, "");
    if (!url) {
        return Promise.resolve(null);
    }
    if (url.startsWith("data:")) {
        return Promise.resolve(url);
    }
    const allowed = /^(blob:|app:|file:)/i.test(url) || (origin.length > 0 && url.startsWith(origin));
    if (!allowed) {
        return Promise.resolve(null);
    }
    let pending = cache.get(url);
    if (!pending) {
        pending = (async () => {
            try {
                const response = await fetch(url);
                if (!response.ok) {
                    return null;
                }
                return await blobToDataUrl(await response.blob());
            } catch {
                return null;
            }
        })();
        cache.set(url, pending);
    }
    return pending;
}

function blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error ?? new Error("Could not read the image resource."));
        reader.readAsDataURL(blob);
    });
}

function loadSvgImage(svg: string): Promise<HTMLImageElement> {
    // A data URL rather than a blob URL: Chromium taints a canvas that draws a blob SVG containing
    // a foreignObject, which makes `toDataURL` throw. The same SVG from a data URL stays exportable.
    const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.decoding = "sync";
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("The blueprint image could not be drawn."));
        image.src = src;
    });
}
