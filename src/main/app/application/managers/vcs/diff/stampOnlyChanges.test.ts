import { describe, expect, it } from "vitest";
import type { VcsFileChange, VcsStatus } from "@shared/types/vcs";
import { markStampOnlyChanges, type StampCheckSource } from "./stampOnlyChanges";

/**
 * The list of uncommitted changes names what the author changed.
 *
 * Every edit to a story also moves the copy of its save time in the story library, so one edited
 * line used to be listed as two changes. What is pinned here is which files are set aside, that the
 * question costs nothing where it cannot arise, and that a failed read leaves the file listed.
 */

const LIBRARY = "editor/story/index.json";

function library(updatedAt: string, name = "Harbour"): Buffer {
    return Buffer.from(JSON.stringify({
        schemaVersion: 2,
        stories: [{ id: "one", name, documentPath: "editor/story/stories/one/storydoc.json", createdAt: "a", updatedAt }],
    }));
}

function fileChange(path: string, extra: Partial<VcsFileChange> = {}): VcsFileChange {
    return {
        path,
        kind: "modified",
        directory: false,
        size: 0,
        staged: false,
        dirty: true,
        conflicted: false,
        conflictUnresolved: false,
        ...extra,
    };
}

function statusOf(files: VcsFileChange[], head: string | undefined = "r1"): VcsStatus {
    return {
        branch: "main",
        head,
        revisionNumber: 1,
        clean: files.length === 0,
        files,
        counts: { added: 0, modified: files.length, deleted: 0, moved: 0, copied: 0 },
        sync: { remoteAvailable: false, remoteAuthorized: false, remoteBranchExists: false, localAhead: false, remoteAhead: false },
    };
}

function sourceOf(recorded: Buffer | Error, working: Buffer | Error) {
    const reads: string[] = [];
    const answer = (value: Buffer | Error): Promise<Buffer> => value instanceof Error ? Promise.reject(value) : Promise.resolve(value);
    const source: StampCheckSource = {
        recorded: (revision, path) => { reads.push(`${revision}:${path}`); return answer(recorded); },
        working: (path) => { reads.push(`working:${path}`); return answer(working); },
    };
    return { source, reads };
}

describe("marking the files the author did not change", () => {
    it("marks a story library in which only the save times moved, and leaves the story itself", async () => {
        const { source, reads } = sourceOf(library("t1"), library("t2"));
        const status = statusOf([fileChange(LIBRARY), fileChange("editor/story/stories/one/storydoc.json")]);

        const marked = await markStampOnlyChanges(status, source);

        expect(marked.files.map(file => file.stampsOnly ?? false)).toEqual([true, false]);
        // Reported rather than dropped: the file is part of the next version either way.
        expect(marked.files).toHaveLength(2);
        expect(marked.clean).toBe(false);
        expect(reads).toEqual([`r1:${LIBRARY}`, `working:${LIBRARY}`]);
    });

    it("leaves a renamed story listed", async () => {
        const { source } = sourceOf(library("t1"), library("t2", "Lantern"));
        const marked = await markStampOnlyChanges(statusOf([fileChange(LIBRARY)]), source);
        expect(marked.files[0].stampsOnly).toBeUndefined();
    });

    it("reads nothing for files whose format has no stamps, a new library or an open conflict", async () => {
        const { source, reads } = sourceOf(library("t1"), library("t2"));
        await markStampOnlyChanges(statusOf([fileChange("assets/content/ab/cd/x"), fileChange("editor/variables.json")]), source);
        await markStampOnlyChanges(statusOf([fileChange(LIBRARY, { kind: "added" })]), source);
        await markStampOnlyChanges(statusOf([fileChange(LIBRARY, { conflicted: true, conflictUnresolved: true })]), source);
        expect(reads).toEqual([]);
    });

    it("leaves the file listed when either side cannot be read", async () => {
        for (const { source } of [
            sourceOf(new Error("unreachable"), library("t2")),
            sourceOf(library("t1"), new Error("gone")),
            sourceOf(Buffer.from("{ not json"), library("t2")),
        ]) {
            const marked = await markStampOnlyChanges(statusOf([fileChange(LIBRARY)]), source);
            expect(marked.files[0].stampsOnly).toBeUndefined();
        }
    });
});
