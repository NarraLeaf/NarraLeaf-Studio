import { useEffect } from "react";
import type { TranslationKey } from "@shared/i18n";
import type { Character } from "@/lib/workspace/services/character/Character";
import type { StoredCharacter } from "@/lib/workspace/services/character/types";
import { sameAuthoredRecord, type CharacterService } from "@/lib/workspace/services/core/CharacterService";
import type { HistoryOpenEdit, HistoryService } from "@/lib/workspace/services/history/HistoryService";
import { projectHistoryScope } from "@/lib/workspace/services/history/historyScopes";
import { Services, type WorkspaceContext } from "@/lib/workspace/services/services";

/** How long the editor waits after the last change before it closes the step. */
const SETTLE_MS = 600;

/**
 * Undo for the character editor's own edits.
 *
 * The editor's setters change the live character and record nothing, so Ctrl+Z in it reached only
 * the steps other gestures had left (a PSD import, a rename) and none of the author's own pose,
 * layer and tag edits. This watches the character and, once a run of changes has gone quiet, leaves
 * one step on the project stack through {@link CharacterService.recordCharacterEdit}, which restores
 * the record as it stood before the run. The editor's existing Ctrl+Z binding already acts on that
 * stack.
 *
 * Nothing happens on that stack ahead of an open run: an undo, a redo or another step records it
 * first ({@link HistoryService.registerOpenEdit}). A step another gesture pushes for this same
 * character - a PSD import, a rename - says what the character was before it
 * ({@link CharacterService.onStep}), so what the run held besides that is recorded under it and what
 * the gesture did itself is not recorded twice. The entrance and the avatar framing Studio fits to a
 * new picture say the same, and then join the picture's step instead of leaving their own.
 *
 * Changes an undo or redo makes move the starting point and record nothing, and neither does a bake
 * noting which avatar it rendered (`sameAuthoredRecord`). Inside a live team session
 * `recordCharacterEdit` leaves no step, as for every other character edit there.
 */
export function useCharacterEditHistory(context: WorkspaceContext | null, character: Character | undefined): void {
    useEffect(() => {
        if (!context || !character) {
            return;
        }
        const characters = context.services.get<CharacterService>(Services.Character);
        const history = context.services.get<HistoryService>(Services.History);
        // A host without the project history (a window that edits one character on its own, a test
        // harness) has nothing to record into.
        if (typeof history?.registerOpenEdit !== "function" || typeof characters?.recordCharacterEdit !== "function") {
            return;
        }
        const id = character.profile.getId();
        const snapshot = () => structuredClone(character.toJSON()) as StoredCharacter;
        /** The record the next step takes the character back to. */
        let settled = snapshot();
        let timer: number | null = null;
        const stopWaiting = () => {
            if (timer !== null) {
                window.clearTimeout(timer);
                timer = null;
            }
        };
        const record = () => characters.recordCharacterEdit(id, settled, {
            key: "characters.history.editCharacter" as TranslationKey,
            params: { name: character.profile.getName() },
        });

        const run: HistoryOpenEdit = {
            isOpen: () => timer !== null,
            close: () => {
                if (timer !== null) {
                    stopWaiting();
                    record();
                    settled = snapshot();
                }
            },
        };

        // Called back for the step `record` leaves as well, which by then has nothing left to say.
        const stopHearing = characters.onStep(id, before => {
            if (timer !== null) {
                stopWaiting();
                if (!sameAuthoredRecord(settled, before)) {
                    record();
                }
            }
            settled = snapshot();
        });
        const unregister = history.registerOpenEdit(projectHistoryScope(), run);

        const unsubscribe = character.subscribe(() => {
            if (history.isApplyingStep() || history.isRestoring()) {
                stopWaiting();
                settled = snapshot();
                return;
            }
            if (timer !== null) {
                window.clearTimeout(timer);
            }
            timer = window.setTimeout(run.close, SETTLE_MS);
        });

        return () => {
            unsubscribe();
            run.close();
            unregister();
            stopHearing();
        };
    }, [context, character]);
}
