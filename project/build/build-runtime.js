#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');
const { rootDir, isDev } = require('./utils');
const { postcssPlugin } = require('./postCss-plugin');
// The runtime's import boundary. Kept in its own module so the vitest guard can load the same
// allow lists this build enforces (see src/renderer/lib/ui-editor/runtime/app/importBoundary.test.ts).
const { runtimeAliasPlugin } = require('./runtime-alias-plugin');
// Records which npm packages each runtime bundle contains, for the notice every game ships.
const { thirdPartyNoticesPlugin } = require('./third-party-notices');
const { privateBindingsRoot } = require('../../src/bindings/locate');

const runtimeSourceDir = path.join(rootDir, 'src', 'runtime');
const defaultRuntimeOutDir = path.join(rootDir, 'dist', 'runtime');
const runtimeTsconfig = path.join(runtimeSourceDir, 'tsconfig.json');

/**
 * Bundle the real private reader only when the private package is installed.
 * Without it, esbuild resolves the open community shim instead and the runtime
 * works for loose builds without copying the private sidecars.
 */
function privateBindingsRuntimePlugin(privateRoot) {
    if (!privateRoot) {
        return null;
    }
    const replacements = new Map([
        ['@narraleaf/bindings', path.join(privateRoot, 'dist', 'index.js')],
        ['@narraleaf/bindings/read', path.join(privateRoot, 'dist', 'read.js')],
    ]);
    return {
        name: 'private-bindings-runtime',
        setup(build) {
            build.onResolve({ filter: /^@narraleaf\/bindings(?:\/read)?$/ }, args => (
                replacements.has(args.path) ? { path: replacements.get(args.path) } : null
            ));
        },
    };
}

function runtimeHtml() {
    // NOTE: the Content-Security-Policy is intentionally NOT baked in here. It is
    // injected into <head> at serve time by the runtime main process
    // (src/runtime/main/networkPolicy.ts), because the policy is gated on the
    // project's per-launch `allowHttp` flag which is only known at runtime.
    // That policy does not permit inline scripts; the same serve-time step stamps its nonce onto
    // every inline <script> here, which is what lets the import map below run at all. An inline
    // script this document grows will be nonced with it - one written with its own `src` will not,
    // and does not need to be.
    // No `lang`: this document is built once and shipped inside every game, so it cannot name a
    // language any of them is in, and `en` was answering for all of them - the attribute picks the
    // Han forms a fallback font draws, so a Japanese title was being set in an English page's face.
    // The renderer writes the real one as soon as the game publishes it (see the runtime's
    // `documentLanguage`); until then the document says nothing, which is what it knows.
    return `<!doctype html>
<html>
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>NarraLeaf Game</title>
    <script type="importmap">
    {
        "imports": {
            "narraleaf-studio/runtime": "nlgame://plugin-api/runtime.js",
            "react": "nlgame://plugin-api/react.js",
            "react-dom": "nlgame://plugin-api/react-dom.js",
            "react/jsx-runtime": "nlgame://plugin-api/react-jsx-runtime.js",
            "react/jsx-dev-runtime": "nlgame://plugin-api/react-jsx-dev-runtime.js"
        }
    }
    </script>
    <link rel="stylesheet" href="nlgame://runtime/renderer.css" />
</head>
<body>
    <div id="root"></div>
    <script defer src="nlgame://runtime/renderer.js"></script>
</body>
</html>
`;
}

/**
 * Build the game runtime into `dist/runtime`.
 *
 * Exported rather than only run as a script because `yarn dev` calls it in
 * process. Spawning `node build-runtime.js` for it cost ~2.5s of node + esbuild
 * + tailwind module loading on every startup AND on every runtime source change,
 * and - the larger half - gave the runtime's renderer bundle a cold Tailwind JIT
 * of its own, even though the Studio app bundles being compiled a few
 * milliseconds away in the parent process pull the very same stylesheet through
 * the very same config. In process it shares that warm context (see
 * postCss-plugin.js).
 *
 * @param {{ dev?: boolean, outDir?: string }} options `dev` only turns sourcemaps on; see below.
 *   `outDir` builds somewhere other than `dist/runtime`, for a check that only wants to know whether
 *   the runtime still builds - `scripts/verify.mjs` - and must not pull the directory a running
 *   `yarn dev` previews from out from under it.
 */
async function buildRuntime(options = {}) {
    // The runtime is ALWAYS built as production, even under `--dev` / `yarn dev`.
    // Game packs (preview and shipped builds alike) copy dist/runtime verbatim,
    // so a dev-flavored runtime built during a Studio dev session would leak
    // development React/motion/narraleaf-react into "Production" games and tank
    // their frame rate. `--dev` only keeps sourcemaps on for readable stacks.
    const dev = options.dev ?? isDev();
    const runtimeOutDir = options.outDir ?? defaultRuntimeOutDir;
    const privateRoot = privateBindingsRoot();
    console.log(`[build-runtime] Building production runtime${dev ? ' (with sourcemaps)' : ''}...`);

    fs.rmSync(runtimeOutDir, { recursive: true, force: true });
    fs.mkdirSync(runtimeOutDir, { recursive: true });

    // Explicit define is load-bearing: without it, esbuild only injects
    // NODE_ENV=production into browser bundles when `minify` is on, and node
    // bundles defer to whatever env the packaged app happens to launch with.
    const productionDefine = {
        'process.env.NODE_ENV': '"production"',
    };

    const commonNodeOptions = {
        platform: 'node',
        format: 'cjs',
        bundle: true,
        // koffi is external for the reason it is everywhere else in this repo: it resolves its own
        // .node addon by path at run time, and bundling it breaks that resolution. The packaged game
        // gets the package copied beside its main.js (see gameRuntimeArtifactCompiler).
        external: ['electron', 'koffi'],
        sourcemap: dev,
        minify: true,
        define: productionDefine,
        target: ['node18'],
        tsconfig: runtimeTsconfig,
    };

    await esbuild.build({
        ...commonNodeOptions,
        entryPoints: [path.join(runtimeSourceDir, 'main', 'main.ts')],
        outfile: path.join(runtimeOutDir, 'main.js'),
        // koffi is not inlined, but its code still reaches every desktop game: the pack compiler
        // copies it beside main.js without its licence file, so the notice has to carry it.
        plugins: [privateBindingsRuntimePlugin(privateRoot), thirdPartyNoticesPlugin({ shipsWith: ['koffi'] })].filter(Boolean),
    });

    await esbuild.build({
        ...commonNodeOptions,
        entryPoints: [path.join(runtimeSourceDir, 'preload', 'preload.ts')],
        outfile: path.join(runtimeOutDir, 'preload.js'),
        plugins: [thirdPartyNoticesPlugin()],
    });

    await esbuild.build({
        entryPoints: [path.join(runtimeSourceDir, 'renderer', 'index.tsx')],
        outfile: path.join(runtimeOutDir, 'renderer.js'),
        platform: 'browser',
        format: 'iife',
        bundle: true,
        sourcemap: dev,
        minify: true,
        define: productionDefine,
        jsx: 'automatic',
        target: ['chrome114'],
        tsconfig: runtimeTsconfig,
        // Keep react/motion resolution pinned to this repo when narraleaf-react is a linked
        // sibling checkout (see build-apps.js).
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
        plugins: [runtimeAliasPlugin(), postcssPlugin(), thirdPartyNoticesPlugin()],
    });

    // Web runtime shell: replaces main.js/preload.js when a game is exported as
    // a static site. Loaded by the generated web index.html BEFORE renderer.js,
    // it installs the browser implementation of the runtime bridge; the
    // renderer bundle itself is shared verbatim with the desktop shell.
    await esbuild.build({
        entryPoints: [path.join(runtimeSourceDir, 'web', 'web.ts')],
        outfile: path.join(runtimeOutDir, 'web.js'),
        platform: 'browser',
        format: 'iife',
        bundle: true,
        sourcemap: dev,
        minify: true,
        define: productionDefine,
        target: ['chrome114'],
        tsconfig: runtimeTsconfig,
        plugins: [thirdPartyNoticesPlugin()],
    });

    // Player runtime shell: the same page-side contract as web.js, but saves, persistence and
    // window control go through `window.__NL_PLAYER_HOST__` instead of IndexedDB and a browser
    // tab. It ships inside every .nlgame next to the renderer bundle, so a studio upgrade cannot
    // change how an already-exported game runs.
    await esbuild.build({
        entryPoints: [path.join(runtimeSourceDir, 'player', 'player.ts')],
        outfile: path.join(runtimeOutDir, 'player.js'),
        platform: 'browser',
        format: 'iife',
        bundle: true,
        sourcemap: dev,
        minify: true,
        define: productionDefine,
        target: ['chrome114'],
        tsconfig: runtimeTsconfig,
        plugins: [thirdPartyNoticesPlugin()],
    });

    fs.writeFileSync(path.join(runtimeOutDir, 'index.html'), runtimeHtml(), 'utf-8');

    copyRuntimeSupportSidecar(runtimeOutDir, privateRoot);

    // Build marker consumed by the game pack compiler (gameRuntimeArtifactCompiler's
    // assertRuntimeDistReady): packs refuse to ship a dist/runtime that was not
    // produced by this script in production mode. Grepping bundles for dev-only
    // strings would be brittle; an explicit marker is authoritative.
    //
    // `engineVersion` rides along because this is the only moment anything knows it. The engine is
    // inlined into renderer.js a few lines above and leaves no version behind in the bundle, and
    // the process that later copies dist/runtime into a game pack may be a packaged Studio with a
    // different node_modules - or none. Recorded here, the number is the one that actually went in.
    fs.writeFileSync(
        path.join(runtimeOutDir, 'build-manifest.json'),
        JSON.stringify({
            mode: 'production',
            sourcemap: dev,
            builtAt: new Date().toISOString(),
            engineVersion: readEngineVersion(),
        }, null, 2),
        'utf-8',
    );

    console.log('[build-runtime] Runtime built successfully.');
}

/**
 * The narraleaf-react version this build just inlined into the renderer bundle.
 *
 * Resolved through the package's own entry rather than by requiring its package.json, which its
 * `exports` map does not expose, and then walked up to the manifest that names it - so a linked
 * sibling checkout answers as readily as an installed copy.
 *
 * Failure is fatal rather than silent. A dist with no engine version produces packs that cannot say
 * what engine they run, which is the whole of what the field is for; and it cannot really happen,
 * because esbuild has just resolved the very same specifier to bundle it.
 */
function readEngineVersion() {
    const ENGINE_PACKAGE = 'narraleaf-react';
    let dir = path.dirname(require.resolve(ENGINE_PACKAGE));
    for (;;) {
        const manifestPath = path.join(dir, 'package.json');
        if (fs.existsSync(manifestPath)) {
            const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
            if (manifest.name === ENGINE_PACKAGE && typeof manifest.version === 'string') {
                return manifest.version;
            }
        }
        const parent = path.dirname(dir);
        if (parent === dir) {
            throw new Error(
                `[build-runtime] Could not read the version of "${ENGINE_PACKAGE}". Every pack this ` +
                `runtime is copied into would then be unable to say which engine it ships.`,
            );
        }
        dir = parent;
    }
}

// When the runtime is bundled against @narraleaf/bindings, its main.js reaches
// for sibling support modules through requires the bundler cannot inline (the
// specifiers are computed, not literals), so those modules are neither embedded
// in main.js nor emitted. They must sit next to main.js at runtime; the pack
// compiler copies them into a pack when they are present. A community runtime
// bundles the open shim instead and emits none; the compiler accepts either
// shape for loose builds and requires them for protected or patchable builds.
//
// These are opaque support files of @narraleaf/bindings; treat them as a black
// box and ship them verbatim. The list must track the codec package's
// computed-require sidecars (bindings.js loads the codec addon; vendor.js is the
// codec's key-gating module).
const RUNTIME_SUPPORT_SIDECARS = ['bindings.js', 'vendor.js'];

function copyRuntimeSupportSidecar(runtimeOutDir, privateRoot) {
    if (!privateRoot) {
        return;
    }
    const packageRuntimeDir = path.dirname(path.join(privateRoot, 'dist', 'read.js'));
    for (const sidecar of RUNTIME_SUPPORT_SIDECARS) {
        const source = path.join(packageRuntimeDir, sidecar);
        if (!fs.existsSync(source)) {
            throw new Error(
                `[build-runtime] Missing runtime support file "${sidecar}" from @narraleaf/bindings. ` +
                `Reinstall dependencies so the packaged runtime can boot.`,
            );
        }
        fs.copyFileSync(source, path.join(runtimeOutDir, sidecar));
    }
}

module.exports = { buildRuntime };

if (require.main === module) {
    const outDirArg = process.argv.find(arg => arg.startsWith('--out-dir='));
    buildRuntime({ outDir: outDirArg ? path.resolve(outDirArg.slice('--out-dir='.length)) : undefined }).catch(error => {
        console.error('[build-runtime] build failed:', error);
        process.exitCode = 1;
    });
}
