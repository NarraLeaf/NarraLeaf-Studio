const path = require('path');
const fs = require('fs');
const { promisify } = require('util');
const { execSync } = require('child_process');
const esbuild = require('esbuild');
const {
    rootDir,
    appsDir,
    distWindows,
    isDev,
    renderHtml,
    getRendererApps,
} = require('./utils');
const { postcssPlugin } = require('./postCss-plugin');
const { thirdPartyNoticesPlugin } = require('./third-party-notices');
const { rendererChunkOptions, chunkStylesheetPlugin } = require('./rendererChunks');
const { leanLocalePlugin } = require('./rendererLocales');
const { pluginFrameBundleOptions } = require('./pluginFrame');

/**
 * Build all renderer apps located under "src/renderer/apps/<appName>".
 * Each app must have an "index.tsx" entry file.
 * The build output is written to "dist/windows/<appName>" with:
 *   - index.js  : bundled renderer script (an ES module whose code behind `import()` goes to
 *                 chunk-*.js, or one classic script for a window that runs third-party code)
 *   - index.html: generated via project/assets/app-entry-html.ejs
 */

(async () => {
    console.log(`[build-apps] Mode: ${isDev() ? 'development' : 'production'}`);

    // Ensure dist root exists
    fs.mkdirSync(distWindows, { recursive: true });

    const entries = getRendererApps();

    if (entries.length === 0) {
        console.warn('[build-apps] No apps found in src/renderer/apps');
        return;
    }

    console.log(`[build-apps] Found ${entries.length} app(s): ${entries.join(', ')}`);

    // Preload template render function

    await Promise.all(entries.map(async (appName) => {
        const entryFile = path.join(appsDir, appName, 'index.tsx');
        if (!fs.existsSync(entryFile)) {
            console.warn(`[build-apps] Skip ${appName}: missing index.tsx`);
            return;
        }

        const outDir = path.join(distWindows, appName);
        fs.mkdirSync(outDir, { recursive: true });

        console.log(`[build-apps] Bundling ${appName} → ${path.relative(rootDir, path.join(outDir, 'index.js'))}`);

        await esbuild.build({
            entryPoints: [entryFile],
            ...rendererChunkOptions(outDir, appName),
            bundle: true,
            platform: 'browser',
            sourcemap: isDev(),
            minify: !isDev(),
            // A crash screen that reports `at t (index.js:1:948213)` reports nothing. Function
            // names survive minification for a few kilobytes, and they are the whole difference
            // between a stack an author can send on and one nobody can act on.
            keepNames: true,
            // Dev-only debug hooks compile in for dev builds and tree-shake out otherwise.
            define: { __NLS_STUDIO_DEV__: JSON.stringify(isDev()) },
            jsx: 'automatic',
            target: ['chrome114', 'firefox120', 'safari16'],
            // narraleaf-react is linked from a sibling checkout whose own node_modules also
            // contains these packages; pin them to THIS repo's copies so the bundle never
            // carries two React (or motion) instances.
            alias: {
                'react': path.join(rootDir, 'node_modules', 'react'),
                'react-dom': path.join(rootDir, 'node_modules', 'react-dom'),
                'motion': path.join(rootDir, 'node_modules', 'motion'),
            },
            loader: {
                '.ts': 'ts',
                '.tsx': 'tsx',
                '.ttf': 'file',
                '.woff': 'file',
                '.woff2': 'file',
            },
            plugins: [leanLocalePlugin(appName), postcssPlugin(), thirdPartyNoticesPlugin(), chunkStylesheetPlugin(outDir, { cssPlugins: [postcssPlugin()], minify: !isDev() })],
        });

        // Render html
        const html = await renderHtml(appName);

        await promisify(fs.writeFile)(path.join(outDir, 'index.html'), html, 'utf-8');

        console.log(`[build-apps] Generated HTML for ${appName}`);
    }));

    // The script third-party plugin frames run. Not a window, so it is not under dist/windows.
    console.log('[build-apps] Bundling the plugin frame script');
    await esbuild.build(pluginFrameBundleOptions({ dev: isDev() }));

    console.log('[build-apps] All apps built successfully.');
})();
