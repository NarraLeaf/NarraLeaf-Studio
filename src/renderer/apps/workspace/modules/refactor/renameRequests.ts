import { useEffect, useRef } from "react";
import type { RenameRequest } from "@/lib/workspace/services/refactor/resolveRename";

/**
 * "Rename this, with a preview" - asked from wherever the author is (a panel row, a story row's
 * menu, the command palette) and answered by the one dialog `RenamePreviewHost` keeps mounted in the
 * workspace shell.
 *
 * A request names the thing by id only. The host reads its current name and every reference when the
 * dialog opens, so a request built from a row that has since changed still previews what is there.
 */
export type { RenameRequest };

/** A name already typed into a box, and how that box writes it when it is the only place the name is. */
export type NamedRename = { newName: string; renamePlainly: () => void };

type RenameListener = (request: RenameRequest, named?: NamedRename) => void;

const listeners = new Set<RenameListener>();

export function requestRename(request: RenameRequest): void {
    listeners.forEach(listener => listener(request));
}

/**
 * Rename from a name box: the name is typed already, so the preview is opened only when something
 * else in the project spells the old one.
 *
 * A name nothing else spells is written by `renamePlainly`, in the box's own undo history and with no
 * dialog. One that conditions or rows spell opens the preview with the new name filled in - writing
 * the declaration alone would leave those reading a name that no longer exists. `renamePlainly` is
 * also what runs where no preview is mounted (a detached editor window).
 */
export function requestNamedRename(request: RenameRequest, newName: string, renamePlainly: () => void): void {
    if (listeners.size === 0) {
        renamePlainly();
        return;
    }
    listeners.forEach(listener => listener(request, { newName, renamePlainly }));
}

export function useRenameRequests(onRequest: RenameListener): void {
    const handler = useRef(onRequest);
    handler.current = onRequest;
    useEffect(() => {
        const listener: RenameListener = (request, named) => handler.current(request, named);
        listeners.add(listener);
        return () => {
            listeners.delete(listener);
        };
    }, []);
}
