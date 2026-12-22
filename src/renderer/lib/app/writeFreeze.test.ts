import { afterEach, describe, expect, it, vi } from "vitest";
import { sep } from "@shared/utils/path";
import {
    freezeAllowsWrite,
    freezeProjectWrites,
    getProjectWriteFreeze,
    holdDerivedProjectWrites,
    holdProjectWritesForReload,
    isFrozenProjectData,
    isProjectWriteWithheld,
    isTakenOver,
    observeProjectWriteFreeze,
    observeRefusedWrites,
    refuseFrozenWrite,
    thawForeignProjectWrites,
    thawProjectWrites,
    type RefusedWrite,
} from "./writeFreeze";

/**
 * The latch on its own: which paths it claims, and that it says so out loud.
 *
 * The half worth guarding hardest is the one that ALLOWS. "Frozen" has to mean *project data* is
 * frozen and nothing else - the panel layout, the thumbnail cache and the build output all live
 * inside the project directory and all have to keep working, or the author's first impression of
 * viewing history is an editor that has stopped responding.
 */

const PROJECT = "D:/projects/my-game";

afterEach(() => {
    thawProjectWrites();
});

describe("writeFreeze scope", () => {
    it("claims files the repository stores", () => {
        for (const relative of [
            "project.json",
            "assets/content/ab/cd/sprite.png",
            "assets/assets.metadata.image.json",
            "editor/story/stories/s1/storydoc.json",
            "resources/icons/derived/icon-256.png",
        ]) {
            expect(isFrozenProjectData(PROJECT, `${PROJECT}/${relative}`)).toBe(true);
        }
    });

    it("leaves everything the repository excludes alone", () => {
        for (const relative of [
            // Editor state. The decision "project data freezes, editor state does not" is exactly
            // the `.loreignore` boundary, so there is no second list to keep in step.
            ".nlstudio/editor.json",
            ".nlstudio/services/panel_state.json",
            ".nlstudio/preview/app/main.js",
            "editor/cache/thumbnail/ab/cd/asset-1.png",
            "editor/assets/remote/ab/cd/remote.png",
            "dist/game.exe",
            "node_modules/pkg/index.js",
        ]) {
            expect(isFrozenProjectData(PROJECT, `${PROJECT}/${relative}`)).toBe(false);
        }
    });

    it("ignores paths outside the project entirely", () => {
        expect(isFrozenProjectData(PROJECT, "D:/projects/other-game/project.json")).toBe(false);
        expect(isFrozenProjectData(PROJECT, "C:/Users/a/AppData/Roaming/Studio/plugins/x.json")).toBe(false);
        // A sibling directory whose name merely starts with the project's own.
        expect(isFrozenProjectData(PROJECT, "D:/projects/my-game-backup/project.json")).toBe(false);
        // The project root is a directory, not a file anyone writes.
        expect(isFrozenProjectData(PROJECT, PROJECT)).toBe(false);
    });

    it("reads either separator, because callers on Windows hold both spellings", () => {
        expect(isFrozenProjectData("D:\\projects\\my-game", "D:\\projects\\my-game\\project.json")).toBe(true);
        expect(isFrozenProjectData("D:\\projects\\my-game", "D:/projects/my-game/.nlstudio/editor.json")).toBe(false);
    });

    it("judges the path inside the project with the author's own casing", () => {
        // A folder the author named `Dist` is content, not build output: the main process does not
        // fold case, so it versions this file. Folding here would answer "derived" and let a frozen
        // workspace write to it - one predicate, two answers, which is the failure the working-set
        // policy exists to prevent.
        expect(isFrozenProjectData(PROJECT, `${PROJECT}/Dist/scene.json`)).toBe(true);
        expect(isFrozenProjectData(PROJECT, `${PROJECT}/dist/bundle.js`)).toBe(false);

        // Locating the root is the one place case may be folded: Windows hands the same directory
        // out under several spellings, and a project opened as `d:\projects\...` must still be
        // recognised when a caller holds the drive letter capitalised.
        //
        // Follows the host, because `FOLD_CASE` does: on a case-SENSITIVE filesystem those really
        // are two directories and answering "same project" would be the wrong answer, not a missing
        // feature. Pinning the Windows arm unconditionally is what made this fail on Linux.
        expect(isFrozenProjectData("d:/projects/My-Game", `${PROJECT}/project.json`)).toBe(sep === "\\");
    });
});

describe("writeFreeze latch", () => {
    it("refuses nothing until it is armed", () => {
        expect(getProjectWriteFreeze()).toBeNull();
        expect(refuseFrozenWrite(`${PROJECT}/project.json`)).toBeNull();
    });

    it("refuses project data and announces the path and the reason", () => {
        const refusals: RefusedWrite[] = [];
        const stop = observeRefusedWrites(refusal => refusals.push(refusal));

        freezeProjectWrites({ projectPath: PROJECT, reason: { kind: "revision", revision: "aa", label: "#12" } });
        const refused = refuseFrozenWrite(`${PROJECT}/editor/story/index.json`);

        expect(refused?.reason).toEqual({ kind: "revision", revision: "aa", label: "#12" });
        // Announced, not silent: a dropped write nobody mentions is worse than the write prevented.
        expect(refusals).toEqual([{
            path: `${PROJECT}/editor/story/index.json`,
            reason: { kind: "revision", revision: "aa", label: "#12" },
        }]);
        stop();
    });

    it("lets an excluded path through while frozen, and says nothing about it", () => {
        const refusals: RefusedWrite[] = [];
        const stop = observeRefusedWrites(refusal => refusals.push(refusal));

        freezeProjectWrites({ projectPath: PROJECT, reason: { kind: "manual" } });

        expect(refuseFrozenWrite(`${PROJECT}/.nlstudio/editor.json`)).toBeNull();
        expect(refuseFrozenWrite(`${PROJECT}/editor/cache/thumbnail/ab/cd/asset-1.png`)).toBeNull();
        expect(refusals).toEqual([]);
        stop();
    });

    it("checks both ends of a move, because the source is unlinked too", () => {
        freezeProjectWrites({ projectPath: PROJECT, reason: { kind: "manual" } });

        // Out of the working set and into it, and the other way round: either direction changes
        // what the repository stores.
        expect(refuseFrozenWrite(`${PROJECT}/assets/a.png`, `${PROJECT}/.nlstudio/a.png`)).not.toBeNull();
        expect(refuseFrozenWrite(`${PROJECT}/.nlstudio/a.png`, `${PROJECT}/assets/a.png`)).not.toBeNull();
        expect(refuseFrozenWrite(`${PROJECT}/.nlstudio/a.png`, `${PROJECT}/dist/a.png`)).toBeNull();
    });

    it("thaws back to writable and tells its subscribers both times", () => {
        const seen: (string | null)[] = [];
        const stop = observeProjectWriteFreeze(freeze => seen.push(freeze?.reason.kind ?? null));

        freezeProjectWrites({ projectPath: PROJECT, reason: { kind: "manual" } });
        expect(refuseFrozenWrite(`${PROJECT}/project.json`)).not.toBeNull();

        thawProjectWrites();
        expect(getProjectWriteFreeze()).toBeNull();
        expect(refuseFrozenWrite(`${PROJECT}/project.json`)).toBeNull();
        expect(seen).toEqual(["manual", null]);

        // A second thaw is not a second event.
        thawProjectWrites();
        expect(seen).toEqual(["manual", null]);
        stop();
    });

    it("refuses a write made while the project is re-read, and does not announce it as the author's", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        const refusals: RefusedWrite[] = [];
        const stop = observeRefusedWrites(refusal => refusals.push(refusal));
        freezeProjectWrites({ projectPath: PROJECT, reason: { kind: "revision", revision: "aa", label: "#12" } });

        const release = holdProjectWritesForReload(PROJECT);
        // A document brought up to the current format as it is read, which is the loader's write.
        expect(refuseFrozenWrite(`${PROJECT}/editor/ui/uidoc.json`)?.reason.kind).toBe("revision");
        expect(refusals).toEqual([]);

        release();
        // The version is open now, and what is written from here on is the author's.
        expect(refuseFrozenWrite(`${PROJECT}/editor/ui/uidoc.json`)).not.toBeNull();
        expect(refusals).toHaveLength(1);
        stop();
        warn.mockRestore();
    });

    it("answers whether a write is withheld without announcing anything", () => {
        const refusals: RefusedWrite[] = [];
        const stop = observeRefusedWrites(refusal => refusals.push(refusal));
        const shard = `${PROJECT}/assets/assets.metadata.image.json`;
        expect(isProjectWriteWithheld(shard)).toBe(false);

        const release = holdProjectWritesForReload(PROJECT);
        expect(isProjectWriteWithheld(shard)).toBe(true);
        release();

        freezeProjectWrites({ projectPath: PROJECT, reason: { kind: "manual" } });
        expect(isProjectWriteWithheld(shard)).toBe(true);
        expect(isProjectWriteWithheld(`${PROJECT}/.nlstudio/editor.json`)).toBe(false);
        expect(refusals).toEqual([]);
        stop();
    });

    it("survives an observer that throws, rather than turning a refusal into a thrown write", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        const stop = observeRefusedWrites(() => {
            throw new Error("observer exploded");
        });

        freezeProjectWrites({ projectPath: PROJECT, reason: { kind: "manual" } });
        expect(() => refuseFrozenWrite(`${PROJECT}/project.json`)).not.toThrow();

        stop();
        warn.mockRestore();
    });
});

/**
 * Clearing a freeze that belongs to somebody else.
 *
 * `WorkspaceFreezeService` is a singleton re-initialised per project while this latch is
 * module-level, so it clears the latch on startup - otherwise a freeze armed for the project that
 * just closed would refuse writes for the one that just opened. That clear used to be
 * unconditional, and it silently threw away the ONE freeze armed before the service exists: the
 * merge freeze, which `workspaceProjectPreflight` has to arm before the first document is parsed.
 *
 * Measured on a real project opened mid-merge: the workspace came up fully writable, with the
 * editors holding the author's own side of a conflicted file. The next auto-save would have written
 * that over the merge's result - every conflict settled as "mine", nobody having chosen. The tests
 * were green throughout, because nothing below the UI knew the freeze had been dropped.
 */
describe("thawForeignProjectWrites", () => {
    const OTHER = "D:/projects/other-game";

    it("keeps a freeze armed for the project being opened", () => {
        freezeProjectWrites({ projectPath: PROJECT, reason: { kind: "merge" } });
        thawForeignProjectWrites(PROJECT);
        expect(getProjectWriteFreeze()?.reason).toEqual({ kind: "merge" });
    });

    it("drops one left over from a different project", () => {
        freezeProjectWrites({ projectPath: OTHER, reason: { kind: "manual" } });
        thawForeignProjectWrites(PROJECT);
        expect(getProjectWriteFreeze()).toBeNull();
    });

    it("recognises the same project spelled either way", () => {
        // The main process hands back a path with the platform separator; the renderer's comes out
        // of the project config. A raw string comparison answers "different project" for both, which
        // would put this straight back to dropping the merge freeze on Windows only.
        freezeProjectWrites({ projectPath: PROJECT.replace(/\//g, sep), reason: { kind: "merge" } });
        thawForeignProjectWrites(`${PROJECT}/`);
        expect(getProjectWriteFreeze()?.reason).toEqual({ kind: "merge" });
    });

    it("does nothing, and announces nothing, when there is no freeze", () => {
        const seen: unknown[] = [];
        const stop = observeProjectWriteFreeze(freeze => seen.push(freeze?.reason ?? null));
        thawForeignProjectWrites(PROJECT);
        expect(seen).toEqual([]);
        stop();
    });
});

const STORY = "editor/story/stories/s1/storydoc.json";
const CHARACTERS = "editor/services/character.json";
const LOCALIZATION = "editor/localization/ja.json";
const VOICE = "editor/voice/ja.json";

function armSession(writable: readonly string[] = [STORY]): void {
    freezeProjectWrites({
        projectPath: PROJECT,
        reason: { kind: "live-session", session: "room-1", writable },
    });
}

/**
 * The one freeze that is partial: a live session, which leaves the document it is about writable
 * and refuses the rest of the project.
 *
 * Both ends need guarding. Refusing the story document would stop the session dead; allowing
 * anything else would let a participant create, say, a character that never travels - only story
 * operations are broadcast, so the row referring to it points at nothing on everybody else's
 * machine and neither side is told.
 */
describe("live-session freeze", () => {
    it("writes the document the session is about, and announces nothing", () => {
        const refusals: RefusedWrite[] = [];
        const stop = observeRefusedWrites(refusal => refusals.push(refusal));

        armSession();

        expect(refuseFrozenWrite(`${PROJECT}/${STORY}`)).toBeNull();
        // Nothing was refused, so there is nothing to say. A notice here would tell the author their
        // work is being discarded at the moment it is being saved.
        expect(refusals).toEqual([]);
        stop();
    });

    it("refuses project data outside the writable set, and says so out loud", () => {
        const refusals: RefusedWrite[] = [];
        const stop = observeRefusedWrites(refusal => refusals.push(refusal));

        armSession();
        const refused = refuseFrozenWrite(`${PROJECT}/${CHARACTERS}`);

        expect(refused?.reason.kind).toBe("live-session");
        // A component that did not know about the session gets the harmless no-op, and the author
        // is told - rather than typing into a workspace that quietly drops everything.
        expect(refusals).toEqual([{
            path: `${PROJECT}/${CHARACTERS}`,
            reason: { kind: "live-session", session: "room-1", writable: [STORY] },
        }]);
        stop();
    });

    it("refuses a story document the session is not about", () => {
        armSession();
        expect(refuseFrozenWrite(`${PROJECT}/editor/story/stories/s2/storydoc.json`)).not.toBeNull();
    });

    it("leaves editor state alone, the same as every other freeze", () => {
        armSession();
        expect(refuseFrozenWrite(`${PROJECT}/.nlstudio/editor.json`)).toBeNull();
        expect(refuseFrozenWrite(`${PROJECT}/editor/cache/thumbnail/ab/cd/asset-1.png`)).toBeNull();
    });

    it("matches the writable set through the separator and the host's casing rule", () => {
        armSession();

        // The write names its path with the host separator, the session declared it with the
        // repository's. Two spellings of one file, and it stays writable through both.
        expect(refuseFrozenWrite(`${PROJECT}\\editor\\story\\stories\\s1\\storydoc.json`)).toBeNull();

        // Casing follows the host for the reason `FOLD_CASE` does: on a case-sensitive filesystem
        // these really are two files and refusing is the right answer, not a missing feature.
        expect(refuseFrozenWrite(`${PROJECT}/Editor/Story/Stories/S1/StoryDoc.json`) === null)
            .toBe(sep === "\\");
    });

    it("stays total for every other reason, writable set or not", () => {
        freezeProjectWrites({ projectPath: PROJECT, reason: { kind: "revision", revision: "aa" } });
        expect(refuseFrozenWrite(`${PROJECT}/${STORY}`)).not.toBeNull();

        // And directly, because the interface reads the same predicate the gate does: "a revision
        // view with one editable document" is not a state that exists.
        for (const reason of [
            { kind: "revision", revision: "aa" },
            { kind: "manual" },
            { kind: "merge" },
            { kind: "recovery" },
        ] as const) {
            expect(freezeAllowsWrite(reason, STORY)).toBe(false);
        }
    });
});

/**
 * The window in which one broadcast effect may also write what it derives.
 *
 * The translation and voice libraries are rebuilt on every participant's machine from the effect
 * they were all sent, so they have to be writable while one is being applied - and at no other
 * time. Listing them in `writable` instead would also allow an edit typed into the localization
 * panel, and that edit has no effect behind it for anybody else to derive: the libraries diverge
 * there and then, with nothing anywhere to notice.
 */
describe("holdDerivedProjectWrites", () => {
    it("refuses a library write while no effect is being applied", () => {
        const refusals: RefusedWrite[] = [];
        const stop = observeRefusedWrites(refusal => refusals.push(refusal));

        armSession();

        expect(refuseFrozenWrite(`${PROJECT}/${LOCALIZATION}`)).not.toBeNull();
        expect(refusals.map(refusal => refusal.path)).toEqual([`${PROJECT}/${LOCALIZATION}`]);
        stop();
    });

    it("allows the translation and voice libraries while one is, and closes again after", () => {
        armSession();
        const release = holdDerivedProjectWrites(PROJECT);

        expect(refuseFrozenWrite(`${PROJECT}/${LOCALIZATION}`)).toBeNull();
        expect(refuseFrozenWrite(`${PROJECT}/${VOICE}`)).toBeNull();

        release();
        expect(refuseFrozenWrite(`${PROJECT}/${LOCALIZATION}`)).not.toBeNull();
    });

    it("widens by the derived libraries and by nothing else", () => {
        armSession();
        const release = holdDerivedProjectWrites(PROJECT);

        expect(refuseFrozenWrite(`${PROJECT}/${CHARACTERS}`)).not.toBeNull();
        // The named-string registry sits inside `editor/localization/<locale>.json`'s pattern with a
        // locale of `keys`, and it is developer-authored rather than derived from anything. The
        // registry resolves it to its own kind, which is why it is still refused here.
        expect(refuseFrozenWrite(`${PROJECT}/editor/localization/keys.json`)).not.toBeNull();

        release();
    });

    it("counts nested holds, so only the last release closes the window", () => {
        armSession();
        const outer = holdDerivedProjectWrites(PROJECT);
        const inner = holdDerivedProjectWrites(PROJECT);

        inner();
        expect(refuseFrozenWrite(`${PROJECT}/${LOCALIZATION}`)).toBeNull();

        outer();
        expect(refuseFrozenWrite(`${PROJECT}/${LOCALIZATION}`)).not.toBeNull();
    });

    it("ignores a release called twice, rather than lifting somebody else's hold", () => {
        armSession();
        const outer = holdDerivedProjectWrites(PROJECT);
        const inner = holdDerivedProjectWrites(PROJECT);

        inner();
        inner();
        expect(refuseFrozenWrite(`${PROJECT}/${LOCALIZATION}`)).toBeNull();

        outer();
    });

    it("changes nothing under a freeze that is not a session", () => {
        // No session means nothing is deriving anything, and a hold left over from one that ended
        // must not be able to turn a total freeze into a partial one.
        freezeProjectWrites({ projectPath: PROJECT, reason: { kind: "revision", revision: "aa" } });
        const release = holdDerivedProjectWrites(PROJECT);

        expect(refuseFrozenWrite(`${PROJECT}/${LOCALIZATION}`)).not.toBeNull();
        expect(refuseFrozenWrite(`${PROJECT}/${VOICE}`)).not.toBeNull();

        release();
    });

    it("does not widen a session running in a different project", () => {
        armSession();
        const release = holdDerivedProjectWrites("D:/projects/other-game");

        expect(refuseFrozenWrite(`${PROJECT}/${LOCALIZATION}`)).not.toBeNull();

        release();
    });
});

/**
 * The freeze main arms when another NarraLeaf Studio has taken the project over.
 *
 * Two things are different from every other freeze, and both are what make it safe. It covers the
 * whole project folder rather than what the repository stores, because the editor state in there is
 * the other Studio's now. And nothing inside the window lifts it - not a thaw, and not a freeze for
 * some other reason arriving on top - because every one of those would make something writable
 * again in a window that no longer has the project.
 */
describe("taken-over freeze", () => {
    const HOLDER = { hostname: "studio-two", startedAt: "2026-09-21T09:14:00.000Z", sameHost: false };
    const takenOver = { projectPath: PROJECT, reason: { kind: "taken-over" as const, holder: HOLDER } };

    afterEach(() => {
        // The one way out, and the one the window takes when it opens another project.
        thawForeignProjectWrites("D:/projects/somewhere-else");
    });

    it("refuses every write inside the project, editor state included, and says so", () => {
        const refusals: RefusedWrite[] = [];
        const stop = observeRefusedWrites(refusal => refusals.push(refusal));
        freezeProjectWrites(takenOver);

        for (const relative of [
            "project.json",
            "editor/story/stories/s1/storydoc.json",
            "assets/content/ab/cd/sprite.png",
            // Everything the other freezes leave alone - the other Studio's editor state now.
            ".nlstudio/services/panel_state.json",
            "editor/cache/thumbnail/ab/cd/asset-1.png",
            "dist/game.exe",
        ]) {
            expect(refuseFrozenWrite(`${PROJECT}/${relative}`), relative).not.toBeNull();
        }
        expect(refusals).toHaveLength(6);
        expect(refusals.every(refusal => refusal.reason.kind === "taken-over")).toBe(true);
        stop();
    });

    it("leaves writes outside the project alone", () => {
        freezeProjectWrites(takenOver);

        // An export to the desktop, a keystore in the profile: not the other Studio's business.
        expect(refuseFrozenWrite("D:/Users/author/Desktop/logs.txt")).toBeNull();
        expect(refuseFrozenWrite("D:/projects/my-game-2/project.json")).toBeNull();
    });

    it("is not lifted by a thaw", () => {
        freezeProjectWrites(takenOver);

        thawProjectWrites();

        expect(isTakenOver(getProjectWriteFreeze())).toBe(true);
        expect(refuseFrozenWrite(`${PROJECT}/project.json`)).not.toBeNull();
    });

    it("is not replaced by a freeze for any other reason on the same project", () => {
        freezeProjectWrites(takenOver);

        for (const reason of [
            { kind: "manual" as const },
            { kind: "merge" as const },
            // The one that would do the most harm: a partial freeze leaves its story writable.
            { kind: "live-session" as const, session: "room-1", writable: ["editor/story/stories/s1/storydoc.json"] },
        ]) {
            freezeProjectWrites({ projectPath: PROJECT, reason });
            expect(getProjectWriteFreeze()?.reason.kind).toBe("taken-over");
        }
        expect(refuseFrozenWrite(`${PROJECT}/editor/story/stories/s1/storydoc.json`)).not.toBeNull();
    });

    it("takes over from whatever freeze was armed before it", () => {
        // A window browsing a past version, or in a live session, is still a window writing this
        // project in the other Studio's eyes; the takeover replaces whatever it was doing.
        freezeProjectWrites({
            projectPath: PROJECT,
            reason: { kind: "live-session", session: "room-1", writable: ["editor/story/stories/s1/storydoc.json"] },
        });

        freezeProjectWrites(takenOver);

        expect(refuseFrozenWrite(`${PROJECT}/editor/story/stories/s1/storydoc.json`)).not.toBeNull();
    });

    it("keeps its place through the workspace starting up on the same project", () => {
        // `WorkspaceFreezeService` clears freezes left by another project when it initialises. A
        // takeover that landed mid-startup names this very project and has to survive that.
        freezeProjectWrites(takenOver);

        // Spelled the way main hands a path over, which is not how the renderer spells it.
        thawForeignProjectWrites("D:\\projects\\my-game\\");

        expect(isTakenOver(getProjectWriteFreeze())).toBe(true);
    });

    it("goes when the window moves on to another project", () => {
        freezeProjectWrites(takenOver);

        thawForeignProjectWrites("D:/projects/another-game");

        expect(getProjectWriteFreeze()).toBeNull();
    });

    it("allows nothing, whatever the path", () => {
        expect(freezeAllowsWrite(takenOver.reason, "editor/story/stories/s1/storydoc.json")).toBe(false);
    });
});
