import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from "react";
import { createPortal } from "react-dom";
import { ALargeSmall, Bold, Braces, ChevronDown, ChevronRight, Image as ImageIcon, Italic, Palette, Pause as PauseIcon, Smile, Sparkles, Superscript, Type } from "lucide-react";
import { ProjectPalette } from "@/apps/workspace/modules/properties/framework/fields/ProjectPalette";
import { addRecentColor, useRecentColors } from "@/apps/workspace/modules/properties/framework/fields/recentColors";
import { parseColorValue } from "@/apps/workspace/modules/properties/framework/utils/colorUtils";
import { useTranslation } from "@/lib/i18n";
import { useRichToolbarExpanded } from "./storyEditorSessionStore";
import { defaultInterpolationForKind, getLastInterpolationKind } from "./storyInterpolation";
import { RubyPopover } from "./RubyPopover";
import { TypePopover } from "./TypePopover";
import { EffectPopover } from "./EffectPopover";
import { useInlineTextEffects } from "@/lib/plugins/inlineTextEffectRegistry";
import type { ActiveMarks, RichTextInputHandle, RubyTarget, TypeTarget } from "./RichTextInput";
import { TooltipGroup } from "@/lib/tooltip";
import { useFloatingLayer, useHostDocument } from "@/lib/components/layout";
import { keepStoryKeysInPopover } from "./PausePopover";

/** Fallback quick colors shown until the author has built up a recent-colors history. */
const DEFAULT_SWATCHES = ["#ffffff", "#f87171", "#fb923c", "#facc15", "#4ade80", "#38bdf8", "#a78bfa"];
/**
 * Four, not seven. The colours were more than half the strip, and the swatches favour the author's
 * recent ones anyway - a fifth-most-recent colour is one the palette answers better than a permanent
 * seat does, and the seats it gave back are what the type panel and the marks in it are set in.
 */
const SWATCH_COUNT = 4;
/**
 * The keyboard's cursor inside the strip. See `.nl-focus-ring` in styles.css for why it is a hand-
 * written rule and not `focus:ring-2`: a global `button:focus { box-shadow: none !important }`
 * discards Tailwind's ring while leaving every one of its custom properties correctly resolved, so
 * the utility measures as applied and photographs as absent.
 *
 * Plain `:focus`, not `:focus-visible`. The strip's `onMouseDown` calls `preventDefault`, so a
 * pointer press never focuses one of these buttons at all — focus arrives here by exactly one route,
 * the keyboard, and the indicator can be unconditional instead of resting on a browser heuristic
 * about whether a programmatic `.focus()` counts as "visible".
 */
const FOCUS_RING = "nl-focus-ring";
/**
 * The keys the strip owns while it has focus — navigation, exit, and the two the browser turns into
 * a button press. They are held back from the global keybinding service; see `onStripKeyDown`.
 */
const STRIP_KEYS = new Set(["Tab", "Escape", "Enter", " ", "Spacebar"]);
const BTN = `grid h-6 w-6 place-items-center rounded-md text-fg-muted hover:bg-fill hover:text-fg ${FOCUS_RING}`;
const BTN_ACTIVE = `grid h-6 w-6 place-items-center rounded-md bg-primary/25 text-primary ${FOCUS_RING}`;
/**
 * A control with nothing in reach to act on. Kept in the strip rather than hidden - the strip is the
 * list of what this editor can do to a line, and a tool that comes and goes with the selection has
 * to be hunted for every time.
 *
 * `aria-disabled` and an inert handler rather than the `disabled` attribute, which is what carries
 * the hint: a disabled control takes no pointer events, so its `title` never appears, and the one
 * thing an author standing in front of an unavailable tool needs is the sentence saying what would
 * make it available. It also stays in the strip's Tab cycle, so the keyboard reaches that sentence
 * on the same terms the pointer does.
 */
const BTN_INERT = `grid h-6 w-6 place-items-center rounded-md text-fg-subtle ${FOCUS_RING}`;
/**
 * The rect of the nearest ancestor that actually scrolls — the pane the toolbar has to stay inside.
 * The toolbar is a `fixed` portal, so nothing clips it for free: without this it happily floats over
 * the tab strip, or stays pinned in place after its row has scrolled away.
 */
function scrollClipRect(el: HTMLElement): DOMRect | null {
    for (let node = el.parentElement; node; node = node.parentElement) {
        const overflowY = globalThis.window.getComputedStyle(node).overflowY;
        if (overflowY === "auto" || overflowY === "scroll") {
            return node.getBoundingClientRect();
        }
    }
    return null;
}

/** Clear air between the end of the row above's line and the strip laid past it. */
const ROW_ABOVE_GAP = 8;

/**
 * Where the line of the row above `row` ends, in viewport x, or null when there is no row there.
 *
 * The row above is whichever row is drawn just over `row`'s top edge at the line's first character,
 * so a nested row, a dialogue head and a command row all answer alike. Its line is its text: the
 * nametag, the words, a command's head and values. Its trailing controls are not (they are marked
 * `data-story-row-trailing` in `StorySceneEditorRows`), nor is any picture, which never ends a line.
 */
function lineEndOfRowAbove(row: HTMLElement, x: number, rowTop: number, band: number): number | null {
    const doc = row.ownerDocument;
    const above = doc.elementsFromPoint(x + 1, rowTop - 2)
        .map(element => element.closest<HTMLElement>("[data-story-row-block-id]"))
        .find((candidate): candidate is HTMLElement => candidate !== null && candidate !== row && !candidate.contains(row));
    if (!above) {
        return null;
    }
    const walker = doc.createTreeWalker(above, NodeFilter.SHOW_TEXT);
    const range = doc.createRange();
    let end: number | null = null;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent?.trim() || node.parentElement?.closest("[data-story-row-trailing]")) {
            continue;
        }
        range.selectNodeContents(node);
        for (const rect of Array.from(range.getClientRects())) {
            // Only the line the strip would lie over: a paragraph's earlier lines are out of its reach.
            if (rect.width > 0 && rect.bottom > rowTop - band) {
                end = end === null ? rect.right : Math.max(end, rect.right);
            }
        }
    }
    return end;
}

/** The strip's top-left corner, in viewport coordinates. */
export type RichTextToolbarPlacement = { top: number; left: number };

/**
 * Where the strip sits, in viewport coordinates.
 *
 * Pure, and separate from the effect that measures, because the one thing it guarantees carries the
 * whole design and is worth a test of its own:
 *
 * > **The strip is drawn against the row it belongs to - immediately above it, at the first
 * > character of its line - and always wholly inside the pane. It never covers the row it belongs
 * > to, and it never asks any row for a pixel of height.**
 *
 * The two halves of that are answers to two different questions, and they were settled separately.
 *
 * **Height.** The strip floats. It is a `fixed` portal, so no row's box changes when the caret
 * arrives or leaves; a row that grew on entry and shrank on exit would move every line beneath it
 * twice per edit, and holding still is worth more than any placement it would buy. Nothing below is
 * allowed to walk that back.
 *
 * **Distance.** The tools belong beside the words they act on. The strip rests directly on the row's
 * top edge, which leaves the line's own padding of clear air between the strip and the glyphs it is
 * above, and it begins at the line's first character unless the row above holds that place (below).
 *
 * Anchoring horizontally to the caret instead would be nearer still on a long line, and is rejected:
 * a strip that slides while the author types puts its controls somewhere new on every keystroke, and
 * a tool you have to re-find is worse than one a little further away. The line's first character is
 * a landmark that does not move, and the expanded strip spans far enough along the line to sit over
 * most carets anyway.
 *
 * **The row above.** Resting on the row's top edge, the strip lies over the lower part of the row
 * above, and at the line's first character that is exactly where that row says what it is - a
 * speaker's nametag, a command's head (`@外观`). Covering those cost the author the one word that
 * tells the row above apart, so the strip starts past the end of that row's line (`clearOfAbove`)
 * whenever the column has room for it there, and covers nothing of it. A row above whose line runs
 * to the column's end leaves no such room; the strip then ends at the column's edge as before, over
 * that row's last words, never its first. It still stops short of the column's right edge, so that
 * row's own controls stay clickable, and it is shorter than a row, so it reaches only one row.
 *
 * When the pane has no room above - the top row, or a row scrolled against the top edge - the strip
 * goes immediately beneath the row instead, at the line's first character.
 *
 * `null` when the row has been scrolled far enough out of the pane that there is less of it left
 * than the strip is tall, or when neither band fits inside the pane. Pinning the strip to the pane's
 * edge instead would leave it hanging beside a line nobody can see, still taking the clicks meant
 * for whatever is really there.
 */
export function richTextToolbarPlacement(input: {
    /** The row's box. The strip is placed against one of its horizontal edges, never inside it. */
    rowTop: number;
    rowBottom: number;
    /** The left edge of the row's text column - the first character of the line being edited. */
    textLeft: number;
    /** The right edge of that column. Past it are the row's own controls, which stay clickable. */
    columnRight: number;
    /**
     * Where the line of the row above ends, plus a gap: the strip above the row starts no further left
     * than this, so it covers nothing of that row. Null when there is no row above to keep clear of.
     */
    clearOfAbove?: number | null;
    paneTop: number;
    paneBottom: number;
    paneLeft: number;
    width: number;
    height: number;
}): RichTextToolbarPlacement | null {
    const visibleTop = Math.max(input.rowTop, input.paneTop);
    const visibleBottom = Math.min(input.rowBottom, input.paneBottom);
    if (visibleBottom - visibleTop < input.height) {
        return null;
    }
    // The line's first character, given up only as far as it must be: enough to keep the strip off
    // the row's controls, and then enough to keep it on screen. Both clamps only ever move it left,
    // so the strip can end short of the column but never past it.
    const clamp = (x: number) => Math.max(input.paneLeft, Math.min(x, input.columnRight - input.width));
    const left = clamp(input.textLeft);
    const above = input.rowTop - input.height;
    if (above >= input.paneTop) {
        return { top: above, left: clamp(Math.max(input.textLeft, input.clearOfAbove ?? input.textLeft)) };
    }
    const below = input.rowBottom;
    if (below + input.height <= input.paneBottom) {
        return { top: below, left };
    }
    return null;
}

/** Case-insensitive normalized hex key so colors from mixed sources compare reliably. */
function colorKey(color: string): string {
    return parseColorValue(color, { hex: color, alpha: 1 }).hex.toLowerCase();
}

/** Keep the contentEditable selection alive when a toolbar control is pressed. */
function keepFocus(event: { preventDefault: () => void }) {
    event.preventDefault();
}

export type RichTextToolbarHandle = {
    /**
     * `Tab` (or `Shift+Tab`) arrived from the field. Collapsed, this opens the strip and leaves the
     * caret where it is — the author asked to *see* the tools, and one keystroke should not also move
     * them out of their sentence; a second Tab then walks in. Expanded, focus enters the strip.
     *
     * Returns whether the key was taken, so the field can fall back to the browser if there is no
     * strip to enter (a read-only row never mounts one).
     */
    enterFromEditor: (backwards: boolean) => boolean;
};

/**
 * Floating rich-text control strip for the row being edited. Rendered in a portal with a high
 * z-index (positioned from the edit box) so it always reliably receives clicks regardless of row
 * stacking, and drawn immediately above the line it acts on, beginning where that line begins - see
 * {@link richTextToolbarPlacement}, which is where the whole of that argument is written down.
 * Collapsed to a small chip by default; its expanded state is shared across the whole Studio
 * session (see {@link useRichToolbarExpanded}).
 *
 * Reachable by keyboard as well as by pointer: `Tab` from the field walks in, `Tab`/`Shift+Tab` cycle
 * the controls, `Escape` hands the line back. The two input routes are deliberately not symmetric —
 * a pointer press never focuses a control (see {@link FOCUS_RING}), a keyboard one always does — and
 * every command below therefore has to put focus back where the author left it (see `keepKeyboard`).
 */
export const RichTextToolbar = forwardRef<RichTextToolbarHandle, {
    editor: RefObject<RichTextInputHandle | null>;
    anchorRef: RefObject<HTMLElement | null>;
    commitGuard?: RefObject<boolean>;
    active?: ActiveMarks;
    /** Whether any story variable is declared; the interpolation button hints when none exist. */
    hasVariables?: boolean;
    /** True on a dialogue row with a speaking character — the only place an expression token applies. */
    canInsertEvent?: boolean;
    /** Insert a reveal-time expression event for the row's character. */
    onInsertEvent?: () => void;
    /** Open the image picker and insert the chosen image at the caret. */
    onInsertImage?: () => void;
    /** Insert a value chip and open its picker; without it the button only inserts. */
    onInsertValue?: () => void;
    /** `Escape` inside the strip, or collapsing it: put the caret back in the line being edited. */
    onReturnToText?: () => void;
}>(function RichTextToolbar(props, ref) {
    const { t } = useTranslation();
    const [expanded, setExpanded] = useRichToolbarExpanded();
    const stripRef = useRef<HTMLDivElement | null>(null);
    /**
     * The positioned box the strip is drawn in, and the thing the placement measures.
     *
     * It is rendered before it has anywhere to be - hidden, at the viewport's corner - so that the
     * first pass through the layout effect below has a real width and height to place. Laid out but
     * invisible: `visibility: hidden` keeps the box measurable while taking it out of hit testing and
     * out of the accessibility tree, and React flushes a layout effect's state before the browser
     * paints, so the unplaced pass is never a frame anybody sees.
     */
    const wrapRef = useRef<HTMLDivElement | null>(null);
    const [pos, setPos] = useState<RichTextToolbarPlacement | null>(null);
    const [palette, setPalette] = useState<{ top: number; left: number } | null>(null);
    const paletteBtnRef = useRef<HTMLButtonElement | null>(null);
    const palettePanelRef = useRef<HTMLDivElement | null>(null);
    /** Whether the palette was opened from the keyboard, which decides where its Escape returns to. */
    const paletteFromKeyboardRef = useRef(false);
    const doc = useHostDocument();
    /**
     * The colour picker the palette's custom swatch opens. It is portalled to the body on its own,
     * so it is named here as part of the palette: focus moving into it is not focus leaving.
     */
    const colorPickerPanelRef = useMemo(() => ({
        get current(): HTMLElement | null {
            return doc.querySelector<HTMLElement>("[data-color-picker-panel]");
        },
    }), [doc]);
    /**
     * The ruby popover's anchor, and the words it opened on.
     *
     * Both are captured at open time rather than read live. The reading, because writing it
     * re-renders the strip and a popover reading `active.ruby` would reset its own field to what it
     * had just written. The range, because the draft is written when the popover closes and the
     * ordinary way to close it is a click back into the sentence, which moves the caret first.
     */
    const [ruby, setRuby] = useState<{ top: number; left: number; bottom: number; target: RubyTarget } | null>(null);
    const rubyBtnRef = useRef<HTMLButtonElement | null>(null);
    /**
     * The type panel's anchor and the characters it is editing, both captured at open time. The
     * range for the reason the ruby popover captures its own: the panel takes the focus, so by the
     * time a control is pressed the field no longer has a selection to resolve.
     */
    const [typePanel, setTypePanel] = useState<{ top: number; left: number; bottom: number; target: TypeTarget } | null>(null);
    const typeBtnRef = useRef<HTMLButtonElement | null>(null);
    /** The effects panel's anchor and characters, captured at open time like the type panel's. */
    const [effectPanel, setEffectPanel] = useState<{ top: number; left: number; bottom: number; target: TypeTarget } | null>(null);
    const effectBtnRef = useRef<HTMLButtonElement | null>(null);
    /**
     * The inline effects the loaded plugins contribute. The control is drawn only when there is at
     * least one: without a plugin offering an effect it would open an empty panel.
     */
    const effects = useInlineTextEffects();
    const active = props.active ?? { bold: false, italic: false, canRuby: false, hasSelection: false };
    /**
     * What the type panel can act on: a selection, or a run that already carries one of its marks.
     * Same rule as the ruby control, and for the same reason - a mark is set over characters, and a
     * collapsed caret does not name any.
     */
    const canType = Boolean(typePanel)
        || active.hasSelection
        || active.emphasis !== undefined
        || active.fontSizeStep !== undefined
        || active.cps !== undefined;
    /** What the effects panel can act on, by the type panel's rule. */
    const canEffect = Boolean(effectPanel) || active.hasSelection || active.effect !== undefined;
    const recent = useRecentColors();
    // Quick swatches favour the author's recently used colors, padded with defaults so the strip
    // always stays full and stable-width.
    const swatches = useMemo(() => {
        const seen = new Set<string>();
        const out: string[] = [];
        for (const color of [...recent, ...DEFAULT_SWATCHES]) {
            const key = colorKey(color);
            if (seen.has(key)) {
                continue;
            }
            seen.add(key);
            out.push(color);
            if (out.length >= SWATCH_COUNT) {
                break;
            }
        }
        return out;
    }, [recent]);
    const activeKey = active.color ? colorKey(active.color) : null;

    useLayoutEffect(() => {
        let raf1 = 0;
        let raf2 = 0;
        /**
         * The row's own height is the one input that changes without a scroll or a window resize:
         * typing past the end of the line wraps it, and the row grows beneath the strip. Nothing
         * else here would notice, and a strip placed under a row - the top-row case - would stay
         * where the row's old bottom edge was, adrift in the middle of the paragraph.
         *
         * Attached from inside `update` rather than here, because on the pass this effect makes at
         * mount the anchor is not attached yet: React runs a child's layout effects before the
         * parent whose element the anchor names, so `anchorRef.current` is null until the frames
         * below. Whichever pass first finds a row is the one that starts watching it.
         */
        const rowResize = new ResizeObserver(() => update());
        let observed: HTMLElement | null = null;
        const update = () => {
            const anchor = props.anchorRef.current;
            if (!anchor) {
                setPos(null);
                return;
            }
            const box = wrapRef.current;
            if (!box) {
                return;
            }
            // The ROW's box, not the field's: the strip is placed against the row's edges, so it is
            // the row that has to be measured. (The two are the same rectangle on a text row - see
            // `ROW_TEXT_HIT_BLEED` - but the row is what the rule is about, and what a regression
            // would be measured against.) The field is still what gives the horizontal: it is the
            // text column, and the strip begins where its words do.
            const row = anchor.closest<HTMLElement>("[data-story-row-block-id]") ?? anchor;
            if (observed !== row) {
                rowResize.disconnect();
                rowResize.observe(row);
                observed = row;
            }
            const rowRect = row.getBoundingClientRect();
            const column = anchor.getBoundingClientRect();
            const clip = scrollClipRect(anchor);
            // Measured rather than declared. The strip's width depends on what this row can do (a
            // narration line has no expression control) and its height on which of the two forms it
            // is showing, and both are what the placement subtracts to find the strip's own corner -
            // a constant that drifted from the rendered box would leave a gap, or sink the strip
            // into the words it is supposed to sit above.
            const size = box.getBoundingClientRect();
            const aboveEnd = lineEndOfRowAbove(row, column.left, rowRect.top, size.height);
            setPos(richTextToolbarPlacement({
                rowTop: rowRect.top,
                rowBottom: rowRect.bottom,
                textLeft: column.left,
                columnRight: column.right,
                clearOfAbove: aboveEnd === null ? null : aboveEnd + ROW_ABOVE_GAP,
                paneTop: clip ? clip.top : 0,
                paneBottom: clip ? clip.bottom : globalThis.window.innerHeight,
                paneLeft: clip ? clip.left : 0,
                width: size.width,
                height: size.height,
            }));
        };
        update();
        // Re-measure across the next frames: entering edit mode focuses the row, which can scroll
        // it into view after the first measure — without this the toolbar can appear misplaced /
        // off-screen until the next scroll.
        raf1 = requestAnimationFrame(() => {
            update();
            raf2 = requestAnimationFrame(update);
        });
        window.addEventListener("scroll", update, true);
        window.addEventListener("resize", update);
        return () => {
            cancelAnimationFrame(raf1);
            cancelAnimationFrame(raf2);
            rowResize.disconnect();
            window.removeEventListener("scroll", update, true);
            window.removeEventListener("resize", update);
        };
    }, [props.anchorRef, expanded]);

    // --- keyboard navigation ------------------------------------------------------------------
    //
    // Read off the DOM rather than kept in state. The strip's contents are conditional (the
    // expression button only exists on a dialogue row with a speaker) and re-ordering (applying a
    // colour promotes it in the recent-colours list), so any index table held in React would be a
    // second source of truth that drifts from the one the author is actually looking at.

    /** Every control in the strip, in visual order. Index 0 is the collapse chevron. */
    const controls = () => Array.from(stripRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);

    /** Focus the nth control, wrapping in both directions. `-1` is the last one. */
    const focusControl = (index: number) => {
        const items = controls();
        if (items.length === 0) {
            return false;
        }
        items[((index % items.length) + items.length) % items.length].focus();
        return true;
    };

    /**
     * Run a command and leave the keyboard where it was.
     *
     * Every command here ends up calling `editor.focus()` — the field owns the caret, and a mark has
     * to be applied to a live selection. That is right for a pointer press, where the button never
     * had focus to begin with, and wrong for a keyboard one: the author is still walking the strip
     * and expects the next `Tab` to reach the next control, not to leave the toolbar entirely.
     *
     * The re-focus is deferred a frame because the command re-renders the strip underneath it. It
     * prefers the same *element* over the same index, so applying a colour keeps the author on that
     * colour rather than on whatever the promotion pushed into that slot.
     */
    const keepKeyboard = (run: () => void) => {
        const from = stripRef.current?.contains(globalThis.document.activeElement)
            ? (globalThis.document.activeElement as HTMLElement)
            : null;
        const index = from ? controls().indexOf(from as HTMLButtonElement) : -1;
        run();
        if (!from) {
            return;
        }
        requestAnimationFrame(() => {
            if (from.isConnected && stripRef.current?.contains(from)) {
                from.focus();
            } else if (index >= 0) {
                focusControl(index);
            }
        });
    };

    const collapse = () => {
        setExpanded(false);
        // The control the author was standing on is about to unmount. Without this the row would be
        // left with focus on <body>, which reads to the commit guard as "the author left the row".
        props.onReturnToText?.();
    };

    useImperativeHandle(ref, () => ({
        enterFromEditor: (backwards) => {
            if (!expanded) {
                setExpanded(true);
                return true;
            }
            // Index 1, not 0: the collapse chevron is the way *out* of the strip, so landing on it
            // would put the author one keystroke from undoing the thing they just asked for. It stays
            // in the cycle — `Shift+Tab` off bold reaches it — it is just never where you arrive.
            return focusControl(backwards ? -1 : 1);
        },
        // `controls`/`focusControl` read refs only; `expanded` is the whole state this depends on.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }), [expanded, setExpanded]);

    const onStripKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
        if (!STRIP_KEYS.has(event.key)) {
            // Everything else still reaches the global bindings — Mod+Z should undo from in here too.
            return;
        }
        // `KeybindingService` listens on `window` and only stands aside for *editable* targets. A
        // focused toolbar button is not editable, so without this every key pressed in the strip also
        // runs the row's own binding: Tab indents the row, Escape closes the inspector, and — the one
        // that made the whole strip look broken — Enter hits the service's `preventDefault()` before
        // the browser can turn it into a click, so activating a control did nothing whatsoever.
        //
        // Stopping here is enough because React attaches a portal's listener to the portal container
        // (`document.body`), which the native event reaches before `window`. Enter and Space are then
        // deliberately left to fall through this handler: the browser's own button activation is the
        // thing being protected, so it must not be prevented, only shielded.
        event.stopPropagation();
        if (event.key === "Tab") {
            event.preventDefault();
            const at = controls().indexOf(globalThis.document.activeElement as HTMLButtonElement);
            focusControl(at + (event.shiftKey ? -1 : 1));
            return;
        }
        if (event.key === "Escape") {
            event.preventDefault();
            // One rung per press (interaction model, rule 1). An open palette is its own rung and
            // closes first, with focus staying on the button that opened it; only the next Escape
            // hands the line back. Neither rung commits anything.
            if (palette) {
                closePalette("trigger");
                return;
            }
            props.onReturnToText?.();
        }
    };

    /**
     * The ruby popover is a rung of the same Escape ladder as the palette, but it owns its own
     * Escape: it holds a draft to discard, which no other rung has, and its field takes the focus,
     * so the key never reaches `onStripKeyDown` at all.
     */
    const openRuby = () => {
        // The range is settled here, while the caret is still where the author left it. `active.ruby`
        // would answer the same question, but reading both off one resolution keeps the field, the
        // remove button and the eventual write talking about the same words.
        const target = props.editor.current?.getRubyTarget();
        if (!target) {
            return;
        }
        const rect = rubyBtnRef.current?.getBoundingClientRect();
        if (props.commitGuard) {
            props.commitGuard.current = true;
        }
        setRuby({
            top: rect?.top ?? 120,
            left: rect?.left ?? 120,
            bottom: rect?.bottom ?? 140,
            target,
        });
    };
    /**
     * Always back to the line, where the palette splits by how it was left. There is no split to
     * make: the popover autofocuses its field, so by the time it closes the author is standing in
     * the popover and not in the strip, whichever way they arrived.
     */
    const closeRuby = () => {
        if (props.commitGuard) {
            props.commitGuard.current = false;
        }
        setRuby(null);
        props.editor.current?.focus();
    };

    /**
     * The panel guards the commit for as long as it is open, the way the palette and the ruby popover
     * do: it is portalled to the body, so a press inside it takes focus off the row, and the row
     * reads that as the author having left the line.
     */
    const openType = () => {
        const target = props.editor.current?.getTypeTarget();
        if (!target) {
            return;
        }
        const rect = typeBtnRef.current?.getBoundingClientRect();
        if (props.commitGuard) {
            props.commitGuard.current = true;
        }
        setTypePanel({
            top: rect?.top ?? 120,
            left: rect?.left ?? 120,
            bottom: rect?.bottom ?? 140,
            target,
        });
    };
    const closeType = () => {
        if (props.commitGuard) {
            props.commitGuard.current = false;
        }
        setTypePanel(null);
        props.editor.current?.focus();
    };

    const openEffect = () => {
        const target = props.editor.current?.getEffectTarget();
        if (!target) {
            return;
        }
        const rect = effectBtnRef.current?.getBoundingClientRect();
        if (props.commitGuard) {
            props.commitGuard.current = true;
        }
        setEffectPanel({
            top: rect?.top ?? 120,
            left: rect?.left ?? 120,
            bottom: rect?.bottom ?? 140,
            target,
        });
    };
    const closeEffect = () => {
        if (props.commitGuard) {
            props.commitGuard.current = false;
        }
        setEffectPanel(null);
        props.editor.current?.focus();
    };

    const applyColor = (color: string) => {
        props.editor.current?.setColor(color);
        addRecentColor(color);
    };
    const openPalette = () => {
        paletteFromKeyboardRef.current = Boolean(stripRef.current?.contains(doc.activeElement));
        const rect = paletteBtnRef.current?.getBoundingClientRect();
        if (props.commitGuard) {
            props.commitGuard.current = true;
        }
        setPalette(rect
            ? { top: Math.min(rect.bottom + 6, window.innerHeight - 260), left: Math.max(8, Math.min(rect.left, window.innerWidth - 224)) }
            : { top: 120, left: 120 });
    };
    /**
     * `returnTo` says where the caret goes. "editor" is the pointer path — the palette is done, the
     * author is back in their sentence. "trigger" is the keyboard path: they are still walking the
     * strip and only closed one rung of the ladder, so focus stays on the button they opened it from.
     */
    const closePalette = (returnTo: "editor" | "trigger" = "editor") => {
        if (props.commitGuard) {
            props.commitGuard.current = false;
        }
        setPalette(null);
        if (returnTo === "trigger") {
            paletteBtnRef.current?.focus();
            return;
        }
        props.editor.current?.focus();
    };

    /**
     * The palette is a floating layer of its own rather than a rung the strip answers for. Opened
     * with the pointer, focus stayed in the line, so its Escape went to the field - which left the
     * row - and the strip, which knew about the palette, never heard it. It takes the focus now, and
     * its Escape closes it alone, splitting by how it was opened the way the button does: back to
     * the line after the pointer, back to the button after the keyboard. Tab out of it lands on the
     * strip's next control, the button being its owner.
     */
    useFloatingLayer({
        open: Boolean(pos && palette),
        onClose: () => closePalette(paletteFromKeyboardRef.current ? "trigger" : "editor"),
        panelRef: palettePanelRef,
        ownerRefs: [paletteBtnRef, colorPickerPanelRef],
    });

    // Light dismiss: close the palette on any pointerdown outside it, but let the event fall through
    // to whatever was clicked (a toolbar swatch, the editor) so the author keeps working without a
    // second click. The nested color-picker panel and the palette button count as "inside".
    useEffect(() => {
        if (!palette) {
            return;
        }
        const onDown = (event: MouseEvent) => {
            const target = event.target as HTMLElement | null;
            if (
                palettePanelRef.current?.contains(target) ||
                paletteBtnRef.current?.contains(target) ||
                target?.closest?.("[data-color-picker-panel]")
            ) {
                return;
            }
            closePalette();
        };
        globalThis.document.addEventListener("mousedown", onDown, true);
        return () => globalThis.document.removeEventListener("mousedown", onDown, true);
        // closePalette is recreated each render but only reads stable refs/props.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [palette]);

    const strip = expanded ? (
        <TooltipGroup
            ref={stripRef}
            data-rt-toolbar
            role="toolbar"
            aria-label={t("story.richText.tools")}
            className="flex items-center gap-0.5 rounded-md border border-edge bg-surface-raised px-1 py-0.5 shadow-lg"
            onMouseDown={keepFocus}
            onKeyDown={onStripKeyDown}
        >
            <button type="button" className={BTN} onClick={collapse} data-tip={t("story.richText.collapse")} aria-label={t("story.richText.collapse")}>
                <ChevronDown className="h-3.5 w-3.5" />
            </button>
            <div className="mx-0.5 h-4 w-px bg-fill" />
            <button type="button" className={active.bold ? BTN_ACTIVE : BTN} aria-pressed={active.bold} onClick={() => keepKeyboard(() => props.editor.current?.toggleMark("bold"))} data-tip={t("story.richText.bold")} aria-label={t("story.richText.bold")}>
                <Bold className="h-3.5 w-3.5" />
            </button>
            <button type="button" className={active.italic ? BTN_ACTIVE : BTN} aria-pressed={active.italic} onClick={() => keepKeyboard(() => props.editor.current?.toggleMark("italic"))} data-tip={t("story.richText.italic")} aria-label={t("story.richText.italic")}>
                <Italic className="h-3.5 w-3.5" />
            </button>
            {/*
              * NOT wrapped in `keepKeyboard`: like the expression button this one hands the author to a
              * popover, and that popover's field wants the focus. Dragging it back to the strip a frame
              * later would put the caret somewhere other than the reading being typed.
              */}
            <button
                ref={rubyBtnRef}
                type="button"
                className={!active.canRuby ? BTN_INERT : active.ruby || ruby ? BTN_ACTIVE : BTN}
                aria-disabled={!active.canRuby}
                aria-pressed={Boolean(active.ruby)}
                aria-expanded={Boolean(ruby)}
                onClick={() => {
                    if (!active.canRuby) {
                        return;
                    }
                    if (ruby) {
                        closeRuby();
                        return;
                    }
                    openRuby();
                }}
                data-tip={active.canRuby ? t("story.richText.ruby") : t("story.richText.rubyHint")} aria-label={active.canRuby ? t("story.richText.ruby") : t("story.richText.rubyHint")}
            >
                <Superscript className="h-3.5 w-3.5" />
            </button>
            {/*
              * NOT wrapped in `keepKeyboard`: this hands the author to a panel whose own controls take
              * the focus, and dragging it back to the strip a frame later would take them out of it.
              */}
            <button
                ref={typeBtnRef}
                type="button"
                className={!canType ? BTN_INERT : typePanel || active.emphasis || active.fontSizeStep !== undefined || active.cps !== undefined ? BTN_ACTIVE : BTN}
                aria-disabled={!canType}
                aria-expanded={Boolean(typePanel)}
                onClick={() => {
                    if (!canType) {
                        return;
                    }
                    if (typePanel) {
                        closeType();
                        return;
                    }
                    openType();
                }}
                data-tip={canType ? t("story.richText.type") : t("story.richText.typeHint")}
                aria-label={canType ? t("story.richText.type") : t("story.richText.typeHint")}
            >
                <ALargeSmall className="h-3.5 w-3.5" />
            </button>
            {effects.length > 0 ? (
                // NOT wrapped in `keepKeyboard`, for the type panel's reason.
                <button
                    ref={effectBtnRef}
                    type="button"
                    className={!canEffect ? BTN_INERT : effectPanel || active.effect ? BTN_ACTIVE : BTN}
                    aria-disabled={!canEffect}
                    aria-expanded={Boolean(effectPanel)}
                    onClick={() => {
                        if (!canEffect) {
                            return;
                        }
                        if (effectPanel) {
                            closeEffect();
                            return;
                        }
                        openEffect();
                    }}
                    data-tip={canEffect ? t("story.richText.effects") : t("story.richText.effectsHint")}
                    aria-label={canEffect ? t("story.richText.effects") : t("story.richText.effectsHint")}
                >
                    <Sparkles className="h-3.5 w-3.5" />
                </button>
            ) : null}
            <div className="mx-0.5 h-4 w-px bg-fill" />
            {swatches.map(color => {
                const isActive = activeKey !== null && colorKey(color) === activeKey;
                return (
                    <button
                        key={color}
                        type="button"
                        // The active swatch already wears a ring, so the focus indicator has to be
                        // told apart from it rather than layered on top: an accent-coloured OUTLINE,
                        // against the active one's foreground-coloured box-shadow ring.
                        className={`h-4 w-4 rounded-full border transition-transform hover:scale-110 ${FOCUS_RING} ${
                            isActive ? "scale-110 border-fg ring-2 ring-fg/80 ring-offset-1 ring-offset-surface-raised" : "border-edge-strong"
                        }`}
                        style={{ backgroundColor: color }}
                        aria-pressed={isActive}
                        // The active swatch takes its colour off again: there was no way back to the
                        // default colour, and white is not the default.
                        onClick={() => keepKeyboard(() => (isActive ? props.editor.current?.setColor("") : applyColor(color)))}
                        data-tip={isActive ? t("story.richText.clearTextColor") : t("story.richText.textColor", { color })}
                        aria-label={isActive ? t("story.richText.clearTextColor") : t("story.richText.textColor", { color })}
                    />
                );
            })}
            <button
                ref={paletteBtnRef}
                type="button"
                className={`${BTN} relative ${palette ? "bg-fill text-fg" : ""}`}
                aria-expanded={Boolean(palette)}
                onClick={() => (palette
                    // Closing it from the keyboard leaves the author on this button — they are still
                    // in the strip. Closing it with the pointer hands the line back, as before.
                    ? closePalette(stripRef.current?.contains(globalThis.document.activeElement) ? "trigger" : "editor")
                    : openPalette())}
                data-tip={t("story.richText.moreColors")}
                aria-label={t("story.richText.moreColors")}
            >
                <Palette className="h-3.5 w-3.5" />
                {active.color ? (
                    <span
                        className="pointer-events-none absolute bottom-0 right-0 h-1.5 w-1.5 rounded-full border border-black/50"
                        style={{ backgroundColor: active.color }}
                    />
                ) : null}
            </button>
            <div className="mx-0.5 h-4 w-px bg-fill" />
            <button type="button" className={BTN} onClick={() => keepKeyboard(() => props.editor.current?.insertPause(true))} data-tip={t("story.richText.insertPause")} aria-label={t("story.richText.insertPause")}>
                <PauseIcon className="h-3.5 w-3.5" />
            </button>
            <button
                type="button"
                className={BTN}
                // With a host to open the picker, the chip is inserted and its picker opened in one
                // motion, as the expression button does - an empty chip that then had to be found and
                // clicked was a value button that inserted nothing. That path takes the focus into the
                // picker, so it is not wrapped in `keepKeyboard`.
                onClick={() => (props.onInsertValue
                    ? props.onInsertValue()
                    : keepKeyboard(() => props.editor.current?.insertInterpolation(defaultInterpolationForKind(getLastInterpolationKind()))))}
                data-tip={props.hasVariables ? t("story.richText.insertValue") : t("story.richText.insertValueHint")} aria-label={props.hasVariables ? t("story.richText.insertValue") : t("story.richText.insertValueHint")}
            >
                <Braces className="h-3.5 w-3.5" />
            </button>
            {props.onInsertImage ? (
                // NOT wrapped in `keepKeyboard`: the asset picker takes focus and is the whole point of
                // this button; restoring the caret a frame later would close or obscure the picker.
                <button
                    type="button"
                    className={BTN}
                    onClick={() => props.onInsertImage?.()}
                    data-tip={t("story.richText.insertImage")}
                    aria-label={t("story.richText.insertImage")}
                >
                    <ImageIcon className="h-3.5 w-3.5" />
                </button>
            ) : null}
            {props.canInsertEvent ? (
                // NOT wrapped in `keepKeyboard`: this one opens the expression popover on the chip it
                // just inserted, and that popover wants the focus. Dragging it back to the strip a
                // frame later would take the author out of the editor they were just handed.
                <button type="button" className={BTN} onClick={() => props.onInsertEvent?.()} data-tip={t("story.richText.insertExpression")} aria-label={t("story.richText.insertExpression")}>
                    <Smile className="h-3.5 w-3.5" />
                </button>
            ) : null}
        </TooltipGroup>
    ) : (
        <button
            type="button"
            data-rt-toolbar
            className="inline-flex h-6 items-center gap-1 rounded-md border border-edge bg-surface-raised px-1.5 text-2xs text-fg-muted shadow transition-colors hover:text-fg"
            onMouseDown={keepFocus}
            onClick={() => setExpanded(true)}
            data-tip={t("story.richText.tools")} aria-label={t("story.richText.tools")}
        >
            <Type className="h-3 w-3" />
            <ChevronRight className="h-3 w-3" />
        </button>
    );

    return createPortal(
        <>
            <div
                ref={wrapRef}
                className="fixed z-[55]"
                // Unplaced, it waits in the viewport's corner with nothing to show. It is still laid
                // out, which is the point: the placement reads its size from here (see `wrapRef`).
                style={pos ? { top: pos.top, left: pos.left } : { top: 0, left: 0, visibility: "hidden" }}
            >
                {strip}
            </div>
            {pos && palette ? (
                <div
                    ref={palettePanelRef}
                    className="fixed z-[70] w-52 rounded-lg border border-edge bg-surface-raised p-2 shadow-2xl"
                    style={{ top: palette.top, left: palette.left }}
                    onMouseDown={event => event.stopPropagation()}
                    onKeyDown={keepStoryKeysInPopover}
                >
                    <ProjectPalette
                        value={active.color}
                        onPick={(color, commit) => {
                            props.editor.current?.setColor(color);
                            if (commit) {
                                addRecentColor(color);
                                closePalette();
                            }
                        }}
                    />
                </div>
            ) : null}
            {pos && typePanel ? (
                <TypePopover
                    anchor={typePanel}
                    anchorRef={typeBtnRef}
                    target={typePanel.target}
                    onSet={(mark, value, target) => props.editor.current?.setTypeMark(mark, value, target)}
                    onClose={() => closeType()}
                />
            ) : null}
            {pos && effectPanel ? (
                <EffectPopover
                    anchor={effectPanel}
                    anchorRef={effectBtnRef}
                    target={effectPanel.target}
                    effects={effects}
                    onSet={(value, target) => props.editor.current?.setTypeMark("effect", value, target)}
                    onClose={() => closeEffect()}
                />
            ) : null}
            {pos && ruby ? (
                <RubyPopover
                    anchor={ruby}
                    anchorRef={rubyBtnRef}
                    value={ruby.target.ruby}
                    onCommit={value => props.editor.current?.setRuby(value, ruby.target)}
                    onRemove={() => {
                        props.editor.current?.setRuby(null, ruby.target);
                        closeRuby();
                    }}
                    onClose={() => closeRuby()}
                />
            ) : null}
        </>,
        document.body,
    );
});
