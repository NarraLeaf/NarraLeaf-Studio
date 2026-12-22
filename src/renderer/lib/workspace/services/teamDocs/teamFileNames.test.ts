import { describe, expect, it } from "vitest";
import { isTeamFilePath } from "@shared/authority/project";
import { unsharedName } from "./teamFileNames";

describe("why a file of the project folder is not shared", () => {
    it("says nothing of a file that is shared", () => {
        for (const path of ["scripts/intro.ts", "editor/save-schema.json", "resources/icons/app.png", "Scripts/Intro.ts", "notes~.txt", "scripts/console.ts"]) {
            expect(isTeamFilePath(path)).toBe(true);
            expect(unsharedName(path)).toBeNull();
        }
    });

    it("says nothing of what is carried another way, or is each machine's own", () => {
        const carried = [
            // Rows, not whole files.
            "editor/story/index.json",
            "editor/story/stories/00000000-0000-4000-8000-000000000001/storydoc.json",
            // The offline copy of the server's threads.
            "editor/story-comments.json",
            // Written by every Studio for itself.
            ".loreignore",
        ];
        for (const path of carried) {
            expect(isTeamFilePath(path)).toBe(false);
            expect(unsharedName(path)).toBeNull();
        }
    });

    it("names the part of the path a file is kept back for", () => {
        const faults: Array<[string, ReturnType<typeof unsharedName>]> = [
            ["scripts/notes~1.ts", { reason: "short-name", part: "notes~1.ts" }],
            ["NOTES~12/readme.md", { reason: "short-name", part: "NOTES~12" }],
            ["scripts/aux.ts", { reason: "device-name", part: "aux.ts" }],
            ["scripts/NUL", { reason: "device-name", part: "NUL" }],
            ["com1.tar.gz", { reason: "device-name", part: "com1.tar.gz" }],
            ["scripts/draft.", { reason: "trailing", part: "draft." }],
            ["scripts /draft.ts", { reason: "trailing", part: "scripts " }],
            ["scripts/a:b.ts", { reason: "characters", part: "a:b.ts" }],
            ["scripts/a\\b.ts", { reason: "characters", part: "a\\b.ts" }],
            ["scripts/tab\tname.ts", { reason: "characters", part: "tab\tname.ts" }],
        ];
        for (const [path, fault] of faults) {
            expect(unsharedName(path), path).toEqual(fault);
        }
    });

    it("says a path is reserved when a disk that ignores case reads it as one the project keeps", () => {
        const reserved = [
            // The build output and the dependency tree, in another case.
            "Dist/readme.txt",
            "scripts/Node_Modules/dep/index.js",
            "Editor/Cache/thumb.png",
            // A document, and the files no put may address, in another case.
            "Editor/UI/uidoc.json",
            "editor/story/Index.json",
            ".LoreIgnore",
            "Assets/content/0123abcd",
        ];
        for (const path of reserved) {
            expect(unsharedName(path), path).toEqual({ reason: "reserved" });
        }
    });

    it("gives a reason for every listed file the kernel does not share and nothing carries", () => {
        // The reason is an explanation of the kernel's answer. Whatever the kernel refuses is
        // reported, with the general reason when none of the shapes written here fits.
        const refused = ["scripts/\u200c/x.ts", "scripts/notes~1.ts", "Dist/x", "scripts/x.ts.", "LPT1", "a/b:c"];
        for (const path of refused) {
            expect(isTeamFilePath(path), path).toBe(false);
            expect(unsharedName(path), path).not.toBeNull();
        }
        expect(unsharedName("scripts/\u200c/x.ts")).toEqual({ reason: "name" });
    });
});
