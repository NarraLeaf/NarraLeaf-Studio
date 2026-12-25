import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { privateBindingsRoot } from "../../bindings/locate";

const REPOSITORY = path.resolve(__dirname, "../../..");
const originalResourcesPath = process.resourcesPath;
let install: string | undefined;

afterEach(() => {
    Object.defineProperty(process, "resourcesPath", { configurable: true, value: originalResourcesPath });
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
});
