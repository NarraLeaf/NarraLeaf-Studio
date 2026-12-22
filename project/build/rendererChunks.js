const fs = require('fs');
const path = require('path');

/**
 * The windows that run code Studio did not write: plugins, a project's scripts and its puppet
 * backends are `import()`ed into the workspace, and the game with its runtime plugins into Dev Mode.
 *
 * **These are built as one classic script, never as ES modules, and that is a security boundary.**
 * That code shares the page with Studio, and what keeps it from Studio's bridge to the main process
 * is that the bridge sits in Studio's module scope, where nothing outside the bundle can name it
 * (`renderer/lib/app/bridge.ts`, `preload/ipc/interface.ts`). An ES module has an address. Built
 * with splitting, every symbol two chunks share is an export of a file at
 * `app://windows/<app>/chunk-*.js`, the module registry hands the *same instance* to whoever
 * imports that address, and so any plugin got `getInterface()`, the privileged interface and every
 * other shared function by importing a chunk - with no permission at all. Guarding the accessors
 * does not mend it: every exported function that reaches the bridge is the bridge. Importing a
 * classic script's address instead runs a second copy, which the preload refuses to hand the bridge
 * to.
 *
 * The price is that an `import()` in these two windows defers when a module runs, not when it is
 * loaded: measured on a production build, 6.50 -> 6.77 MB of script before Dev Mode paints, and
 * 12.3 -> 16.6 MB before the workspace does (the code editor's library, mostly). A library that
 * imports nothing of Studio's can be given a file of its own again without reopening this; Studio's
 * own modules cannot, until third-party code stops sharing the page.
 *
 * `pluginHostBundles.test.ts` finds the windows that belong here from their source and fails for
 * one that is missing.
 */
const SINGLE_FILE_APPS = new Set(['workspace', 'dev-mode']);

/** Whether a window is built as one classic script (see {@link SINGLE_FILE_APPS}). */
function isSingleFileApp(appName) {
    return SINGLE_FILE_APPS.has(appName);
}

/**
 * The esbuild options that let a renderer window load code on demand, shared by the production
 * build (build-apps.js) and the dev watcher (dev-electron.js) so the two cannot drift apart.
 *
 * Every window used to be one IIFE file. An `import()` in the source changed nothing under that
 * format - esbuild has nowhere to put the imported module but the same file - so all four UI
 * languages were parsed by every window on every open. ESM with splitting gives each `import()` a
 * file of its own, in the windows that load only Studio's code; the others stay one file, see
 * {@link SINGLE_FILE_APPS}.
 *
 * Chunks sit beside `index.js`, not in a subdirectory: a chunk's stylesheet is folded into
 * `index.css` (see {@link chunkStylesheetPlugin}), and the `url()`s esbuild wrote into it are
 * relative to where the chunk stylesheet was going to live.
 */
function rendererChunkOptions(outDir, appName) {
    if (isSingleFileApp(appName)) {
        return {
            outdir: outDir,
            entryNames: 'index',
            format: 'iife',
            metafile: true,
        };
    }
    return {
        outdir: outDir,
        entryNames: 'index',
        chunkNames: 'chunk-[name]-[hash]',
        format: 'esm',
        splitting: true,
        metafile: true,
    };
}

/**
 * Give the window one `index.css` holding every stylesheet its code can reach, as before splitting,
 * and remove the chunk files a previous build left behind.
 *
 * With splitting esbuild writes a stylesheet beside each chunk that pulls CSS in, and each of those
 * carries *all* the CSS reachable from that chunk - the shared Tailwind sheet over and over - while
 * nothing links any of them: a chunk's JavaScript does not load CSS. So the chunk stylesheets are
 * read only for their list of source files. Every source file goes, once, into one CSS build of its
 * own, in the order the largest chunk stylesheet (the window's whole static closure) has them, with
 * the files only lazy code reaches (Monaco's) after it. That is the order a single bundle had them
 * in, less the lazy sheets moving to the end, and those are scoped to their own widgets.
 *
 * Old chunks have hashed names that the next build does not overwrite, and anything left in
 * `dist/windows` is packaged, so each build deletes the chunks it did not write.
 *
 * @param {string} outDir
 * @param {{ cssPlugins?: import('esbuild').Plugin[], minify?: boolean }} [options]
 */
function chunkStylesheetPlugin(outDir, { cssPlugins = [], minify = false } = {}) {
    return {
        name: 'renderer-chunk-stylesheets',
        setup(build) {
            const esbuild = build.esbuild;
            build.onEnd(async (result) => {
                if (!result.metafile || result.errors.length > 0) {
                    return;
                }
                const cwd = build.initialOptions.absWorkingDir || process.cwd();
                const outputs = Object.entries(result.metafile.outputs)
                    .map(([file, info]) => ({ file: path.resolve(cwd, file), info }));
                const sheets = outputs
                    .filter(output => output.file.endsWith('.css'))
                    .sort((a, b) => b.info.bytes - a.info.bytes);
                const sources = [];
                const seen = new Set();
                for (const sheet of sheets) {
                    for (const input of Object.keys(sheet.info.inputs)) {
                        const file = path.resolve(cwd, input);
                        if (!seen.has(file) && input.endsWith('.css') && fs.existsSync(file)) {
                            seen.add(file);
                            sources.push(file);
                        }
                    }
                }
                for (const sheet of sheets) {
                    fs.rmSync(sheet.file, { force: true });
                }
                const entryCss = path.join(outDir, 'index.css');
                if (sources.length > 0) {
                    await esbuild.build({
                        stdin: {
                            contents: sources.map(file => `@import ${JSON.stringify(file)};`).join('\n'),
                            loader: 'css',
                            resolveDir: cwd,
                            sourcefile: 'index.css',
                        },
                        bundle: true,
                        outfile: entryCss,
                        minify,
                        loader: build.initialOptions.loader,
                        assetNames: build.initialOptions.assetNames,
                        target: build.initialOptions.target,
                        absWorkingDir: cwd,
                        plugins: cssPlugins,
                        logLevel: 'error',
                    });
                } else {
                    fs.writeFileSync(entryCss, '', 'utf8');
                }
                const kept = new Set(outputs.filter(output => !output.file.endsWith('.css')).map(output => output.file));
                for (const name of fs.readdirSync(outDir)) {
                    const file = path.join(outDir, name);
                    if (name.startsWith('chunk-') && !kept.has(file)) {
                        fs.rmSync(file, { force: true });
                    }
                }
            });
        },
    };
}

module.exports = { SINGLE_FILE_APPS, isSingleFileApp, rendererChunkOptions, chunkStylesheetPlugin };
