import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

import { honoursDebuggableMarker, isShippedSealedBuild } from "@shared/utils/runtimeStartupArguments";
import { resolveShellMode, type ShellMode } from "./shellMode";

/**
 * The mode a game acts in before its pack is open.
 *
 * Written as the whole table because exactly one form of a build stops listening to its manifest,
 * and the value of the rule is which one: every form an author runs has to come out as it went in.
 */
describe("resolveShellMode", () => {
    const FORMS = [
        { sealed: false, packaged: false },
        { sealed: false, packaged: true },
        { sealed: true, packaged: false },
        { sealed: true, packaged: true },
    ];
    const MODES: ShellMode[] = ["preview", "production"];

    it("is production for the shipped form of a sealed build, whatever its manifest says", () => {
        for (const manifestMode of MODES) {
            expect(resolveShellMode({ manifestMode, sealed: true, packaged: true })).toBe("production");
        }
    });

    it("is the manifest's word for every other form", () => {
        for (const form of FORMS.filter(candidate => !(candidate.sealed && candidate.packaged))) {
            for (const manifestMode of MODES) {
                expect(resolveShellMode({ manifestMode, ...form })).toBe(manifestMode);
            }
        }
    });

    it("draws its line where the debuggable marker draws its own", () => {
        for (const form of FORMS) {
            const shipped = isShippedSealedBuild(form);
            expect(honoursDebuggableMarker({ marker: true, ...form })).toBe(!shipped);
            expect(resolveShellMode({ manifestMode: "preview", ...form })).toBe(shipped ? "production" : "preview");
        }
    });
});

/**
 * The game's main process, read as text: what the manifest says about the mode is acted on in one
 * place, and what can wait for the pack is asked of the pack.
 */
describe("the game's main process", () => {
    const source = fs.readFileSync(path.join(__dirname, "main.ts"), "utf-8").replace(/\r\n/g, "\n");
    const codeLines = source.split("\n").filter(line => !/^\s*(\/\/|\/?\*)/.test(line)).map(line => line.trim());

    it("reads the manifest's mode only to resolve the one it acts in", () => {
        expect(codeLines.filter(line => line.includes("shellManifest.mode"))).toEqual(["manifestMode: shellManifest.mode,"]);
        const resolved = codeLines.indexOf("const shellMode = resolveShellMode({");
        expect(resolved).toBeGreaterThanOrEqual(0);
        expect(codeLines.slice(resolved, resolved + 5)).toEqual([
            "const shellMode = resolveShellMode({",
            "manifestMode: shellManifest.mode,",
            "sealed: shellSealed,",
            "packaged: app.isPackaged,",
            "});",
        ]);
    });

    it("asks the pack whether a refused patch is explained", () => {
        expect(codeLines).toContain("explainRefusedPatches: basePack => explainsContentFailures(basePack),");
        const asked = codeLines.indexOf("function explainsContentFailures(pack: GameRuntimePackV1 | null): boolean {");
        expect(asked).toBeGreaterThanOrEqual(0);
        expect(codeLines.slice(asked + 1, asked + 4)).toEqual([
            "return pack",
            "? pack.mode !== \"production\" || packDebuggable(pack)",
            ": shellMode !== \"production\" || shellDebuggable;",
        ]);
    });
});
