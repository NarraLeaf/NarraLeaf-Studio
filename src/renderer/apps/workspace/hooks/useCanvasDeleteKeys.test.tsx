// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { useKeyPress } from "@xyflow/react";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FocusManager } from "@/lib/workspace/services/ui/FocusManager";
import { FocusArea } from "@/lib/workspace/services/ui/types";
import { useCanvasDeleteKeys } from "./useCanvasDeleteKeys";

const focus = new FocusManager();
const workspace = { context: { services: { get: () => ({ focus }) } } };
vi.mock("../context", () => ({ useWorkspace: () => workspace }));

/** What React Flow does with the key it is given: act on its own selection when it goes down. */
function Canvas({ tabId, onDelete }: { tabId: string; onDelete: (tabId: string) => void }) {
    const pressed = useKeyPress(useCanvasDeleteKeys(tabId));
    useEffect(() => {
        if (pressed) onDelete(tabId);
    }, [onDelete, pressed, tabId]);
    return null;
}

afterEach(cleanup);

describe("the delete key of a canvas in an editor tab", () => {
    it("reaches only the tab being worked in", () => {
        const deleted: string[] = [];
        const onDelete = (tabId: string) => void deleted.push(tabId);
        render(<><Canvas tabId="front" onDelete={onDelete} /><Canvas tabId="behind" onDelete={onDelete} /></>);
        const press = () => {
            fireEvent.keyDown(document.body, { key: "Delete", code: "Delete" });
            fireEvent.keyUp(document.body, { key: "Delete", code: "Delete" });
        };

        act(() => focus.setFocus(FocusArea.Editor, "front"));
        press();
        expect(deleted).toEqual(["front"]);

        act(() => focus.setFocus(FocusArea.LeftPanel, "assets"));
        press();
        expect(deleted).toEqual(["front"]);
    });

    it.each([
        ["blueprint-lite/editors/BlueprintEntryTab.tsx", "deleteKeyCode={memberPanelFocusContained ? null : deleteKeys}"],
        ["story-flow/SceneFlowTab.tsx", "deleteKeyCode={deleteKeys}"],
    ])("is what %s hands its canvas", (file, wiring) => {
        const source = readFileSync(resolve(__dirname, "../modules", file), "utf8");
        expect(source).toContain("const deleteKeys = useCanvasDeleteKeys(tabId);");
        expect(source).toContain(wiring);
    });
});
