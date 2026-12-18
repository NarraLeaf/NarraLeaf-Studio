import { useEffect, useRef, useState, type ReactNode } from "react";
import { tabStripOverflow, type StripOverflow } from "@/apps/workspace/components/layout/tabStripOverflow";
import { cn } from "@/lib/utils/cn";

const NO_OVERFLOW: StripOverflow = { left: false, right: false };

/**
 * The one top bar shared by the voice and translation tables.
 *
 * Both tables carry the same mix of long fields and compact toggles, so every control and group
 * uses one small gap. The bar stays on one line: as the editor narrows, only the controls scroll
 * horizontally rather than breaking the toolbar into rows. Keeping the layout here stops the two
 * bars from drifting apart as controls are added or reordered.
 * Comments in English per project convention.
 */
export function TableEditorToolbar({
    table,
    children,
}: {
    table: "voice" | "localization";
    children: ReactNode;
}) {
    return (
        <div
            data-table-toolbar={table}
            className="flex min-w-0 flex-nowrap items-center gap-2 border-b border-edge px-4 py-2"
        >
            {children}
        </div>
    );
}

/** The language identity at the left end of either table's top bar. */
export function TableEditorToolbarIdentity({
    icon,
    name,
    code,
}: {
    icon: ReactNode;
    name: string;
    code: string;
}) {
    return (
        <div className="flex shrink-0 items-center gap-2">
            <span className="shrink-0 text-fg-muted">{icon}</span>
            <span className="truncate text-sm font-medium text-fg">{name}</span>
            <span className="rounded-md border border-edge px-1.5 py-0.5 text-2xs text-fg-subtle">{code}</span>
        </div>
    );
}

/**
 * Right-aligned controls on one line. When they fit they sit against the trailing edge; when the
 * editor is narrower than the controls they shrink in place and scroll horizontally. The scrollbar
 * stays hidden on the 45px bar, so clipped edges use the same fade as the editor tab strip to say
 * there are more controls in that direction.
 */
export function TableEditorToolbarControls({
    children,
    className,
}: {
    children: ReactNode;
    className?: string;
}) {
    const stripRef = useRef<HTMLDivElement>(null);
    const [overflow, setOverflow] = useState<StripOverflow>(NO_OVERFLOW);

    useEffect(() => {
        const strip = stripRef.current;
        if (!strip) {
            return;
        }

        const sync = () => {
            const next = tabStripOverflow(strip);
            setOverflow(previous => (
                previous.left === next.left && previous.right === next.right ? previous : next
            ));
        };

        sync();
        strip.addEventListener("scroll", sync, { passive: true });

        if (typeof ResizeObserver === "undefined") {
            return () => strip.removeEventListener("scroll", sync);
        }

        const observer = new ResizeObserver(sync);
        observer.observe(strip);

        // Controls inside a group keep a fixed width, but the group itself grows or shrinks with its
        // contents (the selected speaker text, a mode label, an action appearing). Watch each direct
        // child as well as the strip so an overflow fade turns on even when the strip's own width is
        // already pinned by the editor.
        const watched = new Set<Element>();
        const watchChildren = () => {
            const current = new Set(Array.from(strip.children));
            for (const child of watched) {
                if (!current.has(child)) {
                    observer.unobserve(child);
                    watched.delete(child);
                }
            }
            for (const child of current) {
                if (!watched.has(child)) {
                    watched.add(child);
                    observer.observe(child);
                }
            }
        };
        watchChildren();

        const mutations = typeof MutationObserver === "undefined"
            ? null
            : new MutationObserver(() => {
                watchChildren();
                sync();
            });
        mutations?.observe(strip, { childList: true });

        return () => {
            mutations?.disconnect();
            observer.disconnect();
            strip.removeEventListener("scroll", sync);
        };
    }, []);

    return (
        <div
            ref={stripRef}
            data-fade-start={overflow.left ? "" : undefined}
            data-fade-end={overflow.right ? "" : undefined}
            className={cn(
                "nl-no-scrollbar nl-edge-fade ml-auto flex min-w-0 flex-nowrap items-center gap-2 overflow-x-auto scroll-px-6 whitespace-nowrap",
                className,
            )}
            onWheel={event => {
                const strip = event.currentTarget;
                if (strip.scrollWidth <= strip.clientWidth + 1) {
                    return;
                }
                const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
                if (delta === 0) {
                    return;
                }
                strip.scrollLeft += delta;
            }}
        >
            {children}
        </div>
    );
}

/** A set of controls that belong to one decision, such as filters or the active work mode. */
export function TableEditorToolbarGroup({
    children,
    className,
}: {
    children: ReactNode;
    className?: string;
}) {
    return (
        <div
            data-table-toolbar-group=""
            className={cn("flex shrink-0 flex-nowrap items-center gap-2", className)}
        >
            {children}
        </div>
    );
}
