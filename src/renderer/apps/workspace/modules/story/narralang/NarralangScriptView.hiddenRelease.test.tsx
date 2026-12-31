// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SaveStatusService } from "@/lib/workspace/services/autosave/SaveStatusService";
import { flushPendingSaves } from "@/lib/workspace/services/autosave/flushPendingSaves";
import { NarralangScriptView } from "./NarralangScriptView";

const saveStatus = new SaveStatusService();
const context = { services: { get: (id: string) => {
    if (id === "saveStatus") return saveStatus;
    throw new Error(`No service ${id}`);
} } };
vi.mock("../../../context", () => ({ useWorkspace: () => ({ context }) }));

const fixture = vi.hoisted(() => {
    type TestModel = {
        getValue(): string;
        setTextForTest(value: string): void;
        dispose: ReturnType<typeof vi.fn>;
        change?: () => void;
    };
    type TestEditor = {
        getModel(): TestModel;
        restoreViewState: ReturnType<typeof vi.fn>;
        dispose: ReturnType<typeof vi.fn>;
    };
    return {
        models: [] as TestModel[],
        editors: [] as TestEditor[],
        viewState: { scrollTop: 24 },
    };
});

vi.mock("@/lib/i18n", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    useTranslation: () => ({ t: (key: string) => key, tn: (key: string) => key }),
}));
vi.mock("../../assets/editors/text/useTextEditorViewOptions", () => ({
    useTextEditorViewOptions: () => ({ lineNumbers: true, softWrap: false }),
}));
vi.mock("./narralangMonaco", () => ({
    defineStudioMonacoTheme: vi.fn(),
    watchStudioMonacoTheme: () => () => undefined,
    installNarralangLanguage: () => "narralang",
    WORKER_FREE_EDITOR_OPTIONS: {},
    STUDIO_MONACO_THEME: "test",
    monaco: {
        MarkerSeverity: { Error: 1 },
        editor: {
            setModelMarkers: vi.fn(),
            createModel: (value: string, _language: string) => {
                let text = value;
                const model = {
                    getValue: () => text,
                    setValue: (next: string) => { text = next; model.change?.(); },
                    setTextForTest: (next: string) => { text = next; },
                    getLineCount: () => text.split("\n").length,
                    getLineMaxColumn: () => 12,
                    dispose: vi.fn(),
                    change: undefined as (() => void) | undefined,
                };
                fixture.models.push(model);
                return model;
            },
            create: (_host: unknown, options: { model: (typeof fixture.models)[number] }) => {
                const model = options.model;
                const editor = {
                    getModel: () => model,
                    updateOptions: vi.fn(),
                    saveViewState: () => fixture.viewState,
                    restoreViewState: vi.fn(),
                    dispose: vi.fn(),
                    onDidChangeModelContent: (listener: () => void) => {
                        model.change = listener;
                        return { dispose: vi.fn() };
                    },
                    onDidFocusEditorText: () => ({ dispose: vi.fn() }),
                    onDidBlurEditorText: () => ({ dispose: vi.fn() }),
                };
                fixture.editors.push(editor);
                return editor;
            },
        },
    },
}));

afterEach(() => {
    cleanup();
    fixture.models.length = 0;
    fixture.editors.length = 0;
    vi.useRealTimers();
});

const committed = { kind: "committed" as const, diagnostics: [], renameIgnored: false };

describe("NarralangScriptView hidden release", () => {
    it.each(["flush", "close"])("keeps a hidden draft and commits it once on %s", async action => {
        const flushRef = { current: null as (() => boolean) | null };
        const commit = vi.fn(() => committed);
        const view = render(
            <NarralangScriptView
                flushRef={flushRef}
                base={null}
                text={"say a\nalpha"}
                rows={[]}
                ready
                editable
                readOnlyReason=""
                commit={commit}
                watchRejection={() => () => undefined}
                breakMerge={() => undefined}
                active
            />,
        );
        await waitFor(() => expect(fixture.editors).toHaveLength(1));
        const model = fixture.models[0];
        const firstEditor = fixture.editors[0];
        model.setTextForTest("say a\ndraft");

        vi.useFakeTimers();
        view.rerender(
            <NarralangScriptView
                flushRef={flushRef}
                base={null}
                text={"say a\nalpha"}
                rows={[]}
                ready
                editable
                readOnlyReason=""
                commit={commit}
                watchRejection={() => () => undefined}
                breakMerge={() => undefined}
                active={false}
            />,
        );
        act(() => vi.advanceTimersByTime(45_000));
        expect(firstEditor.dispose).toHaveBeenCalledTimes(1);
        expect(model.dispose).not.toHaveBeenCalled();

        view.rerender(
            <NarralangScriptView
                flushRef={flushRef}
                base={null}
                text={"say a\nalpha"}
                rows={[]}
                ready
                editable
                readOnlyReason=""
                commit={commit}
                watchRejection={() => () => undefined}
                breakMerge={() => undefined}
                active
            />,
        );
        await act(async () => {
            await Promise.resolve();
            await Promise.resolve();
        });
        expect(fixture.editors).toHaveLength(2);
        expect(fixture.models).toHaveLength(1);
        expect(fixture.editors[1].getModel()).toBe(model);
        expect(fixture.editors[1].restoreViewState).toHaveBeenCalledWith(fixture.viewState);

        view.rerender(
            <NarralangScriptView
                flushRef={flushRef}
                base={null}
                text={"say a\nalpha"}
                rows={[]}
                ready
                editable
                readOnlyReason=""
                commit={commit}
                watchRejection={() => () => undefined}
                breakMerge={() => undefined}
                active={false}
            />,
        );
        act(() => vi.advanceTimersByTime(45_000));
        if (action === "flush") {
            expect((await flushPendingSaves(context as never)).flushed).toBe(true);
            expect(commit).toHaveBeenCalledOnce();
        }
        view.unmount();
        expect(commit).toHaveBeenCalledWith("say a\ndraft", null);
        expect(commit).toHaveBeenCalledOnce();
        expect(model.dispose).toHaveBeenCalledTimes(1);
    });
});
