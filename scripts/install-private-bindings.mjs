#!/usr/bin/env node
/**
 * Install the optional private @narraleaf/bindings package for maintainers and CI.
 *
 * The community checkout installs only the workspace shim at the repository root. This script
 * runs Yarn inside `private/asset-protection`, whose .yarnrc.yml points the @narraleaf scope at
 * GitHub Packages. Credentials come from the caller's ~/.yarnrc.yml, never from the checkout.
 */
import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PRIVATE_DIR = path.join(ROOT, "private", "asset-protection");

function runYarn(args) {
    const execPath = process.env.npm_execpath;
    const isJavaScript = Boolean(execPath && /\.[cm]?js$/.test(execPath));
    const command = isJavaScript ? process.execPath : (execPath || (process.platform === "win32" ? "yarn.cmd" : "yarn"));
    const commandArgs = isJavaScript ? [execPath, ...args] : args;
    return new Promise((resolve, reject) => {
        const child = spawn(command, commandArgs, {
            cwd: PRIVATE_DIR,
            stdio: "inherit",
            shell: process.platform === "win32" && !isJavaScript,
            env: process.env,
        });
        child.on("error", reject);
        child.on("close", code => {
            if (code === 0) {
                resolve();
            } else {
                reject(new Error(`yarn ${args.join(" ")} exited with code ${code}`));
            }
        });
    });
}

try {
    // Yarn 4 stops its project-root search at the nearest yarn.lock. Without this
    // gitignored marker it climbs to the Studio root and rejects this separate project.
    await writeFile(path.join(PRIVATE_DIR, "yarn.lock"), "", { flag: "a" });
    await runYarn(["install", "--no-immutable"]);
} catch (error) {
    console.error(
        "Could not install the private @narraleaf/bindings package. Maintainers need a NarraLeaf "
        + "GitHub access token with read:packages in ~/.yarnrc.yml; community development does not need this step.",
    );
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
}
