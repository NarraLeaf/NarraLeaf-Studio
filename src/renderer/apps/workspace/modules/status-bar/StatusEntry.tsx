import React, { createContext, useContext } from "react";

/**
 * True while a run mode (Dev Mode / Preview / Build) is active, i.e. the whole status bar is painted
 * in the theme colour. Cells read this to switch to on-primary ink instead of the muted greys they
 * use over the resting `bg-surface-sunken`. Provided by {@link StatusBar}.
 */
export const StatusBarRunningContext = createContext(false);

/**
 * True while Studio runs in experimental mode, i.e. the whole status bar is painted in the warning
 * colour for the life of the session. Cells read this to take warning ink over that wash. Provided
 * by {@link StatusBar}, and it wins over the running wash - the mode has to stay legible while a
 * run is in flight, which is exactly when a test condition is being exercised.
 */
export const StatusBarExperimentalContext = createContext(false);

/**
 * True while an agent connected over MCP is at work in this project, i.e. the whole status bar is
 * washed in the success colour - the author watching the agent sees at a glance that edits are not
 * theirs. Provided by {@link StatusBar}; the experimental and running washes both win over it, so a
 * play-test the agent starts still reads as a run. False while the author has the agent paused.
 */
export const StatusBarAgentContext = createContext(false);

/**
 * The registry id of the entry being rendered, supplied by {@link StatusBar} so that the cell can
 * label itself.
 *
 * Through a context rather than a prop because entries take no props by design (see
 * `StatusBarEntryModule`), and on the cell rather than on the wrapper for a reason that matters:
 * most entries render `null` most of the time, and an id sitting on a wrapper that is still in the
 * tree would claim a cell is on screen when nothing is. A hook that answers "present" for an empty
 * cell is worse than no hook - it is how a verification run goes green having measured a thing that
 * was never drawn.
 */
/**
 * True while any of the three washes is painting the whole bar (run, experimental, agent).
 *
 * For a cell that colours a *part* of itself - a figure beside a label - rather than handing a tone
 * to {@link StatusEntry}: the semantic colours are picked against the resting `bg-surface-sunken`,
 * and over a wash they fall to about 2:1 (grey and red on the agent green alike). Under a wash such
 * a part takes the cell's own ink instead, which each wash has already chosen to be readable.
 */
export function useStatusBarWashed(): boolean {
    const running = useContext(StatusBarRunningContext);
    const experimental = useContext(StatusBarExperimentalContext);
    const agent = useContext(StatusBarAgentContext);
    return running || experimental || agent;
}

export const StatusBarEntryIdContext = createContext<string | undefined>(undefined);

/**
 * One cell in the status bar. Entries render at most a small icon plus a short label; anything
 * longer belongs in a panel. Passing `onClick` turns the cell into a button (hover highlight
 * included), otherwise it is inert text.
 *
 * `onClick` receives the mouse event because some cells open a context menu, which has to be
 * positioned at the pointer. Handlers that do not care simply ignore the argument - a `() => void`
 * is assignable here, so every existing caller and every plugin-registered `StatusBarItem.command`
 * keeps working untouched.
 */
export function StatusEntry({
    onClick,
    tooltip,
    children,
    emphasis = false,
    tone: toneOverride,
    ariaLabel,
    dataAttributes,
}: {
    onClick?: (event: React.MouseEvent) => void;
    tooltip?: string;
    children: React.ReactNode;
    emphasis?: boolean;
    /**
     * A tailwind text-colour class that replaces the cell's resting ink, for a value that is
     * *wrong* rather than merely notable - today only the text editor's encoding token, which turns
     * `text-danger` when the file did not survive the decode. Ignored while a run mode or an agent
     * is painting the whole bar: warning and danger ink fall to about 2.4:1 over either wash, so the
     * wash's own ink is the only readable option there.
     */
    tone?: string;
    /** For a cell whose visible text is a bare value that reads as nothing to a screen reader. */
    ariaLabel?: string;
    /** Verification hooks the cell wants on its element, e.g. `data-text-editor-encoding`. */
    dataAttributes?: Record<string, string>;
}) {
    const running = useContext(StatusBarRunningContext);
    const experimental = useContext(StatusBarExperimentalContext);
    const agent = useContext(StatusBarAgentContext);
    const entryId = useContext(StatusBarEntryIdContext);
    const attributes = { "data-status-bar-entry-id": entryId, ...dataAttributes };
    // The tint change eases over 300ms to match the whole-bar transition in StatusBar, so the ink
    // and the background arrive together rather than the text snapping ahead of the wash.
    const tone = running
        ? `${emphasis ? "text-on-primary" : "text-on-primary/85"} ${
            onClick ? "cursor-default hover:bg-on-primary/15 hover:text-on-primary" : ""
        }`
        : experimental
            ? `${toneOverride ?? (emphasis ? "text-warning" : "text-warning/85")} ${
                onClick ? "cursor-default hover:bg-warning/20 hover:text-warning" : ""
            }`
            // Body ink rather than success ink: at the depth the agent wash is drawn, green text on
            // green wash falls to about 3:1, below what 2xs text needs. The wash carries the colour;
            // the words only have to be read. The override goes for the same reason - warning and
            // danger ink sit near 2.4:1 on this green in both themes.
            : agent
                ? `${emphasis ? "text-fg" : "text-fg/80"} ${
                    onClick ? "cursor-default hover:bg-success/30 hover:text-fg" : ""
                }`
                : `${toneOverride ?? (emphasis ? "text-fg-muted" : "text-fg-subtle")} ${
                    onClick ? "cursor-default hover:bg-fill hover:text-fg" : ""
                }`;
    const className = `flex h-full items-center gap-1.5 px-2 text-2xs transition-colors duration-300 ${tone}`;
    if (!onClick) {
        return (
            <span className={className} data-tip={tooltip} aria-label={ariaLabel} {...attributes}>
                {children}
            </span>
        );
    }
    return (
        <button
            type="button"
            onClick={onClick}
            data-tip={tooltip}
            aria-label={ariaLabel}
            className={className}
            {...attributes}
        >
            {children}
        </button>
    );
}
