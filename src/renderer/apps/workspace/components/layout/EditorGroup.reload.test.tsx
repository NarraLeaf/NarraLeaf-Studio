// @vitest-environment jsdom
import React, { useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkspaceContext } from "@/lib/workspace/services/services";
import { UIStore } from "@/lib/workspace/services/ui/UIStore";
import { FocusManager } from "@/lib/workspace/services/ui/FocusManager";
import { createVcsChangesTab } from "../../modules/vcs-changes/openVcsChangesTab";
import { createVcsCompareTab } from "../../modules/vcs-changes/openVcsCompareTab";
import type { EditorGroup as EditorGroupType } from "../../registry/types";

/**
 * Which open tabs are mounted again when the project is re-read.
 *
 * Opening a version, leaving it and restoring one each re-read the whole project, and an editor whose
 * scene is gone has to find that out - so tabs are remounted. A comparison holds nothing a re-read can
 * take away, and being remounted sent an author who looked at a version half-way through a list of
 * changes back to its first file.
 */

const fixture = vi.hoisted(() => ({
    context: null as unknown,
    registry: null as unknown,
    generation: 0,
}));

vi.mock("../../context", () => ({ useWorkspace: () => ({ context: fixture.context, recovery: true }) }));
vi.mock("../../registry", () => ({ useRegistry: () => fixture.registry }));
vi.mock("../../hooks", () => ({
    useKeybinding: () => {},
    contextual: (predicate: unknown) => predicate,
    whenEditorTabsFocused: () => () => true,
    useMaxActiveEditors: () => 3,
}));
vi.mock("../../hooks/useShortcutLabels", () => ({ useShortcutLabels: () => ({ forBinding: () => undefined }) }));
vi.mock("../ui/ShortcutContextMenu", () => ({ ShortcutContextMenu: () => null }));
vi.mock("@/lib/workspace/hooks/useWorkspaceReloadGeneration", () => ({
    useWorkspaceReloadGeneration: () => fixture.generation,
}));
vi.mock("@/lib/i18n", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    useTranslation: () => ({ t: (key: string) => key }),
}));
// What the tabs draw is not the question here, and a stand-in with a place to lose is put in anyway.
vi.mock("../../modules/vcs-changes/VcsChangesTab", () => ({ VcsChangesTab: () => null }));
vi.mock("../../modules/vcs-changes/VcsCompareTab", () => ({ VcsCompareTab: () => null }));
vi.mock("../WorkspacePanelErrorBoundary", () => ({
    WorkspacePanelErrorBoundary: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("./useEditorGroupDrop", async () => {
    const { useRef } = await import("react");
    return {
        useEditorGroupDrop: () => ({ dropTargetProps: {}, stripRef: useRef(null), zone: null, insertion: null }),
    };
});

import { EditorGroup } from "./EditorGroup";

/** A tab body with a place in it to lose. */
function Counter() {
    const [count, setCount] = useState(0);
    return <button type="button" onClick={() => setCount(count + 1)}>{`place ${count}`}</button>;
}

beforeEach(() => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    fixture.generation = 0;
    const store = new UIStore();
    fixture.context = {
        services: { get: () => ({ focus: new FocusManager(), getStore: () => store }) },
    } as unknown as WorkspaceContext;
    fixture.registry = {
        editorLayout: null,
        closeEditorTab: vi.fn(),
        closeEditorTabs: vi.fn(),
        setActiveEditorTab: vi.fn(),
    };
});

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

function placeAfterReload(tab: EditorGroupType["tabs"][number]): string | null {
    const group: EditorGroupType = { id: "g", focus: tab.id, tabs: [{ ...tab, component: Counter }] };
    (fixture.registry as { editorLayout: unknown }).editorLayout = group;
    const view = render(<EditorGroup group={group} />);
    fireEvent.click(screen.getByText("place 0"));
    expect(screen.queryByText("place 1")).not.toBeNull();
    act(() => { fixture.generation += 1; });
    view.rerender(<EditorGroup group={{ ...group }} />);
    return screen.getByText(/^place/).textContent;
}

describe("open tabs when the project is re-read", () => {
    it("mounts an ordinary tab again, so it looks its subject up afresh", () => {
        expect(placeAfterReload({ id: "scene", title: "Scene", component: Counter })).toBe("place 0");
    });

    it.each([
        ["the project against its last version", createVcsChangesTab({ mode: "working-tree" })],
        ["two versions", createVcsChangesTab({ mode: "between", from: "a", to: "b", fromNumber: 1, toNumber: 2 })],
        ["one document side by side", createVcsCompareTab({
            comparison: { mode: "between", from: "a", to: "b", fromNumber: 1, toNumber: 2 },
            path: "editor/story/index.json",
            name: "Story list",
        })],
    ])("leaves a comparison of %s where the author was in it", (_name, tab) => {
        expect(placeAfterReload(tab)).toBe("place 1");
    });

    it("mounts the merge again, because it is a view of the project in this window", () => {
        expect(placeAfterReload(createVcsChangesTab({ mode: "resolve" }))).toBe("place 0");
    });
});
