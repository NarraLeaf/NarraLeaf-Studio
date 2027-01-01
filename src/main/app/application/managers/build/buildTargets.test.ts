import { describe, expect, it } from "vitest";
import { resolveBuildTargets } from "./buildTargets";

describe("build target resolution", () => {
    it("partitions mixed targets without changing the caller's selection", () => {
        const selection = [
            { platform: "windows" as const, formats: ["zip" as const, "zip" as const], arch: "x64" as const },
            { platform: "android" as const, formats: ["apk" as const] },
            { platform: "web" as const, formats: ["zip" as const, "apk" as const] },
        ];
        const resolved = resolveBuildTargets(selection);
        expect(resolved.desktopTargets).toEqual([{ platform: "windows", formats: ["zip"], arch: "x64" }]);
        expect(resolved.mobileTargets.map(target => target.platform)).toEqual(["android"]);
        expect(resolved.webFormats).toEqual(["zip"]);
        expect(selection[0].formats).toHaveLength(2);
    });

    it("separates an editable Android project from installable mobile packages", () => {
        const onlyProject = resolveBuildTargets([{ platform: "android", formats: ["android-project"] }]);
        expect(onlyProject.mobileTargets.map(target => target.platform)).toEqual(["android"]);
        expect(onlyProject.mobilePackageTargets).toEqual([]);
        expect(onlyProject.androidProjectTarget?.platform).toBe("android");
        expect(onlyProject.packagingTargets).toEqual([]);
        expect(onlyProject.targets[0].formats).toEqual(["android-project"]);
        const mixed = resolveBuildTargets([{ platform: "android", formats: ["apk", "android-project"] }]);
        expect(mixed.mobilePackageTargets[0].formats).toEqual(["apk"]);
        expect(mixed.packagingTargets[0].formats).toEqual(["apk"]);
        expect(mixed.targets[0].formats).toEqual(["apk", "android-project"]);
    });

    it("retains unknown targets so execution can refuse them", () => {
        const selection = [{ platform: "unknown", formats: ["zip"] }] as never;
        expect(resolveBuildTargets(selection).unknownTargets).toHaveLength(1);
        expect(resolveBuildTargets(undefined).targets).toEqual([]);
        expect(resolveBuildTargets([{ platform: "web", formats: [] }]).targets).toEqual([]);
    });
});
