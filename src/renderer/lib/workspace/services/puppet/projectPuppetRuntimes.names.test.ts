import { beforeEach, describe, expect, it, vi } from "vitest";
import {
    createPuppetBackendSource,
    listProjectPuppetRuntimes,
    readPuppetRuntimeInstallState,
    readPuppetRuntimeStamp,
} from "./projectPuppetRuntimes";
import { removePuppetRuntime } from "./installPuppetRuntime";
import { resetProjectTrustCacheForTests } from "@/lib/workspace/projectTrust";
import { SurfacePuppetUnavailableError } from "@/lib/ui-editor/runtime/game/surfacePuppetSession";
import type { Porject } from "@/lib/workspace/project/project";

const query = vi.fn();
const requestRead = vi.fn();
const requestReadRaw = vi.fn();
const details = vi.fn();
const list = vi.fn();
const deleteDir = vi.fn();

vi.mock("@/lib/app/bridge", () => ({
    getInterface: () => ({ projectTrust: { query } }),
}));

vi.mock("@/lib/app/privilegedFacade", () => ({
    appPrivilegedFacade: {
        fs: {
            requestRead: (...args: unknown[]) => requestRead(...args),
            requestReadRaw: (...args: unknown[]) => requestReadRaw(...args),
            details: (...args: unknown[]) => details(...args),
            list: (...args: unknown[]) => list(...args),
            deleteDir: (...args: unknown[]) => deleteDir(...args),
        },
    },
}));

const project = {
    resolve: (...parts: (string | readonly string[])[]) =>
        ["D:/games/ours", ...parts.flatMap(p => (Array.isArray(p) ? p : [p]))].join("/").replace(/\/{2,}/g, "/"),
} as unknown as Porject;

/** Names a document can carry that are not one folder under `runtimes/puppet/`. */
const NOT_A_FOLDER = [
    "../../scripts",
    "..",
    ".",
    "live2d/../../../scripts",
    "live2d\\..\\..\\x",
    "/etc",
    "C:/Users/someone/Downloads/payload",
    "C:payload",
    "",
    " live2d",
    "live2d ",
    ".hidden",
    "-flag",
    "a b",
    "live2d/",
    "live2d\u0000",
];

/**
 * A backend name is read out of a character or a widget, which in a team project somebody else may
 * have written, and it was joined into the path of the module that is then imported - under the
 * trust given to this project's folder. `../../x` imported `x/index.js` from outside it.
 */
describe("a puppet backend name that is not one folder", () => {
    beforeEach(() => {
        resetProjectTrustCacheForTests();
        for (const fn of [query, requestRead, requestReadRaw, details, list, deleteDir]) fn.mockReset();
        // A trusted project: the name is all that stands between the document and the import.
        query.mockResolvedValue({ success: true, data: { trusted: true, record: null } });
        requestRead.mockResolvedValue({ success: true, data: { ok: true, data: "hash" } });
        requestReadRaw.mockResolvedValue({ success: true, data: { ok: true, data: "raw" } });
        details.mockResolvedValue({ success: true, data: { ok: true, data: { size: 10, mtime: 20 } } });
        deleteDir.mockResolvedValue({ success: true, data: { ok: true, data: undefined } });
        list.mockResolvedValue({ success: true, data: { ok: true, data: [] } });
    });

    it("still finds and loads a runtime under an ordinary name", async () => {
        for (const name of ["live2d", "spine", "my-runtime_2", "Cubism.5", "7zip"]) {
            await expect(readPuppetRuntimeStamp(project, name)).resolves.toBe("10@20");
            const source = await createPuppetBackendSource(project, name);
            expect(source.id).toBe(name);
            expect(requestRead).toHaveBeenLastCalledWith(`D:/games/ours/runtimes/puppet/${name}/index.js`, "utf-8");
        }
    });

    it.each(NOT_A_FOLDER)("mints no module URL for %j", async name => {
        const attempt = createPuppetBackendSource(project, name);
        await expect(attempt).rejects.toBeInstanceOf(SurfacePuppetUnavailableError);
        await expect(attempt).rejects.toMatchObject({ reason: "backend-missing" });
        expect(requestRead).not.toHaveBeenCalled();
        expect(requestReadRaw).not.toHaveBeenCalled();
    });

    it.each(NOT_A_FOLDER)("reads no stamp for %j, and reports nothing installed under it", async name => {
        await expect(readPuppetRuntimeStamp(project, name)).resolves.toBeNull();
        expect(details).not.toHaveBeenCalled();
        // The install state reads a name the way its text field hands it over, spaces trimmed.
        if (name.trim() === "live2d") return;
        await expect(readPuppetRuntimeInstallState(project, name)).resolves.toEqual({ status: "absent" });
        expect(details).not.toHaveBeenCalled();
    });

    it("offers only the folders it would load", async () => {
        const directory = (fileName: string) => ({ type: "directory", fileName });
        list.mockResolvedValue({
            success: true,
            data: { ok: true, data: [directory("spine"), directory("my runtime"), directory(".cache"), directory("live2d"), { type: "file", fileName: "notes" }] },
        });
        await expect(listProjectPuppetRuntimes(project)).resolves.toEqual(["live2d", "spine"]);
    });

    it.each(NOT_A_FOLDER)("removes nothing for %j", async name => {
        // What is removed is a whole directory, wherever the name led.
        await expect(removePuppetRuntime(project, name)).rejects.toThrow(/cannot be a runtime folder name/);
        expect(deleteDir).not.toHaveBeenCalled();
    });

    it("removes a runtime under an ordinary name", async () => {
        await removePuppetRuntime(project, "spine");
        expect(deleteDir).toHaveBeenCalledWith("D:/games/ours/runtimes/puppet/spine");
    });
});
