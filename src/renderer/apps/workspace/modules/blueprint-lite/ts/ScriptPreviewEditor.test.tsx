// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ScriptPreviewEditor, ScriptSourceView } from "./ScriptPreviewEditor";

const fixture = vi.hoisted(() => ({
    read: vi.fn(),
    viewState: null as object | null,
    editors: [] as Array<{ dispose: ReturnType<typeof vi.fn>; restoreViewState: ReturnType<typeof vi.fn> }>,
    models: [] as Array<{ dispose: ReturnType<typeof vi.fn> }>,
}));
vi.mock("@/apps/workspace/context", () => {
    const context = {
        services: { get: () => ({ read: fixture.read }) },
        project: { getConfig: () => ({ projectPath: "/project" }), resolve: (parts: string[]) => parts.join("/") },
    };
    return { useWorkspace: () => ({ isInitialized: true, context }) };
});
vi.mock("@/lib/i18n", async importOriginal => {
    const translator = { t: (key: string) => key, tn: (key: string) => key, has: () => false, locale: "en" };
    return { ...(await importOriginal<Record<string, unknown>>()), useTranslation: () => translator };
});
vi.mock("./ScriptOpenMenu", () => ({ ScriptOpenMenu: () => null }));
vi.mock("@/apps/workspace/modules/assets/editors/text/studioMonaco", () => ({
    defineStudioMonacoTheme: () => undefined,
    watchStudioMonacoTheme: () => () => undefined,
    WORKER_FREE_EDITOR_OPTIONS: {},
    STUDIO_MONACO_THEME: "test",
    monaco: { editor: { create: (host: HTMLElement, options: { value: string }) => {
        let text = options.value;
        host.textContent = text;
        const model = {
            getValue: () => text,
            setValue: (value: string) => { text = value; host.textContent = value; },
            dispose: vi.fn(),
        };
        const editor = {
            getModel: () => model,
            saveViewState: vi.fn(() => fixture.viewState),
            restoreViewState: vi.fn(),
            dispose: vi.fn(),
        };
        fixture.models.push(model);
        fixture.editors.push(editor);
        return editor;
    } } },
}));

afterEach(() => {
    cleanup();
    fixture.read.mockReset();
    fixture.viewState = null;
    fixture.editors.length = 0;
    fixture.models.length = 0;
    vi.useRealTimers();
});

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(done => { resolve = done; });
    return { promise, resolve };
}

describe("script preview reads", () => {
    it("keeps the current script when an earlier read completes later", async () => {
        const earlier = deferred<{ ok: true; data: string }>();
        const current = deferred<{ ok: true; data: string }>();
        fixture.read.mockReturnValueOnce(earlier.promise).mockReturnValueOnce(current.promise);
        const view = render(<ScriptSourceView scriptRef="scripts/first.ts" />);
        view.rerender(<ScriptSourceView scriptRef="scripts/second.ts" />);
        await act(async () => { current.resolve({ ok: true, data: "second source" }); await current.promise; });
        await waitFor(() => expect(view.container.textContent).toContain("second source"));
        await act(async () => { earlier.resolve({ ok: true, data: "first source" }); await earlier.promise; });
        expect(view.container.textContent).toContain("second source");
        expect(view.container.textContent).not.toContain("first source");
    });

    it("keeps the latest refresh when two reads finish out of order", async () => {
        const earlier = deferred<{ ok: true; data: string }>();
        const current = deferred<{ ok: true; data: string }>();
        fixture.read.mockReturnValueOnce(earlier.promise).mockReturnValueOnce(current.promise);
        const view = render(<ScriptSourceView scriptRef="scripts/first.ts" />);
        fireEvent.click(view.getByRole("button", { name: "common.refresh" }));
        await act(async () => { current.resolve({ ok: true, data: "new source" }); await current.promise; });
        await waitFor(() => expect(view.container.textContent).toContain("new source"));
        await act(async () => { earlier.resolve({ ok: true, data: "old source" }); await earlier.promise; });
        expect(view.container.textContent).toContain("new source");
        expect(view.container.textContent).not.toContain("old source");
    });
});

describe("script preview hidden release", () => {
    it("releases a hidden editor after the grace period and rebuilds the latest source with its view state", async () => {
        fixture.read
            .mockResolvedValueOnce({ ok: true, data: "first source" })
            .mockResolvedValueOnce({ ok: true, data: "updated source" });
        const view = render(
            <ScriptPreviewEditor tabId="script" payload={{ scriptRef: "scripts/first.ts" } as never} active />,
        );
        await waitFor(() => expect(view.container.textContent).toContain("first source"));
        const first = fixture.editors[0];
        fixture.viewState = { scrollTop: 24, cursorState: [{ position: { lineNumber: 2, column: 3 } }] };

        vi.useFakeTimers();
        view.rerender(
            <ScriptPreviewEditor tabId="script" payload={{ scriptRef: "scripts/first.ts" } as never} active={false} />,
        );
        act(() => vi.advanceTimersByTime(44_999));
        expect(first.dispose).not.toHaveBeenCalled();
        expect(fixture.models[0].dispose).not.toHaveBeenCalled();
        act(() => vi.advanceTimersByTime(1));
        expect(first.dispose).toHaveBeenCalledTimes(1);
        expect(fixture.models[0].dispose).toHaveBeenCalledTimes(1);

        vi.useRealTimers();
        fireEvent.click(view.getByRole("button", { name: "common.refresh" }));
        await waitFor(() => expect(fixture.read).toHaveBeenCalledTimes(2));
        await act(async () => { await Promise.resolve(); });

        view.rerender(
            <ScriptPreviewEditor tabId="script" payload={{ scriptRef: "scripts/first.ts" } as never} active />,
        );
        await waitFor(() => expect(fixture.editors).toHaveLength(2));
        await waitFor(() => expect(view.container.textContent).toContain("updated source"));
        expect(fixture.editors[1].restoreViewState).toHaveBeenCalledWith(fixture.viewState);
        expect(fixture.editors[1].dispose).not.toHaveBeenCalled();
    });
});
