import { beforeEach, describe, expect, it, vi } from "vitest";
import { listDevModePuppetBackendModules } from "./devModePuppetHost";

const list = vi.fn();
const requestRead = vi.fn();
const requestReadRaw = vi.fn();

vi.mock("@/lib/app/bridge", () => ({
    getInterface: () => ({
        fs: {
            list: (...args: unknown[]) => list(...args),
            requestRead: (...args: unknown[]) => requestRead(...args),
            requestReadRaw: (...args: unknown[]) => requestReadRaw(...args),
        },
    }),
}));

describe("the runtimes a Dev Mode window loads", () => {
    beforeEach(() => {
        for (const fn of [list, requestRead, requestReadRaw]) fn.mockReset();
        requestRead.mockResolvedValue({ success: true, data: { ok: true, data: "hash" } });
        requestReadRaw.mockResolvedValue({ success: true, data: { ok: true, data: "raw" } });
    });

    it("loads the folders the editor would, and no folder whose name is not a backend's", async () => {
        const directory = (fileName: string) => ({ type: "directory", fileName });
        list.mockResolvedValue({
            success: true,
            data: { ok: true, data: [directory("live2d"), directory("my runtime"), directory(".cache"), directory("spine"), { type: "file", fileName: "readme" }] },
        });

        const modules = await listDevModePuppetBackendModules("D:/games/ours");

        expect(modules.map(module => module.id)).toEqual(["live2d", "spine"]);
        expect(requestRead.mock.calls.map(call => call[0])).toEqual([
            "D:/games/ours/runtimes/puppet/live2d/index.js",
            "D:/games/ours/runtimes/puppet/spine/index.js",
        ]);
    });

    it("lets a backend name its own siblings and nothing above them", async () => {
        list.mockResolvedValue({ success: true, data: { ok: true, data: [{ type: "directory", fileName: "live2d" }] } });
        const [module] = await listDevModePuppetBackendModules("D:/games/ours");
        await expect(module!.resolveFile!("core/live2dcubismcore.wasm")).resolves.toContain("raw");
        expect(requestReadRaw).toHaveBeenLastCalledWith("D:/games/ours/runtimes/puppet/live2d/core/live2dcubismcore.wasm");
        await expect(module!.resolveFile!("../../../scripts/main.ts")).rejects.toThrow(/escapes/);
    });
});
