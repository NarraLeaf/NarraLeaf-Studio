import { describe, expect, it } from "vitest";
import { ATOMIC_WRITE_TEMP_PATTERN, ATOMIC_WRITE_TEMP_SUFFIX } from "@shared/utils/atomicWriteTemp";
import {
    foldPath,
    isPortableVersionedPath,
    isVersioned,
    renderWorkingSetIgnoreFile,
    workingSetIgnorePatterns,
} from "./workingSet";

/**
 * The exclusion policy, checked in both of the languages it is written in.
 *
 * `isVersioned` is what Studio reasons with; the glob patterns are what the backend
 * enforces. Nothing in the type system connects them, so the interesting assertions
 * here are the ones that hold one against the other. A drift between the two is not
 * a cosmetic bug - it means Studio shows a file as protected while every commit
 * quietly leaves it out.
 *
 * The glob semantics these mirror were measured against Lore v0.8.5, not inferred
 * from gitignore: a single-segment pattern matches at any depth, a leading `/`
 * anchors it to the root, and a multi-segment pattern is anchored already.
 */

describe("working set policy", () => {
    it("versions project content, including files that were generated", () => {
        expect(isVersioned("project.json")).toBe(true);
        expect(isVersioned("editor/story/stories/abc/storydoc.json")).toBe(true);
        expect(isVersioned("assets/content/ab/cd/sprite.png")).toBe(true);
        expect(isVersioned("editor/localization/en.json")).toBe(true);
        // Baked from the author's master image, but they ship inside the package and
        // the bake never rewrites an unchanged file. Content, not cache.
        expect(isVersioned("resources/icons/derived/icon.png")).toBe(true);
        expect(isVersioned("resources/icons/source/master.png")).toBe(true);
    });

    it("excludes caches, build output and the repository itself", () => {
        expect(isVersioned(".lore/config.toml")).toBe(false);
        expect(isVersioned(".nlstudio/services/panel_state.json")).toBe(false);
        expect(isVersioned("editor/cache/thumbnail/ab/cd/thumb.png")).toBe(false);
        expect(isVersioned("editor/assets/remote/ab/cd/blob.bin")).toBe(false);
        expect(isVersioned("dist/out.js")).toBe(false);
        expect(isVersioned("node_modules/pkg/index.js")).toBe(false);
        expect(isVersioned(".git/HEAD")).toBe(false);
        expect(isVersioned(".DS_Store")).toBe(false);
        expect(isVersioned("Thumbs.db")).toBe(false);
        // The directory itself, not only what is under it.
        expect(isVersioned("dist")).toBe(false);
        expect(isVersioned("editor/cache")).toBe(false);
    });

    it("excludes the atomic writer's scratch files, using the writer's own constant", () => {
        // A scratch file that reaches a commit is a half-written document in
        // permanent history. The suffix is imported rather than spelled out because
        // the two definitions drifting apart is the only way that happens.
        expect(isVersioned(`editor/story/index.json${ATOMIC_WRITE_TEMP_SUFFIX}`)).toBe(false);
        expect(isVersioned(`deep/nested/doc${ATOMIC_WRITE_TEMP_SUFFIX}`)).toBe(false);
        expect(workingSetIgnorePatterns()).toContain(`*${ATOMIC_WRITE_TEMP_SUFFIX}`);
        expect(ATOMIC_WRITE_TEMP_PATTERN.test(`x${ATOMIC_WRITE_TEMP_SUFFIX}`)).toBe(true);
    });

    it("anchors the words an author could reuse, and not the ones they cannot", () => {
        // `dist` and `cache` are ordinary words. An asset folder called `dist` is a
        // plausible thing for someone to make, and excluding it at every depth would
        // drop their work with no message anywhere.
        expect(isVersioned("assets/content/dist/panel.png")).toBe(true);
        expect(isVersioned("editor/story/cache/notes.json")).toBe(true);

        // These names are owned by a tool or the OS and are never content, so depth
        // is irrelevant - a `.git` checkout dropped inside `assets/` is still not
        // this project's history.
        expect(isVersioned("assets/vendor/.git/HEAD")).toBe(false);
        expect(isVersioned("assets/screenshots/.DS_Store")).toBe(false);
        expect(isVersioned("nested/project/.nlstudio/editor.json")).toBe(false);
        // A dependency tree is one of those names, and this is the path that made it one: the
        // author's own `npm install` for their scripts lands here, not at the project root.
        expect(isVersioned("scripts/node_modules/pkg/index.js")).toBe(false);
        expect(isVersioned("node_modules/pkg/index.js")).toBe(false);
    });

    it("versions the author's scripts, and not what is generated or installed beside them", () => {
        // The point of the directory: these are the author's files, and losing them to an
        // exclusion aimed at their dependencies would be the worst outcome here.
        expect(isVersioned("scripts/title.ts")).toBe(true);
        expect(isVersioned("scripts/menus/pause.js")).toBe(true);
        expect(isVersioned("scripts/package.json")).toBe(true);
        // Generated, and rewritten whenever a name it mentions changes.
        expect(isVersioned("scripts/.narraleaf/project.d.ts")).toBe(false);
        // Generated too, but versioned on purpose: it is written once, it barely changes, and a
        // clone that has not been opened in Studio yet still resolves its types with it.
        expect(isVersioned("scripts/tsconfig.json")).toBe(true);
    });

    it("reads either path separator the same way", () => {
        expect(isVersioned("editor\\story\\index.json")).toBe(true);
        expect(isVersioned("editor\\cache\\thumb.png")).toBe(false);
        expect(isVersioned("./project.json")).toBe(true);
    });

    it("answers no for paths that are not in the working set at all", () => {
        expect(isVersioned("")).toBe(false);
        expect(isVersioned("../outside.txt")).toBe(false);
        expect(isVersioned("editor/../../outside.txt")).toBe(false);
    });

    it("emits a pattern for every rule the predicate applies", () => {
        const patterns = workingSetIgnorePatterns();
        // Anchored rules keep their leading slash; unanchored ones must not have one,
        // because that is precisely what decides whether they match at depth.
        expect(patterns).toEqual([
            "/dist/",
            "/editor/cache/",
            "/editor/assets/remote/",
            "/scripts/.narraleaf/",
            ".lore",
            ".nlstudio",
            ".git",
            ".DS_Store",
            "Thumbs.db",
            "node_modules",
            `*${ATOMIC_WRITE_TEMP_SUFFIX}`,
        ]);

        for (const pattern of patterns) {
            const anchored = pattern.startsWith("/");
            const name = pattern.replace(/^\//, "").replace(/\/$/, "");
            if (pattern.startsWith("*")) continue;
            expect(isVersioned(name), `${pattern} must exclude its own path`).toBe(false);
            // The predicate has to agree with the anchoring, in both directions: an
            // anchored rule leaves the same name alone at depth, an unanchored one
            // does not.
            expect(isVersioned(`sub/${name}`), `${pattern} at depth`).toBe(anchored);
        }
    });

    describe("a path that arrived from somewhere else", () => {
        it("is versioned when it is spelled one way and names content", () => {
            for (const path of [
                "project.json",
                "editor/save-schema.json",
                "assets/content/ab/cd/sprite.png",
                "resources/BG_01 final.png",
                "resources/\u80cc\u666f.png",
                "resources/a~b.png",
                "resources/.hidden",
                "scripts/long-name~1.ts",
            ]) {
                expect(isPortableVersionedPath(path), path).toBe(true);
            }
        });

        it("is refused under every spelling a disk resolves to a directory kept out", () => {
            for (const path of [
                // As written.
                ".git/config",
                ".nlstudio/build/last-run.json",
                ".lore/config.toml",
                "scripts/node_modules/pkg/index.js",
                "dist/win-unpacked/game.exe",
                // Case, which Windows and macOS ignore.
                ".GIT/config",
                ".Git/hooks/pre-commit",
                ".NLSTUDIO/build/last-run.json",
                ".LORE/config.toml",
                "scripts/Node_Modules/pkg/index.js",
                "DIST/win-unpacked/game.exe",
                "Editor/Cache/thumbnail/a.png",
                "scripts/.NarraLeaf/host.d.ts",
                "sub/.ds_store",
                // Letters whose case pair is another letter's.
                ".g\u0131t/config",
                ".nl\u017ftudio/x.json",
                // Trailing dots and spaces, which Windows drops.
                ".git./config",
                ".git /config",
                ".git.../config",
                "editor/save-schema.json.",
                // Streams, which name the directory itself.
                ".git::$INDEX_ALLOCATION/config",
                "editor/save-schema.json::$DATA",
                // NTFS short names, listed and hashed.
                "GIT~1/config",
                "git~1/config",
                "NLSTUD~1/build/last-run.json",
                "NL1A2B~1/build/last-run.json",
                "scripts/NODE_M~1/pkg/index.js",
                "editor/SAVE-S~1.JSO",
                // Characters HFS+ leaves out of a comparison.
                ".g\u200cit/config",
                ".git\ufeff/config",
                "\u200c/x",
                // More than one spelling of the same path.
                "./project.json",
                "editor//save-schema.json",
                "editor/./save-schema.json",
                "editor/../.git/config",
                "editor\\save-schema.json",
                "/project.json",
                "project.json/",
                "editor/a\u0000b.json",
            ]) {
                expect(isPortableVersionedPath(path), JSON.stringify(path)).toBe(false);
            }
        });

        it("folds a path the way a disk that ignores case and form compares it", () => {
            expect(foldPath("Editor/Story/INDEX.json")).toBe("editor/story/index.json");
            expect(foldPath("Cafe\u0301/\u212Aelvin")).toBe("caf\u00e9/kelvin");
        });
    });

    it("renders an ignore file whose comment lines cannot become rules", () => {
        const rendered = renderWorkingSetIgnoreFile();
        for (const line of rendered.split("\n")) {
            if (line === "" || line.startsWith("#")) continue;
            expect(workingSetIgnorePatterns()).toContain(line);
        }
        expect(rendered.endsWith("\n")).toBe(true);
    });
});

/**
 * The stricter question, for a path that arrived from another machine and will be written on
 * machines that read it differently. Each refusal below is a spelling that is ordinary on the
 * machine that sent it and something else on Windows or macOS.
 */
describe("a path that means the same file on every machine", () => {
    it("is an ordinary path of the working set, in its one spelling", () => {
        for (const path of [
            "project.json",
            "scripts/main.ts",
            "runtimes/puppet/live2d/index.js",
            "editor/localization/zh-CN.json",
            "assets/content/ab/cd/sprite.png",
            "docs/Design Notes (v2).md",
            "scripts/.eslintrc.json",
            "resources/icons/derived/icon@2x.png",
            "notes/~draft.md",
            "notes/a~b.md",
            "scripts/console.ts",
            "scripts/nullable.ts",
            "scripts/com10.ts",
            "assets/content/dist/tile.png",
            "世界/立绘 一.png",
        ]) {
            expect(isPortableVersionedPath(path), path).toBe(true);
            expect(isVersioned(path), path).toBe(true);
        }
    });

    it("is never a second spelling of one", () => {
        for (const path of ["", "/project.json", "./project.json", "scripts//main.ts", "scripts/./main.ts", "scripts/", "scripts\\main.ts", "scripts/../project.json", "C:/project.json"]) {
            expect(isPortableVersionedPath(path), path).toBe(false);
        }
    });

    it("is not what the working set excludes, whatever case it is written in", () => {
        for (const path of [
            ".NLStudio/team/inbox/x",
            ".Lore/config.toml",
            ".GIT/hooks/pre-commit",
            "assets/.Git/config",
            "scripts/Node_Modules/x/index.js",
            "NODE_MODULES/x",
            ".ds_store",
            "assets/THUMBS.DB",
            "Dist/game.exe",
            "Editor/Cache/thumb.png",
            "editor/assets/Remote/x",
            "Scripts/.NarraLeaf/api.d.ts",
            "editor/ui/uidoc.json.NLTMP",
            // The Kelvin sign and the long s are `K` and `S` to a filesystem that folds case.
            ".nl\u017ftudio/x",
            "node_modules".replace("d", "D") + "/x",
            // Characters macOS leaves out of a comparison altogether.
            ".g\u200cit/config",
            ".nlstudio\ufeff/x",
        ]) {
            expect(isPortableVersionedPath(path), JSON.stringify(path)).toBe(false);
        }
    });

    it("is not a path Windows reads as something else", () => {
        for (const path of [
            // A stream of another file, or a drive.
            "scripts/main.ts:hidden",
            ".nlstudio::$INDEX_ALLOCATION/x",
            "C:project.json",
            // Trailing dots and spaces are dropped.
            ".lore./config.toml",
            ".nlstudio /x",
            "scripts/main.ts.",
            "scripts/main.ts ",
            "scripts/.../x",
            // The short name a volume gives a long one.
            "NLSTUD~1/team/x",
            "LORE~1/config.toml",
            "scripts/NODE_M~1/x",
            "GIT~1/config",
            // Devices, with any extension and in any case.
            "con",
            "scripts/NUL",
            "scripts/nul.ts",
            "assets/aux.tar.gz",
            "PRN.txt",
            "Com1",
            "lpt9.log",
            "scripts/con .ts",
            "CONIN$",
            // Control characters.
            "scripts/a\u0000b.ts",
            "scripts/a\nb.ts",
            "scripts/a\u007fb.ts",
        ]) {
            expect(isPortableVersionedPath(path), JSON.stringify(path)).toBe(false);
        }
    });

    it("leaves the local working set exactly as it was", () => {
        // Each of these is in some project's history already. A repository goes on committing them;
        // they only stop short of travelling.
        for (const path of ["Notes~1.txt", "Dist/readme.md", "scripts/aux.ts", "docs/a:b.md", "docs/trailing.", "scripts/Node_Modules/x.js", ".Git/config"]) {
            expect(isVersioned(path), path).toBe(true);
            expect(isPortableVersionedPath(path), path).toBe(false);
        }
    });

    it("folds a path the way a filesystem that ignores case compares it", () => {
        expect(foldPath("Editor/UI/UIDoc.JSON")).toBe("editor/ui/uidoc.json");
        expect(foldPath(".LoreIgnore")).toBe(".loreignore");
        // Wider than a disk's own table: a letter whose other case is several letters becomes them.
        expect(foldPath("a\u00df/\u212aelvin/\u017f")).toBe("ass/kelvin/s");
        expect(foldPath("di\ufb06/x")).toBe("dist/x");
        expect(foldPath("x./y /z")).toBe("x/y/z");
    });
});
