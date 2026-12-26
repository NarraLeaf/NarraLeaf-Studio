import path from "path";
import { describe, expect, it } from "vitest";
import { BLUEPRINT_DOCUMENT_SCHEMA_VERSION } from "@shared/types/blueprint/schema";
import type { GameRuntimePackV1 } from "@shared/types/gameRuntime";
import {
    assetHostHeaders,
    resolveInsideRoot,
    resolveModelBundleKey,
    resolveRuntimeAssetPath,
    resolveRuntimeHostFile,
    resolveRuntimeStaticPath,
} from "./runtimeProtocol";

function createPack(): GameRuntimePackV1 {
    return {
        schemaVersion: 2,
        generatedAt: "2026-01-01T00:00:00.000Z",
        mode: "preview",
        runtimeVersion: "0.0.1",
        project: {
            name: "Preview Game",
        },
        entry: {
            kind: "surface",
            surfaceId: "surface-main",
        },
        bundle: {
            bundleId: "bundle",
            revision: 1,
            timestamp: "2026-01-01T00:00:00.000Z",
            ui: {
                uidoc: {
                    schemaVersion: 10,
                    id: "ui",
                    name: "UI",
                    surfaces: [],
                    elements: {},
                },
                uigraphs: {
                    schemaVersion: 2,
                    blueprintDocument: {
                        schemaVersion: BLUEPRINT_DOCUMENT_SCHEMA_VERSION,
                        blueprints: {},
                        ownerRecords: {},
                    },
                },
                localBlueprints: {
                    schemaVersion: BLUEPRINT_DOCUMENT_SCHEMA_VERSION,
                    blueprints: {},
                    ownerRecords: {},
                },
                persistentVariables: {},
                savedVariables: {},

                saveSchema: [],
            },
        },
        assets: {
            items: {
                image: {
                    id: "image",
                    type: "image",
                    name: "Image",
                    source: "local",
                    relativePath: "assets/image.png",
                },
                unsafe: {
                    id: "unsafe",
                    type: "image",
                    name: "Unsafe",
                    source: "local",
                    relativePath: "../outside.png",
                },
            },
        },
        plugins: [],
    };
}

/**
 * Resolved rather than joined, because `resolveInsideRoot` resolves: on Windows a rooted path
 * with no drive comes back with the current drive in front, and the expectations have to be
 * spelled the way the answers are.
 */
const APP_DIR = path.resolve(path.sep, "tmp", "preview", "app");

describe("runtime protocol path resolution", () => {
    it("resolves static runtime paths inside the preview app directory", () => {
        expect(resolveRuntimeStaticPath(APP_DIR, "/")).toBe(path.join(APP_DIR, "index.html"));
        expect(resolveRuntimeStaticPath(APP_DIR, "/renderer.js")).toBe(path.join(APP_DIR, "renderer.js"));
        expect(resolveRuntimeStaticPath(APP_DIR, "\\preload.js")).toBe(path.join(APP_DIR, "preload.js"));
    });

    it("rejects static and generic paths that escape the app directory", () => {
        expect(() => resolveInsideRoot(APP_DIR, "../pack.json")).toThrow(/escapes runtime root/);
        expect(() => resolveRuntimeStaticPath(APP_DIR, "/../../outside.js")).toThrow(/escapes runtime root/);
    });

    it("resolves manifest assets and rejects missing or escaping entries", () => {
        const pack = createPack();

        expect(resolveRuntimeAssetPath(APP_DIR, pack, "image")).toBe(path.join(APP_DIR, "assets", "image.png"));
        expect(() => resolveRuntimeAssetPath(APP_DIR, pack, "missing")).toThrow(/Runtime asset not found/);
        expect(() => resolveRuntimeAssetPath(APP_DIR, pack, "unsafe")).toThrow(/escapes runtime root/);
    });
});

/**
 * The three shapes a model bundle is asked for, and the one thing a shipped pack still says about
 * one: that its id names a bundle. Everything else - where the entry file is, what it is called -
 * is fetched by id, so these all go through `readEntry` and none of them read a table.
 */
describe("model bundle request resolution", () => {
    const MODEL = "7e3a0c1d-0000-4000-8000-000000000001";
    const PLAIN = "9f0155aa-0000-4000-8000-000000000002";

    const packWith = (...models: string[]) => ({
        assets: { items: {}, ...(models.length > 0 ? { modelBundles: models } : {}) },
    } as unknown as GameRuntimePackV1);

    /** Records what was asked for, so "never consulted" is assertable rather than assumed. */
    function entryReader(entry: string | null) {
        const asked: string[] = [];
        return {
            asked,
            read: async (assetId: string) => {
                asked.push(assetId);
                return entry;
            },
        };
    }

    it("resolves the mount request to the entry file inside the bundle", async () => {
        const reader = entryReader("Hiyori.model3.json");
        await expect(resolveModelBundleKey(packWith(MODEL), `${MODEL}/`, reader.read))
            .resolves.toBe(`${MODEL}/Hiyori.model3.json`);
        expect(reader.asked).toEqual([MODEL]);
    });

    it("resolves the bare id the same way, for callers that never saw the puppet seam", async () => {
        // The surface preloader builds this shape from a story reference. Before the mount URL
        // dropped its file name, the bare id resolved through the manifest; now it resolves here.
        const reader = entryReader("Hiyori.model3.json");
        await expect(resolveModelBundleKey(packWith(MODEL), MODEL, reader.read))
            .resolves.toBe(`${MODEL}/Hiyori.model3.json`);
    });

    it("leaves a sibling alone when the entry sits at the bundle root", async () => {
        // `{id}/textures/x.png` is already the right key. Answering anything here would rewrite a
        // request that was correct, and turn a genuine missing-file 404 into a wrong-file 200.
        const reader = entryReader("Hiyori.model3.json");
        await expect(resolveModelBundleKey(packWith(MODEL), `${MODEL}/textures/body.png`, reader.read))
            .resolves.toBeNull();
    });

    it("retries a sibling under the entry's own directory when the entry is nested", async () => {
        // A model whose manifest lives in `runtime/` names its textures relative to `runtime/`, and
        // the engine resolved them against the bundle root because that is the URL it was mounted
        // from. This is the fallback that lets the mount URL stay `{id}/` for such a bundle.
        const reader = entryReader("runtime/Hiyori.model3.json");
        await expect(resolveModelBundleKey(packWith(MODEL), `${MODEL}/textures/body.png`, reader.read))
            .resolves.toBe(`${MODEL}/runtime/textures/body.png`);
    });

    it("answers null for an ordinary asset, without asking where its entry is", async () => {
        const reader = entryReader("Hiyori.model3.json");
        await expect(resolveModelBundleKey(packWith(MODEL), PLAIN, reader.read)).resolves.toBeNull();
        await expect(resolveModelBundleKey(packWith(MODEL), `${PLAIN}/nested.png`, reader.read))
            .resolves.toBeNull();
        expect(reader.asked).toEqual([]);
    });

    it("answers null for a pack that ships no bundles at all, and reads nothing", async () => {
        const reader = entryReader("Hiyori.model3.json");
        await expect(resolveModelBundleKey(packWith(), `${MODEL}/`, reader.read)).resolves.toBeNull();
        await expect(resolveModelBundleKey(packWith(MODEL), "", reader.read)).resolves.toBeNull();
        expect(reader.asked).toEqual([]);
    });

    it("answers null when the bundle is listed but its entry cannot be read", async () => {
        // A truncated or patched-away entry record must 404, not resolve to `{id}/undefined`.
        const reader = entryReader(null);
        await expect(resolveModelBundleKey(packWith(MODEL), `${MODEL}/`, reader.read)).resolves.toBeNull();
    });
});

describe("runtime host file allowlist", () => {
    it("answers the shell's bundles and the code the pack carries, however the path is spelled", () => {
        expect(resolveRuntimeHostFile("/renderer.js")).toBe("renderer.js");
        expect(resolveRuntimeHostFile("//renderer.css")).toBe("renderer.css");
        expect(resolveRuntimeHostFile("/plugins/narraleaf.gallery/entry.js")).toBe("plugins/narraleaf.gallery/entry.js");
        expect(resolveRuntimeHostFile("/puppet/live2d/index.js")).toBe("puppet/live2d/index.js");
        expect(resolveRuntimeHostFile("/scripts/a1b2.js")).toBe("scripts/a1b2.js");
        expect(resolveRuntimeHostFile("\\plugins\\x\\entry.js")).toBe("plugins/x/entry.js");
        expect(resolveRuntimeHostFile("/plugins/./x//entry.js")).toBe("plugins/x/entry.js");
    });

    it("refuses everything else the app directory holds", () => {
        // The store and its companion, the codec, the loaders Electron opens itself, a loose build's
        // pack and its assets, and the directories that are not the page's: each is a real file a
        // shipped game keeps beside the document, and none is a page resource.
        for (const name of [
            "assets.bin", "assets.map", "bindings.node", "bindings.js", "vendor.js",
            "main.js", "main.jsc", "preload.js", "package.json", "pack.json",
            "assets/0000.png", "sidecars/steam/achievements.exe", "platform/windows-x64/bindings.node",
            "koffi/index.js", "icons/app.png", "", ".", "plugins", "plugins/", "scripts",
        ]) {
            expect(resolveRuntimeHostFile(`/${name}`), name).toBeNull();
        }
    });

    it("judges a path after normalising it, so a prefix cannot be borrowed to climb out of it", () => {
        expect(resolveRuntimeHostFile("/plugins/../assets.bin")).toBeNull();
        expect(resolveRuntimeHostFile("/plugins/x/../../assets.map")).toBeNull();
        expect(resolveRuntimeHostFile("/scripts/..\\bindings.node")).toBeNull();
        expect(resolveRuntimeHostFile("/../plugins/x/entry.js")).toBeNull();
        expect(resolveRuntimeHostFile("/plugins/x/../y/entry.js")).toBe("plugins/y/entry.js");
    });

    /*
     * The page is served at its own address with its policy written into it. Every other route to
     * the same file would hand out the document without one, so the list answers none of them -
     * including the plain name, which the caller has already taken before it asks here.
     */
    it("never answers the entry document, under any spelling of a path that reaches it", () => {
        for (const spelling of [
            "/index.html",
            "//index.html",
            "/./index.html",
            "/plugins/../index.html",
            "/plugins/x/../../index.html",
            "/scripts/..\\index.html",
            "\\puppet\\..\\index.html",
        ]) {
            expect(resolveRuntimeHostFile(spelling), spelling).toBeNull();
        }
        // The two files the document loads are still the page's to fetch.
        expect(resolveRuntimeHostFile("/renderer.js")).toBe("renderer.js");
        expect(resolveRuntimeHostFile("/plugins/../renderer.css")).toBe("renderer.css");
    });
});

describe("what the asset host says about an answer", () => {
    it("tells the browser the stated type is the type", () => {
        for (const type of ["image/png", "audio/ogg", "application/octet-stream", "text/javascript"]) {
            expect(assetHostHeaders(type)["X-Content-Type-Options"], type).toBe("nosniff");
        }
    });

    it("states the type it was given for everything the game draws, plays, sets text in or parses", () => {
        for (const type of [
            "image/png", "image/webp", "image/svg+xml", "audio/mpeg", "audio/ogg", "video/mp4", "video/webm",
            "font/woff2", "font/ttf", "application/json", "application/xml", "text/plain", "text/css",
            "application/octet-stream",
        ]) {
            expect(assetHostHeaders(type)["Content-Type"], type).toBe(type);
        }
    });

    it("answers a type that would run, or be laid out as a page, as plain bytes", () => {
        for (const type of [
            "text/javascript", "application/javascript", "application/x-javascript", "text/ecmascript",
            "text/javascript1.5", "text/jscript", "text/livescript", "Text/JavaScript; charset=utf-8",
            "text/html", "text/html; charset=utf-8", "application/xhtml+xml",
        ]) {
            expect(assetHostHeaders(type)["Content-Type"], type).toBe("application/octet-stream");
        }
    });
});
