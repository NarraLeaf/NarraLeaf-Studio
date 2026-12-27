import path from "path";
import { describe, expect, it, vi } from "vitest";
import { APP_SCHEME_PRIVILEGES } from "./types";
import { PluginFrameHandler, pluginFrameHost } from "./pluginFrame";

/**
 * A packaged Studio keeps `dist` inside app.asar. Electron's patched `fs/promises` is the only
 * module that can read in there, so here it is the only one that knows these two files: node's own
 * `fs`, which `unpatchedFs` falls back to outside Electron, finds nothing at their paths - as the
 * unpatched module does in Electron.
 */
const archive = vi.hoisted(() => new Map<string, string>());
vi.mock("fs/promises", async importOriginal => {
    const real = await importOriginal<typeof import("fs/promises")>();
    const readFile = async (file: unknown, ...rest: unknown[]) => {
        const held = archive.get(String(file));
        return held === undefined ? (real.readFile as (...args: unknown[]) => Promise<unknown>)(file, ...rest) : Buffer.from(held);
    };
    return { ...real, readFile, default: { ...real, readFile } };
});

describe("a plugin frame in a packaged Studio", () => {
    it("is served its script and stylesheet from inside Studio's archive", async () => {
        const dist = path.join("resources", "app.asar", "dist");
        const scriptPath = path.join(dist, "plugin-frame", "index.js");
        const stylePath = path.join(dist, "windows", "workspace", "index.css");
        archive.set(scriptPath, "console.log('frame');");
        archive.set(stylePath, "body{color:red}");

        const pluginId = "com.example.demo";
        const handler = new PluginFrameHandler(
            "app",
            APP_SCHEME_PRIVILEGES,
            { resolvePluginFrame: async () => pluginId },
            () => scriptPath,
            () => stylePath,
        );
        const script = await handler.handle(new Request(`app://${pluginFrameHost(pluginId)}/frame.js`));
        expect(script.statusCode).toBe(200);
        expect(String(script.data)).toBe("console.log('frame');");
        const style = await handler.handle(new Request(`app://${pluginFrameHost(pluginId)}/view.css`));
        expect(style.statusCode).toBe(200);
        expect(String(style.data)).toBe("body{color:red}");
    });
});
