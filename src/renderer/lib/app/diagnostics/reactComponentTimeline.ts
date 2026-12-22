/**
 * Keeps React's development-build timings from piling up in a window's memory.
 *
 * React's development build writes a User Timing measure for every component it re-renders, carrying a
 * printed diff of that component's props. The buffer behind `performance` has no limit and the browser
 * never clears it, so a development window grew for as long as it was used and no garbage collection
 * gave anything back: MEASURED in Dev Mode from a source checkout, about 4,300 entries and 7 MB for
 * every "open the Save page, save, go back", which read as the game leaking. React's production build,
 * which every packaged Studio and every built game has, writes none of them.
 *
 * So each entry is cleared once it has been written. DevTools still draws React's component track: it
 * reads the trace, not this buffer. Entries that are not React's are left alone - the game's own `nl.*`
 * timeline among them, which plugins read.
 *
 * Comments in English per project convention.
 */

/** React starts the name of every component entry with a zero-width space. */
const REACT_COMPONENT_ENTRY_PREFIX = "\u200b";

export function installReactComponentTimelineDrain(timeline: Performance = performance): () => void {
    if (typeof PerformanceObserver === "undefined") {
        return () => undefined;
    }
    const observer = new PerformanceObserver(list => {
        // Clearing is by name, so once per name is enough however many entries it had.
        const names = new Set<string>();
        for (const entry of list.getEntries()) {
            if (entry.name.startsWith(REACT_COMPONENT_ENTRY_PREFIX)) {
                names.add(entry.name);
            }
        }
        for (const name of names) {
            timeline.clearMeasures(name);
        }
    });
    observer.observe({ type: "measure", buffered: true });
    return () => observer.disconnect();
}
