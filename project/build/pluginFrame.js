const fs = require('fs');
const path = require('path');
const { rootDir, isDev } = require('./utils');

/**
 * The script a plugin frame runs: `dist/plugin-frame/index.js`, served to each third-party
 * plugin's frame as `/frame.js` (see src/main/.../protocol/pluginFrame.ts).
 *
 * Shared by the production build (build-apps.js) and the dev watcher (dev-electron.js) so the two
 * cannot drift apart.
 *
 * It is one self-contained file on purpose. A plugin frame may load nothing from `app://windows/`,
 * so there is nowhere for a chunk to come from; and what goes into it is what a plugin can read,
 * so it must hold the frame's own code, React and the plain components a plugin draws with, and
 * nothing else of Studio's page.
 * {@link pluginFrameInputsPlugin} enforces the second half.
 *
 * Run as a script - `node project/build/pluginFrame.js [--out-dir=<dir>]` - it builds that one file,
 * which is how `scripts/verify.mjs` finds out that it still can be.
 */
const entryFile = path.join(rootDir, 'src', 'renderer', 'lib', 'plugins', 'realm', 'frame', 'index.ts');
const outFile = path.join(rootDir, 'dist', 'plugin-frame', 'index.js');

/** The one folder of Studio's own source the frame script may be built from. */
const OWN_SOURCE_PREFIX = 'src/renderer/lib/plugins/realm/frame/';

/**
 * The files outside that folder it may also bundle, one by one. Two kinds: the plugin's end of the
 * channel and what it shares with Studio's end, which stand beside `frame/` with files that are
 * Studio's page's alone; and the components of Studio's interface kit that are nothing but React
 * and class names, which a plugin draws its views with (frame/ui.tsx). Before adding one, read what
 * it imports - all of it lands in a script every plugin can read, and the list is what keeps that
 * from happening by accident.
 */
const ALLOWED_SOURCE_FILES = new Set([
    'src/renderer/lib/plugins/realm/endpoint.ts',
    'src/renderer/lib/plugins/realm/protocol.ts',
    'src/renderer/lib/plugins/realm/realmApp.ts',
    'src/renderer/lib/plugins/realm/when.ts',
    'src/renderer/lib/plugins/realm/wire.ts',
    'src/renderer/plugin/uiPanel.tsx',
    'src/renderer/lib/components/elements/Accordion.tsx',
    'src/renderer/lib/components/elements/Button.tsx',
    'src/renderer/lib/components/elements/Card.tsx',
    'src/renderer/lib/components/elements/DropIndicator.tsx',
    'src/renderer/lib/components/elements/Input.tsx',
    'src/renderer/lib/components/elements/mixedValue.tsx',
    'src/renderer/lib/components/elements/ModalParts.tsx',
    'src/renderer/lib/components/elements/Progress.tsx',
    'src/renderer/lib/components/elements/SelectTrigger.tsx',
    'src/renderer/lib/components/elements/Switch.tsx',
    'src/renderer/lib/components/elements/controlSize.ts',
    'src/renderer/lib/settings/tooltipOptions.ts',
    'src/renderer/lib/tooltip/tooltipController.ts',
    'src/renderer/lib/utils/cn.ts',
    'src/renderer/lib/utils/imeComposition.ts',
]);

/**
 * The packages it may bundle. Matched by package folder wherever `node_modules` resolves to: in a
 * git worktree it is a link to another checkout's, and esbuild reports the path it really has.
 */
const ALLOWED_PACKAGE = /(^|\/)node_modules\/(react|react-dom|scheduler|clsx|tailwind-merge|lucide-react)\//;

function disallowedPluginFrameInputs(metafile) {
    return Object.keys(metafile.inputs)
        .map(input => path.relative(rootDir, path.resolve(rootDir, input)).split(path.sep).join('/'))
        .filter(input => !input.startsWith(OWN_SOURCE_PREFIX)
            && !ALLOWED_SOURCE_FILES.has(input)
            && !ALLOWED_PACKAGE.test(input));
}

/**
 * Fails the build when the frame script pulls in a module it may not, and writes the script only
 * when it does not. esbuild has written its output by the time a plugin can look at what went into
 * it, so it is told not to (`write: false`): under the dev watcher the next plugin frame to open
 * would otherwise load the very file that was refused.
 *
 * The frame's code imports *types* from all over Studio, which cost nothing. A value import is a
 * different matter: it would carry a piece of Studio's page code - and whatever that piece imports
 * in turn - into a file every plugin can read and run. Nothing about such an import looks wrong
 * where it is written, so it is caught here, where the consequence is visible.
 */
function pluginFrameInputsPlugin() {
    return {
        name: 'plugin-frame-inputs',
        setup(build) {
            build.onEnd((result) => {
                if (!result.metafile || result.errors.length > 0) {
                    return undefined;
                }
                const disallowed = disallowedPluginFrameInputs(result.metafile);
                if (disallowed.length === 0) {
                    for (const file of result.outputFiles) {
                        fs.mkdirSync(path.dirname(file.path), { recursive: true });
                        fs.writeFileSync(file.path, file.contents);
                    }
                    return undefined;
                }
                return {
                    errors: [{
                        text: 'The plugin frame script may only be built from its own folder, React and the listed components, '
                            + `but it also bundles: ${disallowed.join(', ')}. `
                            + 'Import types from Studio with `import type`; pass values over the channel.',
                    }],
                };
            });
        },
    };
}

function pluginFrameBundleOptions({ dev, outDir }) {
    return {
        entryPoints: [entryFile],
        outfile: outDir ? path.join(outDir, path.basename(outFile)) : outFile,
        // Written by the plugin below, once what is in it has been checked.
        write: false,
        bundle: true,
        platform: 'browser',
        format: 'esm',
        splitting: false,
        metafile: true,
        sourcemap: dev ? 'inline' : false,
        minify: !dev,
        keepNames: true,
        jsx: 'automatic',
        target: ['chrome114'],
        define: { __NLS_STUDIO_DEV__: JSON.stringify(Boolean(dev)) },
        // The same pin the window bundles carry (see build-apps.js); `@/` resolves through the
        // renderer's tsconfig, as it does for them.
        alias: {
            'react': path.join(rootDir, 'node_modules', 'react'),
            'react-dom': path.join(rootDir, 'node_modules', 'react-dom'),
            // Studio's components ask this module for their few words; in a frame they come from
            // Studio over the channel instead of from the editor's whole catalogue.
            '@/lib/i18n': path.join(rootDir, 'src', 'renderer', 'lib', 'plugins', 'realm', 'frame', 'kitWords.ts'),
        },
        loader: { '.ts': 'ts', '.tsx': 'tsx' },
        plugins: [pluginFrameInputsPlugin()],
    };
}

module.exports = {
    pluginFrameBundleOptions,
    pluginFrameInputsPlugin,
    disallowedPluginFrameInputs,
    pluginFrameOutFile: outFile,
};

if (require.main === module) {
    const outDirArg = process.argv.find(arg => arg.startsWith('--out-dir='));
    const outDir = outDirArg ? path.resolve(outDirArg.slice('--out-dir='.length)) : undefined;
    require('esbuild').build(pluginFrameBundleOptions({ dev: isDev(), outDir })).catch(error => {
        // Said here: esbuild prints its own errors as it finds them, and not one a plugin adds at
        // the end - which is what a module that may not be in the script is.
        console.error('[plugin-frame] build failed:', error.message);
        process.exitCode = 1;
    });
}
