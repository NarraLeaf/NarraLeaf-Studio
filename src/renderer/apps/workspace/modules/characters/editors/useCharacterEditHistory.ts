import { useEffect } from "react";
import type { TranslationKey } from "@shared/i18n";
import type { Character } from "@/lib/workspace/services/character/Character";
import type { StoredCharacter } from "@/lib/workspace/services/character/types";
import type { CharacterService } from "@/lib/workspace/services/core/CharacterService";
import type { HistoryService } from "@/lib/workspace/services/history/HistoryService";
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
 * Changes that already left a step of their own while the run was open are not recorded twice: the
 * run is closed without a step and the next one starts from the record they left. Changes an undo or
 * redo makes move the starting point and record nothing. Inside a live team session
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
        if (typeof history?.getCommandPushCount !== "function" || typeof characters?.recordCharacterEdit !== "function") {
            return;
        }
        const id = character.profile.getId();
        const snapshot = () => structuredClone(character.toJSON()) as StoredCharacter;
        let settled = snapshot();
        let pushesAtStart = history.getCommandPushCount();
        let timer: number | null = null;

        const close = () => {
            timer = null;
            if (history.getCommandPushCount() !== pushesAtStart) {
                settled = snapshot();
                return;
            }
            characters.recordCharacterEdit(id, settled, {
                key: "characters.history.editCharacter" as TranslationKey,
                params: { name: character.profile.getName() },
            });
            settled = snapshot();
        };

        const unsubscribe = character.subscribe(() => {
            if (history.isApplyingStep() || history.isRestoring()) {
                if (timer !== null) {
                    window.clearTimeout(timer);
                    timer = null;
                }
                settled = snapshot();
                return;
            }
            if (timer === null) {
                pushesAtStart = history.getCommandPushCount();
            } else {
                window.clearTimeout(timer);
            }
            timer = window.setTimeout(close, SETTLE_MS);
        });

        return () => {
            unsubscribe();
            if (timer !== null) {
                window.clearTimeout(timer);
                close();
            }
        };
    }, [context, character]);
}
