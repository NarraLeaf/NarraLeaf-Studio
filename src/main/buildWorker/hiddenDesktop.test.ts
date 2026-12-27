import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";

const execFileAsync = promisify(execFile);
const script = path.resolve(__dirname, "../../../project/app/hidden-desktop.js");
const { desktopName } = createRequire(__filename)(script) as { desktopName: (tag?: string) => string };

const run = async (args: string[], env: Record<string, string> = {}) => {
    try {
        const { stdout } = await execFileAsync(process.execPath, [script, process.execPath, ...args], {
            env: { ...process.env, NLS_HIDDEN_DESKTOP: "", ...env },
            timeout: 10_000,
        });
        return { code: 0, stdout };
    } catch (error) {
        const failure = error as Error & { code: number; stdout: string };
        return { code: failure.code, stdout: failure.stdout };
    }
};

describe("hidden-desktop", () => {
    it("passes arguments, output and the exit code through unchanged", async () => {
        const args = ["a b", "say \"hi\"", "ends with \\", "C:\\dir with space\\", "", "中文"];
        const { code, stdout } = await run(["-e", "console.log(JSON.stringify(process.argv.slice(1))); process.exit(7)", ...args]);
        expect(code).toBe(7);
        expect(stdout).toContain(JSON.stringify(args));
    });

    it.runIf(process.platform === "win32")("runs the command on the desktop of its tag", async () => {
        const askForDesktop = `
            const koffi = require(${JSON.stringify(createRequire(__filename).resolve("koffi"))});
            const user32 = koffi.load("user32.dll");
            const current = koffi.load("kernel32.dll").func("uint32 __stdcall GetCurrentThreadId()")();
            const desktop = user32.func("intptr __stdcall GetThreadDesktop(uint32 thread)")(current);
            const name = Buffer.alloc(512);
            user32.func("int __stdcall GetUserObjectInformationW(intptr object, int index, void *info, uint32 size, void *needed)")(desktop, 2, name, name.length, null);
            console.log("on [" + name.toString("utf16le").split("\\0")[0] + "]");
        `;
        const { stdout } = await run(["-e", askForDesktop], { NLS_WINDOW_TAG: "jitter fix" });
        expect(stdout).toContain("on [NarraLeaf jitter fix]");
    });

    it("makes a desktop name out of any tag", () => {
        expect(desktopName(undefined)).toBe("NarraLeaf automation");
        expect(desktopName("a\\b\nc")).toBe("NarraLeaf a b c");
        expect(desktopName("x".repeat(300))).toHaveLength(100);
    });
});
