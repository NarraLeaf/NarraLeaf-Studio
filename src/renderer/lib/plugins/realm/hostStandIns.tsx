/**
 * Studio's end of the stand-ins: its own select, combobox, context menu, dialogs, asset picker and
 * words field, drawn in Studio's page at the place in a plugin's view the plugin named.
 *
 * Everything drawn here is Studio's component with Studio's behaviour - focus, Escape, the layer
 * it paints on. The plugin supplies only what the component says: words, values, icons as images.
 * {@link sanitizeStandIn} is where that is checked; nothing a plugin sent is rendered as markup,
 * used as a class name, or passed to a component as anything but the plain value it should be.
 *
 * What the author does in a stand-in is reported back by name (`emit`), never by calling a
 * function the plugin passed.
 */

import React from "react";
import { ContextMenu, type ContextMenuDef } from "@/lib/components/elements/ContextMenu";
import { AlertModal, ConfirmModal, Modal } from "@/lib/components/elements/Modal";
import { Combobox, Select, type SelectOption } from "@/lib/components/elements/Select";
import { FLOATING_TAB_END_ATTRIBUTE, focusFirstInLayer } from "@/lib/components/layout/floatingLayer";
import { FloatingPortalTarget } from "@/lib/components/layout/floatingPortalTarget";
import { mountLayerOver } from "@/lib/components/layout/windowOverlayHost";
import { WordsSourceField } from "@/lib/ui-editor/widget-modules/shared/text/WordsSourceField";
import { AssetType } from "@/lib/workspace/services/assets/assetTypes";
import { APP_DISPLAY_NAME } from "@shared/constants/app";
import { MODEL_FAMILIES, type ModelFamily } from "@shared/utils/modelImportScan";
import type { TranslationKey } from "@shared/i18n";
import {
    REALM_NOTIFICATION_MAX_LENGTH,
    REALM_STANDIN_KINDS,
    REALM_STANDIN_MAX_ITEMS,
    type RealmRect,
    type RealmStandInKind,
} from "./protocol";
import { FRAME_FOCUS_AT_WILL } from "./frameFocus";

type SelectStandInProps = {
    options: SelectOption[];
    value?: string | number;
    placeholder?: string;
    disabled: boolean;
    size: "sm" | "md" | "lg";
    variant: "default" | "ghost" | "error" | "success";
    multiple: boolean;
    menuPlacement: "auto" | "above" | "below";
    ariaLabel?: string;
    inspectOnly: boolean;
    readOnly: boolean;
    filterOptions: boolean;
};

type MenuStandInProps = {
    items: MenuRow[];
    position: { x: number; y: number };
    anchorRect?: { left: number; top: number; width: number; height: number };
    iconsEnabled: boolean;
};

type MenuRow =
    | { separator: true; id: string }
    | {
        id: string;
        label: string;
        disabled?: boolean;
        tooltip?: string;
        shortcut?: string;
        icon?: React.ReactNode;
        submenuIconsEnabled?: boolean;
        submenu?: MenuRow[];
    };

type AssetStandInProps = {
    assetType: AssetType;
    multiple: boolean;
    selectedIds: string[];
    title?: string;
    modelFamily?: ModelFamily;
};

type MessageStandInProps = {
    title?: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    variant: "primary" | "danger";
    isLoading: boolean;
};

type DialogStandInProps = {
    title?: string;
    size: "sm" | "md" | "lg" | "xl";
    closeOnOverlayClick: boolean;
    contentHeight: number;
};

type WordsStandInProps = {
    text: string;
    key: string | null;
    multiline: boolean;
    disabled: boolean;
    draftResetKey: string;
};

export type StandInState = {
    id: number;
    kind: RealmStandInKind;
    rect: RealmRect | null;
    /** The part of `rect` the view shows, for a stand-in that sits in the view's flow. */
    clip?: RealmRect;
    within?: number;
    /**
     * For a dialog: whether it opened in answer to something the author did. Studio's to say -
     * `hostViews.tsx` sets it from what it counted - and never read from what a plugin sent.
     */
    asked?: boolean;
    props: SelectStandInProps | MenuStandInProps | AssetStandInProps | MessageStandInProps | DialogStandInProps | WordsStandInProps;
};

// --- what a plugin sent, checked ----------------------------------------------------------------

const MAX_TEXT = 500;
/** What a select option stands for, which is a key or an id and not a document. */
const MAX_VALUE = 4000;
/** Words a player reads may be a paragraph; still not unbounded. */
const MAX_WORDS = 10_000;
const MAX_COORDINATE = 100_000;
const MENU_DEPTH = 4;

function record(value: unknown, what: string): Record<string, unknown> {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        throw new Error(`${what} must be an object`);
    }
    return value as Record<string, unknown>;
}

function text(value: unknown, max = MAX_TEXT): string | undefined {
    return typeof value === "string" ? value.slice(0, max) : undefined;
}

function number(value: unknown, fallback = 0): number {
    return typeof value === "number" && Number.isFinite(value)
        ? Math.max(-MAX_COORDINATE, Math.min(MAX_COORDINATE, value))
        : fallback;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
    return allowed.includes(value as T) ? (value as T) : fallback;
}

function list(value: unknown, what: string): unknown[] {
    if (!Array.isArray(value)) {
        throw new Error(`${what} must be a list`);
    }
    if (value.length > REALM_STANDIN_MAX_ITEMS) {
        throw new Error(`${what} has more entries than Studio draws for a plugin`);
    }
    return value;
}

type IconReader = (raw: unknown) => React.ReactNode;

/**
 * How much icon markup one list or menu is drawn with, all of its rows together. A few hundred
 * different icons as Studio's own are drawn; what is past it goes without.
 */
export const REALM_STANDIN_ICONS_MAX_LENGTH = 256 * 1024;

/**
 * Reads the icons of one stand-in. An icon that many rows carry - every one a folder - is drawn from
 * one image and counted once.
 */
function iconsOf(icon: IconReader): IconReader {
    const drawn = new Map<string, React.ReactNode>();
    let left = REALM_STANDIN_ICONS_MAX_LENGTH;
    return raw => {
        const svg = typeof raw === "object" && raw !== null ? (raw as { svg?: unknown }).svg : undefined;
        if (typeof svg !== "string") {
            return undefined;
        }
        if (!drawn.has(svg)) {
            if (svg.length > left) {
                return undefined;
            }
            left -= svg.length;
            drawn.set(svg, icon(raw));
        }
        return drawn.get(svg);
    };
}

function selectProps(raw: Record<string, unknown>, icon: IconReader): SelectStandInProps {
    const value = typeof raw.value === "string" || typeof raw.value === "number" ? raw.value : undefined;
    return {
        options: list(raw.options, "A select's options").map(entry => {
            const option = record(entry, "A select option");
            if (typeof option.value !== "string" && typeof option.value !== "number") {
                throw new Error("A select option's value must be a string or a number");
            }
            // Not cut to a length, as words are: it is handed back as the plugin's own answer.
            if (typeof option.value === "string" && option.value.length > MAX_VALUE) {
                throw new Error("A select option's value is longer than Studio carries for a plugin; give it a key and look the rest up");
            }
            return {
                value: option.value,
                label: text(option.label, ROW_TEXT),
                labelKey: text(option.labelKey) as TranslationKey | undefined,
                secondaryLabel: text(option.secondaryLabel, ROW_TEXT),
                disabled: option.disabled === true,
                icon: icon(option.icon),
            };
        }),
        value,
        placeholder: text(raw.placeholder),
        disabled: raw.disabled === true,
        size: oneOf(raw.size, ["sm", "md", "lg"] as const, "md"),
        variant: oneOf(raw.variant, ["default", "ghost", "error", "success"] as const, "default"),
        multiple: raw.multiple === true,
        menuPlacement: oneOf(raw.menuPlacement, ["auto", "above", "below"] as const, "auto"),
        ariaLabel: text(raw.ariaLabel),
        inspectOnly: raw.inspectOnly === true,
        readOnly: raw.readOnly === true,
        filterOptions: raw.filterOptions !== false,
    };
}

/** How many rows a plugin's context menu has, its submenus' included. */
export const REALM_MENU_MAX_ROWS = 500;
/** How long the words of one row are, and of one option of a list. */
const ROW_TEXT = 120;
/** The widest a plugin's list opens, in pixels, when its options are wider than its control. */
const LIST_MAX_WIDTH_PX = 480;

function menuRows(raw: unknown, icon: IconReader, depth: number, budget: { left: number }): MenuRow[] {
    if (depth > MENU_DEPTH) {
        throw new Error("A context menu nests deeper than Studio draws for a plugin");
    }
    return list(raw, "A context menu's items").map(entry => {
        const row = record(entry, "A context menu item");
        budget.left -= 1;
        if (budget.left < 0) {
            throw new Error("A context menu has more rows than Studio draws for a plugin");
        }
        const id = text(row.id);
        if (id === undefined) {
            throw new Error("A context menu item needs an id");
        }
        if (row.separator === true) {
            return { separator: true as const, id };
        }
        return {
            id,
            label: text(row.label, ROW_TEXT) ?? "",
            disabled: row.disabled === true,
            // One paragraph: Studio's tooltips keep the line breaks of their text, and a row's
            // tooltip is not somewhere for a plugin to stack lines up the window.
            tooltip: text(row.tooltip)?.replace(/\s+/g, " "),
            shortcut: text(row.shortcut, 40),
            icon: icon(row.icon),
            submenuIconsEnabled: row.submenuIconsEnabled === true,
            ...(row.submenu !== undefined ? { submenu: menuRows(row.submenu, icon, depth + 1, budget) } : {}),
        };
    });
}

function menuProps(raw: Record<string, unknown>, icon: IconReader): MenuStandInProps {
    const position = record(raw.position, "A context menu's position");
    const anchor = raw.anchorRect === undefined || raw.anchorRect === null ? null : record(raw.anchorRect, "A context menu's anchor");
    return {
        items: menuRows(raw.items, icon, 1, { left: REALM_MENU_MAX_ROWS }),
        position: { x: number(position.x), y: number(position.y) },
        anchorRect: anchor
            ? { left: number(anchor.left), top: number(anchor.top), width: Math.max(0, number(anchor.width)), height: Math.max(0, number(anchor.height)) }
            : undefined,
        iconsEnabled: raw.iconsEnabled === true,
    };
}

function assetProps(raw: Record<string, unknown>): AssetStandInProps {
    const types = Object.values(AssetType) as string[];
    if (!types.includes(raw.assetType as string)) {
        throw new Error("The asset picker was asked for a kind of asset Studio does not have");
    }
    return {
        assetType: raw.assetType as AssetType,
        multiple: raw.multiple === true,
        selectedIds: raw.selectedIds === undefined
            ? []
            : list(raw.selectedIds, "The selected assets").filter((id): id is string => typeof id === "string" && id.length <= MAX_TEXT),
        title: text(raw.title),
        // One of the families Studio has, or none: the picker is told which, and acts on it.
        modelFamily: MODEL_FAMILIES.find(family => family === raw.modelFamily),
    };
}

function messageProps(raw: Record<string, unknown>): MessageStandInProps {
    return {
        title: text(raw.title),
        message: text(raw.message, REALM_NOTIFICATION_MAX_LENGTH) ?? "",
        confirmText: text(raw.confirmText, 80),
        cancelText: text(raw.cancelText, 80),
        variant: oneOf(raw.variant, ["primary", "danger"] as const, "danger"),
        isLoading: raw.isLoading === true,
    };
}

function dialogProps(raw: Record<string, unknown>): DialogStandInProps {
    return {
        title: text(raw.title),
        size: oneOf(raw.size, ["sm", "md", "lg", "xl"] as const, "md"),
        // Whether a press on the dimmed window closes it is the plugin's to say: a form half
        // filled in should not be lost to a stray press. Escape and the close button are not.
        closeOnOverlayClick: raw.closeOnOverlayClick !== false,
        contentHeight: Math.max(0, number(raw.contentHeight)),
    };
}

function wordsProps(raw: Record<string, unknown>): WordsStandInProps {
    const key = text(raw.key);
    return {
        text: typeof raw.text === "string" ? raw.text.slice(0, MAX_WORDS) : "",
        // An empty key is no key: the words are written directly.
        key: key ? key : null,
        multiline: raw.multiline === true,
        disabled: raw.disabled === true,
        draftResetKey: text(raw.draftResetKey) ?? "",
    };
}

function box(raw: unknown, what: string): RealmRect | null {
    if (raw === null || raw === undefined) {
        return null;
    }
    const sent = record(raw, what);
    return { x: number(sent.x), y: number(sent.y), width: Math.max(0, number(sent.width)), height: Math.max(0, number(sent.height)) };
}

/** A stand-in as a plugin asked for it, reduced to what Studio will draw. Throws on what it will not. */
export function sanitizeStandIn(raw: unknown, icon: IconReader): { view: number; state: StandInState } {
    const request = record(raw, "A stand-in");
    const kind = request.kind as RealmStandInKind;
    if (!REALM_STANDIN_KINDS.includes(kind)) {
        throw new Error("Studio has no such component to draw for a plugin");
    }
    const id = request.standIn;
    const view = request.view;
    if (typeof id !== "number" || !Number.isInteger(id) || typeof view !== "number" || !Number.isInteger(view)) {
        throw new Error("A stand-in must name itself and its view");
    }
    const props = record(request.props, "A stand-in's props");
    const icons = iconsOf(icon);
    const clip = kind === "wordsField" ? box(request.clip, "A stand-in's visible part") : null;
    const within = typeof request.within === "number" && Number.isInteger(request.within) ? request.within : undefined;
    return {
        view,
        state: {
            id,
            kind,
            within,
            rect: box(request.rect, "A stand-in's place"),
            ...(clip ? { clip } : {}),
            props: kind === "wordsField"
                ? wordsProps(props)
                : kind === "select" || kind === "combobox"
                ? selectProps(props, icons)
                : kind === "contextMenu"
                    ? menuProps(props, icons)
                    : kind === "assetSelector"
                        ? assetProps(props)
                        : kind === "dialog"
                            ? dialogProps(props)
                            : messageProps(props),
        },
    };
}

/**
 * Keeps a stand-in's box inside the frame it is anchored in: what Studio draws starts there.
 * With no frame to hold it to there is no place for it at all - a rectangle that cannot be
 * checked against anything is not passed on as it came.
 */
export function clampToFrame(rect: RealmRect | null, frame: HTMLElement | null | undefined): RealmRect | null {
    if (!rect || !frame) {
        return null;
    }
    const width = frame.clientWidth;
    const height = frame.clientHeight;
    const x = Math.max(0, Math.min(rect.x, width));
    const y = Math.max(0, Math.min(rect.y, height));
    return { x, y, width: Math.min(rect.width, Math.max(0, width - x)), height: Math.min(rect.height, Math.max(0, height - y)) };
}

// --- drawing ------------------------------------------------------------------------------------

export type StandInDialogTarget = {
    frame: HTMLIFrameElement;
    /** Where keys pressed in the dialog's contents are repeated; see `hostViews.tsx`. */
    keys: HTMLElement;
};

/** Characters that say which way text runs, and so can make what is written read as something else. */
const BIDI_CONTROLS = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
/** Characters that draw nothing at all: a name made of them is no name, and one hidden in a name makes it another. */
const UNSEEN = /[\u0000-\u001F\u007F-\u009F\u00AD\u034F\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200D\u2060-\u2064\u206A-\u206F\u3164\uFEFF\uFFA0]|\uDB40[\uDC00-\uDC7F]/g;

/** What a name comes to once everything that is not a letter or a digit is out of it. */
function bare(name: string): string {
    return name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

/** Studio's own names. A dialog that says it is one of these is saying it is not a plugin's. */
const OWN_NAMES = [bare(APP_DISPLAY_NAME), "narraleaf", "studio"];

/**
 * The name Studio puts on what it draws over its window for a plugin, to say whose it is.
 *
 * A panel is plainly the plugin's - it sits under the plugin's own heading. A dialog is not: it
 * is Studio's frame, in the middle of Studio's window, around words Studio did not write. So the
 * frame says whose it is, in the one place a plugin cannot draw over.
 *
 * The name is the manifest's, which is any text the plugin's author liked, so it is not taken as
 * written: nothing that draws nothing, nothing that turns the text around, and not Studio's own
 * name. A name that comes to nothing, or to Studio's, is replaced by the plugin's id - which is
 * what the Plugins panel knows it by, and is not free text.
 */
export function standInOwner(pluginName: string | undefined, pluginId?: string): string | undefined {
    const clean = (text: string | undefined): string =>
        (text ?? "").replace(BIDI_CONTROLS, "").replace(UNSEEN, "").replace(/\s+/g, " ").trim().slice(0, 80);
    const name = clean(pluginName);
    const plain = bare(name);
    const taken = plain === "" || OWN_NAMES.includes(plain) || plain.startsWith(OWN_NAMES[0]!);
    return (taken ? clean(pluginId) : name) || undefined;
}

/**
 * The plugin's own words at the top of something Studio draws for it, or nothing when they only
 * repeat its name - which the frame already says.
 */
export function standInTitle(title: string | undefined, owner: string | undefined): string | undefined {
    const words = title?.replace(BIDI_CONTROLS, "").replace(/\s+/g, " ").trim();
    return words && words !== owner ? words : undefined;
}

/** Both in one line, for where Studio's component has one line to give: the words, then whose. */
function standInHeading(title: string | undefined, owner: string | undefined): string | undefined {
    const words = standInTitle(title, owner);
    return words && owner ? `${words} \u2014 ${owner}` : words ?? owner;
}

export type StandInLayerProps = {
    /** Every stand-in of the view; the layer draws the ones that belong at its level. */
    standIns: StandInState[];
    within?: number;
    /** The frame whose top left corner the stand-ins' places are measured from. */
    origin: React.RefObject<HTMLIFrameElement | null>;
    emit(standIn: number, name: string, ...args: unknown[]): void;
    viewUrl: string;
    /** Whose all this is, as {@link standInOwner} gives it: shown on every dialog drawn here. */
    pluginName?: string;
    registerDialog(standIn: number, target: StandInDialogTarget | null): void;
    /** Told the element a words field is drawn in, and null when it is gone. */
    registerBox?(standIn: number, element: HTMLElement | null): void;
    /**
     * Marks everything drawn here as drawn for one plugin ({@link DRAWN_FOR_ATTRIBUTE}), so that
     * Studio can tell a press on it from a press anywhere else in the window.
     */
    drawnFor?: string;
};

/** On whatever Studio draws in its own page for a plugin, with a token that says which plugin. */
export const DRAWN_FOR_ATTRIBUTE = "data-nl-drawn-for";

/**
 * The layer a plugin's menus and lists are drawn in: inside the window, under Studio's dialogs
 * and title bar - see `mountLayerOver`. Null for the first pass, before there is a frame to be
 * over; nothing that floats is drawn until there is somewhere of its own for it to go.
 */
export function useGuestLayer(origin: React.RefObject<HTMLElement | null> | HTMLElement, drawnFor?: string): HTMLElement | null {
    const [layer, setLayer] = React.useState<HTMLElement | null>(null);
    React.useLayoutEffect(() => {
        const frame = "current" in origin ? origin.current : origin;
        if (!frame) {
            return undefined;
        }
        const element = frame.ownerDocument.createElement("div");
        element.className = "nl-guest-layer";
        if (drawnFor !== undefined) {
            element.setAttribute(DRAWN_FOR_ATTRIBUTE, drawnFor);
        }
        mountLayerOver(frame, element);
        setLayer(element);
        return () => {
            element.remove();
            setLayer(null);
        };
    }, [origin, drawnFor]);
    return layer;
}

/** Draws its children with every menu and list among them landing in the plugin's own layer. */
function InGuestLayer({ origin, drawnFor, children }: { origin: React.RefObject<HTMLElement | null>; drawnFor?: string; children: React.ReactNode }) {
    const layer = useGuestLayer(origin, drawnFor);
    return layer ? <FloatingPortalTarget.Provider value={layer}>{children}</FloatingPortalTarget.Provider> : null;
}

type BoxProps = {
    rect: RealmRect;
    boxRef?: React.Ref<HTMLDivElement>;
    drawnFor?: string;
    children?: React.ReactNode;
};

/** The place in the view a stand-in covers, positioned against the frame it is a sibling of. */
function Box({ rect, boxRef, drawnFor, children }: BoxProps) {
    return (
        <div
            ref={boxRef}
            {...(drawnFor === undefined ? {} : { [DRAWN_FOR_ATTRIBUTE]: drawnFor })}
            style={{ position: "absolute", left: rect.x, top: rect.y, width: rect.width, height: rect.height, pointerEvents: "auto" }}
        >
            {children}
        </div>
    );
}

const LazyAssetSelector = React.lazy(() =>
    import("@/apps/workspace/modules/assets/components/AssetSelector").then(module => ({ default: module.AssetSelector })));

type OneProps = Omit<StandInLayerProps, "within"> & { state: StandInState };

function hostMenu(rows: MenuRow[], choose: (id: string) => void): ContextMenuDef {
    return rows.map(row => {
        if ("separator" in row) {
            return row;
        }
        const { submenu, ...rest } = row;
        return {
            ...rest,
            onClick: () => choose(row.id),
            ...(submenu ? { submenu: hostMenu(submenu, choose) as never } : {}),
        };
    });
}

function AssetPicker({ state, emit, pluginName }: OneProps) {
    const props = state.props as AssetStandInProps;
    const anchor = React.useRef<HTMLDivElement | null>(null);
    // The picker reads its anchor while it renders, so the anchor is put down a pass ahead of it.
    const [placed, setPlaced] = React.useState(false);
    React.useLayoutEffect(() => setPlaced(true), []);
    return (
        <>
            {state.rect ? <Box rect={state.rect} boxRef={anchor} /> : null}
            {placed ? (
                <React.Suspense fallback={null}>
                    <LazyAssetSelector
                        visible
                        assetType={props.assetType}
                        multiple={props.multiple}
                        selectedIds={props.selectedIds}
                        anchorRef={state.rect ? anchor : undefined}
                        title={standInHeading(props.title, pluginName)}
                        modelFamily={props.modelFamily}
                        onClose={() => emit(state.id, "close")}
                        onConfirm={assets => emit(state.id, "confirm", assets)}
                    />
                </React.Suspense>
            ) : null}
        </>
    );
}

let nextDialogFrame = 1;

function Dialog(all: OneProps) {
    const { state, emit, viewUrl, registerDialog, pluginName } = all;
    const props = state.props as DialogStandInProps;
    const frameRef = React.useRef<HTMLIFrameElement | null>(null);
    const keysRef = React.useRef<HTMLSpanElement | null>(null);
    const name = React.useMemo(() => `nls-plugin-dialog-${nextDialogFrame++}-${Math.random().toString(36).slice(2)}`, []);
    const id = state.id;
    // As the dialog opened: what its frame may do is settled once, when its document loads.
    const [asked] = React.useState(state.asked === true);
    React.useLayoutEffect(() => {
        const frame = frameRef.current;
        const keys = keysRef.current;
        if (!frame || !keys) {
            return undefined;
        }
        // Every load: the plugin draws the contents again in whatever document is there now.
        const onLoad = (): void => emit(id, "ready", name);
        frame.addEventListener("load", onLoad);
        if (asked) {
            // A dialog the author asked for may put focus on a field of its own; one the plugin
            // put up unasked may not until the author has pressed or typed in it (`frameFocus.ts`).
            // Said here, just before the address: said after it, it does not take, and said on a
            // frame that has no address yet, Chromium writes a line to the console.
            frame.setAttribute("allow", FRAME_FOCUS_AT_WILL);
        }
        frame.src = viewUrl;
        registerDialog(id, { frame, keys });
        return () => {
            frame.removeEventListener("load", onLoad);
            registerDialog(id, null);
        };
    }, [asked, emit, id, name, registerDialog, viewUrl]);
    return (
        <Modal
            isOpen
            onClose={() => emit(id, "close")}
            title={standInTitle(props.title, pluginName)}
            owner={pluginName}
            size={props.size}
            closeOnOverlayClick={props.closeOnOverlayClick}
            // Always: a dialog over Studio's window is one the author can leave, whatever the
            // plugin asked for. See `emit` in hostViews.tsx, which takes it down.
            closeOnEscape
            showCloseButton
        >
            {/* The dialog pads its contents; the plugin's contents bring their own bands, edge to
                edge, so the padding is given back. As tall as the contents ask, up to what the
                dialog allows - past that the view scrolls inside and its footer stays put. */}
            <div
                style={{
                    position: "relative",
                    margin: "-1rem -1.5rem",
                    height: Math.max(props.contentHeight, 48),
                    maxHeight: "calc(90vh - 140px)",
                }}
            >
                <iframe
                    ref={frameRef}
                    name={name}
                    title={props.title ?? ""}
                    sandbox="allow-same-origin"
                    style={{ display: "block", width: "100%", height: "100%", border: 0 }}
                />
                {/* Tab out of the contents comes here and goes round to the top of the dialog, rather
                    than on into the window behind it. */}
                <span
                    tabIndex={0}
                    aria-hidden="true"
                    {...{ [FLOATING_TAB_END_ATTRIBUTE]: "" }}
                    onFocus={event => focusFirstInLayer(event.currentTarget)}
                />
                <span ref={keysRef} contentEditable="true" suppressContentEditableWarning hidden />
                <StandInLayer {...all} within={id} origin={frameRef} />
            </div>
        </Modal>
    );
}

/**
 * Studio's words field, over the space a plugin's view keeps for it.
 *
 * Unlike the other stand-ins this one is not opened and closed: it is there for as long as the
 * view shows the field, and moves with it. So it is cut to the part of its box the view shows -
 * scrolled half out of the panel, half of it is drawn - and it reports its own height, which is
 * what the view makes the space as tall as. The wheel turned over it is handed to the view,
 * which is what the author meant to scroll.
 */
function WordsBox({ state, emit, registerBox }: OneProps) {
    const props = state.props as WordsStandInProps;
    const id = state.id;
    const measured = React.useRef<HTMLDivElement | null>(null);
    React.useLayoutEffect(() => {
        registerBox?.(id, measured.current);
        return () => registerBox?.(id, null);
    }, [id, registerBox]);
    React.useLayoutEffect(() => {
        const element = measured.current;
        if (!element) {
            return undefined;
        }
        let last = -1;
        const report = (): void => {
            const height = element.offsetHeight;
            if (height > 0 && height !== last) {
                last = height;
                emit(id, "size", height);
            }
        };
        report();
        if (typeof ResizeObserver === "undefined") {
            return undefined;
        }
        const observer = new ResizeObserver(report);
        observer.observe(element);
        return () => observer.disconnect();
    }, [emit, id]);

    const { rect, clip } = state;
    if (!rect) {
        return null;
    }
    const shown = clip ?? rect;
    const hidden = shown.width <= 0 || shown.height <= 0;
    return (
        <div
            style={{
                position: "absolute",
                left: rect.x,
                top: rect.y,
                width: rect.width,
                pointerEvents: "auto",
                // Kept in the page while out of sight, so words being typed are not lost to a scroll.
                visibility: hidden ? "hidden" : undefined,
                clipPath: hidden || !clip
                    ? undefined
                    : `inset(${Math.max(0, clip.y - rect.y)}px ${Math.max(0, rect.x + rect.width - clip.x - clip.width)}px ${Math.max(0, rect.y + rect.height - clip.y - clip.height)}px ${Math.max(0, clip.x - rect.x)}px)`,
            }}
            onWheel={event => {
                // A box of several lines that has more than it shows scrolls itself.
                const area = (event.target as Element).closest("textarea");
                if (area && area.scrollHeight > area.clientHeight) {
                    return;
                }
                emit(id, "wheel", event.deltaX, event.deltaY);
            }}
        >
            <div ref={measured}>
                <WordsSourceField
                    value={{ text: props.text, key: props.key }}
                    multiline={props.multiline}
                    disabled={props.disabled}
                    draftResetKey={props.draftResetKey}
                    onChange={next => emit(id, "change", { text: next.text, key: next.key })}
                />
            </div>
        </div>
    );
}

function One(all: OneProps) {
    const { state, origin, emit, pluginName, drawnFor } = all;
    const id = state.id;
    switch (state.kind) {
        case "select": {
            const props = state.props as SelectStandInProps;
            if (!state.rect) {
                return null;
            }
            return (
                <InGuestLayer origin={origin} drawnFor={drawnFor}>
                <Box rect={state.rect} drawnFor={drawnFor}>
                    <Select
                        options={props.options}
                        value={props.value}
                        placeholder={props.placeholder}
                        disabled={props.disabled}
                        size={props.size}
                        variant={props.variant}
                        multiple={props.multiple}
                        menuPlacement={props.menuPlacement}
                        ariaLabel={props.ariaLabel}
                        inspectOnly={props.inspectOnly}
                        readOnly={props.readOnly}
                        fullWidth
                        // Out of whatever clips the panel the view sits in, like any select that
                        // opens near a panel's edge - into the plugin's layer, not the window's.
                        portalMenu
                        portalMenuMaxWidth={LIST_MAX_WIDTH_PX}
                        defaultOpen
                        onChange={value => emit(id, "change", value)}
                        onOpenChange={open => {
                            if (!open) {
                                emit(id, "close");
                            }
                        }}
                    />
                </Box>
                </InGuestLayer>
            );
        }
        case "combobox": {
            const props = state.props as SelectStandInProps;
            if (!state.rect) {
                return null;
            }
            return (
                <InGuestLayer origin={origin} drawnFor={drawnFor}>
                <Box rect={state.rect} drawnFor={drawnFor}>
                    <Combobox
                        options={props.options}
                        value={props.value}
                        placeholder={props.placeholder}
                        disabled={props.disabled}
                        size={props.size}
                        variant={props.variant}
                        filterOptions={props.filterOptions}
                        fullWidth
                        // As for a select: the view ends at the panel's edge, and its list need not.
                        portalMenu
                        portalMenuMaxWidth={LIST_MAX_WIDTH_PX}
                        defaultOpen
                        onChange={value => emit(id, "change", value)}
                        onOpenChange={open => {
                            if (!open) {
                                emit(id, "close");
                            }
                        }}
                    />
                </Box>
                </InGuestLayer>
            );
        }
        case "contextMenu": {
            const props = state.props as MenuStandInProps;
            const frame = origin.current;
            const box = frame?.getBoundingClientRect();
            const left = box?.left ?? 0;
            const top = box?.top ?? 0;
            // A point inside the view: the menu opens from the plugin's own rectangle.
            const x = Math.max(0, Math.min(props.position.x, frame?.clientWidth ?? props.position.x));
            const y = Math.max(0, Math.min(props.position.y, frame?.clientHeight ?? props.position.y));
            // And what it opens beside is a rectangle inside the view too. The menu is placed
            // against it - to its left when there is no room on the right - so a rectangle
            // anywhere in the window would be the menu anywhere in the window.
            const held = props.anchorRect
                ? clampToFrame({ x: props.anchorRect.left, y: props.anchorRect.top, width: props.anchorRect.width, height: props.anchorRect.height }, frame)
                : null;
            const anchor = held && { left: held.x, top: held.y, width: held.width, height: held.height };
            return (
                <InGuestLayer origin={origin} drawnFor={drawnFor}>
                <ContextMenu
                    items={hostMenu(props.items, row => emit(id, "item", row))}
                    position={{ x: left + x, y: top + y }}
                    anchorRect={anchor
                        ? {
                            left: left + anchor.left,
                            top: top + anchor.top,
                            right: left + anchor.left + anchor.width,
                            bottom: top + anchor.top + anchor.height,
                            width: anchor.width,
                            height: anchor.height,
                        }
                        : undefined}
                    iconsEnabled={props.iconsEnabled}
                    onClose={() => emit(id, "close")}
                />
                </InGuestLayer>
            );
        }
        case "assetSelector":
            return <AssetPicker {...all} />;
        case "confirm": {
            const props = state.props as MessageStandInProps;
            return (
                <ConfirmModal
                    isOpen
                    title={standInTitle(props.title, pluginName)}
                    owner={pluginName}
                    message={props.message}
                    confirmText={props.confirmText}
                    cancelText={props.cancelText}
                    variant={props.variant}
                    isLoading={props.isLoading}
                    onConfirm={() => emit(id, "confirm")}
                    onClose={() => emit(id, "close")}
                />
            );
        }
        case "alert": {
            const props = state.props as MessageStandInProps;
            return (
                <AlertModal
                    isOpen
                    title={standInTitle(props.title, pluginName)}
                    owner={pluginName}
                    message={props.message}
                    confirmText={props.confirmText}
                    onClose={() => emit(id, "close")}
                />
            );
        }
        case "dialog":
            return <Dialog {...all} />;
        case "wordsField":
            return <WordsBox {...all} />;
        default:
            return null;
    }
}

/** What is drawn in the view's own rectangle, over the place the plugin named for it. */
const BOXED_KINDS: ReadonlySet<RealmStandInKind> = new Set(["select", "combobox", "assetSelector", "wordsField"]);

export function StandInLayer(props: StandInLayerProps) {
    const { standIns, within, ...rest } = props;
    const here = standIns.filter(state => state.within === within);
    const boxed = here.filter(state => BOXED_KINDS.has(state.kind));
    return (
        <>
            {/* The frame's rectangle, and nothing drawn in it leaves it. A box is put where the
                plugin said, and that place is held to the frame - but what Studio draws in the
                box is as tall as Studio's control is, whatever height the plugin gave: a field
                on the frame's last pixel would otherwise hang below the view, over whatever
                is under it. A list that opens out of a box goes to the plugin's layer instead.
                Only there when there is something to hold, and never in the way of the frame. */}
            {boxed.length > 0 ? (
                <div data-nl-standin-boxes="" style={{ position: "absolute", inset: 0, overflow: "hidden", pointerEvents: "none" }}>
                    {boxed.map(state => <One key={state.id} {...rest} standIns={standIns} state={state} />)}
                </div>
            ) : null}
            {here
                .filter(state => !BOXED_KINDS.has(state.kind))
                .map(state => <One key={state.id} {...rest} standIns={standIns} state={state} />)}
        </>
    );
}
