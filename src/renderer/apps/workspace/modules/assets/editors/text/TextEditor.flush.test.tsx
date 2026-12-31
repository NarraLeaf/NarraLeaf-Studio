// @vitest-environment jsdom
import { randomUUID } from "node:crypto";
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { TextEncodingId } from "@shared/types/textEncoding";
import type { TextDocumentCommands } from "@/lib/workspace/services/ui/textDocumentStatus";
import { TextDocumentStatusService } from "@/lib/workspace/services/ui/TextDocumentStatusService";
import { SaveStatusService } from "@/lib/workspace/services/autosave/SaveStatusService";
import { flushPendingSaves } from "@/lib/workspace/services/autosave/flushPendingSaves";
import { TextEncodingEntry } from "../../../status-bar/textDocumentEntries";
import { getTextEditorTabId } from "./textEditorTabId";
import { decodeTextBytes, encodeTextBytes } from "../../../../../../../main/utils/textCodec";
import { takeUnsavedText } from "./unsavedTextBuffers";
import { TextEditor } from "./TextEditor";

const textStatus = new TextDocumentStatusService();
const saveStatus = new SaveStatusService();

const env = vi.hoisted(() => {
    const state: {
        change?: () => void;
        model: { getValue(): string; setValue(value: string): void } | null;
        readonly commands?: TextDocumentCommands;
        viewState: object | null;
        createCount: number;
        blankModel?: () => NonNullable<typeof state.model>;
    } = {
        model: null,
        get commands() { return textStatus.get("text")?.commands; },
        viewState: null,
        createCount: 0,
    };
    const disposable = () => ({ dispose: () => undefined });
    const editor = {
        onDidChangeModelContent: (listener: () => void) => { state.change = listener; return disposable(); },
        onDidChangeCursorPosition: disposable,
        onDidChangeCursorSelection: disposable,
        getModel: () => state.model,
        setModel: (model: typeof state.model) => { state.model = model; },
        getPosition: () => ({ lineNumber: 1, column: 1 }),
        getSelections: () => [],
        updateOptions: () => undefined,
        layout: () => undefined,
        saveViewState: vi.fn(() => state.viewState),
        restoreViewState: vi.fn(),
        dispose: vi.fn(),
    };
    const createModel = vi.fn((text: string) => {
        let version = 1;
        return {
            getValue: () => text,
            getVersionId: () => version,
            setValue(value: string) {
                text = value;
                version++;
                state.change?.();
            },
            setEOL: () => undefined,
            dispose: vi.fn(),
        };
    });
    const write = vi.fn<(_asset: unknown, text: string, encoding: TextEncodingId) => Promise<{
        success: boolean; error?: string;
    }>>(async () => ({ success: true }));
    const read = vi.fn(async (_path: string, _encoding: TextEncodingId) => ({ ok: true, data: "before" }));
    const readRaw = vi.fn(async () => ({ ok: true, data: new Uint8Array() }));
    const patchAssetExtras = vi.fn();
    const setModified = vi.fn();
    const showNotification = vi.fn();
    const flushOwedWrites = vi.fn(async () => undefined);
    const services = {
        get: (id: string) => {
            if (id === "saveStatus") return saveStatus;
            if (id === "character") return { flushPendingChanges: async () => undefined };
            if (id === "fileSystem") return {
                readRaw,
                read,
            };
            if (id === "assets") return {
                flushOwedWrites,
                writeAssetTextContent: write,
                getAssets: () => ({}),
                patchAssetExtras,
            };
            return {
                editor: { setModified, promote: () => undefined },
                showNotification,
                textDocumentStatus: textStatus,
                getStore: () => ({ getEditorTabsByRecency: () => [{ id: getTextEditorTabId(asset.id) }] }),
                getEvents: () => ({ on: () => () => undefined }),
            };
        },
    };
    return {
        state, editor, createModel, write, read, readRaw, patchAssetExtras, setModified, showNotification, flushOwedWrites,
        context: { services, project: { resolve: () => "asset" } },
    };
});

vi.mock("./studioMonaco", () => ({
    monaco: { editor: {
        create: () => {
            env.state.createCount += 1;
            // A freshly created Monaco editor starts with its own blank model, not the previous one.
            env.state.model = env.state.blankModel?.() ?? null;
            return env.editor;
        },
        createModel: env.createModel,
        EndOfLineSequence: { LF: 0, CRLF: 1 },
    } },
    WORKER_FREE_EDITOR_OPTIONS: {},
    STUDIO_MONACO_THEME: "test",
    defineStudioMonacoTheme: () => undefined,
    watchStudioMonacoTheme: () => () => undefined,
}));
vi.mock("@/apps/workspace/context", () => ({ useWorkspace: () => ({ context: env.context }) }));
vi.mock("@/lib/i18n", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    useTranslation: () => ({ t: (key: string) => key, locale: "en" }),
}));
vi.mock("@/apps/workspace/components/ui/freezeGuard", async () => {
    const actual = await vi.importActual<typeof import("@/apps/workspace/components/ui/freezeGuard")>(
        "@/apps/workspace/components/ui/freezeGuard",
    );
    return { ...actual, useFreezeGuard: () => actual.makeFreezeGuard(false, "") };
});
vi.mock("@/apps/workspace/hooks/useUIService", () => ({
    useTextEditorActions: () => [],
    useTextEditorLanguages: () => [],
    useTextEditorPreviews: () => [],
}));
vi.mock("./useTextEditorViewOptions", () => ({
    useTextEditorViewOptions: () => ({ lineNumbers: true, softWrap: false }),
}));

const asset = {
    id: "0f8a2c4e-1b3d-4e5f-8a9b-0c1d2e3f4a5b", type: "other", source: "local", name: "notes.txt",
};

afterEach(() => {
    cleanup();
    takeUnsavedText(asset.id);
    vi.resetAllMocks();
    env.state.change = undefined;
    vi.useRealTimers();
    env.state.model = null;
    env.state.viewState = null;
    env.state.createCount = 0;
});

describe("text editor autosave", () => {
    it("waits for a live text edit before flushing asset metadata, even before the debounce", async () => {
        const view = await openEditor("before");
        let finish!: (result: { success: boolean }) => void;
        env.write.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
        act(() => env.editor.getModel()!.setValue("latest edit"));
        await act(async () => {
            const saving = flushPendingSaves(env.context as never);
            expect(env.write).toHaveBeenCalledWith(asset, "latest edit", "utf8");
            expect(env.flushOwedWrites).not.toHaveBeenCalled();
            finish({ success: true });
            expect(await saving).toEqual({ flushed: true, failures: [] });
        });
        expect(env.flushOwedWrites).toHaveBeenCalledOnce();
        view.unmount();
        expect(env.write).toHaveBeenCalledOnce();
    });

    it("reports a rejected text write and retries it on the next workspace flush", async () => {
        await openEditor("before");
        env.write.mockResolvedValueOnce({ success: false });
        act(() => env.editor.getModel()!.setValue("draft"));
        await act(async () => {
            expect((await flushPendingSaves(env.context as never)).flushed).toBe(false);
            expect((await flushPendingSaves(env.context as never)).flushed).toBe(true);
        });
        expect(env.write).toHaveBeenCalledTimes(2);
    });

    it("reports an edited lossy decode without writing it on a workspace flush", async () => {
        env.read.mockResolvedValueOnce({ ok: true, data: "\uFFFD" });
        await openEditor("\uFFFD");
        act(() => env.editor.getModel()!.setValue("draft"));
        expect((await flushPendingSaves(env.context as never)).flushed).toBe(false);
        expect(env.write).not.toHaveBeenCalled();
    });

    it("writes a pending edit when the tab closes before the debounce", async () => {
        const view = render(<TextEditor tabId="text" payload={{ asset } as never} active />);
        await waitFor(() => expect(env.createModel).toHaveBeenCalledWith("before", "plaintext"));

        act(() => env.editor.getModel()!.setValue("latest edit"));
        view.unmount();

        expect(env.write).toHaveBeenCalledWith(asset, "latest edit", "utf8");
    });

    it("does not write the same edit twice after the tab is deactivated", async () => {
        const view = render(<TextEditor tabId="text" payload={{ asset } as never} active />);
        await waitFor(() => expect(env.createModel).toHaveBeenCalledWith("before", "plaintext"));
        act(() => env.editor.getModel()!.setValue("latest edit"));

        view.rerender(<TextEditor tabId="text" payload={{ asset } as never} active={false} />);
        await waitFor(() => expect(env.write).toHaveBeenCalledTimes(1));
        view.unmount();

        expect(env.write).toHaveBeenCalledTimes(1);
        expect(env.write).toHaveBeenCalledWith(asset, "latest edit", "utf8");
    });

    it("keeps the buffer open when saving before reopening with another encoding fails", async () => {
        env.write
            .mockResolvedValueOnce({ success: false, error: "Could not save" })
            .mockResolvedValueOnce({ success: false, error: "Could not save" });
        const view = render(<TextEditor tabId="text" payload={{ asset } as never} active />);
        await waitFor(() => expect(env.createModel).toHaveBeenCalledWith("before", "plaintext"));
        act(() => env.editor.getModel()!.setValue("latest edit"));

        await act(async () => env.state.commands?.reopenWith("gbk"));

        expect(env.write).toHaveBeenCalledWith(asset, "latest edit", "utf8");
        expect(env.read).toHaveBeenCalledTimes(1);
        expect(env.editor.getModel()!.getValue()).toBe("latest edit");
        expect(view.getByText("Could not save")).toBeTruthy();

        await act(async () => env.state.commands?.reopenWith("gbk"));
        expect(env.write).toHaveBeenCalledTimes(2);
        expect(env.read).toHaveBeenCalledTimes(1);
        expect(env.editor.getModel()!.getValue()).toBe("latest edit");
    });

    it("reopens after saving a pending edit successfully", async () => {
        render(<TextEditor tabId="text" payload={{ asset } as never} active />);
        await waitFor(() => expect(env.createModel).toHaveBeenCalledWith("before", "plaintext"));
        act(() => env.editor.getModel()!.setValue("latest edit"));

        await act(async () => env.state.commands?.reopenWith("gbk"));

        expect(env.write).toHaveBeenCalledWith(asset, "latest edit", "utf8");
        expect(env.read).toHaveBeenCalledTimes(2);
    });
});

describe("text editor hidden release", () => {
    it("retries a failed write from the retained model while the tab is still hidden", async () => {
        const view = await openEditor("before");
        env.write.mockResolvedValue({ success: false });
        act(() => env.editor.getModel()!.setValue("hidden draft"));
        vi.useFakeTimers();
        view.rerender(<TextEditor tabId="text" payload={{ asset } as never} active={false} />);
        await act(async () => { await vi.advanceTimersByTimeAsync(45_000); });
        expect(env.editor.dispose).toHaveBeenCalledOnce();
        env.write.mockResolvedValue({ success: true });
        await act(async () => {
            expect((await flushPendingSaves(env.context as never)).flushed).toBe(true);
        });
        expect(env.write).toHaveBeenLastCalledWith(asset, "hidden draft", "utf8");
        expect(env.setModified).toHaveBeenLastCalledWith("text", false);
        view.unmount();
        expect(takeUnsavedText(asset.id)).toBeUndefined();
    });

    it("keeps a dirty buffer and view state through the hidden grace period, releases Monaco, and rebuilds on return", async () => {
        const view = render(<TextEditor tabId="text" payload={{ asset } as never} active />);
        await waitFor(() => expect(env.createModel).toHaveBeenCalledWith("before", "plaintext"));
        const firstModel = env.editor.getModel()!;
        env.write.mockResolvedValue({ success: false });
        env.state.viewState = { scrollTop: 48, cursorState: [{ position: { lineNumber: 3, column: 2 } }] };
        act(() => firstModel.setValue("draft"));

        vi.useFakeTimers();
        view.rerender(<TextEditor tabId="text" payload={{ asset } as never} active={false} />);
        act(() => vi.advanceTimersByTime(30_000));
        view.rerender(<TextEditor tabId="text" payload={{ asset } as never} active />);
        expect(env.state.createCount).toBe(1);
        expect(env.editor.dispose).not.toHaveBeenCalled();

        view.rerender(<TextEditor tabId="text" payload={{ asset } as never} active={false} />);
        act(() => vi.advanceTimersByTime(44_999));
        expect(env.editor.dispose).not.toHaveBeenCalled();
        act(() => vi.advanceTimersByTime(1));
        expect(env.editor.dispose).toHaveBeenCalledTimes(1);
        expect(env.showNotification).not.toHaveBeenCalledWith(
            "assets.textEditor.unsavedHeld",
            "warning",
            expect.anything(),
        );

        vi.useRealTimers();
        view.rerender(<TextEditor tabId="text" payload={{ asset } as never} active />);
        await waitFor(() => expect(env.state.createCount).toBe(2));
        await waitFor(() => expect(env.editor.getModel()!.getValue()).toBe("draft"));
        // The retained model comes back as-is, keeping Monaco's undo stack.
        expect(env.createModel).toHaveBeenCalledTimes(1);
        expect(env.editor.restoreViewState).toHaveBeenCalledWith(env.state.viewState);
        expect(env.setModified).toHaveBeenLastCalledWith("text", true);

        // Do not leave a failed close flush in flight for the next test's shared unsaved buffer.
        env.write.mockResolvedValue({ success: true });
        view.unmount();
        await act(async () => { await Promise.resolve(); });
    });

    it.each([
        ["saved", { success: true }],
        ["one that could not be saved", { success: false }],
    ])("comes back with the document after a reopen with another encoding: %s", async (_name, answer) => {
        const props = { tabId: "text", payload: { asset } as never };
        const view = render(<TextEditor {...props} active />);
        await waitFor(() => expect(env.editor.getModel()?.getValue()).toBe("before"));
        act(() => env.editor.getModel()!.setValue("before, edited"));
        env.read.mockResolvedValue({ ok: true, data: "before, edited" });
        await act(async () => { await env.state.commands!.reopenWith("gbk"); });
        await waitFor(() => expect(env.read).toHaveBeenLastCalledWith(expect.anything(), "gbk"));
        const reopened = env.editor.getModel()!;
        env.write.mockResolvedValue(answer);
        act(() => reopened.setValue("draft"));

        // What a real Monaco starts with: an empty document of its own, at its first version.
        env.state.blankModel = () => env.createModel("");
        onTestFinished(() => { env.state.blankModel = undefined; });
        vi.useFakeTimers();
        view.rerender(<TextEditor {...props} active={false} />);
        act(() => vi.advanceTimersByTime(45_000));
        vi.useRealTimers();
        view.rerender(<TextEditor {...props} active />);
        await waitFor(() => expect(env.state.createCount).toBe(2));
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });

        expect(env.editor.getModel()).toBe(reopened);
        expect(env.editor.getModel()!.getValue()).toBe("draft");

        env.write.mockResolvedValue({ success: true });
        view.unmount();
        await act(async () => { await Promise.resolve(); });
    });
});

async function openEditor(expected: string) {
    const previous = env.editor.getModel();
    const view = render(<TextEditor tabId="text" payload={{ asset } as never} active />);
    await waitFor(() => expect(env.editor.getModel()).not.toBe(previous));
    expect(env.editor.getModel()!.getValue()).toBe(expected);
    return view;
}

async function openGbkFile() {
    const path = join(tmpdir(), `text-editor-${randomUUID()}.txt`);
    const bytes = encodeTextBytes("中文", "gbk");
    writeFileSync(path, bytes, { flag: "wx" });
    onTestFinished(() => unlinkSync(path));
    env.readRaw.mockImplementation(async () => ({ ok: true, data: new Uint8Array(readFileSync(path)) }));
    env.read.mockImplementation(async (_, encoding) => ({ ok: true, data: decodeTextBytes(readFileSync(path), encoding) }));
    env.write.mockImplementation(async (_, text, encoding) => {
        writeFileSync(path, encodeTextBytes(text, encoding));
        return { success: true };
    });
    const decoded = bytes.toString("utf8");
    expect(decoded).toContain("\uFFFD");
    const view = await openEditor(decoded);
    expect(env.read).toHaveBeenCalledWith("asset", "utf8");
    return { view, path, bytes, decoded };
}

describe("reopen with encoding", () => {
    it.each(["edited", "restored"])("preserves the %s buffer after a lossy decode", async source => {
        const { view, path, bytes, decoded } = await openGbkFile();
        const edited = `${decoded}-EDIT`;
        act(() => env.editor.getModel()!.setValue(edited));
        expect(env.setModified).toHaveBeenLastCalledWith("text", true);
        if (source === "restored") {
            view.unmount();
            expect(env.showNotification).toHaveBeenCalledWith("assets.textEditor.unsavedHeld", "warning", { sticky: true });
            await openEditor(edited);
            expect(env.setModified).toHaveBeenLastCalledWith("text", true);
        }
        const model = env.editor.getModel();
        env.read.mockClear();
        env.showNotification.mockClear();
        await act(async () => env.state.commands!.reopenWith("gbk"));

        expect.soft(env.editor.getModel()!.getValue()).toBe(edited);
        expect.soft(env.editor.getModel()).toBe(model);
        expect.soft(env.setModified).toHaveBeenLastCalledWith("text", true);
        expect.soft(env.read).not.toHaveBeenCalled();
        expect.soft(env.patchAssetExtras).not.toHaveBeenCalled();
        expect.soft(env.write).not.toHaveBeenCalled();
        expect.soft(readFileSync(path)).toEqual(bytes);
        expect.soft(env.showNotification).toHaveBeenCalledWith("workspace.shell.statusBar.unsavedChanges", "warning", expect.anything());
    });

    it("keeps an edit from a plugin while the new decoding is being read", async () => {
        const { path, bytes, decoded } = await openGbkFile();
        const model = env.editor.getModel()!;
        const pending = Promise.withResolvers<{ ok: boolean; data: string }>();
        env.read.mockReturnValueOnce(pending.promise);
        await act(async () => env.state.commands!.reopenWith("gbk"));
        expect(env.read).toHaveBeenLastCalledWith("asset", "gbk");

        act(() => model.setValue(`${decoded}-EDIT`));
        await act(async () => pending.resolve({ ok: true, data: "中文" }));

        expect(env.editor.getModel()!.getValue()).toBe(`${decoded}-EDIT`);
        expect(env.editor.getModel()).toBe(model);
        expect(env.setModified).toHaveBeenLastCalledWith("text", true);
        expect(env.patchAssetExtras).not.toHaveBeenCalled();
        expect(env.write).not.toHaveBeenCalled();
        expect(readFileSync(path)).toEqual(bytes);
        expect(env.showNotification).toHaveBeenCalledWith("workspace.shell.statusBar.unsavedChanges", "warning", expect.anything());
    });

    it("reopens an unedited lossy decode using GBK", async () => {
        const { path, bytes } = await openGbkFile();
        const model = env.editor.getModel();
        await act(async () => env.state.commands!.reopenWith("gbk"));

        expect(env.editor.getModel()).not.toBe(model);
        expect(env.editor.getModel()!.getValue()).toBe("中文");
        expect(env.patchAssetExtras).toHaveBeenCalledWith(asset, { textEncoding: "gbk" });
        expect(env.setModified).toHaveBeenLastCalledWith("text", false);
        expect(env.write).not.toHaveBeenCalled();
        expect(readFileSync(path)).toEqual(bytes);
    });

    it("allows an explicit save with encoding and then reopens the saved text", async () => {
        const { path, decoded } = await openGbkFile();
        const edited = `${decoded}-EDIT`;
        act(() => env.editor.getModel()!.setValue(edited));
        await act(async () => env.state.commands!.saveWith("utf8bom"));
        expect(env.write).toHaveBeenCalledWith(asset, edited, "utf8bom");
        expect(readFileSync(path)).toEqual(encodeTextBytes(edited, "utf8bom"));
        expect(env.setModified).toHaveBeenLastCalledWith("text", false);

        await act(async () => env.state.commands!.reopenWith("utf8"));
        expect(env.read).toHaveBeenCalledTimes(2);
        expect(env.editor.getModel()!.getValue()).toBe(edited);
        expect(env.write).toHaveBeenCalledTimes(1);
    });

    it("keeps edits made while the pre-reopen write is pending", async () => {
        const pending = Promise.withResolvers<{ success: boolean }>();
        env.write.mockReturnValueOnce(pending.promise);
        await openEditor("before");
        const model = env.editor.getModel()!;
        act(() => model.setValue("first"));
        act(() => env.state.commands!.reopenWith("gbk"));
        expect(env.write).toHaveBeenCalledWith(asset, "first", "utf8");
        act(() => model.setValue("first-EDIT"));
        await act(async () => pending.resolve({ success: true }));

        expect.soft(env.editor.getModel()!.getValue()).toBe("first-EDIT");
        expect.soft(env.setModified).toHaveBeenLastCalledWith("text", true);
        expect.soft(env.patchAssetExtras).not.toHaveBeenCalled();
        expect.soft(env.read).toHaveBeenCalledTimes(1);
    });
});

function reopenGbkFromMenu() {
    fireEvent.click(screen.getByRole("button", { name: "assets.textEditor.encodingLabel" }));
    fireEvent.click(screen.getByText("assets.textEditor.reopenWithEncoding"));
    fireEvent.click(screen.getByText("GBK"));
}

async function runAutosave() {
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
}

async function openWithDelayedSave() {
    const path = join(tmpdir(), `text-editor-${randomUUID()}.txt`);
    writeFileSync(path, "abc", { flag: "wx" });
    onTestFinished(() => unlinkSync(path));
    const first = Promise.withResolvers<void>();
    const read = Promise.withResolvers<void>();
    env.read.mockImplementation(async (_, encoding) => {
        if (encoding === "gbk") await read.promise;
        return { ok: true, data: decodeTextBytes(readFileSync(path), encoding) };
    });
    env.write.mockImplementation(async (_, text, encoding) => {
        if (text === "first") await first.promise;
        writeFileSync(path, encodeTextBytes(text, encoding));
        return { success: true };
    });
    const view = render(<>
        <TextEditor tabId={getTextEditorTabId(asset.id)} payload={{ asset } as never} active />
        <TextEncodingEntry />
    </>);
    await waitFor(() => expect(env.editor.getModel()?.getValue()).toBe("abc"));
    vi.useFakeTimers();
    const model = env.editor.getModel()!;
    act(() => model.setValue("first"));
    return { view, model, first, read, path };
}

describe("encoding menu during a save", () => {
    it.each(["before", "during"])("keeps edits typed %s the reopen request", async timing => {
        const { model, first, read, path } = await openWithDelayedSave();
        if (timing === "before") {
            await runAutosave();
        } else {
            reopenGbkFromMenu();
        }
        expect(env.write).toHaveBeenCalledWith(asset, "first", "utf8");
        act(() => model.setValue("first-EDIT"));
        if (timing === "before") reopenGbkFromMenu();
        // Give the second debounce time to fire while the first write is blocked.
        await runAutosave();
        expect.soft(env.setModified).toHaveBeenLastCalledWith(getTextEditorTabId(asset.id), true);
        expect.soft(env.read).toHaveBeenCalledTimes(1);
        await act(async () => first.resolve());
        await act(async () => read.resolve());

        expect.soft(readFileSync(path, "utf8")).toBe("first-EDIT");
        expect.soft(env.editor.getModel()!.getValue()).toBe("first-EDIT");
        expect(env.write).toHaveBeenCalledTimes(2);
        expect(env.setModified).toHaveBeenLastCalledWith(getTextEditorTabId(asset.id), false);
        if (timing === "before") {
            expect(env.editor.getModel()).not.toBe(model);
            expect(env.patchAssetExtras).toHaveBeenCalledWith(asset, { textEncoding: "gbk" });
        } else {
            expect(env.editor.getModel()).toBe(model);
            expect(env.read).toHaveBeenCalledTimes(1);
            expect(env.patchAssetExtras).not.toHaveBeenCalled();
            expect(env.showNotification).toHaveBeenCalledWith("workspace.shell.statusBar.unsavedChanges", "warning", expect.anything());
        }
    });

    it("keeps a newer model version even if autosave finished during the read", async () => {
        const { model, first, read, path } = await openWithDelayedSave();
        await runAutosave();
        reopenGbkFromMenu();
        await act(async () => first.resolve());
        expect(env.read).toHaveBeenLastCalledWith("asset", "gbk");

        act(() => model.setValue("first-EDIT"));
        await runAutosave();
        expect(env.setModified).toHaveBeenLastCalledWith(getTextEditorTabId(asset.id), false);
        await act(async () => read.resolve());

        expect(env.editor.getModel()).toBe(model);
        expect(readFileSync(path, "utf8")).toBe("first-EDIT");
        expect(env.patchAssetExtras).not.toHaveBeenCalled();
        expect(env.showNotification).toHaveBeenCalledWith("workspace.shell.statusBar.unsavedChanges", "warning", expect.anything());
    });

    it("holds the latest edit if its queued write and close retry fail", async () => {
        const { view, model, first, path } = await openWithDelayedSave();
        await runAutosave();
        act(() => model.setValue("first-EDIT"));
        env.write.mockRejectedValueOnce(new Error("disk full")).mockResolvedValueOnce({ success: false });
        reopenGbkFromMenu();
        await act(async () => first.resolve());

        expect(env.editor.getModel()).toBe(model);
        expect(model.getValue()).toBe("first-EDIT");
        expect(readFileSync(path, "utf8")).toBe("first");
        expect(env.setModified).toHaveBeenLastCalledWith(getTextEditorTabId(asset.id), true);
        expect(env.read).toHaveBeenCalledTimes(1);
        expect(env.patchAssetExtras).not.toHaveBeenCalled();
        expect(view.getByText("assets.textEditor.saveFailed")).toBeTruthy();
        await act(async () => view.unmount());
        expect(takeUnsavedText(asset.id)).toBe("first-EDIT");
    });

    it("keeps a draft when the tab closes while the reopen write is still queued", async () => {
        const { view, model, first } = await openWithDelayedSave();
        await runAutosave();
        act(() => model.setValue("first-EDIT"));
        env.write.mockResolvedValueOnce({ success: false });
        reopenGbkFromMenu();
        view.unmount();
        await act(async () => first.resolve());

        expect(env.write).toHaveBeenCalledTimes(2);
        expect(env.read).toHaveBeenCalledTimes(1);
        expect(takeUnsavedText(asset.id)).toBe("first-EDIT");
        expect(env.showNotification).toHaveBeenCalledWith("assets.textEditor.unsavedHeld", "warning", { sticky: true });
    });
});
