import { describe, expect, it } from "vitest";
import { SANDBOX_ENVIRONMENT_VARIABLE } from "@shared/utils/runtimeStartupArguments";
import { previewRunnerEnv } from "./previewRunnerSandbox";

describe("previewRunnerEnv", () => {
    it("adds the sandbox opt-out when Linux cannot provide a sandbox", () => {
        const base = { PATH: "/usr/bin" };
        const env = previewRunnerEnv("/app/resources/preview-runner/dist/electron", base, {
            platform: "linux",
            probe: () => false,
        });

        expect(env[SANDBOX_ENVIRONMENT_VARIABLE]).toBe("1");
        expect(env.PATH).toBe("/usr/bin");
        expect(base).toEqual({ PATH: "/usr/bin" });
    });

    it("leaves the environment alone where Chromium can sandbox", () => {
        const base = { PATH: "/usr/bin" };
        expect(previewRunnerEnv("/app/electron", base, {
            platform: "linux",
            probe: () => true,
        })).toBe(base);
    });

    it("never touches the environment on Windows or macOS", () => {
        for (const platform of ["win32", "darwin"] as const) {
            let probed = false;
            const base = { PATH: "/usr/bin" };
            const env = previewRunnerEnv("/app/electron", base, {
                platform,
                probe: () => {
                    probed = true;
                    return false;
                },
            });
            expect(env).toBe(base);
            expect(probed).toBe(false);
        }
    });
});
