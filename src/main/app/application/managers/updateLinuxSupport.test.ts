import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { linuxSelfUpdateBlocker } from "./updateLinuxSupport";

/** ELF header with the type-2 AppImage magic at bytes 8-10. */
const APPIMAGE_HEADER = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00, 0x41, 0x49, 0x02, 0x00]);

describe("linuxSelfUpdateBlocker", () => {
    let folder: string;
    let appImage: string;
    let locked = false;

    beforeEach(() => {
        folder = fs.mkdtempSync(path.join(os.tmpdir(), "nls-linux-update-"));
        appImage = path.join(folder, "NarraLeaf-Studio.AppImage");
        fs.writeFileSync(appImage, APPIMAGE_HEADER);
        locked = false;
    });

    afterEach(() => {
        if (locked) {
            fs.chmodSync(folder, 0o755);
        }
        fs.rmSync(folder, { recursive: true, force: true });
    });

    it("qualifies a type-2 AppImage in a writable folder", async () => {
        expect(await linuxSelfUpdateBlocker(appImage)).toBeNull();
    });

    it("rejects a missing, relative, directory, or non-AppImage path", async () => {
        expect(await linuxSelfUpdateBlocker(undefined)).toBe("appimage");
        expect(await linuxSelfUpdateBlocker("NarraLeaf-Studio.AppImage")).toBe("appimage");
        expect(await linuxSelfUpdateBlocker(folder)).toBe("appimage");
        fs.writeFileSync(appImage, "#!/usr/bin/env bash\n");
        expect(await linuxSelfUpdateBlocker(appImage)).toBe("appimage");
    });

    it("rejects an unpacked AppRun path, which AppRun exports as APPIMAGE", async () => {
        const appRun = path.join(folder, "AppRun");
        fs.writeFileSync(appRun, "#!/usr/bin/env bash\n");
        expect(await linuxSelfUpdateBlocker(appRun)).toBe("appimage");
    });

    it("rejects an ELF that is not a type-2 AppImage", async () => {
        const header = Buffer.from(APPIMAGE_HEADER);
        header[10] = 0x01;
        fs.writeFileSync(appImage, header);
        expect(await linuxSelfUpdateBlocker(appImage)).toBe("appimage");
    });

    it("rejects a symlink rather than replacing the link", async () => {
        if (process.platform === "win32") {
            return;
        }
        const link = path.join(folder, "linked.AppImage");
        fs.symlinkSync(appImage, link);
        expect(await linuxSelfUpdateBlocker(link)).toBe("appimage");
    });

    it("rejects an AppImage in a folder it cannot write", async () => {
        if (process.platform === "win32" || process.getuid?.() === 0) {
            return;
        }
        fs.chmodSync(folder, 0o555);
        locked = true;
        expect(await linuxSelfUpdateBlocker(appImage)).toBe("appimage");
    });
});
