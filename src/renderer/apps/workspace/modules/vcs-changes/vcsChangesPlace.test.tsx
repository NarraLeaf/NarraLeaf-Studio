// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentDiffEntry } from "@shared/documents/diff";
import type { WorkspaceReloadResult } from "@/lib/workspace/services/core/WorkspaceReloadService";
import { VcsChangesTab } from "./VcsChangesTab";

/**
 * The comparison keeps the author's place while a version is opened beside it, and does not keep an
 * answer the disk has since outgrown.
 *
 * It is not mounted again by a re-read (`EditorTabDefinition.survivesReload`), so both halves are the
 * tab's own to get right: a pass that read a past version is none of its business, and a pass that
 * read the disk is.
 */

const entry = (path: string): DocumentDiffEntry => ({
    path,
    kind: "changed",
    diff: {
        changes: [{ path: ["name"], kind: "changed", label: { key: "documentDiff.structural.property", params: { name: "name" } } }],
        complete: true,
        total: 1,
        tier: "structural",
    },
});

const host = vi.hoisted(() => ({
    documents: [] as unknown[],
    handlers: new Set<(result: WorkspaceReloadResult) => void>(),
    diffWorkingTree: vi.fn(),
    diffRevisions: vi.fn(),
}));

vi.mock("@/apps/workspace/context", () => {
    const service = {
        diffWorkingTree: host.diffWorkingTree,
        diffRevisions: host.diffRevisions,
        getInfo: async () => null,
        readBlob: async () => null,
        readWorkingFile: async () => null,
        onReloaded: (handler: (result: WorkspaceReloadResult) => void) => {
            host.handlers.add(handler);
            return () => host.handlers.delete(handler);
        },
    };
    const context = { services: { get: () => service } };
    return { useWorkspace: () => ({ context }), useOptionalWorkspace: () => ({ context }) };
});
vi.mock("@/lib/help", () => ({ HelpTrigger: () => null }));
// Which file is open, and nothing else about it: how each is drawn has its own tests.
vi.mock("@/lib/vcs/presenters/ChangeDetailHost", () => ({
    ChangeDetailHost: ({ entry: shown }: { entry: { path: string } }) => <output>{shown.path}</output>,
}));

const answer = () => ({ documents: host.documents, pathCount: host.documents.length, complete: true, readFailure: null });

beforeEach(() => {
    host.documents = [entry("notes/one.txt"), entry("notes/two.txt")];
    host.handlers.clear();
    host.diffWorkingTree.mockReset().mockImplementation(async () => answer());
    host.diffRevisions.mockReset().mockImplementation(async () => answer());
});
afterEach(cleanup);

function reRead(origin: WorkspaceReloadResult["origin"], cause: WorkspaceReloadResult["cause"]): void {
    act(() => {
        for (const handler of [...host.handlers]) {
            handler({ cause, origin, reloaded: [], failures: [] });
        }
    });
}

const shown = () => screen.queryByRole("status")?.textContent ?? null;

/** Open the comparison and move off its first file. */
async function openOnSecondFile(payload: Parameters<typeof VcsChangesTab>[0]["payload"]): Promise<void> {
    render(<VcsChangesTab payload={payload} />);
    await waitFor(() => expect(shown()).not.toBeNull());
    const first = shown();
    const other = first === "notes/one.txt" ? "two.txt" : "one.txt";
    fireEvent.click(screen.getByText(new RegExp(other)));
    expect(shown()).toBe(`notes/${other}`);
}

describe("a comparison while the project is re-read around it", () => {
    it("neither reads again nor moves when a past version is opened", async () => {
        await openOnSecondFile({ mode: "working-tree" });
        const before = shown();

        reRead({ kind: "revision", revision: "rev-1" }, "revision");

        expect(shown()).toBe(before);
        expect(host.diffWorkingTree).toHaveBeenCalledTimes(1);
    });

    /**
     * Restoring from inside a version view reports itself as `thaw`, because leaving the view is the
     * only pass it makes - so the cause cannot be what decides this.
     */
    it.each(["thaw", "restore", "external"] as const)(
        "reads again after the files were re-read from disk (%s), and stays on the same file",
        async cause => {
            await openOnSecondFile({ mode: "working-tree" });
            const before = shown();
            host.documents = [entry("notes/zero.txt"), ...host.documents];

            reRead({ kind: "working-tree" }, cause);

            await waitFor(() => expect(screen.queryByText(/zero\.txt/)).not.toBeNull());
            expect(host.diffWorkingTree).toHaveBeenCalledTimes(2);
            expect(shown()).toBe(before);
        },
    );

    it("never reads a pair of versions again, because nothing on disk can change them", async () => {
        await openOnSecondFile({ mode: "between", from: "a", to: "b", fromNumber: 1, toNumber: 2 });
        const before = shown();

        reRead({ kind: "revision", revision: "rev-1" }, "revision");
        reRead({ kind: "working-tree" }, "restore");

        expect(shown()).toBe(before);
        expect(host.diffRevisions).toHaveBeenCalledTimes(1);
    });
});
