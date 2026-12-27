// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { useKeyPress } from "@xyflow/react";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DetachedWindow } from "./DetachedWindow";

vi.mock("@/lib/tooltip", () => ({ TooltipHost: () => null }));

/** React Flow's half of Delete: it listens on the document its module loaded in, the opener's. */
function Canvas({ onDelete }: { onDelete: () => void }) {
    const pressed = useKeyPress(["Backspace", "Delete"]);
    useEffect(() => {
        if (pressed) onDelete();
    }, [onDelete, pressed]);
    return <><div data-testid="node" tabIndex={0} /><input data-testid="field" /></>;
}

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    document.body.replaceChildren();
});

describe("a canvas in a detached window", () => {
    it("is reached by Delete pressed in that window, but not by one typed into a field there", () => {
        // A real second document: jsdom opens no windows, and a frame's is as separate as a popup's.
        const frame = document.body.appendChild(document.createElement("iframe"));
        const popup = frame.contentWindow!;
        vi.spyOn(window, "open").mockReturnValue(popup);
        const onDelete = vi.fn();
        render(<DetachedWindow windowKey="blueprint:test" title="Blueprint" onClosed={() => undefined}><Canvas onDelete={onDelete} /></DetachedWindow>);

        const pressDelete = (testId: string) => {
            const target = popup.document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)!;
            target.focus();
            for (const type of ["keydown", "keyup"]) {
                act(() => {
                    target.dispatchEvent(new KeyboardEvent(type, { key: "Delete", code: "Delete", bubbles: true, cancelable: true }));
                });
            }
        };

        pressDelete("node");
        expect(onDelete).toHaveBeenCalledTimes(1);

        pressDelete("field");
        expect(onDelete).toHaveBeenCalledTimes(1);
    });
});
