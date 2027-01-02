#!/usr/bin/env node

/*
 * NarraLeaf Studio – Electron packaging helper
 * 1. Builds renderer apps (production)
 * 2. Builds main process (production)
 * 3. Invokes electron-builder to package the app
 *
 * Usage:
 *   node project/app/pack-electron.js --win --x64
 * Any extra args are forwarded to electron-builder.
 */

const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { assertStudioNoticesComplete } = require('../build/third-party-notices');
const { privateBindingsRoot } = require('../../src/bindings/locate');

function run(cmd, args = [], opts = {}) {
    return new Promise((resolve, reject) => {
        const p = spawn(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32', ...opts });
        p.on('close', (code) => {
            if (code === 0) resolve();
            else reject(new Error(`${cmd} exited with code ${code}`));
        });
    });
}

/**
 * The architecture electron-builder was asked to package for, or null when it was not told.
 *
 * Load-bearing for anything that stages a native binary, because the runner's architecture and the
 * installer's are not the same thing: a staging step that keys on `process.arch` will happily put a
 * binary inside an installer where it cannot execute. Same class of mistake npm_config_arch exists
 * to prevent for the Electron runtime itself - see the note in .github/workflows/release.yml.
 *
 * No shipped target cross-builds today (Studio packages one arch per platform, and macOS is Apple
 * Silicon only since Intel Macs are no longer a supported host), so in practice this now agrees
 * with the host. It is kept because "the runner is the target" is a property of the current matrix,
 * not of this script, and the failure when it stops holding is a silent one.
 *
 * `--universal` deliberately yields null rather than an arch: a universal target needs a fat binary,
 * which none of the staging steps can produce, and passing either half would be a lie. They fall
 * back to the host and their own per-arch tables decide.
 */
function targetArch(args) {
    if (args.includes('--x64')) return 'x64';
    if (args.includes('--arm64')) return 'arm64';
    return null;
}

/**
 * The two files of onnxruntime-web's WebAssembly runtime the head detector loads, copied out of
 * node_modules into resources/ml/onnxruntime so extraResources carries them.
 *
 * onnxruntime-web is a devDependency - its JavaScript is bundled into the workspace window - so the
 * package itself never reaches the installer, and it is 90 MB of variants of which these two are the
 * ones used: the CPU build, no WebGPU. Its licence reaches the notice with the bundled JavaScript,
 * which is the same package. The names must match ML_RUNTIME_FILES in
 * src/main/app/application/managers/protocol/mlAssets.ts, which serves them; a dev session reads them
 * straight from node_modules and never needs this step.
 */
function stageMlRuntime(rootDir) {
    const from = path.join(rootDir, 'node_modules', 'onnxruntime-web', 'dist');
    const to = path.join(rootDir, 'resources', 'ml', 'onnxruntime');
    fs.rmSync(to, { recursive: true, force: true });
    fs.mkdirSync(to, { recursive: true });
    for (const name of ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
        // Copying a file that is not there throws, which is the point: an installer without the
        // runtime would build fine and fail the first time an author pressed Auto-frame.
        fs.copyFileSync(path.join(from, name), path.join(to, name));
    }
}

/**
 * Stage the optional private bindings package as an extra resource. A community build omits it
 * and disables protected features; official builds set NLS_REQUIRE_PRIVATE_BINDINGS=1 so a
 * missing staging step fails instead of silently shipping without asset protection.
 */
function stagePrivateBindings(rootDir) {
    const from = privateBindingsRoot();
    const to = path.join(rootDir, 'resources', 'private-bindings');
    if (from && path.resolve(from) === path.resolve(to)) {
        console.log('[pack] Private @narraleaf/bindings is already staged.');
        return;
    }
    fs.rmSync(to, { recursive: true, force: true });
    if (!from) {
        if (process.env.NLS_REQUIRE_PRIVATE_BINDINGS === '1') {
            throw new Error(
                'Private @narraleaf/bindings is required for this package but is not installed. '
                + 'Run `yarn install:private` first.',
            );
        }
        console.log('[pack] Private @narraleaf/bindings is not installed; packaging community Studio without protected features.');
        return;
    }
    fs.cpSync(from, to, { recursive: true });
    console.log('[pack] Staged private @narraleaf/bindings.');
}

async function main() {
    const rootDir = path.resolve(__dirname, '../..');
    process.chdir(rootDir);

    const extraArgs = process.argv.slice(2);
    const arch = targetArch(extraArgs);
    const archArgs = arch === null ? [] : [`--arch=${arch}`];

    try {
        console.log('[pack] Building preview runtime (production)...');
        await run('node', ['project/build/build-runtime.js']);

        console.log('[pack] Building renderer apps (production)...');
        await run('node', ['project/build/build-apps.js']);

        console.log('[pack] Building main process (production)...');
        await run('node', ['project/build/build-main.js']);

        console.log('[pack] Building built-in plugins (production)...');
        await run('node', ['project/build/build-builtin-plugins.js']);

        // The four builds above each recorded their part of Studio's third-party notice; a part
        // that is missing would ship a notice that leaves packages out, and electron-builder only
        // logs a line for an extraResources source that does not exist.
        assertStudioNoticesComplete();

        console.log('[pack] Preparing embedded preview runner...');
        await run('node', ['project/build/prepare-preview-runner.js']);

        console.log('[pack] Staging mobile shell templates...');
        await run('node', ['project/build/prepare-mobile-shell.js']);

        console.log('[pack] Staging editable Android project template...');
        await run('node', ['project/build/prepare-android-project-template.js']);

        console.log('[pack] Staging the head detector runtime...');
        stageMlRuntime(rootDir);

        console.log('[pack] Staging optional private bindings...');
        stagePrivateBindings(rootDir);

        // --arch goes to both staging steps below and to none of the ones above: these two write
        // native binaries that electron-builder then copies into the installer wholesale, and the
        // runner's architecture is not the installer's. See targetArch above. Getting it wrong
        // costs a Mach-O that cannot execute where it lands on the zsign side, and a wasted 3-5
        // minute compile producing the same on the FFmpeg side.
        console.log('[pack] Staging code-signing tools...');
        await run('node', ['project/build/prepare-codesign-tools.js', ...archArgs]);

        console.log('[pack] Staging FFmpeg tools...');
        await run('node', ['project/build/prepare-ffmpeg.js', ...archArgs]);

        console.log('[pack] Packaging with electron-builder...');
        // Force output dir to build/ unless user overrides via CLI
        const hasOutputArg = extraArgs.some((arg) => arg.includes('directories.output'));
        const builderArgs = [
            'electron-builder',
            ...(hasOutputArg ? [] : ['--config.directories.output=build']),
            ...extraArgs,
        ];
        // electron-builder is intentionally a runtime `dependency`: the in-app
        // game build feature requires it inside the packaged Studio. Its default
        // guard forbids that, so opt in via the official escape hatch.
        await run('npx', builderArgs, {
            env: { ...process.env, ALLOW_ELECTRON_BUILDER_AS_PRODUCTION_DEPENDENCY: 'true' },
        });

        console.log('[pack] Done. Artifacts are in the dist/ directory generated by electron-builder.');
    } catch (err) {
        console.error('[pack] Failed:', err);
        process.exit(1);
    }
}

module.exports = { stagePrivateBindings };

if (require.main === module) {
    void main();
}
