import { beforeEach, describe, expect, it, vi } from "vitest";

type Listener = (event: Record<string, unknown>, data: unknown) => unknown;
const handlers = new Map<string, Listener>();
const listeners = new Map<string, Listener>();

vi.mock("electron", () => ({
    ipcMain: {
        handle: (channel: string, listener: Listener) => void handlers.set(channel, listener),
        on: (channel: string, listener: Listener) => void listeners.set(channel, listener),
        once: vi.fn(),
        removeListener: vi.fn(),
    },
}));

const { IPCHost, IPC_NOT_THE_PAGE, isFromFrameInsidePage } = await import("./ipcHost");

const sender = { id: 7 };
const page = { parent: null };
const pluginFrame = { parent: page };
const nested = { parent: pluginFrame };

describe("which frame an IPC message came from", () => {
    it("tells a frame inside the page from the page", () => {
        expect(isFromFrameInsidePage({ senderFrame: page })).toBe(false);
        expect(isFromFrameInsidePage({ senderFrame: pluginFrame })).toBe(true);
        expect(isFromFrameInsidePage({ senderFrame: nested })).toBe(true);
    });

    it("does not call a frame that can no longer be named a frame inside the page", () => {
        // A closing or reloading page's last messages: its frame is already gone when they are read.
        expect(isFromFrameInsidePage({ senderFrame: null })).toBe(false);
        expect(isFromFrameInsidePage({})).toBe(false);
        expect(isFromFrameInsidePage({
            get senderFrame(): never {
                throw new Error("Render frame was disposed");
            },
        })).toBe(false);
    });
});

describe("the IPC every Studio window shares", () => {
    const host = new IPCHost("test");
    const request = vi.fn(async (_sender: unknown, data: unknown) => ({ success: true as const, data }));
    const message = vi.fn();
    const requestChannel = () => [...handlers.keys()].at(-1)!;
    const messageChannel = () => [...listeners.keys()].at(-1)!;

    beforeEach(() => {
        handlers.clear();
        listeners.clear();
        request.mockClear();
        message.mockClear();
        (host.handleGlobal as (key: string, handler: unknown) => void)("someRequest", request);
        (host.onMessageGlobal as (key: string, handler: unknown) => void)("someMessage", message);
    });

    it("answers the window's own page", async () => {
        await expect(handlers.get(requestChannel())!({ sender, senderFrame: page }, { n: 1 })).resolves.toEqual({ success: true, data: { n: 1 } });
        expect(request).toHaveBeenCalledWith(sender, { n: 1 });
        listeners.get(messageChannel())!({ sender, senderFrame: page }, "hello");
        expect(message).toHaveBeenCalledWith(sender, "hello");
    });

    it("refuses a request from a frame inside the page without running its handler", async () => {
        for (const senderFrame of [pluginFrame, nested]) {
            const answer = await handlers.get(requestChannel())!({ sender, senderFrame }, { n: 1 });
            expect(answer).toMatchObject({ success: false, code: IPC_NOT_THE_PAGE });
        }
        expect(request).not.toHaveBeenCalled();
    });

    it("drops a message from a frame inside the page", () => {
        listeners.get(messageChannel())!({ sender, senderFrame: pluginFrame }, "hello");
        expect(message).not.toHaveBeenCalled();
    });

    it("still takes a closing page's last messages", async () => {
        await handlers.get(requestChannel())!({ sender, senderFrame: null }, { n: 2 });
        expect(request).toHaveBeenCalledWith(sender, { n: 2 });
        listeners.get(messageChannel())!({ sender, senderFrame: null }, "bye");
        expect(message).toHaveBeenCalledWith(sender, "bye");
    });
});
