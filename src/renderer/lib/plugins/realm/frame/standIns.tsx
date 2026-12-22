/**
 * The components of `ui` that open something over the window, as a plugin in a frame of its own
 * has them: a select and a combobox, a context menu, the dialogs, the asset picker.
 *
 * A view ends at its own edge, and nothing a plugin draws may land outside it. So each component
 * here draws only what sits *inside* the view - a select's closed trigger, nothing at all for a
 * menu - and, while it is open, asks Studio to draw the real thing in Studio's own page, over the
 * place in the view it names. Studio draws its own `Select`, its own `ContextMenu`, its own
 * `Modal`; what the author picks there comes back as an event and is handed to the plugin's
 * handlers. See `RealmStandInShow` in protocol.ts and `hostStandIns.tsx`.
 *
 * A dialog is the one case with plugin content in it: Studio draws the dialog, and inside it
 * another view, into which `Modal` here portals its children.
 */

import * as React from "react";
import { createPortal } from "react-dom";
import { Button } from "@/lib/components/elements/Button";
import { ModalBody, ModalFooter, ModalHeader } from "@/lib/components/elements/ModalParts";
import {
    ComboboxChevron,
    SelectTriggerBody,
    comboboxBoxClass,
    comboboxInputClass,
    selectTriggerClass,
} from "@/lib/components/elements/SelectTrigger";
import { cn } from "@/lib/utils/cn";
import { isImeKeyEvent } from "@/lib/utils/imeComposition";
import type {
    ContextMenuDef,
    ContextMenuItemDef,
    ContextMenuProps,
} from "@/lib/components/elements/ContextMenu";
import type { ModalProps } from "@/lib/components/elements/Modal";
import type { SelectOption, SelectProps } from "@/lib/components/elements/Select";
import type { AssetSelectorProps } from "@/apps/workspace/modules/assets/components/AssetSelector";
import type { WordsSourceFieldProps, WordsSourceValue } from "@/lib/ui-editor/widget-modules/shared/text/WordsSourceField";
import { REALM_AMBIENT_KINDS, REALM_AMBIENT_VIEW, type RealmIcon, type RealmRect, type RealmStandInKind, type RealmStandInShow } from "../protocol";
import { RealmFreezeContext, useAmbientFreeze } from "./freeze";
import { translate } from "./kitWords";

/** Which view a component is being drawn in, and the document that view is. */
export type RealmViewContextValue = {
    view: number;
    /** Set for what is drawn inside a dialog's contents: the dialog's own stand-in number. */
    within?: number;
    document: Document;
};

export const RealmViewContext = React.createContext<RealmViewContextValue | null>(null);

/**
 * Where a component is when it is in no view: a root the plugin made in its own frame, which is
 * how an action with nothing to draw in opens a dialog. That frame shows nothing, so the only
 * things that can be asked for from here are the ones Studio draws over the whole window.
 */
function ambientView(kind: RealmStandInKind): RealmViewContextValue | null {
    return REALM_AMBIENT_KINDS.includes(kind) && typeof document !== "undefined"
        ? { view: REALM_AMBIENT_VIEW, document }
        : null;
}

/** The contents of a dialog Studio opened, once this frame has taken them over. */
export type DialogSurface = {
    root: HTMLElement;
    document: Document;
    release(): void;
};

/** How this file reaches Studio. Set by `views.tsx`, which owns the channel. */
export type StandInChannel = {
    nextId(): number;
    show(request: RealmStandInShow): void;
    hide(view: number, standIn: number): void;
    /** Hear what happens in a stand-in until the returned function is called. */
    listen(standIn: number, handler: (name: string, args: unknown[]) => void): () => void;
    icon(node: unknown): RealmIcon | undefined;
    adoptDialog(frameName: string, view: number, standIn: number): DialogSurface | null;
};

let channel: StandInChannel | null = null;
let openMenus = 0;

/**
 * Whether a context menu of this plugin's is up. While one is, the keys that walk a menu belong
 * to it - and it is in Studio's page, where a key pressed in a view does not reach by itself.
 */
export function contextMenuIsOpen(): boolean {
    return openMenus > 0;
}

export function connectStandIns(next: StandInChannel | null): void {
    channel = next;
}

// The handlers of the different stand-ins take different arguments; what they are called with
// is whatever Studio sent for that event.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handlers = Record<string, (...args: any[]) => void>;

type StandInOptions = {
    kind: RealmStandInKind;
    open: boolean;
    /** The element Studio's component is anchored to; absent for what Studio centres. */
    anchor?: React.RefObject<Element | null> | null;
    /** Everything that decides what is sent, as text: when it changes, the stand-in is sent again. */
    print: string;
    /** Builds what is sent. Called after React has finished, so it may draw icons. */
    props(): Record<string, unknown>;
    handlers: Handlers;
    /** Close when the view scrolls or is resized, which moves the anchor from under the stand-in. */
    closeOnMove?: boolean;
    /** The control in the view that focus goes back to when the stand-in closes. */
    focusOnClose?(): HTMLElement | null | undefined;
    /**
     * Stay with the anchor: tell Studio whenever it has moved or is shown more or less of, for
     * a stand-in that sits in the flow of the view rather than opening over it.
     */
    follow?: boolean;
};

type Place = { rect: RealmRect; clip: RealmRect };

/**
 * Where an element is in its view, and how much of it the view shows: its box, cut down by every
 * ancestor that scrolls or clips and by the edge of the view itself.
 */
function placeOf(element: Element): Place {
    const box = element.getBoundingClientRect();
    const view = element.ownerDocument.defaultView;
    let left = Math.max(box.left, 0);
    let top = Math.max(box.top, 0);
    let right = Math.min(box.right, view?.innerWidth ?? box.right);
    let bottom = Math.min(box.bottom, view?.innerHeight ?? box.bottom);
    for (let node = element.parentElement; node; node = node.parentElement) {
        const style = view?.getComputedStyle(node);
        if (!style || (style.overflowX === "visible" && style.overflowY === "visible")) {
            continue;
        }
        const within = node.getBoundingClientRect();
        left = Math.max(left, within.left);
        top = Math.max(top, within.top);
        right = Math.min(right, within.right);
        bottom = Math.min(bottom, within.bottom);
    }
    return {
        rect: { x: box.left, y: box.top, width: box.width, height: box.height },
        clip: { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) },
    };
}

/** How long after a list closes focus arriving in the view still counts as coming back from it. */
const FOCUS_RETURNS_WITHIN_MS = 500;

/**
 * Put focus back on the control a list was opened from, once the list is gone.
 *
 * While Studio's list is open, focus is in Studio's page; when it closes Studio hands focus back
 * to the view as a whole, and it is for the view to say which of its controls has it - or the
 * keyboard, which opened the list, cannot open it again. Only when focus does come back here: a
 * list closed by a press somewhere else in Studio leaves focus where the author put it.
 *
 * And only when it comes back at once. That is told by the time, read when focus arrives, and not
 * by a timer: a timer outlives the view it was set for, and has nothing to speak to when it fires
 * after the view's window is gone.
 */
function returnFocus(doc: Document, target: HTMLElement | null | undefined): void {
    const view = doc.defaultView;
    if (!target || !view) {
        return;
    }
    const give = (): void => {
        if (target.isConnected && (doc.activeElement === null || doc.activeElement === doc.body)) {
            target.focus({ preventScroll: true });
        }
    };
    if (doc.hasFocus()) {
        give();
        return;
    }
    const until = Date.now() + FOCUS_RETURNS_WITHIN_MS;
    const onFocus = (): void => {
        if (Date.now() <= until) {
            give();
        }
    };
    view.addEventListener("focus", onFocus, { once: true });
}

/**
 * Keeps one stand-in showing in Studio for as long as `open` is true.
 *
 * Answers with the stand-in's number while it is open. Every opening has a number of its own, so
 * Studio can tell a request that belongs to an opening it has already closed from a new one.
 */
function useStandIn(options: StandInOptions): React.MutableRefObject<number | null> {
    const inView = React.useContext(RealmViewContext);
    const context = React.useMemo(() => inView ?? ambientView(options.kind), [inView, options.kind]);
    const idRef = React.useRef<number | null>(null);
    const latest = React.useRef(options);
    latest.current = options;
    const generation = React.useRef(0);
    /** The place last sent for a stand-in that follows its anchor, as text. */
    const sentPlace = React.useRef("");
    const { open, print } = options;

    const send = (active: StandInChannel, view: RealmViewContextValue, id: number): void => {
        const current = latest.current;
        const anchor = current.anchor?.current;
        const place = anchor && current.follow ? placeOf(anchor) : null;
        const box = place?.rect ?? anchor?.getBoundingClientRect();
        sentPlace.current = place ? JSON.stringify(place) : "";
        active.show({
            view: view.view,
            standIn: id,
            kind: current.kind,
            rect: box ? { x: box.x, y: box.y, width: box.width, height: box.height } : null,
            props: current.props(),
            ...(view.within !== undefined ? { within: view.within } : {}),
            ...(place ? { clip: place.clip } : {}),
        });
    };

    React.useEffect(() => {
        const active = channel;
        if (!open || !context || !active) {
            return undefined;
        }
        const id = active.nextId();
        idRef.current = id;
        const isMenu = latest.current.kind === "contextMenu";
        openMenus += isMenu ? 1 : 0;
        const stop = active.listen(id, (name, args) => {
            latest.current.handlers[name]?.(...args);
        });
        const doc = context.document;
        const view = doc.defaultView;
        const moved = (): void => {
            if (latest.current.closeOnMove) {
                latest.current.handlers.close?.();
            }
        };
        doc.addEventListener("scroll", moved, true);
        view?.addEventListener("resize", moved);
        // A stand-in in the flow of the view moves with everything around it - a scroll, a row
        // opening above, the panel being dragged wider - and none of those says so to the anchor.
        // So its place is read once a frame, which costs nothing while the view is not shown, and
        // sent when it has changed.
        let watching = 0;
        const watch = (): void => {
            watching = view?.requestAnimationFrame(watch) ?? 0;
            const anchor = latest.current.anchor?.current;
            if (anchor && idRef.current === id && JSON.stringify(placeOf(anchor)) !== sentPlace.current) {
                send(active, context, id);
            }
        };
        if (latest.current.follow && view) {
            watching = view.requestAnimationFrame(watch);
        }
        return () => {
            if (watching && view) {
                view.cancelAnimationFrame(watching);
            }
            generation.current += 1;
            openMenus -= isMenu ? 1 : 0;
            // Studio's words field, taken down while words are being typed in it, hands them over
            // first; that arrives after this, so it is listened for a moment longer.
            if (latest.current.follow) {
                setTimeout(stop, 1000);
            } else {
                stop();
            }
            doc.removeEventListener("scroll", moved, true);
            view?.removeEventListener("resize", moved);
            active.hide(context.view, id);
            if (idRef.current === id) {
                idRef.current = null;
            }
            returnFocus(doc, latest.current.focusOnClose?.());
        };
    }, [open, context]);

    React.useEffect(() => {
        const active = channel;
        const id = idRef.current;
        if (!open || !context || !active || id === null) {
            return;
        }
        const mine = ++generation.current;
        // Sent once React has finished this pass. Reading an icon's markup back means drawing it,
        // and React refuses to draw from inside a pass of its own.
        queueMicrotask(() => {
            if (generation.current !== mine) {
                return;
            }
            send(active, context, id);
        });
    }, [open, context, print]);

    return idRef;
}

// --- select and combobox ------------------------------------------------------------------------

function plainOptions(options: SelectOption[]): Array<Record<string, unknown>> {
    return options.map(option => ({
        value: option.value,
        label: option.label,
        labelKey: option.labelKey,
        secondaryLabel: option.secondaryLabel,
        disabled: option.disabled,
        icon: channel?.icon(option.icon),
    }));
}

function optionsPrint(options: SelectOption[]): unknown[] {
    return options.map(option => [
        option.value,
        option.label,
        option.labelKey,
        option.secondaryLabel,
        option.disabled,
        option.icon ? 1 : 0,
    ]);
}

/**
 * A select. The trigger is drawn here, from the same code Studio's own select draws its trigger
 * with; the list is Studio's, shown over the trigger while it is open.
 */
export function Select({
    id,
    options,
    value,
    onChange,
    placeholder,
    disabled = false,
    size = "md",
    variant = "default",
    fullWidth = false,
    className = "",
    multiple = false,
    menuPlacement = "auto",
    ariaLabel,
    inspectOnly = false,
    readOnly = false,
}: SelectProps) {
    const [open, setOpen] = React.useState(false);
    const holder = React.useRef<HTMLDivElement | null>(null);
    // The button, not the block around it: an unstretched select is as wide as its words.
    const anchor = React.useMemo(() => ({
        get current(): Element | null {
            return holder.current?.firstElementChild ?? null;
        },
    }), []);
    const selected = options.find(option => option.value === value);
    const data = { value, placeholder, disabled, size, variant, multiple, menuPlacement, ariaLabel, inspectOnly, readOnly };
    useStandIn({
        kind: "select",
        open,
        anchor,
        closeOnMove: true,
        focusOnClose: () => holder.current?.querySelector("button"),
        print: JSON.stringify([data, optionsPrint(options)]),
        props: () => ({ ...data, options: plainOptions(options) }),
        handlers: {
            change: (next: string | number) => onChange?.(next),
            close: () => setOpen(false),
        },
    });
    return (
        <div
            ref={holder}
            className={cn("relative", fullWidth && "w-full min-w-0", className)}
            onKeyDown={event => {
                // A closed select opens on the arrows as well as on Enter and Space, as a native one does.
                if (!open && !disabled && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
                    event.preventDefault();
                    setOpen(true);
                }
            }}
        >
            <Button
                id={id}
                variant="ghost"
                size={size}
                fullWidth={fullWidth}
                disabled={disabled}
                aria-label={ariaLabel}
                aria-expanded={open}
                className={selectTriggerClass({ variant, size, open })}
                onClick={() => !disabled && setOpen(current => !current)}
            >
                <SelectTriggerBody
                    label={selected ? selected.label ?? "" : undefined}
                    secondaryLabel={selected?.secondaryLabel}
                    icon={selected?.icon}
                    placeholder={placeholder ?? translate("dialogs.select.placeholder")}
                    open={open}
                />
            </Button>
        </div>
    );
}

/**
 * A select the author can type in to narrow. Closed, it is drawn here; pressed, Studio's own
 * combobox takes its place, with the field to type in and the list under it.
 */
export function Combobox({
    id,
    options,
    value,
    onChange,
    placeholder,
    disabled = false,
    size = "md",
    variant = "default",
    fullWidth = false,
    className = "",
    filterOptions = true,
}: SelectProps & { filterOptions?: boolean }) {
    const [open, setOpen] = React.useState(false);
    const anchor = React.useRef<HTMLDivElement | null>(null);
    const selected = options.find(option => option.value === value);
    const shown = selected ? selected.label ?? "" : "";
    const data = { value, placeholder, disabled, size, variant, filterOptions };
    useStandIn({
        kind: "combobox",
        open,
        anchor,
        closeOnMove: true,
        focusOnClose: () => anchor.current?.querySelector("input"),
        print: JSON.stringify([data, optionsPrint(options)]),
        props: () => ({ ...data, options: plainOptions(options) }),
        handlers: {
            change: (next: string | number) => onChange?.(next),
            close: () => setOpen(false),
        },
    });
    return (
        <div ref={anchor} className={cn("relative", fullWidth && "w-full min-w-0", className)}>
            <div className={comboboxBoxClass({ variant, size, open })}>
                <input
                    id={id}
                    type="text"
                    // Typing happens in Studio's field, which is put over this one when it opens.
                    readOnly
                    value={shown}
                    placeholder={placeholder ?? translate("dialogs.select.searchPlaceholder")}
                    disabled={disabled}
                    // Out of sight while Studio's field, which is clear, is over it: what the author
                    // types there would otherwise be read through what was chosen here.
                    className={cn(comboboxInputClass(Boolean(shown)), open && "opacity-0")}
                    // On a press and on the keys that open a list - not on focus, which comes back
                    // here when the list closes and would open it again.
                    onClick={() => !disabled && setOpen(true)}
                    onKeyDown={event => {
                        if (isImeKeyEvent(event)) {
                            return;
                        }
                        if (!disabled && (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter")) {
                            event.preventDefault();
                            setOpen(true);
                        }
                    }}
                />
                <ComboboxChevron open={open} />
            </div>
        </div>
    );
}

// --- context menu -------------------------------------------------------------------------------

function plainMenu(items: ContextMenuDef): Array<Record<string, unknown>> {
    return items.map(item => {
        if ("separator" in item && item.separator) {
            return { separator: true, id: item.id };
        }
        const row = item as ContextMenuItemDef;
        return {
            id: row.id,
            label: row.label,
            disabled: row.disabled,
            tooltip: row.tooltip,
            shortcut: row.shortcut,
            icon: channel?.icon(row.icon),
            submenuIconsEnabled: row.submenuIconsEnabled,
            ...(row.submenu ? { submenu: plainMenu(row.submenu) } : {}),
        };
    });
}

function menuPrint(items: ContextMenuDef): unknown[] {
    return items.map(item => {
        if ("separator" in item && item.separator) {
            return [item.id];
        }
        const row = item as ContextMenuItemDef;
        return [row.id, row.label, row.disabled, row.tooltip, row.shortcut, row.icon ? 1 : 0, row.submenu ? menuPrint(row.submenu) : 0];
    });
}

function findMenuItem(items: ContextMenuDef, id: string): ContextMenuItemDef | undefined {
    for (const item of items) {
        if ("separator" in item && item.separator) {
            continue;
        }
        const row = item as ContextMenuItemDef;
        if (row.id === id) {
            return row;
        }
        const nested = row.submenu ? findMenuItem(row.submenu, id) : undefined;
        if (nested) {
            return nested;
        }
    }
    return undefined;
}

/**
 * A context menu. Nothing of it is drawn here: Studio draws its own menu at the place in the
 * view the plugin names, and says which row was chosen by its id - so the ids in one menu,
 * submenus included, have to differ.
 */
export function ContextMenu({ items, position, onClose, visible = true, anchorRect, iconsEnabled = false }: ContextMenuProps) {
    useStandIn({
        kind: "contextMenu",
        open: visible,
        print: JSON.stringify([position, anchorRect, iconsEnabled, menuPrint(items)]),
        props: () => ({ position, anchorRect, iconsEnabled, items: plainMenu(items) }),
        handlers: {
            item: (id: string) => findMenuItem(items, id)?.onClick?.(),
            close: () => onClose(),
        },
    });
    return null;
}

export function ContextMenuSeparator() {
    return <div className="my-1 border-t border-edge" />;
}

/** Where a context menu is and whether it is showing; the same hook Studio's own panels use. */
export function useContextMenu() {
    const [menuState, setMenuState] = React.useState<{ visible: boolean; position: { x: number; y: number } }>({
        visible: false,
        position: { x: 0, y: 0 },
    });
    const showMenu = (event: React.MouseEvent): void => {
        event.preventDefault();
        if (event.type === "contextmenu") {
            event.stopPropagation();
        }
        setMenuState({ visible: true, position: { x: event.clientX, y: event.clientY } });
    };
    const hideMenu = (): void => {
        setMenuState(previous => ({ ...previous, visible: false }));
    };
    return { menuState, showMenu, hideMenu };
}

// --- asset picker -------------------------------------------------------------------------------

let warnedAboutPickerExtras = false;

/**
 * The asset picker. Studio's own, shown beside the element `anchorRef` names; the assets the
 * author confirms come back as Studio's records of them.
 */
export function AssetSelector({
    visible,
    assetType,
    multiple = false,
    selectedIds = [],
    anchorRef,
    title,
    modelFamily,
    virtualGroups,
    resolveAssetPreviewUrl,
    onClose,
    onConfirm,
}: AssetSelectorProps) {
    if ((virtualGroups?.length || resolveAssetPreviewUrl) && !warnedAboutPickerExtras) {
        warnedAboutPickerExtras = true;
        console.warn("ui.AssetSelector: virtualGroups and resolveAssetPreviewUrl are not shown for a plugin that runs in a frame of its own; the picker lists the project's assets.");
    }
    useStandIn({
        kind: "assetSelector",
        open: visible,
        anchor: anchorRef ?? null,
        print: JSON.stringify([assetType, multiple, selectedIds, title, modelFamily]),
        props: () => ({ assetType, multiple, selectedIds, title, modelFamily }),
        handlers: {
            confirm: (assets: Parameters<AssetSelectorProps["onConfirm"]>[0]) => onConfirm(assets),
            close: () => onClose(),
        },
    });
    return null;
}

// --- dialogs ------------------------------------------------------------------------------------

type ConfirmModalProps = {
    isOpen: boolean;
    onClose: () => void;
    onConfirm: () => void;
    title?: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    variant?: "primary" | "danger";
    isLoading?: boolean;
};

/** A question with two answers. All words, so Studio draws the whole of it. */
export function ConfirmModal({
    isOpen,
    onClose,
    onConfirm,
    title,
    message,
    confirmText,
    cancelText,
    variant = "danger",
    isLoading = false,
}: ConfirmModalProps) {
    const data = { title, message, confirmText, cancelText, variant, isLoading };
    useStandIn({
        kind: "confirm",
        open: isOpen,
        print: JSON.stringify(data),
        props: () => data,
        handlers: { confirm: () => onConfirm(), close: () => onClose() },
    });
    return null;
}

type AlertModalProps = {
    isOpen: boolean;
    onClose: () => void;
    title?: string;
    message: string;
    confirmText?: string;
};

/** Something the author is told and acknowledges. All words, so Studio draws the whole of it. */
export function AlertModal({ isOpen, onClose, title, message, confirmText }: AlertModalProps) {
    const data = { title, message, confirmText };
    useStandIn({
        kind: "alert",
        open: isOpen,
        print: JSON.stringify(data),
        props: () => data,
        handlers: { close: () => onClose() },
    });
    return null;
}

type DialogContentsProps = {
    footer?: React.ReactNode;
    onHeight(height: number): void;
    children: React.ReactNode;
};

/**
 * What fills a dialog's view: the plugin's contents, which scroll, and its footer, which stays.
 * Reports how tall it would be given all the room it wants, so Studio can size the dialog to it.
 */
function DialogContents({ footer, onHeight, children }: DialogContentsProps) {
    const contents = React.useRef<HTMLDivElement | null>(null);
    const foot = React.useRef<HTMLDivElement | null>(null);
    const hasFooter = Boolean(footer);
    React.useLayoutEffect(() => {
        const element = contents.current;
        if (!element) {
            return undefined;
        }
        const measure = (): void => onHeight(Math.ceil(element.offsetHeight + (foot.current?.offsetHeight ?? 0)));
        measure();
        // The view's own observer: this frame is never shown, and a frame that is not shown is
        // not laid out on a schedule anything can observe.
        const Observer = element.ownerDocument.defaultView?.ResizeObserver;
        if (!Observer) {
            return undefined;
        }
        const observer = new Observer(measure);
        observer.observe(element);
        if (foot.current) {
            observer.observe(foot.current);
        }
        return () => observer.disconnect();
    }, [hasFooter, onHeight]);
    return (
        <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
            <div style={{ flex: "1 1 auto", minHeight: 0, overflowY: "auto" }}>
                <div ref={contents} className="px-6 py-4 text-fg">{children}</div>
            </div>
            {footer ? (
                <div
                    ref={foot}
                    className="flex shrink-0 items-center justify-end gap-2 px-6 py-4 border-t border-edge bg-surface-overlay"
                >
                    {footer}
                </div>
            ) : null}
        </div>
    );
}

let warnedAboutClosing = false;

/**
 * A dialog. Studio draws it - the dimmed window, the panel, the title and the close button, and
 * it answers Escape and a press outside - and puts a view inside for the contents, which are
 * drawn here.
 *
 * The author can always close it: the close button is always there and Escape always works, and
 * when either is used Studio takes the dialog down and `onClose` is told. `onClose` cannot keep
 * it open. A dialog whose `isOpen` is still true after that shows nothing until it has been
 * false and true again.
 */
export function Modal({
    isOpen,
    onClose,
    title,
    children,
    size = "md",
    closeOnOverlayClick = true,
    closeOnEscape = true,
    showCloseButton = true,
    footer,
}: ModalProps) {
    const inView = React.useContext(RealmViewContext);
    const context = React.useMemo(() => inView ?? ambientView("dialog"), [inView]);
    const ambientFreeze = useAmbientFreeze();
    const [surface, setSurface] = React.useState<DialogSurface | null>(null);
    const held = React.useRef<DialogSurface | null>(null);
    const [height, setHeight] = React.useState(0);
    const release = React.useCallback((): void => {
        held.current?.release();
        held.current = null;
        setSurface(null);
        setHeight(0);
    }, []);
    if ((!closeOnEscape || !showCloseButton) && !warnedAboutClosing) {
        warnedAboutClosing = true;
        console.warn("ui.Modal: closeOnEscape and showCloseButton are always on for a plugin that runs in a frame of its own; the author can always close a dialog.");
    }
    const data = { title, size, closeOnOverlayClick, contentHeight: height };
    const idRef = useStandIn({
        kind: "dialog",
        open: isOpen,
        print: JSON.stringify(data),
        props: () => data,
        handlers: {
            // Studio has already taken the dialog down; what was drawn in it goes with it.
            close: () => {
                release();
                onClose();
            },
            // Studio's dialog is up and the view inside it has loaded - or loaded again.
            ready: (frameName: string) => {
                release();
                const id = idRef.current;
                const adopted = context && id !== null ? channel?.adoptDialog(String(frameName), context.view, id) : null;
                if (adopted) {
                    held.current = adopted;
                    setSurface(adopted);
                }
            },
        },
    });
    React.useEffect(() => {
        if (!isOpen) {
            release();
        }
    }, [isOpen, release]);
    React.useEffect(() => () => held.current?.release(), []);

    const inside = React.useMemo<RealmViewContextValue | null>(
        () => (context && surface ? { view: context.view, within: idRef.current ?? undefined, document: surface.document } : null),
        [context, surface, idRef],
    );
    if (!isOpen || !surface || !inside) {
        return null;
    }
    const contents = (
        <RealmViewContext.Provider value={inside}>
            <DialogContents footer={footer} onHeight={setHeight}>{children}</DialogContents>
        </RealmViewContext.Provider>
    );
    return createPortal(
        // Inside a view the contents are told of a freeze by the view around them. With no view
        // around them, they are told here.
        inView ? contents : <RealmFreezeContext.Provider value={ambientFreeze}>{contents}</RealmFreezeContext.Provider>,
        surface.root,
    );
}

export { ModalBody, ModalFooter, ModalHeader };

// --- the words field ----------------------------------------------------------------------------

/** The field's height before Studio has said what it measures: the choice and one line of text. */
const WORDS_FIELD_HEIGHT = 68;
const WORDS_FIELD_HEIGHT_MULTILINE = 112;

/** Scroll whatever scrolls around an element, as the wheel would have over the view itself. */
function scrollAround(element: Element | null, dx: number, dy: number): void {
    const view = element?.ownerDocument.defaultView;
    for (let node = element?.parentElement ?? null; node && view; node = node.parentElement) {
        const style = view.getComputedStyle(node);
        const scrolls = /(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight
            || /(auto|scroll)/.test(style.overflowX) && node.scrollWidth > node.clientWidth;
        if (scrolls) {
            node.scrollBy(dx, dy);
            return;
        }
    }
}

/**
 * Words a player reads: written directly, or read from one of the project's translation keys.
 *
 * The whole field is Studio's, drawn in Studio's page over the space kept for it here. It lists
 * the project's keys, creates one, and edits a key's source words in place - all of which write
 * to the project's translation table, and that is not something a plugin in a frame is handed.
 * What the plugin holds is what it always held: `value`, and `onChange` with the next one.
 */
export function WordsField({ value, onChange, multiline = false, disabled = false, draftResetKey }: WordsSourceFieldProps) {
    const anchor = React.useRef<HTMLDivElement | null>(null);
    const [height, setHeight] = React.useState(multiline ? WORDS_FIELD_HEIGHT_MULTILINE : WORDS_FIELD_HEIGHT);
    // Asked of Studio only while the view shows some of it. An editor keeps a field for every
    // row it has, most of them folded away or scrolled out of sight, and each one Studio draws is
    // a whole component in its page.
    const [seen, setSeen] = React.useState(false);
    React.useEffect(() => {
        const element = anchor.current;
        const view = element?.ownerDocument.defaultView as (Window & typeof globalThis) | null | undefined;
        if (!element || !view || typeof view.IntersectionObserver !== "function") {
            setSeen(true);
            return undefined;
        }
        const observer = new view.IntersectionObserver(entries => {
            const last = entries[entries.length - 1];
            if (last) {
                setSeen(last.isIntersecting);
            }
        });
        observer.observe(element);
        return () => observer.disconnect();
    }, []);
    const data = { text: value.text, key: value.key, multiline, disabled, draftResetKey: draftResetKey ?? "" };
    useStandIn({
        kind: "wordsField",
        open: seen,
        anchor,
        follow: true,
        print: JSON.stringify(data),
        props: () => data,
        handlers: {
            change: (next: unknown) => {
                const words = next as Partial<WordsSourceValue> | null;
                if (words && typeof words.text === "string" && (words.key === null || typeof words.key === "string")) {
                    onChange({ text: words.text, key: words.key });
                }
            },
            // Studio's field is as tall as what it shows - one box, or a key and its words.
            size: (next: unknown) => {
                if (typeof next === "number" && Number.isFinite(next) && next > 0) {
                    setHeight(Math.min(600, Math.ceil(next)));
                }
            },
            // The wheel turned over Studio's field, which is over this view: scroll the view.
            wheel: (dx: unknown, dy: unknown) => {
                if (typeof dx === "number" && typeof dy === "number" && Number.isFinite(dx) && Number.isFinite(dy)) {
                    scrollAround(anchor.current, dx, dy);
                }
            },
        },
    });
    return <div ref={anchor} style={{ height }} />;
}
