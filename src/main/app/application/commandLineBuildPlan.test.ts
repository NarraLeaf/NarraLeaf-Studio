import path from "path";
import { describe, expect, it } from "vitest";
import type { ExperimentalState } from "@shared/types/experimental";
import { planCommandLineBuild, resolveCommandLineBuildExperimental } from "./commandLineBuildPlan";
import type { BuildCommandLineOptions, ExperimentalCommandLineOptions } from "./commandLine";

/**
 * The plan joins and resolves output paths with `path`, so it answers in whichever spelling the
 * host uses. Fixtures and expectations are built the same way rather than written out: a Windows
 * path hard-coded here is a relative name on a Linux runner, and the assertion then measures the
 * runner rather than the plan.
 */
const ROOT = path.sep === "\\" ? "D:\\" : "/";
const PROJECT = path.join(ROOT, "games", "demo");
const WORKING_DIRECTORY = path.join(ROOT, "jobs", "42");

const BASE: BuildCommandLineOptions = {
    requested: true,
    selector: PROJECT,
    variant: null,
    platform: null,
    format: null,
    arch: null,
    outputDir: null,
    reportPath: null,
    userDataDir: null,
    signingPath: null,
    settings: [],
    plugins: [],
    allowUnsigned: false,
    error: null,
};

const RELEASE = { id: "main", name: "main" };

function plan(
    options: Partial<BuildCommandLineOptions>,
    host: "windows" | "macos" | "linux" = "windows",
    variant: { id: string; name: string } = RELEASE,
) {
    return planCommandLineBuild({
        options: { ...BASE, ...options },
        variant,
        projectPath: PROJECT,
        hostPlatform: host,
        hostArch: "x64",
        workingDirectory: WORKING_DIRECTORY,
    });
}

describe("planCommandLineBuild", () => {
    it("builds for the host platform in its first format when nothing says otherwise", () => {
        const result = plan({});

        expect(result).toEqual({
            ok: true,
            plan: expect.objectContaining({
                platform: "windows",
                format: "zip",
                arch: "x64",
                variantId: "main",
                variantName: "main",
            }),
        });
    });

    it("never reveals the output folder", () => {
        // A command-line build must not open a file manager on a machine somebody is using.
        const result = plan({});

        expect(result.ok && result.plan.request.openWhenDone).toBe(false);
    });

    it("plans the editable Android project as an Android target without an architecture", () => {
        const result = plan({ platform: "android", format: "android-project", arch: null });
        expect(result).toEqual({
            ok: true,
            plan: expect.objectContaining({
                platform: "android",
                format: "android-project",
                request: expect.objectContaining({ targets: [{ platform: "android", formats: ["android-project"] }] }),
            }),
        });
    });

    it("produces exactly one target", () => {
        const result = plan({ platform: "windows", format: "nsis", arch: "arm64" });

        expect(result.ok && result.plan.request.targets).toEqual([
            { platform: "windows", formats: ["nsis"], arch: "arm64" },
        ]);
    });

    it("defaults the output folder to the project's dist", () => {
        const result = plan({});

        expect(result.ok && result.plan.outputDir).toBe(path.join(PROJECT, "dist"));
    });

    it("resolves a relative output folder against the working directory, not the project", () => {
        const result = plan({ outputDir: "out" });

        expect(result.ok && result.plan.outputDir).toBe(path.join(WORKING_DIRECTORY, "out"));
    });

    it("resolves a relative report path the same way", () => {
        const result = plan({ reportPath: path.join("out", "report.json") });

        expect(result.ok && result.plan.reportPath).toBe(path.join(WORKING_DIRECTORY, "out", "report.json"));
    });

    it("builds a macOS zip from a host that is not a Mac", () => {
        const result = plan({ platform: "macos" });

        expect(result.ok && result.plan.request.targets).toEqual([
            expect.objectContaining({ platform: "macos", formats: ["zip"] }),
        ]);
    });

    it("builds a Player package in its only format on any host", () => {
        const result = plan({ platform: "player" }, "linux");

        expect(result.ok && result.plan.request.targets).toEqual([
            { platform: "player", formats: ["nlgame"] },
        ]);
    });

    it("refuses a format this host cannot produce, and says what it can", () => {
        const result = plan({ platform: "macos", format: "dmg" });

        expect(result).toEqual({
            ok: false,
            reason: expect.stringContaining("Cannot build macos dmg on this machine. On this machine, macOS builds offer zip only"),
        });
    });

    it("refuses a format the platform does not offer", () => {
        const result = plan({ platform: "web", format: "nsis" });

        expect(result).toEqual({
            ok: false,
            reason: expect.stringContaining('The web platform has no format "nsis"'),
        });
    });

    it("refuses an unknown platform", () => {
        const result = plan({ platform: "switch" });

        expect(result).toEqual({ ok: false, reason: expect.stringContaining('Unknown --build-target "switch"') });
    });

    it("refuses an architecture the platform does not offer", () => {
        const result = plan({ platform: "windows", arch: "universal" });

        expect(result).toEqual({
            ok: false,
            reason: expect.stringContaining('The windows platform cannot be built for "universal"'),
        });
    });

    it("refuses an architecture on a platform that has none, rather than ignoring it", () => {
        // Silently dropping the flag is how a script ships the wrong thing for months.
        const result = plan({ platform: "web", arch: "x64" });

        expect(result).toEqual({
            ok: false,
            reason: expect.stringContaining("--build-arch does not apply to the web platform"),
        });
    });

    it("carries no architecture for a platform that has none", () => {
        const result = plan({ platform: "web" });

        expect(result.ok && result.plan.request.targets[0]).toEqual({ platform: "web", formats: ["zip"] });
    });

    it("builds the variant it was handed by its id, and names it by its name", () => {
        const demo = { id: "0d9b5f6e-2a41-4f5e-9c1d-7e3a8b6c5d42", name: "Demo" };
        const result = plan({ variant: "demo" }, "windows", demo);

        expect(result.ok && result.plan.request.appTagId).toBe(demo.id);
        expect(result.ok && result.plan.variantName).toBe("Demo");
    });

    it("cross-builds for x64 by default", () => {
        const result = plan({ platform: "windows" }, "linux");

        expect(result.ok && result.plan.arch).toBe("x64");
    });

    it("resolves the signing file against the working directory", () => {
        const result = plan({ signingPath: path.join("keys", "signing.json") });

        expect(result.ok && result.plan.signingPath)
            .toBe(path.join(WORKING_DIRECTORY, "keys", "signing.json"));

        const none = plan({});
        expect(none.ok && none.plan.signingPath).toBe(null);
    });

    it("reads the settings a run was given, letting the last of a repeated key win", () => {
        const result = plan({
            settings: [
                "build.electronMirror=https://first.example/",
                "build.zigMirror=https://mirror.example/zig?token=abc",
                "build.electronMirror=https://second.example/",
            ],
        });

        expect(result.ok && result.plan.settings).toEqual({
            // Only the first "=" separates: the value keeps its own.
            "build.zigMirror": "https://mirror.example/zig?token=abc",
            "build.electronMirror": "https://second.example/",
        });
    });

    it("keeps an empty setting, which is how a run asks for the official source", () => {
        const result = plan({ settings: ["build.electronMirror="] });

        expect(result.ok && result.plan.settings).toEqual({ "build.electronMirror": "" });
    });

    it("refuses a setting outside the build namespace", () => {
        expect(plan({ settings: ["workspace.theme=dark"] })).toEqual({
            ok: false,
            reason: expect.stringContaining("cannot change \"workspace.theme\""),
        });
    });

    it("refuses a setting that is not key=value", () => {
        expect(plan({ settings: ["build.electronMirror"] })).toEqual({
            ok: false,
            reason: expect.stringContaining("Expected key=value"),
        });
    });
});

/**
 * What the launch asked experimental mode for, and what `BaseApp.getExperimentalState` gave it.
 *
 * Two arguments rather than one because that is the whole subject: everything below is about the
 * cases where they differ.
 */
function asked(options: Partial<ExperimentalCommandLineOptions>): ExperimentalCommandLineOptions {
    return { requested: false, conditions: [], unknownConditionFlags: [], ...options };
}

function honoured(options: Partial<ExperimentalState>): ExperimentalState {
    return { enabled: false, conditions: [], unknownConditionFlags: [], ...options };
}

describe("resolveCommandLineBuildExperimental", () => {
    it("is off when nothing asked for it", () => {
        const result = resolveCommandLineBuildExperimental(asked({}), honoured({}));

        expect(result.refusal).toBeNull();
        expect(result.report).toEqual({
            state: "off",
            conditions: [],
            requestedConditions: [],
            unknownConditionFlags: [],
        });
    });

    it("reports the conditions an honoured run turned on", () => {
        const result = resolveCommandLineBuildExperimental(
            asked({ requested: true, conditions: ["debuggable-build"] }),
            honoured({ enabled: true, conditions: ["debuggable-build"] }),
        );

        expect(result.refusal).toBeNull();
        expect(result.report).toEqual({
            state: "on",
            conditions: ["debuggable-build"],
            requestedConditions: ["debuggable-build"],
            unknownConditionFlags: [],
        });
    });

    it("is on with nothing changed when the mode was opened and no condition followed", () => {
        const result = resolveCommandLineBuildExperimental(
            asked({ requested: true }),
            honoured({ enabled: true }),
        );

        expect(result.refusal).toBeNull();
        expect(result.report.state).toBe("on");
        expect(result.report.conditions).toEqual([]);
    });

    /**
     * The case the whole field exists for: a packaged Studio turns the mode off whatever the line
     * said, so this launch would have archived a production artifact believing it was debuggable.
     */
    it("refuses a mode this Studio cannot enter, and says what was asked for", () => {
        const result = resolveCommandLineBuildExperimental(
            asked({ requested: true, conditions: ["debuggable-build"] }),
            honoured({ enabled: false }),
        );

        expect(result.refusal).toContain("cannot enter experimental mode");
        expect(result.refusal).toContain("--x-debuggable-build");
        expect(result.report).toEqual({
            state: "refused",
            refusal: "unavailable",
            conditions: [],
            requestedConditions: ["debuggable-build"],
            unknownConditionFlags: [],
        });
    });

    it("refuses `--experimental` on its own when it cannot be honoured", () => {
        // No carve-out for "the mode would have changed nothing anyway": deciding that means
        // knowing what each condition does, in the one place that must not have to know.
        const result = resolveCommandLineBuildExperimental(
            asked({ requested: true }),
            honoured({ enabled: false }),
        );

        expect(result.report.refusal).toBe("unavailable");
        expect(result.refusal).toContain("--experimental");
    });

    it("refuses a condition flag given without --experimental", () => {
        const result = resolveCommandLineBuildExperimental(
            asked({ conditions: ["debuggable-build"] }),
            honoured({ enabled: false }),
        );

        expect(result.report).toEqual({
            state: "refused",
            refusal: "mode-not-opened",
            conditions: [],
            requestedConditions: ["debuggable-build"],
            unknownConditionFlags: [],
        });
        expect(result.refusal).toContain("--experimental");
    });

    it("refuses a --x- flag that names no condition", () => {
        // A typo of a real condition produces exactly the artifact a typo must not produce quietly.
        const result = resolveCommandLineBuildExperimental(
            asked({ requested: true, unknownConditionFlags: ["--x-debugable-build"] }),
            honoured({ enabled: true }),
        );

        expect(result.report).toEqual({
            state: "refused",
            refusal: "unknown-condition",
            conditions: [],
            requestedConditions: [],
            unknownConditionFlags: ["--x-debugable-build"],
        });
        expect(result.refusal).toContain("debuggable-build");
    });

    it("never reports a condition the mode did not actually turn on", () => {
        // The report's `conditions` is what the artifact is. Nothing but an honoured run may fill
        // it, whatever the line asked for.
        for (const state of [honoured({}), honoured({ enabled: false, conditions: ["debuggable-build"] })]) {
            const result = resolveCommandLineBuildExperimental(
                asked({ requested: true, conditions: ["debuggable-build"] }),
                state,
            );

            expect(result.report.conditions).toEqual([]);
        }
    });
});
