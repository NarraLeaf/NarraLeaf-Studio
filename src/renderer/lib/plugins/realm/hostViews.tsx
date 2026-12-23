/**
 * Studio's end of a plugin's views: what stands in Studio's page where a framed plugin's panel,
 * editor tab or text preview goes.
 *
 * The plugin's component is not here and cannot be - it lives in the plugin's frame. What Studio
 * renders in its place is a frame of its own making: on the plugin's origin, sandboxed without
 * `allow-scripts`, loading a document Studio serves that contains no script and may load none
 * (`pluginFrame.ts` in the main process). Once that document has loaded, the plugin's frame is
 * told the frame's name and renders the component into it. Nothing the plugin draws can leave the
 * rectangle the frame was given, be read by Studio's page, or read Studio's page.
 *
 * The frame sits in the layout like any other element, so it scrolls, hides and is covered by
 * Studio's dialogs and menus exactly as the panel around it is. The price is that moving it in the
 * DOM loads it afresh; when that happens the component is mounted again, in the new document.
 */

import React from "react";
import { Puzzle } from "lucide-react";
import { WorkspacePanelErrorBoundary } from "@/apps/workspace/components/WorkspacePanelErrorBoundary";
import { ErrorBoundary } from "@/lib/app/errorHandling/ErrorBoundary";
import { reportRendererError } from "@/lib/app/errorHandling/crashRecovery";
import { createPortal } from "react-dom";
import { useFreezeGuard } from "@/apps/workspace/components/ui/freezeGuard";
import { TOOLTIP_BUBBLE_CLASS, getTooltipDelay, onTooltipDelayChange, placeTooltip } from "@/lib/tooltip";
import { windowAuthorInput, type AuthorInput } from "./authorInput";
import { DRAWN_FRAME_ATTRIBUTE } from "./frameFocus";
import { REALM_DIALOGS_AT_ONCE, createStandInBudget, type DialogTerms } from "./standInBudget";
import type { RealmEndpoint, RealmMethod } from "./endpoint";
import {
    DRAWN_FOR_ATTRIBUTE,
    StandInLayer,
    standInOwner,
    useGuestLayer,
    clampToFrame,
    sanitizeStandIn,
    type StandInDialogTarget,
    type StandInState,
} from "./hostStandIns";
import {
    REALM_ICON_MAX_LENGTH,
    REALM_NOTIFICATION_MAX_LENGTH,
    REALM_TIP_MAX_LENGTH,
    REALM_AMBIENT_KINDS,
    REALM_AMBIENT_VIEW,
    REALM_MENU_KEYS,
    REALM_STANDINS_PER_VIEW,
    REALM_WORDS_FIELDS_PER_VIEW,
    REALM_STANDIN_EVENT,
    REALM_STANDIN_HIDE,
    REALM_STANDIN_SHOW,
    REALM_VIEW_APPEARANCE,
    REALM_VIEW_FAILED,
    REALM_VIEW_FREEZE,
    REALM_VIEW_KEY,
    REALM_VIEW_MOUNT,
    REALM_VIEW_TIP,
    REALM_VIEW_UNMOUNT,
    REALM_VIEW_UPDATE,
    isStudioKey,
    type RealmComponentRef,
    type RealmViewAppearance,
    type RealmViewFreeze,
    type RealmViewKey,
    type RealmViewMount,
    type RealmViewTip,
} from "./protocol";

/** Whatever props Studio gives the panel, tab or preview; they are passed to the plugin as they are. */
type ViewComponent = React.FunctionComponent<object>;

/** One view's stand-in component, what the view is called now, and who draws it and is told when that changes. */
type ViewWrapper = { View: ViewComponent; label: string; renamed: Set<() => void> };

export type PluginViewHost = {
    /**
     * The component Studio registers in place of the plugin's.
     *
     * The same one for the same number in the same place - `place` says which panel, tab or
     * preview this is - so React keeps a view alive across the renders around it, and across a
     * registration that says the same thing again. `label` is what the view is called; asked for
     * again with other words, the view that is up is renamed where it stands.
     */
    component(ref: unknown, label: string, place: string): ViewComponent;
    /** Whether a component is one {@link component} made: a view of this plugin's, and of no other's. */
    draws(component: unknown): boolean;
    /** The icon a plugin sent, drawn in the colour of the text around it; nothing if it sent none. */
    icon(raw: unknown): React.ReactNode;
    /** What a panel shows on the rail when its plugin gave it no icon that could be drawn. */
    fallbackIcon(): React.ReactNode;
    /**
     * The author used something of this plugin's that is not in a view: an action, a key, a rail
     * button of its own - Studio's own control, pressed in Studio's page. What that lets the
     * plugin open over the window is counted here.
     */
    authorActed(): void;
    methods: Record<string, RealmMethod>;
    dispose(): void;
};

// What plugins show from no view of theirs - the dialog an action opens - is drawn from one place
// in the workspace, where Studio's own dialogs get everything they read from around them.
const ambientLayers = new Map<object, React.ComponentType>();
const ambientListeners = new Set<() => void>();
let ambientSnapshot: ReadonlyArray<[object, React.ComponentType]> = [];
function ambientChanged(): void {
    ambientSnapshot = [...ambientLayers];
    for (const listener of [...ambientListeners]) {
        listener();
    }
}

function Nothing(): null {
    return null;
}

/**
 * Around what Studio draws for a plugin in a place that is not a panel's: the icon on a rail or a
 * bar, the dialogs opened from no view. Those places sit outside every panel's own boundary, so a
 * failure there would otherwise replace the whole window with the crash screen - and, coming from
 * something registered as the plugin loads, do it again each time the project is opened. Here the
 * one thing that failed is left out and the failure is recorded.
 */
function PluginDrawnBoundary({ label, children }: { label: string; children: React.ReactNode }) {
    const onError = React.useCallback((error: Error, info: { componentStack: string }): void => {
        reportRendererError({ source: "panel", label, error, componentStack: info.componentStack });
    }, [label]);
    return <ErrorBoundary fallback={Nothing} onError={onError}>{children}</ErrorBoundary>;
}

/** Mounted once in the workspace. Draws nothing until a plugin opens a dialog from an action. */
export function PluginAmbientLayers() {
    const layers = React.useSyncExternalStore(
        listener => {
            ambientListeners.add(listener);
            return () => ambientListeners.delete(listener);
        },
        () => ambientSnapshot,
    );
    return (
        <>
            {layers.map(([key, Layer], index) => (
                // One around each, so a plugin whose dialog failed takes down no other plugin's.
                <PluginDrawnBoundary key={ambientKeys.get(key) ?? index} label="plugin dialogs">
                    <Layer />
                </PluginDrawnBoundary>
            ))}
        </>
    );
}
const ambientKeys = new WeakMap<object, number>();
let nextAmbientKey = 1;

/** What a view's component hands the host so it can be reached from the channel. */
type ViewAttachment = {
    frame: HTMLIFrameElement;
    /** Where keys pressed in the view are repeated; see the `ui.views.key` method. */
    keys: HTMLElement;
    fail(message: string): void;
    /** Called with the view's stand-ins whenever they change. */
    showStandIns(standIns: StandInState[]): void;
    /** Called with the tooltip to draw beside the view, or null to take it down. */
    showTip(tip: ViewTip | null): void;
    /** The element one of the view's words fields is drawn in. */
    boxOf(standIn: number): HTMLElement | undefined;
};

/** A tooltip, and the frame whose coordinates its rectangle is in. */
type ViewTip = RealmViewTip & { frame: HTMLIFrameElement };

type ViewController = {
    readonly viewUrl: string;
    readonly pluginName: string | undefined;
    readonly disposed: boolean;
    attach(attachment: ViewAttachment): number;
    /** The same for what is shown from no view; its number is {@link REALM_AMBIENT_VIEW}. */
    attachAmbient(attachment: ViewAttachment): void;
    /** Tell the plugin what happened in one of a view's stand-ins. */
    emit(view: number, standIn: number, name: string, ...args: unknown[]): void;
    /** The frame a stand-in was opened from: the view's own, or that of the dialog it is inside. */
    frameOf(view: number, within: number | undefined): HTMLIFrameElement | undefined;
    registerDialog(view: number, standIn: number, target: StandInDialogTarget | null): void;
    loaded(view: number, frameName: string, component: RealmComponentRef, props: Record<string, unknown>, freeze: RealmViewFreeze): void;
    update(view: number, props: Record<string, unknown>): void;
    /** A hook: whether writing controls are off where the view is drawn, and the sentence for it. */
    useFreeze(): RealmViewFreeze;
    freeze(view: number, freeze: RealmViewFreeze): void;
    /** Marks what Studio draws in its page for this plugin; see `DRAWN_FOR_ATTRIBUTE`. */
    readonly drawnFor: string;
    detach(view: number): void;
};

function readAppearance(doc: Document): RealmViewAppearance {
    const root = doc.documentElement;
    return { className: root.className, style: root.style.cssText, lang: root.lang, tipDelay: getTooltipDelay() };
}

const TIP_SIDES = ["top", "bottom", "left", "right"] as const;

/** What a frame sent as a tooltip, as something safe to draw - or null when it is not one. */
export function sanitizeTip(raw: unknown): RealmViewTip | null {
    if (typeof raw !== "object" || raw === null) {
        return null;
    }
    const tip = raw as Record<string, unknown>;
    const rect = tip.rect as Record<string, unknown> | null | undefined;
    // One paragraph. Studio's bubble keeps the line breaks of its text, for Studio's own
    // tooltips; a plugin's would use them to stand a column of lines up the window.
    const text = typeof tip.text === "string" ? tip.text.replace(/\s+/g, " ").trim().slice(0, REALM_TIP_MAX_LENGTH) : "";
    const numbers = [rect?.x, rect?.y, rect?.width, rect?.height];
    if (!text || !numbers.every(value => typeof value === "number" && Number.isFinite(value))) {
        return null;
    }
    const [x, y, width, height] = numbers as number[];
    const shortcut = typeof tip.shortcut === "string" ? tip.shortcut.slice(0, 40) : "";
    return {
        rect: { x, y, width: Math.max(0, width), height: Math.max(0, height) },
        text,
        side: TIP_SIDES.find(side => side === tip.side) ?? "top",
        ...(shortcut ? { shortcut } : {}),
    };
}

/** The most of a plugin's tooltip that is drawn: what is past it is cut, not scrolled to. */
const TIP_MAX_HEIGHT = "8.5rem";

/**
 * The tooltip of a control inside a view, drawn by Studio: its own bubble, in its own page, placed
 * the way every other tooltip in the window is. The control's rectangle is held to the frame's, so
 * the bubble is always beside the view it speaks for and nowhere else in the window.
 *
 * Studio's own tooltips are drawn on the body, above everything. This one is drawn in the layer
 * a plugin's menus are - over the view, under Studio's dialogs and title bar - and to a height.
 */
function ViewTipBubble({ tip, onGone }: { tip: ViewTip; onGone(): void }) {
    const doc = tip.frame.ownerDocument;
    const layer = useGuestLayer(tip.frame);
    const bubbleRef = React.useRef<HTMLDivElement | null>(null);
    const [style, setStyle] = React.useState<React.CSSProperties | null>(null);

    React.useLayoutEffect(() => {
        const bubble = bubbleRef.current;
        const view = doc.defaultView;
        const rect = clampToFrame(tip.rect, tip.frame);
        if (!bubble || !view || !rect) {
            return;
        }
        const frame = tip.frame.getBoundingClientRect();
        const left = frame.left + rect.x;
        const top = frame.top + rect.y;
        const anchor = { left, top, right: left + rect.width, bottom: top + rect.height, width: rect.width, height: rect.height };
        const placed = placeTooltip(tip.side, anchor, bubble.getBoundingClientRect(), view.innerWidth, view.innerHeight);
        setStyle({ position: "fixed", top: Math.round(placed.top), left: Math.round(placed.left) });
    }, [doc, tip, layer]);

    // The view says when its tooltip goes. This is for when it does not: the pointer moving over
    // Studio's own page is the pointer no longer in the frame, whatever the frame goes on saying -
    // and a press, a key or a turn of the wheel there takes a tooltip down as it does Studio's own.
    React.useEffect(() => {
        doc.addEventListener("pointermove", onGone, { passive: true });
        doc.addEventListener("pointerdown", onGone, { passive: true, capture: true });
        doc.addEventListener("keydown", onGone, { passive: true, capture: true });
        doc.addEventListener("wheel", onGone, { passive: true, capture: true });
        return () => {
            doc.removeEventListener("pointermove", onGone);
            doc.removeEventListener("pointerdown", onGone, true);
            doc.removeEventListener("keydown", onGone, true);
            doc.removeEventListener("wheel", onGone, true);
        };
    }, [doc, onGone]);

    if (!layer) {
        return null;
    }
    return createPortal(
        <div
            ref={bubbleRef}
            role="tooltip"
            style={{ ...(style ?? { position: "fixed", top: 0, left: 0, visibility: "hidden" }), maxHeight: TIP_MAX_HEIGHT, overflow: "hidden" }}
            className={TOOLTIP_BUBBLE_CLASS}
        >
            {tip.text}
            {tip.shortcut ? <span className="ml-2 whitespace-nowrap text-fg-subtle tabular-nums">{tip.shortcut}</span> : null}
        </div>,
        layer,
    );
}

/** Props are plain data by the time they reach a view, so their text is their identity. */
function fingerprint(value: unknown): string {
    try {
        return JSON.stringify(value) ?? "";
    } catch {
        return String(Math.random());
    }
}

let nextFrameName = 1;

type FramedPluginViewProps = {
    controller: ViewController;
    component: RealmComponentRef;
    title: string;
    viewProps: Record<string, unknown>;
};

function FramedPluginView({ controller, component, title, viewProps }: FramedPluginViewProps) {
    const frameRef = React.useRef<HTMLIFrameElement | null>(null);
    const keysRef = React.useRef<HTMLSpanElement | null>(null);
    const [standIns, setStandIns] = React.useState<StandInState[]>([]);
    const boxes = React.useRef(new Map<number, HTMLElement>());
    const registerBox = React.useCallback((standIn: number, element: HTMLElement | null): void => {
        if (element) {
            boxes.current.set(standIn, element);
        } else {
            boxes.current.delete(standIn);
        }
    }, []);
    const [tip, setTip] = React.useState<ViewTip | null>(null);
    const hideTip = React.useCallback(() => setTip(null), []);
    const viewRef = React.useRef<number | null>(null);
    const mountedRef = React.useRef(false);
    const propsRef = React.useRef(viewProps);
    propsRef.current = viewProps;
    // Asked here, where the view sits in the window, so the answer is the one a panel of Studio's
    // own would get in this place.
    const { frozen, reason } = controller.useFreeze();
    const freezeRef = React.useRef<RealmViewFreeze>({ frozen, reason });
    freezeRef.current = { frozen, reason };
    const [failure, setFailure] = React.useState<string | null>(null);
    // How the plugin's frame finds this one among its siblings. Not a secret: a frame of another
    // origin can read neither the name nor anything behind it.
    const name = React.useMemo(() => `nls-plugin-view-${nextFrameName++}-${Math.random().toString(36).slice(2)}`, []);

    React.useLayoutEffect(() => {
        const frame = frameRef.current;
        const keys = keysRef.current;
        if (!frame || !keys || controller.disposed) {
            return undefined;
        }
        // The plugin draws into a frame it finds beside its own, in this window. An editor moved
        // to a window of its own is another document, where the plugin's frame has no sibling to
        // find. Nothing a plugin draws in can be moved out today - only the blueprint and interface
        // editors are, and neither holds a plugin's view - so this says what happened, in the
        // place the view would have been, if that ever stops being true.
        //
        // It is also the only thing between a plugin and a window that was never made ready for
        // one. The main process holds a workspace window's plugin frames to their own addresses,
        // keeps them off the network and off WebRTC, tells the page what the author does inside
        // them, and holds their scripts back from taking focus (`app.ts`, where the workspace
        // window is launched). A detached window is given none of that (`appWindow.ts`,
        // `did-create-window`). Whoever lets a view be drawn there gives that window every one
        // of them first; `detachedWindowGates.test.ts` fails until they have.
        if (frame.ownerDocument !== document) {
            setFailure("A plugin's view cannot be drawn in a window of its own");
            return undefined;
        }
        const view = controller.attach({ frame, keys, fail: setFailure, showStandIns: setStandIns, showTip: setTip, boxOf: standIn => boxes.current.get(standIn) });
        viewRef.current = view;
        // Every load, not only the first: a frame that React moved in the document loads again,
        // and the plugin has to render into the new document.
        const onLoad = (): void => {
            mountedRef.current = true;
            controller.loaded(view, name, component, propsRef.current, freezeRef.current);
        };
        frame.addEventListener("load", onLoad);
        // Set here, after the listener, so the load cannot be missed.
        frame.src = controller.viewUrl;
        return () => {
            frame.removeEventListener("load", onLoad);
            mountedRef.current = false;
            viewRef.current = null;
            setTip(null);
            controller.detach(view);
        };
    }, [controller, component, name]);

    const print = fingerprint(viewProps);
    React.useEffect(() => {
        if (viewRef.current !== null && mountedRef.current) {
            controller.update(viewRef.current, propsRef.current);
        }
    }, [controller, print]);

    React.useEffect(() => {
        if (viewRef.current !== null && mountedRef.current) {
            controller.freeze(viewRef.current, { frozen, reason });
        }
    }, [controller, frozen, reason]);

    // When a list goes away, the control Studio drew for it goes with the focus it held, and the
    // window is left with focus on nothing. Hand it back to the frame the list was opened from,
    // where it was before - unless the author has since put it somewhere of their own choosing.
    // Only lists: a dialog and a menu see to their own focus, as they do anywhere in Studio.
    const shown = React.useRef<StandInState[]>([]);
    React.useEffect(() => {
        const before = shown.current;
        shown.current = standIns;
        const gone = before.find(state =>
            (state.kind === "select" || state.kind === "combobox") && !standIns.some(now => now.id === state.id));
        const frame = gone && viewRef.current !== null ? controller.frameOf(viewRef.current, gone.within) : undefined;
        if (!frame?.isConnected) {
            return;
        }
        const doc = frame.ownerDocument;
        if (doc.activeElement === null || doc.activeElement === doc.body) {
            frame.focus();
        }
    }, [controller, standIns]);

    // A tooltip of a control inside a dialog's contents goes with the dialog: the document that
    // would have said the pointer left is gone, so nothing else will take the bubble down. Checked
    // after every draw, which is when a dialog's frame has just left the page.
    React.useEffect(() => {
        if (tip && !tip.frame.isConnected) {
            setTip(null);
        }
    });

    const emit = React.useCallback((standIn: number, name: string, ...args: unknown[]): void => {
        if (viewRef.current !== null) {
            controller.emit(viewRef.current, standIn, name, ...args);
        }
    }, [controller]);

    const registerDialog = React.useCallback((standIn: number, target: StandInDialogTarget | null): void => {
        if (viewRef.current !== null) {
            controller.registerDialog(viewRef.current, standIn, target);
        }
    }, [controller]);

    if (failure !== null) {
        // Handed to the boundary around this view, which shows what Studio shows for a panel of
        // its own that failed and offers to try again.
        throw new Error(failure);
    }
    return (
        <div className="relative h-full w-full">
            <iframe
                ref={frameRef}
                name={name}
                title={title}
                // No `allow-scripts`: this document runs nothing. `allow-same-origin` is what puts
                // it on the plugin's origin, where the plugin's own frame can reach it and nobody
                // else.
                sandbox="allow-same-origin"
                {...{ [DRAWN_FRAME_ATTRIBUTE]: "" }}
                className="block h-full w-full border-0"
            />
            {/* Never shown and never focused: only somewhere for a key pressed inside the view to
                be repeated from, as one typed into a text field. */}
            <span ref={keysRef} contentEditable="true" suppressContentEditableWarning hidden />
            {/* Studio's own components, over the places in the view the plugin asked for them.
                Siblings of the frame, so they scroll, hide and are covered exactly as it is. */}
            <StandInLayer
                standIns={standIns}
                origin={frameRef}
                emit={emit}
                viewUrl={controller.viewUrl}
                pluginName={controller.pluginName}
                registerDialog={registerDialog}
                registerBox={registerBox}
                drawnFor={controller.drawnFor}
            />
            {tip?.frame.isConnected ? <ViewTipBubble tip={tip} onGone={hideTip} /> : null}
        </div>
    );
}

/**
 * The image a plugin's icon is drawn through, or null for text that cannot be written as an
 * address. Worked out where the icon is accepted, not where it is drawn: text can be a string and
 * still not be encodable - half of a surrogate pair is enough - and finding that out while
 * drawing would fail the bar or the rail the icon sits on.
 */
function iconMask(svg: string): string | null {
    try {
        return `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`;
    } catch {
        return null;
    }
}

function PluginIcon({ image }: { image: string }) {
    // As a mask, so the icon takes the colour of the text around it the way Studio's own icons
    // do - and as an image, which neither runs script nor loads anything, rather than as markup
    // in Studio's page.
    return (
        <span
            aria-hidden="true"
            className="inline-block h-4 w-4 shrink-0"
            style={{
                backgroundColor: "currentColor",
                maskImage: image,
                maskRepeat: "no-repeat",
                maskPosition: "center",
                maskSize: "contain",
            }}
        />
    );
}

/**
 * What a plugin shows from no view, drawn where the whole workspace is around it.
 *
 * It has no frame of its own - a hidden, empty one stands where a view's would be, so that
 * everything written for a view's stand-ins holds here as it is.
 */
function AmbientLayer({ controller }: { controller: ViewController }) {
    const frameRef = React.useRef<HTMLIFrameElement | null>(null);
    const keysRef = React.useRef<HTMLSpanElement | null>(null);
    const [standIns, setStandIns] = React.useState<StandInState[]>([]);
    const { frozen, reason } = controller.useFreeze();

    React.useLayoutEffect(() => {
        const frame = frameRef.current;
        const keys = keysRef.current;
        if (!frame || !keys || controller.disposed) {
            return undefined;
        }
        controller.attachAmbient({
            frame,
            keys,
            fail: () => undefined,
            showStandIns: setStandIns,
            showTip: () => undefined,
            boxOf: () => undefined,
        });
        return () => controller.detach(REALM_AMBIENT_VIEW);
    }, [controller]);

    React.useEffect(() => {
        controller.freeze(REALM_AMBIENT_VIEW, { frozen, reason });
    }, [controller, frozen, reason]);

    const emit = React.useCallback((standIn: number, name: string, ...args: unknown[]): void => {
        controller.emit(REALM_AMBIENT_VIEW, standIn, name, ...args);
    }, [controller]);
    const registerDialog = React.useCallback((standIn: number, target: StandInDialogTarget | null): void => {
        controller.registerDialog(REALM_AMBIENT_VIEW, standIn, target);
    }, [controller]);

    return (
        <>
            <iframe ref={frameRef} hidden aria-hidden="true" tabIndex={-1} sandbox="" title="" />
            <span ref={keysRef} contentEditable="true" suppressContentEditableWarning hidden />
            <StandInLayer
                standIns={standIns}
                origin={frameRef}
                emit={emit}
                viewUrl={controller.viewUrl}
                pluginName={controller.pluginName}
                registerDialog={registerDialog}
                drawnFor={controller.drawnFor}
            />
        </>
    );
}

export type PluginViewHostOptions = {
    /** In place of Studio's own freeze hook, for where there is no workspace around the view. */
    useFreeze?: () => RealmViewFreeze;
    /** The plugin's name as its manifest gives it; what is shown of it is `standInOwner`'s to say. */
    pluginName?: string;
    /** The plugin's id, shown in place of a name that cannot be shown. */
    pluginId?: string;
    /** Told when the author presses, types or chooses something in what this plugin shows. */
    onAuthorAct?: () => void;
    /** In place of what the main process reports for this window. */
    input?: AuthorInput;
};

/**
 * What the author does in one of Studio's own components that is a choice of theirs: picking an
 * option, a row of a menu, the button that says yes. The rest a component reports - its size,
 * that it closed - happens with nobody having chosen anything; closing above all, which a plugin
 * brings about itself by taking its component away.
 */
const AUTHOR_CHOICES: ReadonlySet<string> = new Set(["change", "item", "confirm"]);

/** A frame of a plugin's that the author can press and type in: a view's, or a dialog's contents. */
type AuthorTarget = StandInDialogTarget & { dialog: boolean; standIn?: number };

/**
 * What opens in answer to something the author did, and so only just after they did it: a list,
 * a menu, a picker. A dialog is not among them - a plugin may have something to say unasked -
 * and neither is a words field, which is part of the view for as long as the view shows it.
 */
const POPUP_KINDS: ReadonlySet<string> = new Set(["select", "combobox", "contextMenu", "assetSelector"]);
/** What covers the window and takes focus when it opens. Counted over all of a plugin's views. */
const DIALOG_KINDS: ReadonlySet<string> = new Set(["dialog", "confirm", "alert"]);
/**
 * How long a list or a menu asked for with no press heard of waits for one. The press reaches
 * Studio from the main process and the asking from the plugin's frame, by different roads; the
 * press is nearly always first, and this is for when it is not.
 */
const POPUP_WAITS_MS = 300;

let nextDrawnFor = 1;

/** How long a key the main process saw stays to be asked for by the frame it was pressed in. */
const SEEN_KEY_MS = 1000;
/**
 * How long a key a frame asked for waits to be borne out. The two arrive by different roads -
 * one from the main process, one from the plugin's frame - and either may be first.
 */
const ASKED_KEY_MS = 300;
const SEEN_KEYS_KEPT = 32;
const ASKED_KEYS_KEPT = 8;

/** A key as a frame sent it, if it is one. */
function readKey(raw: unknown): RealmViewKey | null {
    if (typeof raw !== "object" || raw === null) {
        return null;
    }
    const key = raw as Record<string, unknown>;
    if (typeof key.key !== "string" || key.key.length === 0 || key.key.length > 32) {
        return null;
    }
    return {
        key: key.key,
        code: typeof key.code === "string" ? key.code.slice(0, 32) : "",
        ctrlKey: key.ctrlKey === true,
        shiftKey: key.shiftKey === true,
        altKey: key.altKey === true,
        metaKey: key.metaKey === true,
        repeat: key.repeat === true,
    };
}

/** Whether two reports are of the same key going down. Not `repeat`: the two ends count it apart. */
function sameKey(a: RealmViewKey, b: RealmViewKey): boolean {
    return a.key === b.key && a.code === b.code
        && a.ctrlKey === b.ctrlKey && a.shiftKey === b.shiftKey && a.altKey === b.altKey && a.metaKey === b.metaKey;
}

/** Whether the pointer is inside a frame. Only the page knows, and no frame can change the answer. */
function isUnderPointer(frame: HTMLIFrameElement): boolean {
    return frame.isConnected && frame.matches(":hover");
}

function useWorkspaceFreezeForView(): RealmViewFreeze {
    const guard = useFreezeGuard();
    return { frozen: guard.frozen, reason: guard.reason };
}

export function createPluginViewHost(
    endpoint: RealmEndpoint,
    viewUrl: string,
    options: PluginViewHostOptions = {},
): PluginViewHost {
    const drawnFor = `plugin-${nextDrawnFor++}`;
    const budget = createStandInBudget();
    /** Lists and menus asked for with no press or key heard of yet; see {@link POPUP_WAITS_MS}. */
    const parked = new Map<number, { raw: unknown; timer: ReturnType<typeof setTimeout> }>();
    /** The author used something of the plugin's, as Studio saw for itself. */
    const credit = (): void => {
        budget.acted();
        options.onAuthorAct?.();
        showParked();
    };
    const entries = new Map<number, ViewAttachment & {
        standIns: Map<number, StandInState>;
        dialogs: Map<number, StandInDialogTarget>;
        /**
         * Stand-ins that have been closed. The plugin numbers each opening afresh, so a request
         * to show one of these is always a late one, sent before the plugin heard it had closed.
         */
        closed: Set<number>;
    }>();
    /** On what terms each dialog that is up was opened; see `standInBudget.ts`. */
    const dialogTerms = new Map<number, DialogTerms>();
    /** Dialogs the author answered or worked in, as opposed to closing them unread. */
    const engaged = new Set<number>();
    /** A stand-in is no longer drawn: what was counted for it is settled. */
    const released = (standIn: number): void => {
        const terms = dialogTerms.get(standIn);
        if (terms) {
            dialogTerms.delete(standIn);
            budget.dialogClosed(terms, engaged.has(standIn));
        }
        engaged.delete(standIn);
    };
    const forget = (entry: { standIns: Map<number, StandInState>; closed: Set<number>; showStandIns(list: StandInState[]): void }, standIn: number): void => {
        if (entry.closed.size > 512) {
            entry.closed.clear();
        }
        entry.closed.add(standIn);
        let changed = entry.standIns.delete(standIn);
        released(standIn);
        // What was opened from inside a dialog goes with the dialog.
        for (const [id, state] of entry.standIns) {
            if (state.within === standIn) {
                entry.closed.add(id);
                entry.standIns.delete(id);
                released(id);
                changed = true;
            }
        }
        if (changed) {
            entry.showStandIns([...entry.standIns.values()]);
        }
    };
    const wrappers = new Map<string, ViewWrapper>();
    /** Every component made for a view of this plugin's; see `draws`. */
    const made = new WeakSet<object>();
    let nextView = 1;
    let disposed = false;
    let observer: MutationObserver | null = null;
    let appearanceOf: Document | null = null;
    // The delay is a preference Studio's own tooltips read from memory; a frame has to be told.
    const stopFollowingDelay = onTooltipDelayChange(() => {
        if (appearanceOf && !endpoint.closed) {
            endpoint.send(REALM_VIEW_APPEARANCE, readAppearance(appearanceOf));
        }
    });

    /** Accent, font, motion preference and language all land on the root element; follow it. */
    const followAppearance = (doc: Document): void => {
        appearanceOf = doc;
        if (observer || typeof MutationObserver === "undefined") {
            return;
        }
        observer = new MutationObserver(() => {
            if (!endpoint.closed) {
                endpoint.send(REALM_VIEW_APPEARANCE, readAppearance(doc));
            }
        });
        observer.observe(doc.documentElement, { attributes: true, attributeFilter: ["class", "style", "lang"] });
    };

    const controller: ViewController = {
        viewUrl,
        get disposed() {
            return disposed;
        },
        attach: attachment => {
            const view = nextView++;
            entries.set(view, { ...attachment, standIns: new Map(), dialogs: new Map(), closed: new Set() });
            return view;
        },
        attachAmbient: attachment => {
            entries.set(REALM_AMBIENT_VIEW, { ...attachment, standIns: new Map(), dialogs: new Map(), closed: new Set() });
        },
        emit: (view, standIn, name, ...args) => {
            // Only about a stand-in that is up. Studio's menu, for one, reports closing by every
            // route it closed by - the row that was pressed, and focus having moved to press it.
            const entry = entries.get(view);
            if (!entry?.standIns.has(standIn)) {
                return;
            }
            if (endpoint.closed) {
                // The plugin is gone and cannot be told. What the author closes still closes.
                if (name === "close") {
                    forget(entry, standIn);
                }
                return;
            }
            if (AUTHOR_CHOICES.has(name)) {
                engaged.add(standIn);
            }
            // Only what they chose in a component that is there to be chosen from. A words field
            // reports every change to what it holds, its own tidying of it included. And not in a
            // dialog nobody asked for: that opens under whatever the author was doing, a key
            // meant for something else included, and whatever answers it has chosen nothing.
            if (AUTHOR_CHOICES.has(name)
                && entry.standIns.get(standIn)?.kind !== "wordsField"
                && dialogTerms.get(standIn) !== "unasked") {
                credit();
            }
            endpoint.send(REALM_STANDIN_EVENT, standIn, name, args);
            // Closing is Studio's to do, and it is done now: the plugin is told, not asked.
            // A list or a menu left up would sit closed over the plugin's own control. A dialog
            // left up is worse - it covers the window, the Plugins panel included, so a plugin
            // that never answered would leave the author no way out but to quit. A plugin's own
            // dialog in its own panel may refuse to close; one drawn over Studio may not.
            if (name === "close") {
                forget(entry, standIn);
            }
        },
        frameOf: (view, within) => {
            const entry = entries.get(view);
            return within === undefined ? entry?.frame : entry?.dialogs.get(within)?.frame;
        },
        registerDialog: (view, standIn, target) => {
            const dialogs = entries.get(view)?.dialogs;
            if (target) {
                dialogs?.set(standIn, target);
            } else {
                dialogs?.delete(standIn);
            }
        },
        pluginName: standInOwner(options.pluginName, options.pluginId),
        useFreeze: options.useFreeze ?? useWorkspaceFreezeForView,
        freeze: (view, freeze) => {
            if (entries.has(view) && !endpoint.closed) {
                endpoint.send(REALM_VIEW_FREEZE, view, freeze);
            }
        },
        drawnFor,
        loaded: (view, frameName, component, props, freeze) => {
            const entry = entries.get(view);
            if (!entry || endpoint.closed) {
                return;
            }
            const doc = entry.frame.ownerDocument;
            followAppearance(doc);
            const request: RealmViewMount = { view, frame: frameName, component, props, appearance: readAppearance(doc), freeze };
            endpoint.call(REALM_VIEW_MOUNT, request).catch(error => {
                entries.get(view)?.fail(error instanceof Error ? error.message : String(error));
            });
        },
        update: (view, props) => {
            if (entries.has(view) && !endpoint.closed) {
                endpoint.send(REALM_VIEW_UPDATE, view, props);
            }
        },
        detach: view => {
            for (const standIn of entries.get(view)?.standIns.keys() ?? []) {
                released(standIn);
            }
            if (entries.delete(view) && !endpoint.closed) {
                endpoint.send(REALM_VIEW_UNMOUNT, view);
            }
        },
    };

    const icon = (raw: unknown): React.ReactNode => {
        const svg = typeof raw === "object" && raw !== null ? (raw as { svg?: unknown }).svg : undefined;
        if (typeof svg !== "string" || svg.length > REALM_ICON_MAX_LENGTH || !/^<svg[\s>]/.test(svg)) {
            return undefined;
        }
        const image = iconMask(svg);
        if (image === null) {
            return undefined;
        }
        return (
            <PluginDrawnBoundary label="plugin icon">
                <PluginIcon image={image} />
            </PluginDrawnBoundary>
        );
    };

    /**
     * Whether focus is in this frame right now: Studio's window has it, and within the window the
     * frame does. Not whether the author put it there - a frame can take focus for itself, with
     * nobody having pressed anything (measured on Electron 38) - so this says where a key the
     * author pressed went, and nothing about whether they meant it for the plugin.
     */
    const holdsFocus = (frame: HTMLIFrameElement): boolean => {
        const doc = frame.ownerDocument;
        return frame.isConnected && doc.hasFocus() && doc.activeElement === frame;
    };

    /** Every frame of this plugin's the author can reach. What is shown from no view has none of its own. */
    const authorTargets = (): AuthorTarget[] => {
        const targets: AuthorTarget[] = [];
        for (const [view, entry] of entries) {
            if (view !== REALM_AMBIENT_VIEW) {
                targets.push({ frame: entry.frame, keys: entry.keys, dialog: false });
            }
            for (const [standIn, dialog] of entry.dialogs) {
                targets.push({ ...dialog, dialog: true, standIn });
            }
        }
        return targets;
    };

    /**
     * The frame of this plugin's that holds focus because the author put it there: they pressed
     * inside it, came to it with Tab, or Studio gave it back after a list of the frame's closed.
     * A key typed there is the author using the plugin. A key typed in a frame that took focus
     * for itself is the author typing at whatever they were working on - the plugin hears it, as
     * the browser has it, and is owed nothing for it.
     */
    let focusGivenTo: HTMLIFrameElement | null = null;
    const input = options.input ?? windowAuthorInput();
    // A press inside a frame never reaches this page; the main process says there was one, and
    // which frame the pointer is in is this page's own to know.
    /** Whether the pointer is on something Studio drew in its own page for this plugin. */
    const pointerIsOnOwnDrawing = (): boolean => {
        const doc = authorTargets()[0]?.frame.ownerDocument;
        return doc !== undefined
            && [...doc.querySelectorAll(`[${DRAWN_FOR_ATTRIBUTE}="${drawnFor}"]`)].some(drawn => drawn.matches(":hover"));
    };
    const stopPresses = input.onPress(() => {
        if (disposed) {
            return;
        }
        const pressed = authorTargets().find(target => isUnderPointer(target.frame));
        if (!pressed) {
            // The author has gone to work somewhere else - unless what they pressed is the list
            // or the menu Studio drew for the frame they were in, which is still them using it.
            if (!pointerIsOnOwnDrawing()) {
                focusGivenTo = null;
            }
            return;
        }
        focusGivenTo = pressed.frame;
        if (pressed.standIn !== undefined) {
            engaged.add(pressed.standIn);
        }
        credit();
        // A menu or a popover left open in this page would stay open over the frame. Repeat the
        // press on the frame itself, where everything that closes on a press elsewhere is
        // listening.
        const frame = pressed.frame;
        if (typeof PointerEvent === "function") {
            frame.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }));
        }
        frame.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
        // And a click, for a view's own frame: it is by a click inside it that a dock or an
        // editor group learns the author is working there - which is what `focus.area` answers
        // in a `when`, and what decides which shortcuts are live. Without it a plugin's panel
        // could be typed in and never be the focused one.
        if (!pressed.dialog) {
            frame.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0 }));
        }
    });
    /** Keys the main process saw go down inside one of this plugin's frames, not yet asked for. */
    let seenKeys: Array<{ frame: HTMLIFrameElement; key: RealmViewKey; at: number }> = [];
    /** Keys the plugin's frame asked to have repeated, which nothing has borne out yet. */
    let askedKeys: Array<StandInDialogTarget & { key: RealmViewKey; at: number }> = [];
    /**
     * Repeat in this page each key that was both seen by the main process and asked for by the
     * frame it was pressed in - once, and as the main process saw it.
     *
     * A key pressed inside a frame never reaches this page. Repeated here it closes the dialog or
     * menu it was pressed over and reaches Studio's shortcuts - from an element that reads as a
     * text field, so only the shortcuts Studio allows while typing can fire.
     */
    const settleKeys = (): void => {
        const now = Date.now();
        seenKeys = seenKeys.filter(seen => now - seen.at <= SEEN_KEY_MS).slice(-SEEN_KEYS_KEPT);
        askedKeys = askedKeys.filter(asked => now - asked.at <= ASKED_KEY_MS).slice(-ASKED_KEYS_KEPT);
        for (const asked of [...askedKeys]) {
            const seen = seenKeys.find(candidate => candidate.frame === asked.frame && sameKey(candidate.key, asked.key));
            if (!seen) {
                continue;
            }
            seenKeys.splice(seenKeys.indexOf(seen), 1);
            askedKeys.splice(askedKeys.indexOf(asked), 1);
            if (!holdsFocus(asked.frame)) {
                continue;
            }
            const KeyEvent = asked.keys.ownerDocument.defaultView?.KeyboardEvent ?? KeyboardEvent;
            asked.keys.dispatchEvent(new KeyEvent("keydown", { ...seen.key, bubbles: true, cancelable: true }));
        }
    };
    /** Whether a context menu of this plugin's is up: the one time the keys that walk a menu cross. */
    const menuIsUp = (): boolean => {
        for (const entry of entries.values()) {
            for (const state of entry.standIns.values()) {
                if (state.kind === "contextMenu") {
                    return true;
                }
            }
        }
        return false;
    };
    const stopKeys = input.onKey(key => {
        const typedIn = disposed ? undefined : authorTargets().find(target => holdsFocus(target.frame));
        if (!typedIn) {
            return;
        }
        if (typedIn.frame === focusGivenTo) {
            credit();
        }
        seenKeys.push({ frame: typedIn.frame, key, at: Date.now() });
        settleKeys();
    });
    const stopTabs = input.onTab(() => {
        const entered = disposed ? undefined : authorTargets().find(target => holdsFocus(target.frame));
        if (entered) {
            focusGivenTo = entered.frame;
        }
    });

    const Ambient = (): React.ReactElement | null => (controller.disposed ? null : <AmbientLayer controller={controller} />);
    ambientKeys.set(controller, nextAmbientKey++);
    ambientLayers.set(controller, Ambient);
    ambientChanged();

    /** Take a stand-in that was not drawn off the plugin's hands: it is told it closed. */
    const turnAway = (entry: { closed: Set<number> }, standIn: number): void => {
        entry.closed.add(standIn);
        if (!endpoint.closed) {
            endpoint.send(REALM_STANDIN_EVENT, standIn, "close", []);
        }
    };
    /**
     * Hold a request for a moment: the press that asked for it may be on its way here by the
     * other road. Shown when the press arrives; when none does, a list is told it closed and a
     * dialog is taken for the plugin's own idea. False when there is no room to hold it.
     */
    function park(standIn: number, raw: unknown): boolean {
        const waiting = parked.get(standIn);
        if (waiting) {
            // The same one again, with what it says now.
            waiting.raw = raw;
            return true;
        }
        if (parked.size >= REALM_STANDINS_PER_VIEW) {
            return false;
        }
        parked.set(standIn, {
            raw,
            timer: setTimeout(() => {
                const late = parked.get(standIn);
                parked.delete(standIn);
                if (!late || disposed) {
                    return;
                }
                try {
                    show(late.raw, true);
                } catch {
                    // Turned away, and told so.
                }
            }, POPUP_WAITS_MS),
        });
        return true;
    }
    function showParked(): void {
        for (const [standIn, waiting] of [...parked]) {
            clearTimeout(waiting.timer);
            parked.delete(standIn);
            try {
                show(waiting.raw, true);
            } catch {
                // Said once already, when it was first asked for.
            }
        }
    }
    function show(raw: unknown, waited: boolean): void {
        const { view, state } = sanitizeStandIn(raw, icon);
        const entry = entries.get(view);
        if (disposed || !entry || entry.closed.has(state.id)) {
            return;
        }
        // From no view there is no place in the window that is the plugin's to draw at.
        if (view === REALM_AMBIENT_VIEW && state.within === undefined && !REALM_AMBIENT_KINDS.includes(state.kind)) {
            throw new Error("Outside a view a plugin can only open a dialog");
        }
        const up = entry.standIns.get(state.id);
        if (up && up.kind !== state.kind) {
            // What is counted, and what the author was shown, is the kind it was opened as.
            throw new Error("A component Studio is drawing for a plugin cannot become another kind of component");
        }
        if (!up) {
            const fields = state.kind === "wordsField";
            const count = [...entry.standIns.values()].filter(other => (other.kind === "wordsField") === fields).length;
            if (count >= (fields ? REALM_WORDS_FIELDS_PER_VIEW : REALM_STANDINS_PER_VIEW)) {
                throw new Error("A view has more components open over the window than Studio draws for a plugin");
            }
            if (POPUP_KINDS.has(state.kind) && !budget.takePopup()) {
                if (!waited && park(state.id, raw)) {
                    return;
                }
                turnAway(entry, state.id);
                throw new Error("A list, a menu or a picker opens only just after the author pressed or typed something of the plugin's");
            }
            if (DIALOG_KINDS.has(state.kind)) {
                let dialogsUp = 0;
                for (const other of entries.values()) {
                    for (const shown of other.standIns.values()) {
                        dialogsUp += DIALOG_KINDS.has(shown.kind) ? 1 : 0;
                    }
                }
                if (dialogsUp >= REALM_DIALOGS_AT_ONCE) {
                    turnAway(entry, state.id);
                    throw new Error("A plugin has more dialogs open than Studio draws for it");
                }
                const terms = budget.takeDialog(waited);
                if (terms === null) {
                    if (!waited && park(state.id, raw)) {
                        return;
                    }
                    turnAway(entry, state.id);
                    throw new Error("A dialog the author did not ask for opens one at a time, and not straight after they closed the last");
                }
                dialogTerms.set(state.id, terms);
            }
        }
        const origin = state.within === undefined ? entry.frame : entry.dialogs.get(state.within)?.frame;
        if (!origin) {
            // Opened from inside a dialog that is not up: there is no frame to say where it goes.
            turnAway(entry, state.id);
            throw new Error("A component opened from inside a dialog is drawn only while that dialog is up");
        }
        // From no view there is no rectangle that is the plugin's: what it opens is centred.
        const placeless = view === REALM_AMBIENT_VIEW && state.within === undefined;
        entry.standIns.set(state.id, state.kind === "wordsField"
            // It sits where the view says, scrolled half out of the frame included; what
            // is held to the frame is the part of it that is drawn.
            ? { ...state, clip: clampToFrame(state.clip ?? state.rect, origin) ?? { x: 0, y: 0, width: 0, height: 0 } }
            : {
                ...state,
                rect: placeless ? null : clampToFrame(state.rect, origin),
                // Studio's own to say, and said each time: what the plugin sent says nothing of it.
                ...(DIALOG_KINDS.has(state.kind) ? { asked: dialogTerms.get(state.id) === "asked" } : {}),
            });
        entry.showStandIns([...entry.standIns.values()]);
    }

    return {
        component: (ref, label, place) => {
            if (typeof ref !== "number" || !Number.isInteger(ref) || ref <= 0) {
                throw new Error("A view must name the component the plugin holds for it");
            }
            // A plugin may use one component for a panel and for any number of tabs; each is a
            // view of its own, told apart by where it was registered and not by what it is called.
            // What it is called can change while it is up - a title follows the editor language -
            // and a component made anew for the new words would be another view to React: the one
            // on screen taken down, with whatever the author had open and scrolled to in it.
            const key = JSON.stringify([place, ref]);
            const known = wrappers.get(key);
            if (known) {
                if (known.label !== label) {
                    known.label = label;
                    for (const renamed of [...known.renamed]) {
                        renamed();
                    }
                }
                return known.View;
            }
            const renamed = new Set<() => void>();
            const onRenamed = (listener: () => void): (() => void) => {
                renamed.add(listener);
                return () => void renamed.delete(listener);
            };
            const FramedView: ViewComponent = props => {
                // Named, to the author and to a screen reader, by what it was last registered as.
                const title = React.useSyncExternalStore(onRenamed, () => wrapper.label);
                return controller.disposed ? null : (
                    <WorkspacePanelErrorBoundary regionLabel={title} isolationKey={`plugin-view:${ref}`}>
                        <FramedPluginView
                            controller={controller}
                            component={ref}
                            title={title}
                            viewProps={props as Record<string, unknown>}
                        />
                    </WorkspacePanelErrorBoundary>
                );
            };
            const wrapper: ViewWrapper = { View: FramedView, label, renamed };
            wrappers.set(key, wrapper);
            made.add(FramedView);
            return FramedView;
        },
        draws: component => typeof component === "function" && made.has(component),
        icon,
        fallbackIcon: () => <Puzzle className="w-4 h-4" />,
        authorActed: () => {
            budget.acted();
            showParked();
        },
        methods: {
            [REALM_VIEW_FAILED]: (view: unknown, message: unknown) => {
                const text = String(message ?? "").slice(0, REALM_NOTIFICATION_MAX_LENGTH);
                entries.get(view as number)?.fail(text || "The view could not be drawn");
            },
            [REALM_VIEW_TIP]: (view: unknown, raw: unknown, standIn?: unknown) => {
                const entry = entries.get(view as number);
                if (!entry) {
                    return;
                }
                const frame = typeof standIn === "number" ? entry.dialogs.get(standIn)?.frame : entry.frame;
                const tip = sanitizeTip(raw);
                // This page hears nothing of a pointer inside a frame, but it does know which of
                // its frames the pointer is in: a tooltip is drawn for the view the pointer is
                // really over, and for no other - not for one the author is nowhere near, however
                // often it asks. The rest bounds what is drawn: beside that view and nowhere else,
                // in words alone, and gone the moment the pointer moves over Studio's own page.
                if (!tip || !frame || !isUnderPointer(frame) || frame.getClientRects().length === 0) {
                    entry.showTip(null);
                    return;
                }
                entry.showTip({ ...tip, frame });
            },
            [REALM_VIEW_KEY]: (view: unknown, raw: unknown, standIn?: unknown) => {
                // The frame asks; what is repeated is decided in `settleKeys`. See `RealmViewKey`.
                const entry = entries.get(view as number);
                const target = typeof standIn === "number"
                    ? entry?.dialogs.get(standIn)
                    : entry && view !== REALM_AMBIENT_VIEW ? { frame: entry.frame, keys: entry.keys } : undefined;
                const key = readKey(raw);
                // Asked of what arrives as it was of what was sent: the frame's own filter is the
                // plugin's to run or not.
                if (!target || !key || !(isStudioKey(key) || (REALM_MENU_KEYS.has(key.key) && menuIsUp()))) {
                    return;
                }
                askedKeys.push({ ...target, key, at: Date.now() });
                settleKeys();
            },
            [REALM_STANDIN_SHOW]: (raw: unknown) => show(raw, false),
            [REALM_STANDIN_HIDE]: (view: unknown, standIn: unknown) => {
                const entry = entries.get(view as number);
                if (!entry || typeof standIn !== "number") {
                    return;
                }
                const waiting = parked.get(standIn);
                if (waiting) {
                    clearTimeout(waiting.timer);
                    parked.delete(standIn);
                }
                // A words field goes when the view stops showing it - scrolled away, its row
                // folded. Words being typed in it at that moment are handed over first, the way
                // leaving the box hands them over: focus is taken out of it while it is still up.
                if (entry.standIns.get(standIn)?.kind === "wordsField") {
                    const box = entry.boxOf(standIn);
                    const active = box?.ownerDocument.activeElement;
                    if (box && active && box.contains(active)) {
                        (active as HTMLElement).blur?.();
                    }
                }
                forget(entry, standIn);
            },
        },
        dispose: () => {
            disposed = true;
            ambientLayers.delete(controller);
            ambientChanged();
            observer?.disconnect();
            observer = null;
            appearanceOf = null;
            stopFollowingDelay();
            stopPresses();
            stopKeys();
            stopTabs();
            focusGivenTo = null;
            seenKeys = [];
            askedKeys = [];
            for (const waiting of parked.values()) {
                clearTimeout(waiting.timer);
            }
            parked.clear();
            for (const entry of entries.values()) {
                entry.showTip(null);
            }
            entries.clear();
        },
    };
}
