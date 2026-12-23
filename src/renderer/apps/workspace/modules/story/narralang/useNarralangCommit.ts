import { useCallback, useRef } from "react";
import type { StoryDocument, StoryScene } from "@shared/types/story";
import { sameJsonValue } from "@shared/documents/specs/diffHelpers";
import type { TranslationKey } from "@shared/i18n";
import { printNarralangScene } from "@/lib/story/narralang/narralangPrinter";
import { reconcileNarralangScene, type NarralangParseDiagnostic } from "@/lib/story/narralang/narralangReconcile";
import type { HistoryService } from "@/lib/workspace/services/history/HistoryService";
import { storySceneHistoryScope } from "@/lib/workspace/services/history/historyScopes";
import type { ScriptRecovery, StoryService } from "@/lib/workspace/services/story/StoryService";
import { Services } from "@/lib/workspace/services/services";
import { useWorkspace } from "../../../context";
import type { StoryCommandContext } from "../scene-editor/storyCommandValues";
import { expressionScope } from "../scene-editor/storyCommandResolution";
import { NARRALANG_HISTORY_MERGE_WINDOW_MS, mergeNarralangScene, narralangHistoryMergeKey, narralangSceneMoved } from "./narralangEdit";
import { narralangReferences } from "./narralangLookups";

export type WatchScriptRejection = (
    recover: (draft: { text: string; local: StoryScene }) => void,
    show: (items: ScriptRecovery[]) => void,
) => () => void;

export type NarralangCommitKind =
    /** Applied locally or dispatched. A team draft remains recoverable until confirmation. */
    | "committed"
    /** The text says what the scene already says - a caret move, a trailing space. */
    | "unchanged"
    | "conflict"
    /** The text does not read as a script. The document is untouched. */
    | "refused"
    /** No writable scene, or the sink declined the draft before dispatch. Keep it editable. */
    | "unavailable";

export type NarralangCommitOutcome = {
    /** The scene described by the buffer, including only edits visible in that text. */
    readonly base?: StoryScene;
    readonly kind: NarralangCommitKind;
    /** Lines that could not be read. Non-empty only when {@link kind} is `refused`. */
    readonly diagnostics: readonly NarralangParseDiagnostic[];
    /**
     * The script header names a scene other than this one, and the header was not obeyed.
     *
     * Reported rather than applied, and reported rather than swallowed. A script cannot rename a
     * scene this round: the name is identity that the outline and every jump elsewhere in the story
     * address, and a rename arriving as a side effect of typing would have no undo an author could
     * find. Saying nothing would be worse than either - the author would believe it had worked.
     */
    readonly renameIgnored: boolean;
};

const NOTHING: NarralangCommitOutcome = { kind: "unavailable", diagnostics: [], renameIgnored: false };

/**
 * Writing the script buffer back into the story document.
 *
 * ## The path, and why it is this one
 *
 * `StoryService.commitSceneReplacement` replaces the block tree and records the edit on the
 * scene's own undo scope. The same document change feeds Dev Mode reload, project lint and search.
 * The scene is spread so its runtime name, music, snapshots and other metadata survive the edit.
 *
 * ## One undo step per burst, not per pause
 *
 * The checkpoint carries a merge key, so consecutive commits inside
 * {@link NARRALANG_HISTORY_MERGE_WINDOW_MS} fold into one entry that keeps the *oldest* state - see
 * `mergeHistoryEntries`. Without it a debounced commit would push one whole-scene snapshot per typing
 * pause and undoing a paragraph would take a press per pause. `breakMerge` ends the group at the
 * boundaries where the author has plainly finished: leaving the editor, closing the view, or a
 * change arriving from somewhere else.
 *
 * ## Nothing is committed that does not parse
 *
 * The reconciler refuses the whole buffer when any line fails, and half-written text is the normal
 * state of a buffer someone is typing into. A refusal is therefore not an error: the document keeps
 * what it had and the caller draws the diagnostics on the lines.
 */
export function useNarralangCommit(
    scene: StoryScene | null,
    document: StoryDocument | null,
    /**
     * The tables a name typed into the script resolves against - the scene editor's own, not a second
     * set built here.
     *
     * The `/` command line already resolves `visited('天台 · 夜')` through this context, and the two
     * surfaces spell the same story: a name the row editor accepts and the script view rejects would
     * be a disagreement about what the project contains. Reusing the memo also means this costs
     * nothing - it is rebuilt when the document changes, not when a commit fires.
     */
    commandContext: StoryCommandContext,
    enabled: boolean,
): {
    /** Offer the buffer to the document. Synchronous, so the caller can mark the lines straight after. */
    commit: (text: string, base: StoryScene | null) => NarralangCommitOutcome;
    watchRejection: WatchScriptRejection;
    /** End the current undo group, so the next commit starts a fresh step. */
    breakMerge: () => void;
} {
    const { context } = useWorkspace();

    /**
     * Both callbacks read the live scene through this, not through their own dependency lists.
     *
     * A commit runs from a timer and from a blur handler, neither of which re-reads a callback that
     * React re-created in between - a stale closure here would reconcile the buffer against the scene
     * as it stood several edits ago and write that back.
     */
    const stateRef = useRef({ context, scene, document, commandContext, enabled });
    stateRef.current = { context, scene, document, commandContext, enabled };

    const watchRejection = useCallback<WatchScriptRejection>((recover, show) => {
        const { context, document, scene } = stateRef.current;
        if (!context || !document || !scene) return () => {};
        const service = context.services.get<StoryService>(Services.Story);
        let seen: ReturnType<StoryService["scriptDraft"]>;
        const check = () => {
            const draft = service.scriptDraft(document.id, scene.id);
            if (draft?.rejected && draft !== seen) {
                seen = draft;
                recover(draft);
            }
        };
        check();
        const stopChecking = service.onDocumentChanged(check);
        const stopShowing = service.watchScriptRecoveries(document.id, scene.id, show);
        return () => {
            stopChecking();
            stopShowing();
        };
    }, []);

    const commit = useCallback((text: string, printed: StoryScene | null): NarralangCommitOutcome => {
        const state = stateRef.current;
        if (!state.enabled || !state.context || !state.scene || !state.document) {
            return NOTHING;
        }
        const { services } = state.context;

        const storyService = services.get<StoryService>(Services.Story);
        const storyId = state.document.id;
        const sceneId = state.scene.id;
        const latest = storyService.getLoadedStoryDocument(storyId);
        const current = latest?.scenes[sceneId];
        if (!latest || !current || !printed || printed.id !== sceneId) {
            return NOTHING;
        }
        // Both directions off one pass: the names this commit prints and the names it reads back are
        // the same list, so a reference the scene can be shown with is one it can be re-read with.
        const { lookups, parseLookups } = narralangReferences(services, latest);

        // The gate, checked here and not only where the view was told about it.
        //
        // The view's `editable` comes from the debounced print, so it lags the document by up to a
        // reprint - long enough for a row with no script form to arrive from another panel between
        // the last print and this commit. Handing such a scene to the reconciler gets a placeholder
        // diagnostic back and puts it on a line, which is a worse thing for an author to read than
        // the buffer simply going quiet. One print to be sure; commits are rare enough to afford it.
        if (printNarralangScene(current, lookups).issues.length > 0) {
            return NOTHING;
        }

        // Undo only the unconfirmed part of the preceding print to obtain the retry base.
        // A newer print can also contain remote lines that the author has already seen.
        const prior = storyService.scriptDraft(storyId, sceneId);
        const original = prior ? mergeNarralangScene(latest, prior.local, prior.base, printed) : printed;
        if (!original) return { kind: "conflict", diagnostics: [], renameIgnored: false };
        const base = prior?.rejected || prior?.withdrawn?.length ? original : printed;
        const result = reconcileNarralangScene({
            scene: base,
            nextText: text,
            lookups,
            parseLookups,
            // Not optional in practice. `visited(…)`, `picked(…)` and a blueprint call have no other
            // source, and a name that does not resolve is a diagnostic - which refuses the whole
            // buffer, lines the author never touched included. Omitting this would mean a scene with
            // one `visited(…)` in it silently accepts no edits at all.
            expressionScope: expressionScope(state.commandContext),
        });
        if (!result.ok) {
            return { kind: "refused", diagnostics: result.diagnostics, renameIgnored: false };
        }
        const renameIgnored = result.sceneName !== null && result.sceneName !== base.name;
        // Nothing moved. Committing anyway would push an undo step for a caret move and republish the
        // document to every panel that listens, which is the one cost this surface must not have.
        const pending = storyService.pendingScriptEdit(storyId, sceneId);
        if (!narralangSceneMoved(base, result) && !(prior && pending?.tracked) && !prior?.withdrawn?.length) {
            storyService.resolveScriptRejection(storyId, sceneId, { text, base: original, local: base });
            return { kind: "unchanged", base, diagnostics: [], renameIgnored };
        }

        const local = { ...base, rootBlockIds: result.rootBlockIds, blocks: result.blocks };
        const conflict: NarralangCommitOutcome = { kind: "conflict", diagnostics: [], renameIgnored };
        // A refused write can uncover a peer edit. Returning to the old value still represents
        // an explicit choice, even though a three-way merge sees no local delta for that row.
        for (const id of prior?.withdrawn ?? []) {
            if (!pending?.updated.has(id) && sameJsonValue(local.blocks[id], original.blocks[id])
                && !sameJsonValue(current.blocks[id], original.blocks[id])) return conflict;
        }
        const withdrawn: string[] = [];
        let mergeBase = base;
        let from = current;
        if (pending) {
            const confirmed = storyService.getConfirmedStoryDocument(storyId).scenes[sceneId];
            if (!confirmed) return conflict;
            const projected = mergeNarralangScene(latest, pending.before, pending.sent, confirmed);
            if (!projected) return conflict;
            // A team sink draws pending edits immediately. Other live sinks wait for their echoes.
            if (!pending.tracked) from = projected;
            else if (prior) {
                // Compare new edits with our own outstanding writes. A return to the confirmed
                // value needs a follow-up only if the outstanding edit actually lands.
                mergeBase = structuredClone(base);
                for (const id of pending.updated) {
                    const row = local.blocks[id];
                    const sent = pending.sent.blocks[id];
                    if (!row || !sent || row.kind !== sent.kind || mergeBase.blocks[id]?.kind !== row.kind) continue;
                    const undo = sameJsonValue(row.payload, original.blocks[id]?.payload)
                        && !sameJsonValue(row.payload, sent.payload);
                    if (undo) withdrawn.push(id);
                    mergeBase.blocks[id].payload = undo ? row.payload : sent.payload;
                }
            }
        }
        const merged = mergeNarralangScene(latest, mergeBase, local, from);
        if (!merged) return conflict;
        const draft = { text, base: original, local, withdrawn };
        if (sameJsonValue(from, merged)) {
            storyService.resolveScriptRejection(storyId, sceneId, draft);
            return { kind: withdrawn.length ? "committed" : "unchanged", base: local, diagnostics: [], renameIgnored };
        }

        const committed = storyService.commitSceneReplacement(storyId, sceneId, merged, {
            label: { key: "workspace.history.entry.storyEdit" as TranslationKey },
            mergeKey: narralangHistoryMergeKey(sceneId),
            mergeWindowMs: NARRALANG_HISTORY_MERGE_WINDOW_MS,
        }, from, draft);
        if (!committed) return NOTHING;
        storyService.resolveScriptRejection(storyId, sceneId, draft);
        // Remote changes may still be waiting for blur to appear in Monaco. Settling on the merged
        // scene would misread those older lines in the next keystroke as new local edits.
        return { kind: "committed", base: local, diagnostics: [], renameIgnored };
    }, []);

    const breakMerge = useCallback(() => {
        const state = stateRef.current;
        if (!state.context || !state.scene || !state.document) {
            return;
        }
        state.context.services
            .get<HistoryService>(Services.History)
            .breakMerge(storySceneHistoryScope(state.document.id, state.scene.id));
    }, []);

    return { commit, breakMerge, watchRejection };
}
