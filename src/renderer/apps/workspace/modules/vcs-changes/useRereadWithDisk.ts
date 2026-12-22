import { useEffect } from "react";
import { useWorkspace } from "@/apps/workspace/context";
import type { WorkspaceReloadService } from "@/lib/workspace/services/core/WorkspaceReloadService";
import { Services } from "@/lib/workspace/services/services";

/**
 * Read a working-tree comparison again when the project files have been read again.
 *
 * A comparison tab is not mounted again by a re-read (`survivesReload`), so it has to notice for
 * itself that the files it compared may have been replaced: by a restore, by a sync, by a merge.
 *
 * **Decided by where the pass read from, never by its cause.** Opening a past version reads out of the
 * repository and leaves the disk alone, so the comparison is still true and stays as the author left
 * it. Every pass that read the disk counts, including the one named `thaw`: restoring from inside a
 * version view rewrites the files and then leaves the view, and that is the only pass it makes.
 *
 * Not a poll, and not the scan the comparison refuses to make on its own (docs/version-control.md
 * §4.17): it follows something that has just rewritten or re-read the whole project.
 *
 * @param wanted false for a pair of versions, which nothing on the disk can change.
 */
export function useRereadWithDisk(reread: () => void, wanted: boolean): void {
    const { context } = useWorkspace();

    useEffect(() => {
        if (!context || !wanted) {
            return undefined;
        }
        return context.services.get<WorkspaceReloadService>(Services.WorkspaceReload).onReloaded(result => {
            if (result.origin.kind === "working-tree") {
                reread();
            }
        });
    }, [context, reread, wanted]);
}
