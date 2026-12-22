// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { useSubjectScroll } from "./useSubjectScroll";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Panel({ subject }: { subject: string }) {
    return <div ref={useSubjectScroll(subject)} />;
}

it("starts another subject at its top, and leaves the same one where it was", () => {
    const host = document.createElement("div");
    const root = createRoot(host);
    act(() => root.render(<Panel subject="element:Button" />));
    const scroller = host.firstElementChild as HTMLElement;
    scroller.scrollTop = 240;
    act(() => root.render(<Panel subject="element:Button" />));
    expect(scroller.scrollTop).toBe(240);
    act(() => root.render(<Panel subject="page-1" />));
    expect(scroller.scrollTop).toBe(0);
    act(() => root.unmount());
});
