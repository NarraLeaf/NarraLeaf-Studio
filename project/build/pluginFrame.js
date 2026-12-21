const path = require('path');
const { rootDir } = require('./utils');

/**
 * The script a plugin frame runs: `dist/plugin-frame/index.js`, served to each third-party
 * plugin's frame as `/frame.js` (see src/main/.../protocol/pluginFrame.ts).
 *
 * Shared by the production build (build-apps.js) and the dev watcher (dev-electron.js) so the two
 * cannot drift apart.
 *
 * It is one self-contained file on purpose. A plugin frame may load nothing from `app://windows/`,
 * so there is nowhere for a chunk to come from; and what goes into it is what a plugin can read,
 * so it must hold the frame's own code and React and nothing of Studio's page.
 * {@link pluginFrameInputsPlugin} enforces the second half.
 */
const entryFile = path.join(rootDir, 'src', 'renderer', 'lib', 'plugins', 'realm', 'frame', 'index.ts');
const outFile = path.join(rootDir, 'dist', 'plugin-frame', 'index.js');

/** The one folder of Studio's own source the frame script may be built from. */
const OWN_SOURCE_PREFIX = 'src/renderer/lib/plugins/realm/';

/**
 * The packages it may bundle. Matched by package folder wherever `node_modules` resolves to: in a
 * git worktree it is a link to another checkout's, and esbuild reports the path it really has.
 */
const ALLOWED_PACKAGE = /(^|\/)node_modules\/(react|react-dom|scheduler)\//;

function disallowedPluginFrameInputs(metafile) {
    return Object.keys(metafile.inputs)
        .map(input => path.relative(rootDir, path.resolve(rootDir, input)).split(path.sep).join('/'))
        .filter(input => !input.startsWith(OWN_SOURCE_PREFIX) && !ALLOWED_PACKAGE.test(input));
}

/**
 * Fails the build when the frame script pulls in a module from outside its own folder.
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
                    return undefined;
                }
                return {
                    errors: [{
                        text: 'The plugin frame script may only be built from its own folder and React, '
                            + `but it also bundles: ${disallowed.join(', ')}. `
                            + 'Import types from Studio with `import type`; pass values over the channel.',
                    }],
                };
            });
        },
    };
}

function pluginFrameBundleOptions({ dev }) {
    return {
        entryPoints: [entryFile],
        outfile: outFile,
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
