import { execFileSync } from "child_process";
import fs from "fs";
import path from "path";
import { buildSync } from "esbuild";
import { describe, expect, it } from "vitest";

const MAIN = path.resolve(__dirname, "..");

function sources(directory: string): string[] {
    return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
        const full = path.join(directory, entry.name);
        if (entry.isDirectory()) return sources(full);
        return /\.ts$/.test(entry.name) && !/\.test\.ts$/.test(entry.name) ? [full] : [];
    });
}

describe("loadKoffi", () => {
    it("hands out the module's functions when bundled the way the main process is", () => {
        // Run by Node, not here: the test runner fills in a CommonJS module's names on the namespace
        // `import()` answers with, and Node does not, so only there does the difference show.
        const { outputFiles } = buildSync({
            stdin: {
                contents: `import { loadKoffi } from "./koffi";
                    void loadKoffi().then(koffi => process.stdout.write(typeof koffi.load + " " + typeof koffi.errno));`,
                resolveDir: __dirname,
                loader: "ts",
            },
            bundle: true,
            write: false,
            platform: "node",
            format: "cjs",
            external: ["koffi"],
        });
        const printed = execFileSync(process.execPath, ["-e", outputFiles[0].text], { cwd: MAIN, encoding: "utf8" });
        expect(printed).toBe("function function");
    });

    it("is the only way the main process asks for koffi when it is needed", () => {
        const asking = sources(MAIN)
            .filter(file => /\bimport\(\s*["']koffi["']\s*\)\s*[;)]/.test(fs.readFileSync(file, "utf8")))
            .map(file => path.relative(MAIN, file).split(path.sep).join("/"));
        expect(asking).toEqual(["utils/koffi.ts"]);
    });
});
