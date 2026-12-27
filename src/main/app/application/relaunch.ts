import type { RelaunchOptions } from "electron";

/**
 * Relaunch target for the running Studio.
 *
 * Inside an AppImage `process.execPath` points at the binary in the temporary mount, which is gone
 * once this process exits. `APPIMAGE` is the file on disk that can be started again. Everywhere else
 * Electron's default relaunch is already right.
 */
export function studioRelaunchOptions(
    env: NodeJS.ProcessEnv = process.env,
    platform: NodeJS.Platform = process.platform,
): RelaunchOptions | undefined {
    if (platform === "linux" && env.APPIMAGE) {
        return { execPath: env.APPIMAGE };
    }
    return undefined;
}
