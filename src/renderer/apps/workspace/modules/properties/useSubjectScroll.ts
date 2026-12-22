import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * The panel's scroller, put back to the top when what it describes changes. The panel keeps one
 * scroller for every subject, so a page opened after scrolling down an element's properties started
 * partway down its own. The same subject redrawn, or renamed, keeps its place.
 */
export function useSubjectScroll(subject: string | null): RefObject<HTMLDivElement | null> {
    const scroller = useRef<HTMLDivElement | null>(null);
    useLayoutEffect(() => {
        if (scroller.current) {
            scroller.current.scrollTop = 0;
        }
    }, [subject]);
    return scroller;
}
