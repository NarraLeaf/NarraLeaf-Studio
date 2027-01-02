/*
 * The dev session: build everything once, watch the sources, and run Electron against the result.
 *
 * This is what `yarn dev` starts, and it is two processes rather than one - this server, which
 * holds the reload port and rebuilds on every change, and the Electron app it spawns. Either can
 * outlive the other, which is why `stop-dev.js` finds both by command line instead of walking the
 * process tree.
 *
 * Everything after the script name is forwarded to Electron, so the app's own flags are passed
 * here: `yarn dev` is this script with `--cdp --cdp-port=9222`. Two things are added in front of
 * them - `--dev`, and `--dev-reload-port` carrying the port this server bound - so the app connects
 * to the session that launched it rather than to whichever one holds the default.
 *
 * The reload port is the session lock, and `NLS_DEV_RELOAD_PORT` moves it. A second checkout - a
 * worktree on a branch - needs its own, or it exits with "port already in use"; it also needs its
 * own `--cdp-port`, which is not a lock and will silently attach tooling to the first app instead.
 *
 * Usage:
 *   node project/app/dev-electron.js --cdp --cdp-port=9222
 *   NLS_DEV_RELOAD_PORT=5599 node project/app/dev-electron.js --cdp --cdp-port=9377 --window-tag="jitter fix"
 */

const { HIDDEN_DESKTOP_ENV_VAR, runHidden } = require('./hidden-desktop');

/*
 * `--window-tag=<label>` is this script's, not Electron's: it becomes `NLS_WINDOW_TAG`, which every
 * process the app starts inherits, so the label lands in front of the title of each window this
 * session opens - Studio's, Dev Mode's, the games a preview or a test launches. Taken here rather
 * than set by hand because a shell that has to export a variable first is one more step to forget.
 *
 * A tag also means nobody is meant to use those windows, so on Windows the whole session moves to a
 * desktop that is not on screen (see `hidden-desktop.js`) instead of opening over whatever the
 * person at the machine is doing. `--show-windows` keeps a tagged session on theirs.
 */
const WINDOW_TAG_FLAG = '--window-tag=';
const SHOW_WINDOWS_FLAG = '--show-windows';
const windowTagArg = process.argv.slice(2).find((arg) => arg.startsWith(WINDOW_TAG_FLAG));
if (windowTagArg) {
    process.env.NLS_WINDOW_TAG = windowTagArg.slice(WINDOW_TAG_FLAG.length);
}
if (
    process.platform === 'win32'
    && process.env.NLS_WINDOW_TAG
    && !process.env[HIDDEN_DESKTOP_ENV_VAR]
    && !process.argv.includes(SHOW_WINDOWS_FLAG)
) {
    runHidden(process.execPath, [...process.execArgv, __filename, ...process.argv.slice(2)]).then(
        (code) => process.exit(code),
        (error) => {
            console.error(`[dev] ${error.message}. Add ${SHOW_WINDOWS_FLAG} to run on this desktop.`);
            process.exit(1);
        },
    );
    return;
}
const forwardedElectronArgs = process.argv.slice(2)
    .filter((arg) => !arg.startsWith(WINDOW_TAG_FLAG) && arg !== SHOW_WINDOWS_FLAG);

const path = require('path');
const fs = require('fs');
const { spawn, spawnSync } = require('child_process');
const esbuild = require('esbuild');
const {
    rootDir,
    distRoot,
    distWindows,
    DEV_RELOAD_PORT,
    getRendererApps,
    renderHtml,
} = require('../build/utils');
const chokidar = require('chokidar');
const { WebSocketServer } = require('ws');
const { watchBuild } = require('../build/watch');
const { postcssPlugin } = require('../build/postCss-plugin');
const { thirdPartyNoticesPlugin } = require('../build/third-party-notices');
const { rendererChunkOptions, chunkStylesheetPlugin } = require('../build/rendererChunks');
const { leanLocalePlugin } = require('../build/rendererLocales');
const { pluginFrameBundleOptions } = require('../build/pluginFrame');
const {
    buildBuiltInPlugins,
    sourceRoot: builtInPluginsSourceRoot,
} = require('../build/builtin-plugins');
const { buildRuntime } = require('../build/build-runtime');
const { mainProcessBundleOptions } = require('../build/main-bundles');

const styleIn = path.join(rootDir, 'src', 'renderer', 'styles', 'styles.css');
const styleOut = path.join(distWindows, 'styles.css');
const runtimeSourceRoots = [
    path.join(rootDir, 'src', 'runtime'),
    path.join(rootDir, 'src', 'shared'),
    path.join(rootDir, 'src', 'renderer', 'apps', 'dev-mode', 'nlr'),
    path.join(rootDir, 'src', 'renderer', 'lib', 'ui-editor'),
];

/**
 * chokidar tests `ignored` against absolute paths, so the usual
 * `/(^|[\/\\])\../` also matches every checkout that itself lives under a dot
 * directory - a git worktree in `.claude/`, say. The watch root matched its own
 * ignore rule there, the watcher observed nothing at all, and edits looked like
 * they simply did not trigger a rebuild. Only dot-segments *below* a watch root
 * are junk worth skipping.
 */
function ignoreDotSegmentsBelow(roots) {
    const bases = (Array.isArray(roots) ? roots : [roots]).map((root) => path.resolve(root));
    return (target) => {
        const resolved = path.resolve(target);
        const base = bases.find((candidate) => resolved === candidate || resolved.startsWith(candidate + path.sep));
        const relative = base ? path.relative(base, resolved) : path.basename(resolved);
        return relative.split(path.sep).some((segment) => segment.startsWith('.'));
    };
}

// Bind the reload port BEFORE clearing `dist`. This used to be a `rimraf dist`
// in the npm script, so a second `yarn dev` against a live session wiped the
// running app's bundles and only then died on EADDRINUSE — leaving Electron up
// with nothing behind `app://windows/...`. Binding first makes the port itself
// the interlock: the losing session exits with `dist` untouched.
const wss = new WebSocketServer({ port: DEV_RELOAD_PORT });
const reloadServerReady = new Promise((resolve, reject) => {
    wss.once('listening', resolve);
    wss.once('error', reject);
});

function broadcastReload(target = 'all') {
    wss.clients.forEach((client) => {
        if (client.readyState === 1) client.send(JSON.stringify({ type: 'reload', target }));
    });
}

(async () => {
    try {
        await reloadServerReady;
    } catch (error) {
        if (error && error.code === 'EADDRINUSE') {
            console.error(`[dev] port ${DEV_RELOAD_PORT} is already in use — another \`yarn dev\` session owns it.`);
            console.error('[dev] dist was left untouched. Stop that session first, or run `yarn build:dev` to rebuild in place.');
        } else {
            console.error('[dev] failed to start the reload server:', error);
        }
        process.exit(1);
    }

    // Stage the pinned Studio-Shell Android source used by the editable Android
    // project export. The script is a fast no-op once staged; a failed fetch
    // must not stop unrelated dev work.
    const androidTemplateStage = spawnSync(
        process.execPath,
        ['project/build/prepare-android-project-template.js'],
        { cwd: rootDir, encoding: 'utf8' },
    );
    if (androidTemplateStage.status !== 0) {
        console.warn(
            '[dev] editable Android project template was not staged; exporting that format will fail until '
            + '`node project/build/prepare-android-project-template.js` succeeds:\n'
            + (androidTemplateStage.stderr || androidTemplateStage.stdout || '').trim(),
        );
    }

    // Only now that this process owns the session is it safe to drop the last
    // run's output.
    wss.on('error', (error) => console.error('[dev] reload server error:', error));
    fs.rmSync(distRoot, { recursive: true, force: true });
    fs.mkdirSync(distWindows, { recursive: true });

    const distDir = distRoot;
    const startedAt = Date.now();

    /** Restart electron process */
    let electronProcess = null;
    let appStarted = false; // whether Electron has been started at least once
    let stoppingElectron = null; // the process whose exit was requested by a rebuild
    let restartRequested = false;
    let initialMainBuilt = false;
    let initialStylesBuilt = false;
    let initialRenderersBuilt = false;
    let initialPreloadBuilt = false;
    let initialRuntimeBuilt = false;
    let initialBuiltInPluginsBuilt = false;
    let restartTimer = null; // Timer for debouncing restarts
    let runtimeRebuildTimer = null;
    let runtimeBuildRunning = false;
    let runtimeBuildQueued = false;

    function tryStartElectronOnce() {
        if (
            !appStarted &&
            initialMainBuilt &&
            initialStylesBuilt &&
            initialRenderersBuilt &&
            initialPreloadBuilt &&
            initialRuntimeBuilt &&
            initialBuiltInPluginsBuilt
        ) {
            appStarted = true;
            console.log(`[dev] all initial builds completed in ${((Date.now() - startedAt) / 1000).toFixed(1)}s. starting electron...`);
            restartElectron();
        }
    }

    function restartElectron() {
        // Clear any existing restart timer
        if (restartTimer) {
            clearTimeout(restartTimer);
        }

        // Debounce restarts by 300ms to avoid rapid successive restarts
        restartTimer = setTimeout(() => {
            restartTimer = null;
            restartRequested = true;
            if (electronProcess) {
                if (stoppingElectron === electronProcess) return;
                console.log('[dev] killing existing electron process...');
                stoppingElectron = electronProcess;
                stoppingElectron.kill('SIGTERM');
            } else {
                restartRequested = false;
                startElectron();
            }
        }, 300);
    }

    function startElectron() {
        const electronBinary = require('electron');
        const mainEntry = path.join(distDir, 'main', 'index.js');
        console.log(`[dev] starting electron process${process.env.NLS_WINDOW_TAG ? ` tagged [${process.env.NLS_WINDOW_TAG}]` : ''}...`);
        // Tell the app which reload socket is ours. Without it the main process
        // falls back to 5588, so a session on NLS_DEV_RELOAD_PORT either found
        // nothing there or — worse — attached to the default-port session owned by
        // another checkout and reloaded on its rebuilds. Forwarded args come last
        // so an explicit --dev-reload-port on the command line still wins.
        const child = spawn(electronBinary, [
            mainEntry,
            '--dev',
            `--dev-reload-port=${DEV_RELOAD_PORT}`,
            ...forwardedElectronArgs,
        ], {
            stdio: 'inherit',
        });
        electronProcess = child;

        // Handle process events
        child.on('error', (err) => {
            console.error('[dev] electron process error:', err);
            // A failed spawn has no exit event. Release it so a later rebuild can retry.
            if (electronProcess === child && child.pid === undefined) {
                electronProcess = null;
                if (stoppingElectron === child) {
                    stoppingElectron = null;
                    if (restartRequested && !restartTimer) {
                        restartRequested = false;
                        startElectron();
                    }
                }
            }
        });

        child.on('exit', (code, signal) => {
            if (electronProcess !== child) return;
            electronProcess = null;
            if (stoppingElectron === child) {
                stoppingElectron = null;
                console.log('[dev] electron process terminated by dev server');
                // A new edit may still be within the debounce window. In that case its timer
                // starts the replacement after the latest build instead.
                if (restartRequested && !restartTimer) {
                    restartRequested = false;
                    startElectron();
                }
                return;
            }
            if (code === 0) {
                // Quitting Studio ends the session that launched it. Otherwise this process stays
                // up holding DEV_RELOAD_PORT with no Electron behind it - the same state the
                // startup-failure path at the bottom of this file already refuses to sit in - and
                // the next `yarn dev` dies on EADDRINUSE against a session the author believes
                // they closed. Nothing here can bring the app back on its own anyway: a restart
                // only ever happens on a rebuild.
                console.log('[dev] Studio quit; shutting down the dev session and releasing the reload port.');
                wss.close();
                process.exit(0);
            }
            // A crash is the opposite case: the fix is an edit away, and the watchers are what
            // turn that edit back into a running app. Stay up.
            console.log(`[dev] electron process exited with code ${code}${signal ? ` (${signal})` : ''}; waiting for the next change.`);
        });
    }

    async function rebuildRuntimeForDev() {
        if (runtimeBuildRunning) {
            runtimeBuildQueued = true;
            return;
        }
        runtimeBuildRunning = true;
        runtimeBuildQueued = false;
        try {
            // The game runtime is ALWAYS a production bundle (NODE_ENV=production,
            // minified) regardless of this flag — build-runtime.js enforces that so
            // packs produced from a dev Studio session never ship dev React.
            // `--dev` here only turns on sourcemaps for readable runtime stacks.
            //
            // In process, not `node project/build/build-runtime.js`: the child paid
            // ~2.5s of module loading every time, and its renderer bundle pulls the
            // same styles.css through the same Tailwind config as the Studio apps
            // being built alongside it — sharing this process shares that JIT
            // context, which is the difference between a ~4s cold scan and ~0.3s.
            await buildRuntime({ dev: true });
            if (!initialRuntimeBuilt) {
                initialRuntimeBuilt = true;
                console.log('[runtime] initial build complete.');
                tryStartElectronOnce();
            } else {
                console.log('[runtime] rebuilt.');
            }
        } catch (error) {
            console.error('[runtime] build failed:', error);
        } finally {
            runtimeBuildRunning = false;
            if (runtimeBuildQueued) {
                void rebuildRuntimeForDev();
            }
        }
    }

    void rebuildRuntimeForDev();

    const runtimeWatcher = chokidar.watch(runtimeSourceRoots, {
        ignored: ignoreDotSegmentsBelow(runtimeSourceRoots),
        ignoreInitial: true,
    });

    runtimeWatcher.on('all', () => {
        if (runtimeRebuildTimer) {
            clearTimeout(runtimeRebuildTimer);
        }
        runtimeRebuildTimer = setTimeout(() => {
            void rebuildRuntimeForDev();
        }, 150);
    });

    // Every initial build below is independent: main, the two utility-process
    // workers, preload, the renderer apps and the built-in plugins share no
    // inputs. They used to run as a chain of sequential `await`s, which stranded
    // the small builds (~0.7s of main chain + plugins) on either side of the
    // renderer phase for no reason. Each is now started as a thunk and awaited
    // together at the end; tryStartElectronOnce() already gates Electron on the
    // completion flags, so finishing order does not matter.

    // What each main-process bundle is - its entry, its tsconfig, and which packages stay a real
    // require - comes from main-bundles.js, the list build-main.js reads too. This file used to
    // carry a copy of every one of those lists, and the copies drifted: a package a bundle must not
    // inline was named in one script and not the other, and the difference only showed as a feature
    // that worked in one kind of build.
    const devBundle = name => mainProcessBundleOptions(name, { dev: true, outDir: path.join(distDir, 'main') });

    // Build & watch main process
    const buildMainProcess = () => watchBuild(devBundle('main'), () => {
        // Mark initial main build done; subsequent builds restart Electron
        if (!initialMainBuilt) {
            initialMainBuilt = true;
            console.log('[main] initial build complete.');
            tryStartElectronOnce();
        } else {
            console.log('[main] rebuilt. restarting electron...');
            if (appStarted) restartElectron();
        }
    });

    // Fallback watcher: ensure rebuild when any file in src/main changes
    // Note: The esbuild watcher should handle most changes, this is just a fallback
    const mainWatcher = chokidar.watch(path.join(rootDir, 'src', 'main'), {
        ignored: ignoreDotSegmentsBelow(path.join(rootDir, 'src', 'main')),
        ignoreInitial: true,
    });

    mainWatcher.on('all', async () => {
        console.log('[main] chokidar detected changes, rebuilding...');
        // Don't restart electron here, let the esbuild watcher handle it
        // to avoid duplicate restarts
    });

    /** Build & watch the game build worker (forked by utilityProcess). */
    const buildGameBuildWorker = () => watchBuild(devBundle('buildWorker'), () => {
        // No Electron restart: the worker is spawned fresh per build.
        console.log('[buildWorker] built.');
    });

    /**
     * Build & watch the PSD import worker (forked by utilityProcess by the
     * character editor's import wizard). Without this, `yarn dev` leaves
     * dist/main/psdWorker.js missing and every import fails with
     * "PSD worker exited before answering" — the same shape of hole the
     * compile worker below documents.
     */
    const buildPsdImportWorker = () => watchBuild(devBundle('psdWorker'), () => {
        // No Electron restart: the worker is spawned fresh per job.
        console.log('[psdWorker] built.');
    });

    /**
     * Build & watch the weather bake worker (forked by utilityProcess for every clip a weather seed
     * describes). Without this, `yarn dev` leaves dist/main/weatherWorker.js missing and every bake
     * fails with "the weather worker stopped before it produced a clip" - the third instance of the
     * hole the two blocks around this one already document.
     */
    const buildWeatherBakeWorker = () => watchBuild(devBundle('weatherWorker'), () => {
        // No Electron restart: the worker is spawned fresh per bake.
        console.log('[weatherWorker] built.');
    });

    /**
     * Build & watch the artifact compile worker (forked by utilityProcess for
     * preview launches and the pre-package compile). Without this, `yarn dev`
     * leaves dist/main/compileWorker.js missing and every preview launch fails
     * with "Artifact compile worker exited unexpectedly (code 1)".
     */
    const buildArtifactCompileWorker = () => watchBuild(devBundle('compileWorker'), () => {
        // No Electron restart: the worker is spawned fresh per compile.
        console.log('[compileWorker] built.');
    });

    /**
     * The shipped-content audit, which the compile worker loads by path.
     *
     * Built here as well as in build-main.js because the worker requires it at runtime and a dev
     * instance had no copy at all: every build that narrows what it ships - a variant build, and now
     * a release build whose asset set collapsed a build axis - died on "Cannot find module
     * contentAudit.js" before it wrote anything. Bundled against the RENDERER tsconfig, like its
     * production twin: it runs the story compiler, which resolves "@/" the renderer's way.
     */
    const buildContentAudit = () => watchBuild(devBundle('contentAudit'), () => {
        // No Electron restart: the compile worker requires it fresh on every audit.
        console.log('[contentAudit] built.');
    });

    /** Build & watch preload script */
    const preloadEntry = path.join(rootDir, 'src', 'main', 'preload', 'preload.ts');
    const buildPreloadScript = async () => {
        if (!fs.existsSync(preloadEntry)) {
            console.warn('[preload] Entry "src/main/preload/preload.ts" not found. Skipping preload build.');
            initialPreloadBuilt = true;
            tryStartElectronOnce();
            return;
        }
        await watchBuild(devBundle('preload'), () => {
            if (!initialPreloadBuilt) {
                initialPreloadBuilt = true;
                console.log('[preload] initial build complete.');
                tryStartElectronOnce();
            } else {
                console.log('[preload] rebuilt. restarting electron...');
                if (appStarted) restartElectron();
            }
        });
    };

    // Build & watch renderer apps
    const apps = getRendererApps();

    // The script third-party plugin frames run (dist/plugin-frame). A frame fetches it afresh each
    // time one is created, so a rebuild needs no reload of its own.
    const buildPluginFrame = () => watchBuild(pluginFrameBundleOptions({ dev: true }), () => {
        console.log('[plugin-frame] built.');
    });

    const buildRenderers = () => Promise.all([buildPluginFrame(), ...apps.map(async (appName) => {
        const entryFile = path.join(rootDir, 'src', 'renderer', 'apps', appName, 'index.tsx');
        const outDir = path.join(distWindows, appName);
        fs.mkdirSync(outDir, { recursive: true });
        const ctx = await watchBuild({
            entryPoints: [entryFile],
            ...rendererChunkOptions(outDir, appName),
            platform: 'browser',
            bundle: true,
            sourcemap: true,
            jsx: 'automatic',
            target: ['chrome114'],
            // `yarn dev` is always a development build.
            define: { __NLS_STUDIO_DEV__: 'true' },
            // narraleaf-react is linked from a sibling checkout whose own node_modules also
            // contains these packages; pin them to THIS repo's copies so the bundle never
            // carries two React (or motion) instances (see build-apps.js).
            alias: {
                'react': path.join(rootDir, 'node_modules', 'react'),
                'react-dom': path.join(rootDir, 'node_modules', 'react-dom'),
                'motion': path.join(rootDir, 'node_modules', 'motion'),
            },
            loader: {
                '.css': 'css',
                '.ttf': 'file',
                '.woff': 'file',
                '.woff2': 'file',
            },
            plugins: [leanLocalePlugin(appName), postcssPlugin(), thirdPartyNoticesPlugin(), chunkStylesheetPlugin(outDir, { cssPlugins: [postcssPlugin()] })],
        }, () => {
            // Only broadcast reloads after the app has started
            console.log(`[renderer:${appName}] rebuilt.`);
            if (appStarted) {
                console.log(`[renderer:${appName}] broadcasting reload...`);
                broadcastReload();
            }
        });

        console.log(`[renderer:${appName}] initial build complete.`);

        // write html
        const html = await renderHtml(appName);
        fs.writeFileSync(path.join(outDir, 'index.html'), html, 'utf-8');
    })]).then(() => {
        // Mark all renderers as built after HTML written
        initialRenderersBuilt = true;
        tryStartElectronOnce();
    });

    // Only the build runs here. Installing the result is the main process's job
    // (PluginManager syncs `dist/builtin-plugins` into userData on start-up and
    // on the `builtin-plugins` reload below) - this script used to copy the
    // packages in as well, and the two writers racing on the same directory is
    // what left `<id>.builtin-tmp-*` leftovers behind, which then shadowed the
    // real package and pinned the plugin to a stale version for good.
    const buildInitialBuiltInPlugins = async () => {
        const builtInPluginResults = await buildBuiltInPlugins({ dev: true });
        initialBuiltInPluginsBuilt = true;
        console.log(`[builtin-plugins] initial build complete (${builtInPluginResults.length}).`);
        tryStartElectronOnce();
    };

    await Promise.all([
        buildMainProcess(),
        buildGameBuildWorker(),
        buildPsdImportWorker(),
        buildWeatherBakeWorker(),
        buildArtifactCompileWorker(),
        buildContentAudit(),
        buildPreloadScript(),
        buildRenderers(),
        buildInitialBuiltInPlugins(),
    ]);

    let builtInPluginRebuildTimer = null;
    let builtInPluginBuildRunning = false;
    let builtInPluginBuildQueued = false;
    const builtInPluginWatcher = chokidar.watch(builtInPluginsSourceRoot, {
        ignored: ignoreDotSegmentsBelow(builtInPluginsSourceRoot),
        ignoreInitial: true,
    });

    async function rebuildBuiltInPluginsForDev() {
        if (builtInPluginBuildRunning) {
            builtInPluginBuildQueued = true;
            return;
        }
        builtInPluginBuildRunning = true;
        try {
            const results = await buildBuiltInPlugins({ dev: true });
            console.log(`[builtin-plugins] rebuilt (${results.length}).`);
            if (appStarted) {
                console.log('[builtin-plugins] broadcasting re-sync + workspace reload...');
                broadcastReload('builtin-plugins');
            }
        } catch (error) {
            console.error('[builtin-plugins] rebuild failed:', error);
        } finally {
            builtInPluginBuildRunning = false;
            if (builtInPluginBuildQueued) {
                builtInPluginBuildQueued = false;
                void rebuildBuiltInPluginsForDev();
            }
        }
    }

    builtInPluginWatcher.on('all', () => {
        if (builtInPluginRebuildTimer) {
            clearTimeout(builtInPluginRebuildTimer);
        }
        builtInPluginRebuildTimer = setTimeout(() => {
            void rebuildBuiltInPluginsForDev();
        }, 150);
    });

    if (!initialStylesBuilt) {
        initialStylesBuilt = true;
        console.log('[styles] initial build complete.');
        tryStartElectronOnce();
    } else {
        console.log('[styles] rebuilt. broadcasting reload...');
        if (appStarted) broadcastReload();
    }
})().catch((error) => {
    // An initial build that throws (a renderer syntax error, say) otherwise leaves
    // this process alive holding DEV_RELOAD_PORT with no Electron behind it, and
    // the app's bundle directory empty. Fail loudly and free the port instead.
    console.error('[dev] startup failed:', error);
    process.exit(1);
});
