import { createRequire } from "module";
import path from "path";
import { describe, expect, it } from "vitest";
import esbuild from "esbuild";

/**
 * The rule that keeps third-party code away from Studio's bridge to the main process.
 *
 * Plugins, a project's scripts and its puppet backends run in the same page as Studio. What stands
 * between them and `getInterface()` - every channel the window may call, the privileged interface
 * that acts as any plugin, the agent bridge - is that those live in Studio's module scope and
 * nothing outside the bundle can name them. That holds for a classic script. It does not hold for
 * ES modules: a chunk has an address, the module registry gives whoever imports that address the
 * same instance Studio is running, and with splitting every symbol two chunks share is an export.
 * Renderer windows were moved to ESM with splitting for start-up time in 2.0.0-Beta, and from then
 * until this test any enabled plugin, with no permission, could import
 * `app://windows/workspace/chunk-bridge-<hash>.js` and call the lot.
 *
 * Comments did not hold the line - the preload's own says "the one copy of them lives in a module
 * plugin code cannot import", and it went on saying so. So this builds each window from the real
 * entry point and checks the two halves:
 *
 *  - a window whose bundle imports code by a computed address is one that runs code Studio did not
 *    write, and has to be on the single-file list;
 *  - a window on that list really comes out of the real options as one script with no exports.
 *
 * If this fails for a new window, add it to `SINGLE_FILE_APPS` in `project/build/rendererChunks.js`.
 * Do not relax the assertion, and do not move a loader behind a wrapper to get past it.
 */

const ROOT = path.resolve(__dirname, "../../../..");
const load = createRequire(__filename);
const { rendererChunkOptions, isSingleFileApp, SINGLE_FILE_APPS } = load(path.join(ROOT, "project", "build", "rendererChunks.js")) as {
    rendererChunkOptions(outDir: string, appName: string): esbuild.BuildOptions;
    isSingleFileApp(appName: string): boolean;
    SINGLE_FILE_APPS: Set<string>;
};
const { getRendererApps, renderHtml } = load(path.join(ROOT, "project", "build", "utils.js")) as {
    getRendererApps(): string[];
    renderHtml(appName: string): Promise<string>;
};

/** Enough of the real build to walk a window's whole source: no styles, no fonts, no packages. */
function sourceBuild(appName: string, options: esbuild.BuildOptions): Promise<esbuild.BuildResult<{ metafile: true; write: false }>> {
    return esbuild.build({
        absWorkingDir: ROOT,
        entryPoints: [path.join(ROOT, "src", "renderer", "apps", appName, "index.tsx")],
        bundle: true,
        write: false,
        platform: "browser",
        packages: "external",
        jsx: "automatic",
        loader: { ".css": "empty", ".ttf": "empty", ".woff": "empty", ".woff2": "empty" },
        logLevel: "silent",
        ...options,
        metafile: true,
    }) as Promise<esbuild.BuildResult<{ metafile: true; write: false }>>;
}

/**
 * The source files of a window that `import()` an address worked out at run time - which is how
 * every piece of code Studio did not write gets into a page. Asked of esbuild's own parser, which
 * knows a comment and a method called `import` from the real thing.
 */
async function computedImports(appName: string): Promise<string[]> {
    const result = await sourceBuild(appName, {
        format: "esm",
        outdir: "out",
        logOverride: { "unsupported-dynamic-import": "warning" },
    });
    const files = result.warnings
        .filter(warning => warning.id === "unsupported-dynamic-import")
        .map(warning => warning.location?.file ?? "")
        .filter(file => file !== "");
    return [...new Set(files)].sort();
}

const apps = getRendererApps();

describe("windows that run third-party code", () => {
    it("finds the loaders it is looking for", async () => {
        // If these stop being reported, the detection has gone blind, not the windows safe.
        expect(await computedImports("workspace")).toEqual(expect.arrayContaining([
            "src/renderer/lib/plugins/pluginRuntime.ts",
            "src/renderer/lib/ui-editor/blueprint-runtime/script/scriptRuntime.ts",
            "src/renderer/lib/ui-editor/runtime/game/puppetBackendHost.ts",
        ]));
        expect(await computedImports("dev-mode")).toEqual(expect.arrayContaining([
            "src/renderer/lib/ui-editor/runtime/plugins/loadRuntimePlugins.ts",
        ]));
    }, 120_000);

    it.each(apps)("%s is built as one script if anything in it imports code by a computed address", async appName => {
        const loaders = await computedImports(appName);
        if (loaders.length > 0) {
            expect(
                isSingleFileApp(appName),
                `${appName} imports code Studio did not write (${loaders.join(", ")}) and must be in SINGLE_FILE_APPS`,
            ).toBe(true);
        }
    }, 120_000);

    it("names only windows that exist", () => {
        for (const appName of SINGLE_FILE_APPS) {
            expect(apps).toContain(appName);
        }
    });

    it.each([...SINGLE_FILE_APPS])("%s comes out as one classic script with nothing to import", async appName => {
        const options = rendererChunkOptions("out", appName);
        expect(options.format).toBe("iife");
        expect(options.splitting ?? false).toBe(false);

        const result = await sourceBuild(appName, options);
        const scripts = Object.entries(result.metafile.outputs).filter(([file]) => file.endsWith(".js"));
        expect(scripts.map(([file]) => file.replace(/\\/g, "/"))).toEqual(["out/index.js"]);
        expect(scripts[0]![1].exports).toEqual([]);

        // And the page loads it as one: a module script would be evaluated as a module whatever
        // format the file is in, and could then be imported.
        const html = await renderHtml(appName);
        expect(html).toContain(`<script defer src="app://windows/${appName}/index.js"></script>`);
        expect(html).not.toMatch(/<script[^>]*type="module"/);
    }, 120_000);

    it("leaves the windows that run only Studio's code as modules with chunks", async () => {
        const split = apps.filter(appName => !isSingleFileApp(appName));
        expect(split.length).toBeGreaterThan(0);
        for (const appName of split) {
            expect(rendererChunkOptions("out", appName)).toMatchObject({ format: "esm", splitting: true });
            expect(await renderHtml(appName)).toContain(`<script type="module" src="app://windows/${appName}/index.js"></script>`);
        }
    });
});
