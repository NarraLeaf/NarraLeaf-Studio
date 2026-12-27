const fs = require("node:fs");
const path = require("node:path");

const PACKAGED_DIR_NAME = "private-bindings";
const PRIVATE_PACKAGE_DIR = path.join("private", "asset-protection", "node_modules", "@narraleaf", "bindings");

function isPrivateBindingsPackage(directory) {
    if (!directory) {
        return false;
    }
    try {
        return fs.existsSync(path.join(directory, "package.json"))
            && fs.existsSync(path.join(directory, "dist", "index.js"))
            && fs.existsSync(path.join(directory, "dist", "read.js"));
    } catch {
        return false;
    }
}

/** The folders above `start`, itself first, stopping short of the root of the drive or file system. */
function* ancestors(start) {
    let current = path.resolve(start);
    for (;;) {
        const parent = path.dirname(current);
        if (parent === current) {
            return;
        }
        yield current;
        current = parent;
    }
}

/**
 * Whether this code runs from inside an installed app.
 *
 * Electron names the app's resources folder in every process, and an installed app's code is inside
 * it. A checkout started with `electron .` has that folder under `node_modules/electron`, and plain
 * Node has none.
 */
function runsFromAnInstalledApp() {
    const resources = process.resourcesPath;
    if (typeof resources !== "string" || !resources) {
        return false;
    }
    const relative = path.relative(path.resolve(resources), __dirname);
    return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

/**
 * Where the optional private @narraleaf/bindings package is installed, or null.
 *
 * Community checkouts contain this shim only. Maintainers install the real package into
 * `private/asset-protection`, CI keeps it there, and a packaged Studio carries it under
 * `resources/resources/private-bindings` (see project/app/pack-electron.js and `extraResources`). Tests and local
 * experiments can point `NLS_BINDINGS_DIR` at a package directory.
 *
 * An installed Studio uses the package it was installed with and looks nowhere else. The variable
 * and the folders above the code are for a checkout.
 */
function privateBindingsRoot() {
    if (typeof process.resourcesPath === "string") {
        // electron-builder.yml copies the repository's `resources` folder into a folder of that name
        // inside the app's own resources, so an installed Studio holds the package one level down.
        const packaged = path.join(process.resourcesPath, "resources", PACKAGED_DIR_NAME);
        if (isPrivateBindingsPackage(packaged)) {
            return packaged;
        }
    }
    if (runsFromAnInstalledApp()) {
        return null;
    }

    const configured = process.env.NLS_BINDINGS_DIR;
    if (configured) {
        const resolved = path.resolve(configured);
        if (isPrivateBindingsPackage(resolved)) {
            return resolved;
        }
    }

    for (const directory of ancestors(__dirname)) {
        const packaged = path.join(directory, PACKAGED_DIR_NAME);
        if (isPrivateBindingsPackage(packaged)) {
            return packaged;
        }
        const candidate = path.join(directory, PRIVATE_PACKAGE_DIR);
        if (isPrivateBindingsPackage(candidate)) {
            return candidate;
        }
    }
    return null;
}

module.exports = { privateBindingsRoot, ancestors };
