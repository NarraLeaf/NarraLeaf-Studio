import { constants as fsConstants, promises as fs } from "fs";
import path from "path";
import type { UpdateBlockedReason } from "@shared/constants/update";

/**
 * Whether a packaged Linux Studio can replace its own AppImage, and if not, why.
 *
 * `AppImageUpdater` replaces the file named by `APPIMAGE` and starts it again. It requires an
 * absolute path, and the operation needs the containing folder to be writable and searchable.
 * The AppRun script exported by an unpacked AppDir also sets `APPIMAGE` to `<AppDir>/AppRun`, so
 * the path alone is not enough: a real AppImage is a type-2 ELF file, while AppRun is a script.
 * A symlink is refused because `unlinkSync` would replace the link instead of its target.
 *
 * Asked once at launch: neither the file nor its folder changes while Studio runs.
 */
const APPIMAGE_HEADER_BYTES = 12;

export async function linuxSelfUpdateBlocker(appImage = process.env.APPIMAGE): Promise<UpdateBlockedReason | null> {
    if (!appImage || appImage.includes("\0") || !path.isAbsolute(appImage)) {
        return "appimage";
    }
    try {
        const stat = await fs.lstat(appImage);
        if (!stat.isFile()) {
            return "appimage";
        }
        const handle = await fs.open(appImage, "r");
        try {
            const header = Buffer.alloc(APPIMAGE_HEADER_BYTES);
            const { bytesRead } = await handle.read(header, 0, header.length, 0);
            const isElf = bytesRead === header.length
                && header[0] === 0x7f && header[1] === 0x45 && header[2] === 0x4c && header[3] === 0x46;
            const isType2AppImage = header[8] === 0x41 && header[9] === 0x49 && header[10] === 0x02;
            if (!isElf || !isType2AppImage) {
                return "appimage";
            }
        } finally {
            await handle.close();
        }
        await fs.access(path.dirname(appImage), fsConstants.W_OK | fsConstants.X_OK);
        return null;
    } catch {
        return "appimage";
    }
}
