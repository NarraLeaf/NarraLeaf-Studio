import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it } from "vitest";
import { privateBindingsRoot } from "../../bindings/locate";

const REPOSITORY = path.resolve(__dirname, "../../..");
const originalResourcesPath = process.resourcesPath;
const originalBindingsDir = process.env.NLS_BINDINGS_DIR;
let install: string | undefined;

/** A folder that passes for the package: the three files the locator looks for. */
function writePackage(directory: string): string {
    fs.mkdirSync(path.join(directory, "dist"), { recursive: true });
    for (const file of ["package.json", "dist/index.js", "dist/read.js"]) {
        fs.writeFileSync(path.join(directory, file), "");
    }
    return directory;
}

/** The locator as a copy of it runs from `directory`, which is how it sits inside an installed app. */
function locatorAt(directory: string): { privateBindingsRoot(): string | null; ancestors(start: string): Iterable<string> } {
    fs.mkdirSync(directory, { recursive: true });
    const copy = path.join(directory, "locate.js");
    fs.copyFileSync(path.join(REPOSITORY, "src", "bindings", "locate.js"), copy);
    return createRequire(__filename)(copy);
}

afterEach(() => {
    Object.defineProperty(process, "resourcesPath", { configurable: true, value: originalResourcesPath });
    if (originalBindingsDir === undefined) {
        delete process.env.NLS_BINDINGS_DIR;
    } else {
        process.env.NLS_BINDINGS_DIR = originalBindingsDir;
    }
    if (install) {
        fs.rmSync(install, { recursive: true, force: true });
        install = undefined;
    }
});

describe("the private bindings of an installed Studio", () => {
    it("are found where electron-builder puts the folder they are staged in", () => {
        // pack-electron stages the package in the repository's `resources`; this is where that goes.
        const config = fs.readFileSync(path.join(REPOSITORY, "electron-builder.yml"), "utf8");
        const to = /^extraResources:\r?\n {2}- from: \.\/resources\r?\n {4}to: (\S+)/m.exec(config)?.[1];
        expect(to).toBeDefined();

        install = fs.mkdtempSync(path.join(os.tmpdir(), "nls-installed-"));
        const shipped = path.join(install, "resources", to!, "private-bindings");
        fs.mkdirSync(path.join(shipped, "dist"), { recursive: true });
        for (const file of ["package.json", "dist/index.js", "dist/read.js"]) {
            fs.writeFileSync(path.join(shipped, file), "");
        }
        Object.defineProperty(process, "resourcesPath", { configurable: true, value: path.join(install, "resources") });

        expect(privateBindingsRoot()).toBe(shipped);
    });

    it("are the ones it was installed with, whatever the environment names", () => {
        install = fs.mkdtempSync(path.join(os.tmpdir(), "nls-installed-"));
        const resources = path.join(install, "resources");
        const shipped = writePackage(path.join(resources, "resources", "private-bindings"));
        process.env.NLS_BINDINGS_DIR = writePackage(path.join(install, "elsewhere"));
        Object.defineProperty(process, "resourcesPath", { configurable: true, value: resources });

        expect(locatorAt(path.join(resources, "app", "dist")).privateBindingsRoot()).toBe(shipped);
    });

    it("are looked for nowhere else when it was installed without them", () => {
        install = fs.mkdtempSync(path.join(os.tmpdir(), "nls-installed-"));
        const resources = path.join(install, "resources");
        // Both places a checkout would be served from: the variable, and a folder above the code.
        process.env.NLS_BINDINGS_DIR = writePackage(path.join(install, "elsewhere"));
        writePackage(path.join(install, "private-bindings"));
        Object.defineProperty(process, "resourcesPath", { configurable: true, value: resources });

        expect(locatorAt(path.join(resources, "app", "dist")).privateBindingsRoot()).toBeNull();
    });
});

describe("the private bindings of a checkout", () => {
    it("are the ones the environment names, then the ones in a folder above the code", () => {
        install = fs.mkdtempSync(path.join(os.tmpdir(), "nls-checkout-"));
        const above = writePackage(path.join(install, "private-bindings"));
        const named = writePackage(path.join(install, "elsewhere"));
        const locator = locatorAt(path.join(install, "src", "bindings"));
        Object.defineProperty(process, "resourcesPath", { configurable: true, value: undefined });

        process.env.NLS_BINDINGS_DIR = named;
        expect(locator.privateBindingsRoot()).toBe(named);
        delete process.env.NLS_BINDINGS_DIR;
        expect(locator.privateBindingsRoot()).toBe(above);
    });

    it("are not looked for at the root of the drive", () => {
        install = fs.mkdtempSync(path.join(os.tmpdir(), "nls-checkout-"));
        const walked = [...locatorAt(path.join(install, "src")).ancestors(install)];

        expect(walked[0]).toBe(install);
        expect(walked).not.toContain(path.parse(install).root);
    });
});
