import { loadDocument, saveDocument, type DocumentStorage } from "@shared/documents/documentIo";
import { charactersSpec } from "@shared/documents/specs";
import type { LiveCastView } from "@shared/live/cast";
import type { LiveCharacterOp, LiveDigestScope } from "@shared/live/ops";
import type { DocumentCorruptError } from "@shared/documents/types";
import type { CharacterStoreDocument } from "@shared/characters/characterStoreModel";
import type { TranslationKey } from "@shared/i18n";
import { Service } from "../Service";
import { HistoryService } from "../history/HistoryService";
import { projectHistoryScope } from "../history/historyScopes";
import type { HistoryLabel } from "../history/historyModel";
import { ICharacterService, Services, WorkspaceContext } from "../services";
import { Character } from "../character/Character";
import { CharacterProfile } from "../character/CharacterProfile";
import { CharacterAppearanceKind, CharacterGroup, StoredCharacter } from "../character/types";
import { CHARACTER_STORE_VERSION, isNewerCharacterStore } from "../character/migrateAppearance";
import {
    applyCharacterSpeakerFallback,
    planCharacterSpeakerFallback,
    revertCharacterSpeakerFallback,
    planSpeakerNameRows,
    applySpeakerNameRename,
    type CharacterSpeakerFallbackPlan,
} from "../story/characterSpeakerFallback";
import { rebindRows, sweepSpeakerName } from "../story/characterSweepLive";
import type { StoryService } from "../story/StoryService";
import { UuidService } from "./UuidService";
import { createProjectDocumentStorage, DocumentWriteError } from "./DocumentStorage";
import { storeWrite } from "../autosave/writeReport";
import { translate } from "@/lib/i18n";
import { FileSystemService } from "./FileSystem";
import { ServiceAssetsService } from "./ServiceAssetsService";
import { UIService } from "./UIService";
import { reportWorkspaceAnomaly } from "@/lib/workspace/recovery/anomalyLog";
import { sameRecord } from "@/lib/live/recordRestore";
import { InFlightRecords, rebaseRecord } from "@/lib/live/inFlightRecords";
import { refuseTeamStep } from "../teamDocs/teamStepRefusal";
import { isForbiddenRecordKey, ownEntry } from "@shared/utils/recordKeys";

/**
 * The project's cast, at `editor/services/character.json`.
 *
 * Reads and writes go through the `characters` document spec (`@shared/documents/specs`) rather than
 * through `ServiceAssetsService`'s generic store reader, which is what makes the file a versioned
 * DOCUMENT rather than a blob version control can only report the size of. Three things came with
 * that, and all three are the point rather than side effects:
 *
 *  - **Canonical bytes.** The store used to be written with `JSON.stringify` - no indent, no
 *    trailing newline, keys in whatever order the objects were built in - so any edit that rebuilt a
 *    character landed as a whole-file diff. It is now sorted, indented and newline-terminated, which
 *    is what a semantic diff of the cast is built on. The first save after this build rewrites the
 *    whole file once; every save after that touches the lines that changed.
 *  - **An unreadable store is survived, never overwritten.** `loadDocument` sets a copy aside and
 *    reports; this service latches {@link unreadable} and refuses to save, because writing the empty
 *    in-memory cast over a file we could not read turns "unreadable" into "gone".
 *  - **`undefined` is no longer writable.** The canonical encoder throws on an `undefined` property
 *    where `JSON.stringify` silently dropped it, so every optional field on the way out has to be
 *    absent rather than cleared - see the spreads in `CharacterProfile.toJSON`.
 */
/**
 * Somewhere a cast edit can go instead of into the store.
 *
 * **The seam a live session hangs the cast off, and the reason the character panels need no
 * live-session code.** The shape is `StoryOpSink`'s, and it is the same bargain: with a sink
 * installed, an edit becomes an operation and the store is not touched; the panel changes when the
 * operation comes back as somebody's effect and {@link CharacterService.applyLiveOp} applies it.
 * Nothing is applied optimistically, so nothing ever has to be taken back.
 *
 * ⚠ **Where it differs from the story's seam is the thing to understand before changing either.**
 * `StoryService` asks the sink *before* mutating, because every story gesture arrives at one of
 * eleven mutators. A character's fields are changed by around eighty setters on `CharacterProfile`
 * and `CharacterAppearance`, objects the panels hold directly, and this service hears about them only
 * through `character.setOnChange` - which fires *after* the object has already moved. So for those,
 * the record is read out of the mutated object, handed over as an operation, and the previous record
 * is put straight back with {@link Character.adopt}, all inside one synchronous handler and before
 * anything has been told. React never sees the intermediate state, which is what makes it an
 * interception rather than an optimistic apply followed by a rollback.
 *
 * One method, for the reason the story's sink has one: there are exactly two outcomes, and a second
 * method would be a second way to spell one of them. `false` is the ordinary answer outside a
 * session, and the service then does exactly what it does with no sink at all.
 */
export type CharacterOpSink = {
    /**
     * Take one operation, or decline it.
     *
     * True means the sink has it and the store must not be touched. False means this edit is not the
     * sink's business and the caller carries on as usual.
     */
    handle(op: LiveCharacterOp): boolean;
};

type AvatarStampTable = Record<string, { baked?: string } & Record<string, unknown>>;

/**
 * `record` with each avatar's `baked` stamp taken from `live`: an entry the live character has a
 * bake for keeps that stamp, and one it has none for has none. An entry only the live character has
 * comes along as its stamp alone, so the next bake still finds the file it would otherwise leave
 * behind. Everything the author sets on an entry - its crop, its override - is the record's.
 */
function withLiveAvatarStamps(record: StoredCharacter, live: StoredCharacter): StoredCharacter {
    const next = structuredClone(record);
    const appearance = next.profile.appearance as { avatars?: AvatarStampTable } | undefined;
    const liveAvatars = (live.profile.appearance as { avatars?: AvatarStampTable } | undefined)?.avatars ?? {};
    if (!appearance || (!appearance.avatars && Object.keys(liveAvatars).length === 0)) {
        return next;
    }
    const avatars: AvatarStampTable = { ...(appearance.avatars ?? {}) };
    for (const [key, entry] of Object.entries(avatars)) {
        const { baked: _restored, ...authored } = entry;
        const stamp = liveAvatars[key]?.baked;
        if (stamp) {
            avatars[key] = { ...authored, baked: stamp };
        } else if (Object.keys(authored).length > 0) {
            avatars[key] = authored;
        } else {
            // An entry is dropped once it carries nothing, as the bake itself drops one.
            delete avatars[key];
        }
    }
    for (const [key, entry] of Object.entries(liveAvatars)) {
        if (!avatars[key] && entry.baked) {
            avatars[key] = { baked: entry.baked };
        }
    }
    appearance.avatars = avatars;
    return next;
}

/**
 * Whether two records say the same thing about a character, leaving the avatars' `baked` stamps out.
 *
 * A stamp is Studio's own note of what it last rendered, written by a bake that follows every art
 * edit - and every undo of one. Counted as a difference it left a step of its own: the first Ctrl+Z
 * after an art change did nothing visible, and the bake after an undo cleared redo.
 */
export function sameAuthoredRecord(before: StoredCharacter, after: StoredCharacter): boolean {
    return sameRecord(withLiveAvatarStamps(before, after), withLiveAvatarStamps(after, after));
}

/** Shared by an edit's step and what follows from it, which is what lets the stack offer one to the other. */
const characterEditKey = (id: string): string => `character-edit:${id}`;

export class CharacterService extends Service<CharacterService> implements ICharacterService {
    private readonly characters: Record<string, Character> = {};
    private readonly characterOrder: string[] = [];
    private readonly groups: Record<string, CharacterGroup> = {};
    private saveTimer: ReturnType<typeof setTimeout> | null = null;
    private dirty = false;
    /**
     * Set when the store on disk was written by a newer Studio. Latches every write off: whatever
     * this build failed to understand while reading is still on disk, and stays there.
     */
    private storeFromNewerStudio = false;
    /**
     * Set when the store is on disk but could not be read at all, and cleared only by a load that
     * succeeds. Latches every write off for the same reason {@link storeFromNewerStudio} does: the
     * cast in memory is empty, and an empty cast written over an unreadable file is the one outcome
     * worse than not saving.
     */
    private unreadable: DocumentCorruptError | null = null;
    private listeners: Set<() => void> = new Set();
    /**
     * Work derived from the cast that is still owed when the cast is written out - the dialog avatar
     * bake, which writes its PNGs and then records them on the characters. See
     * {@link registerPendingDerivedWork}.
     */
    private pendingDerivedWork: Set<() => Promise<void>> = new Set();
    /** Where cast edits go instead of into the store, when something else owns them. */
    private opSink: CharacterOpSink | null = null;
    /**
     * The last record every character was known to hold, by id.
     *
     * Two jobs, and both of them need a copy taken at a moment nothing else records. It is what a
     * `update-character` operation is built *against* - the record to put back once the operation has
     * been handed over - and it is refreshed by every arriving effect, so the next interception starts
     * from what the room agreed rather than from what this machine last typed.
     *
     * Kept only while a sink is installed. Outside a session it would be a second copy of the whole
     * cast, maintained for nobody.
     */
    private readonly lastKnown = new Map<string, StoredCharacter>();
    /**
     * Records stated to a team server whose effects have not come back, by id. An edit made before
     * then is carried onto the record still on its way rather than stated from the server's copy,
     * which would put back what the earlier edit changed. See `@/lib/live/inFlightRecords`.
     */
    private readonly inFlight = new InFlightRecords<StoredCharacter>();

    /** Who hears about a character's steps before they are pushed, by character; see {@link onStep}. */
    private readonly stepListeners = new Map<string, Set<(before: StoredCharacter) => void>>();
    /**
     * True while an arriving operation is being applied.
     *
     * The applier writes through the same setters an author does, so without this every effect would
     * be handed straight back to the sink as a new operation - a loop, and one that would send the
     * whole room a second copy of its own edit. The story service does not need one because its
     * applier calls private methods that never consult the sink; the cast's applier has no such
     * private path, because the eighty setters *are* the write surface.
     */
    private applying = false;

    protected async init(ctx: WorkspaceContext, depend: (services: Service[]) => Promise<void>): Promise<void> {
        const filesystemService = ctx.services.get<FileSystemService>(Services.FileSystem);
        const serviceAssetsService = ctx.services.get<ServiceAssetsService>(Services.ServiceAssets);
        const uuidService = ctx.services.get<UuidService>(Services.Uuid);
        const uiService = ctx.services.get<UIService>(Services.UI);
        await depend([filesystemService, serviceAssetsService, uuidService, uiService]);
        await this.loadCharacters();
    }

    public getCharacter(id: string): Character | undefined {
        return ownEntry(this.characters, id);
    }

    public listCharacter(): Character[] {
        return this.characterOrder.map(id => this.characters[id]).filter(Boolean);
    }

    /**
     * Add a character to the cast.
     *
     * `initial` is there so that "make a character called X, in this colour, in that group" is **one**
     * gesture. It used to be three - create, then set the colour on the returned object, then assign
     * the group - which cost three saves and three history entries outside a session, and does not
     * work at all inside one: a guest's create is an intent, so the object it gets back is the record
     * it asked for rather than a member of the cast, and setting a field on it would write to nothing.
     *
     * ⚠ **Inside a session the returned character is not in the cast yet.** It arrives when the
     * effect does, like a story row on Enter. A caller that needs the real one asks
     * {@link getCharacter} for it by id, and accepts that the answer may be undefined for one round
     * trip.
     */
    public createCharacter(
        name: string,
        kind: CharacterAppearanceKind = "preset",
        initial?: { color?: string; groupId?: string },
    ): Character {
        const id = this.getUuidService().generate();
        const profile = CharacterProfile.create(id, name, kind);
        if (initial?.color !== undefined) {
            profile.setColor(initial.color);
        }
        if (initial?.groupId !== undefined) {
            profile.setGroupId(initial.groupId);
        }
        const record: StoredCharacter = { profile: profile.toJSON() };
        // Asked before anything is registered, which is the shape the story service's mutators use
        // and the one to prefer wherever it is available: nothing has been created, so there is
        // nothing to put back. The returned character is the one that arrives with the effect - see
        // {@link applyLiveOp} - and callers that need it immediately are the reason this still hands
        // back an object rather than nothing.
        if (this.handedToSink({ op: "create-character", character: record })) {
            this.inFlight.note(id, record, { created: true });
            return Character.fromJSON(record);
        }
        const character = Character.fromJSON(record);
        this.registerCharacter(character);
        this.markDirty();
        this.emitChange();
        return character;
    }

    /**
     * A new character's record, built but not added to the cast.
     *
     * For a caller that wants to shape a character completely - name, colour, appearance - and then
     * land it as one gesture through {@link commitCharacterRecord}, instead of creating it and then
     * editing the live object, which is one save and no undo per setter.
     */
    public draftCharacter(name: string, kind: CharacterAppearanceKind = "preset"): Character {
        const profile = CharacterProfile.create(this.getUuidService().generate(), name, kind);
        return Character.fromJSON({ profile: profile.toJSON() });
    }

    /**
     * Put one character's whole record in place - a new member of the cast, or a replacement for the
     * one under the same id - as ONE step of undo on the project stack.
     *
     * The character panels edit through dozens of setters on the live object, none of which records
     * history; a caller that changes many fields at once (an agent laying out a layered stack, say)
     * would otherwise leave the author nothing to take back. This takes the record before and after
     * and restores either wholesale, which is exact because the record is the whole character: the
     * store holds nothing else about it. Undoing a creation removes the character again; its baked
     * avatar, if one appeared meanwhile, is left on disk rather than deleted, because redo brings
     * the same record - and therefore the same avatar key - straight back.
     *
     * The live object is adopted in place, never replaced, so every panel holding it keeps its
     * subscription. Returns false when the record is unchanged (no step is pushed).
     *
     * Inside a live session the record is handed to the sink as the corresponding operation and no
     * entry is pushed, for the reason {@link deleteCharacter} gives.
     *
     * `follows` is for a change Studio makes because of an edit the author just made - the framing of
     * a new picture, found seconds after it was chosen. Given the character as it stood before the
     * newest step, it says whether that step is the edit in question; then this belongs to it and
     * leaves no step of its own. Any other step on top, and it is one step as always.
     */
    public commitCharacterRecord(record: StoredCharacter, label: HistoryLabel, follows?: (before: Character) => boolean): boolean {
        const id = record.profile.id;
        const existing = this.characters[id];
        // Normalised through the model's own clone, so the comparison below and the record put in
        // place are the shape `toJSON` would produce - not whatever the caller happened to build.
        const after = Character.fromJSON(structuredClone(record) as StoredCharacter).toJSON() as StoredCharacter;
        if (!existing && this.opSink) {
            // A character created a moment ago and not back yet: this record replaces that one.
            const created = this.inFlight.base(id, undefined);
            if (created) {
                if (sameRecord(created, after)) {
                    return false;
                }
                if (this.handedToSink({ op: "update-character", characterId: id, character: after })) {
                    this.inFlight.note(id, after, { created: true });
                    return true;
                }
            }
        }
        if (!existing) {
            if (this.handedToSink({ op: "create-character", character: after })) {
                this.inFlight.note(id, after, { created: true });
                return true;
            }
            const index = this.characterOrder.length;
            this.registerCharacter(Character.fromJSON(after));
            this.markDirty();
            this.emitChange();
            this.getHistoryService().pushCommand(projectHistoryScope(), {
                label,
                undo: () => {
                    if (this.opSink) {
                        this.restoreRecordsThroughSink([{ id, expected: after, target: null }], "undo");
                        return;
                    }
                    const current = this.characters[id];
                    if (current) {
                        this.removeCharacter(id, current, undefined);
                    }
                },
                redo: () => {
                    if (this.opSink) {
                        this.restoreRecordsThroughSink([{ id, expected: null, target: after }], "redo");
                        return;
                    }
                    if (!this.characters[id]) {
                        this.registerCharacter(Character.fromJSON(after), index);
                        this.markDirty();
                        this.emitChange();
                    }
                },
            });
            return true;
        }
        const before = existing.toJSON() as StoredCharacter;
        if (this.opSink) {
            // Built on the record still on its way, when there is one: `after` was shaped on the
            // server's copy, which does not have the earlier edit yet.
            const base = this.inFlight.base(id, before) ?? before;
            const stated = base === before ? after : rebaseRecord(base, before, after);
            if (sameRecord(base, stated)) {
                return false;
            }
            if (this.handedToSink({ op: "update-character", characterId: id, character: stated })) {
                this.inFlight.note(id, stated);
                return true;
            }
        }
        if (JSON.stringify(before) === JSON.stringify(after)) {
            return false;
        }
        // The caller shaped `after` on a copy of the live record, so its stamps are the live ones but
        // where it dropped one on purpose - an override replaces its differential's entry, bake and
        // all, as the character editor writes it. The write lands as written; only the steps that
        // later restore a record keep the live stamps.
        this.adoptRecord(id, after, "as-written");
        this.settleOpenEdits(id, before);
        this.getHistoryService().pushCommand(projectHistoryScope(), {
            label,
            ...(follows ? { mergeKey: characterEditKey(id), mergeWindowMs: Number.POSITIVE_INFINITY, payload: { follows } } : {}),
            undo: () => this.opSink
                ? this.restoreRecordsThroughSink([{ id, expected: after, target: before }], "undo")
                : this.adoptRecord(id, before),
            redo: () => this.opSink
                ? this.restoreRecordsThroughSink([{ id, expected: before, target: after }], "redo")
                : this.adoptRecord(id, after),
        });
        return true;
    }

    /**
     * Several existing characters' records landed as ONE step of undo - a change the author made to the
     * whole cast in one gesture (a behaviour preset applied to every character) is taken back in one.
     *
     * The many-record form of {@link commitCharacterRecord}'s update arm: each record is normalised the
     * same way, unchanged ones are left out, and a record for a character that no longer exists is
     * skipped rather than created. Inside a live session each change goes to the sink as its own
     * operation and no step is pushed, as everywhere else. Returns how many characters changed.
     */
    public commitCharacterRecords(records: readonly StoredCharacter[], label: HistoryLabel): number {
        const changes: { id: string; before: StoredCharacter; after: StoredCharacter }[] = [];
        for (const record of records) {
            const id = record.profile.id;
            const existing = this.characters[id];
            if (!existing) {
                continue;
            }
            const after = Character.fromJSON(structuredClone(record) as StoredCharacter).toJSON() as StoredCharacter;
            const before = existing.toJSON() as StoredCharacter;
            if (JSON.stringify(before) !== JSON.stringify(after)) {
                changes.push({ id, before, after });
            }
        }
        if (changes.length === 0) {
            return 0;
        }
        if (this.opSink) {
            for (const change of changes) {
                const base = this.inFlight.base(change.id, change.before) ?? change.before;
                const stated = base === change.before ? change.after : rebaseRecord(base, change.before, change.after);
                if (this.handedToSink({ op: "update-character", characterId: change.id, character: stated })) {
                    this.inFlight.note(change.id, stated);
                }
            }
            return changes.length;
        }
        for (const change of changes) {
            this.adoptRecord(change.id, change.after, "as-written");
            this.settleOpenEdits(change.id, change.before);
        }
        this.getHistoryService().pushCommand(projectHistoryScope(), {
            label,
            undo: () => this.opSink
                ? this.restoreRecordsThroughSink(changes.map(change => ({ id: change.id, expected: change.after, target: change.before })), "undo")
                : changes.forEach(change => this.adoptRecord(change.id, change.before)),
            redo: () => this.opSink
                ? this.restoreRecordsThroughSink(changes.map(change => ({ id: change.id, expected: change.before, target: change.after })), "redo")
                : changes.forEach(change => this.adoptRecord(change.id, change.after)),
        });
        return changes.length;
    }

    /**
     * Leave one step of undo on the project stack for edits a caller has just made to a character in
     * place, through the setters the editor uses - together with whatever the same gesture did outside
     * the cast (`library`: the images a PSD import wrote over and the ones it brought in).
     *
     * The twin of {@link commitCharacterRecord} for a caller that could not build the record off to
     * one side first. `before` is the record as it stood when the gesture began; the step restores it
     * wholesale, which is exact for the same reason it is there.
     *
     * ⚠ **What redo brings back is the record as it was when undo ran, not as the gesture left it.**
     * The character editor's own edits leave no steps, so an author can go on editing after the
     * gesture; taking it back then also takes back those edits, and redo has to give them back too.
     * Read at undo time, the record is the honest "after" - the same rule a checkpoint follows.
     *
     * Undo writes the record before taking back the library's half, so no frame draws a layer whose
     * image has just been taken out of the library; when the library's half refuses (a file that could
     * not be kept aside), the record goes back to what it was and the step stays where it was. Redo
     * runs the other way round.
     *
     * Returns false, and lets `library` go, when no step is left: inside a live session, whose own
     * undo is the room's (the edits were handed to it as they were made), or when nothing changed.
     */
    public recordCharacterEdit(
        id: string,
        before: StoredCharacter,
        label: HistoryLabel,
        library?: { undo(): Promise<void>; redo(): Promise<void>; dispose(): void; isEmpty(): boolean },
    ): boolean {
        const character = this.characters[id];
        if (this.opSink || !character) {
            library?.dispose();
            return false;
        }
        const snapshot = () => structuredClone(character.toJSON()) as StoredCharacter;
        let after = snapshot();
        if (sameAuthoredRecord(before, after) && (!library || library.isEmpty())) {
            library?.dispose();
            return false;
        }
        const stored = structuredClone(before);
        this.settleOpenEdits(id, stored);
        return this.getHistoryService().pushCommand(projectHistoryScope(), {
            label,
            // Taken in only when it says it follows this edit. The two closures below need no change:
            // undo puts back the record from before the edit, redo the one that was live at the undo.
            mergeKey: characterEditKey(id),
            fold: incoming => {
                const follows = (incoming.payload as { follows?: (before: Character) => boolean } | undefined)?.follows;
                return follows?.(Character.fromJSON(structuredClone(stored))) ? "keep-label" : false;
            },
            undo: async () => {
                if (this.opSink) {
                    // The images the gesture wrote into the library are files on this machine with no
                    // way through the server from here; the record alone would draw layers whose
                    // images are not what it names.
                    if (library && !library.isEmpty()) {
                        refuseTeamStep(this.getContext(), "undo", "offline");
                    }
                    const live = this.characters[id] ? snapshot() : null;
                    this.restoreRecordsThroughSink([{ id, expected: live, target: stored }], "undo");
                    if (live) {
                        after = live;
                    }
                    return;
                }
                const live = this.characters[id] ? snapshot() : null;
                this.adoptRecord(id, stored);
                try {
                    await library?.undo();
                } catch (error) {
                    if (live) {
                        this.adoptRecord(id, live);
                    }
                    throw error;
                }
                if (live) {
                    after = live;
                }
            },
            redo: async () => {
                if (this.opSink) {
                    if (library && !library.isEmpty()) {
                        refuseTeamStep(this.getContext(), "redo", "offline");
                    }
                    this.restoreRecordsThroughSink([{ id, expected: stored, target: after }], "redo");
                    return;
                }
                await library?.redo();
                this.adoptRecord(id, after);
            },
            dispose: () => library?.dispose(),
        });
    }

    /**
     * Hear about each step this service is about to push for one character, with the record as it
     * stood before the step's own change - called after the change and before the push. For the editor
     * that records its edits a moment after they are made: what it has waiting that is not part of the
     * step is its to record first, and what is part of it is not to be recorded again. Returns the
     * disposer.
     */
    public onStep(id: string, listener: (before: StoredCharacter) => void): () => void {
        const listeners = this.stepListeners.get(id) ?? new Set<(before: StoredCharacter) => void>();
        listeners.add(listener);
        this.stepListeners.set(id, listeners);
        return () => {
            listeners.delete(listener);
        };
    }

    private settleOpenEdits(id: string, before: StoredCharacter): void {
        for (const listener of [...(this.stepListeners.get(id) ?? [])]) {
            listener(before);
        }
    }

    /**
     * Put a whole record onto the live character, and tell everyone holding it. What an undo step
     * restores.
     *
     * ⚠ **The avatars' `baked` stamps stay the live ones.** A stamp says which inputs the avatar file
     * on disk was rendered from, and a step does not put that file back - so restoring the stamp from
     * the record would vouch for a file that now shows something else. Seen after a PSD re-import:
     * the re-bake drew the new art, Ctrl+Z put the old pixels and the old stamp back, the stamp
     * matched the old pixels, and the dialog avatar went on showing the new art. Kept live, the stamp
     * no longer matches what the record draws, and the next bake renders it again.
     *
     * `"as-written"` is for the one write that is not a restore: a record just built from the live
     * one, landed by {@link commitCharacterRecord}.
     */
    private adoptRecord(id: string, record: StoredCharacter, stamps: "live" | "as-written" = "live"): void {
        const current = this.characters[id];
        if (!current) {
            return;
        }
        current.adopt(stamps === "live" ? withLiveAvatarStamps(record, current.toJSON() as StoredCharacter) : record);
        this.markDirty();
        this.emitChange();
        current.notifySubscribers();
    }

    /**
     * How many lines in the project speak as a bare name, so a rename can offer to carry them along.
     *
     * A separate question, asked before the rename, because a bare name is not this character: it is
     * text a row carries because nobody was bound to it. Renaming the character has no effect on
     * those rows and must not - "Alice" the character and "Alice" the typed name are two things, and
     * one of them belongs to lines the author may have meant to keep as they are.
     */
    public async countRowsSpeakingAs(speakerName: string): Promise<number> {
        const plan = await planSpeakerNameRows(this.getStoryService(), speakerName);
        return plan.reduce((total, entry) => total + entry.rows.length, 0);
    }

    /**
     * Rename a character, optionally carrying the lines that speak as their old name.
     *
     * The sweep is off by default and stays an offer: see {@link countRowsSpeakingAs} for why those
     * rows are not the character's. When it runs, both halves are one undo step, because the author
     * made one decision.
     *
     * Asynchronous only because finding those rows means reading every story document, including the
     * ones nobody has opened - the same reason {@link deleteCharacter} is.
     */
    public async renameCharacter(
        id: string,
        name: string,
        options?: { renameSpokenRows?: boolean; spokenRows?: CharacterSpeakerFallbackPlan },
    ): Promise<boolean> {
        const character = this.characters[id];
        if (!character) {
            return false;
        }
        const previousName = character.profile.getName();
        // `spokenRows` is the rename preview's answer: the rows the author left ticked, rather than
        // every row that speaks as the old name.
        const spokenRows = options?.spokenRows
            ?? (options?.renameSpokenRows ? await planSpeakerNameRows(this.getStoryService(), previousName) : []);
        const applyRename = (next: string, rowName: string) => {
            const current = this.characters[id];
            if (!current) {
                return;
            }
            current.profile.setName(next);
            applySpeakerNameRename(this.getStoryService(), spokenRows, rowName);
            this.markDirty();
            this.emitChange();
        };
        const before = structuredClone(character.toJSON()) as StoredCharacter;
        applyRename(name, name);
        this.settleOpenEdits(id, before);
        this.getHistoryService().pushCommand(projectHistoryScope(), {
            label: {
                key: "characters.history.renameCharacter" as TranslationKey,
                params: { name },
            },
            undo: () => applyRename(previousName, previousName),
            redo: () => applyRename(name, name),
        });
        return true;
    }

    /**
     * Remove a character, and leave a way back.
     *
     * Asynchronous because of the one part that cannot be reconstructed: the baked avatar is a file,
     * and it has to be read *before* it is deleted. Everything else about a character is in the store
     * and is a plain object.
     *
     * The bytes ride in the undo entry rather than going to a trash folder. That is the right trade
     * *here* and would not be for an asset: a baked avatar is a 256px PNG, and the depth bound on the
     * stack already caps how many can be held. An asset can be a 200 MB video, which is why the
     * asset case (still open) needs somewhere on disk to put it.
     *
     * The dialogue lines this character spoke come along, in the one direction that loses nothing:
     * each keeps speaking, under this character's name, as a bare `speakerName`
     * (`characterSpeakerFallback`). A player reads the line exactly as before, and the author can bind
     * it to another character afterwards. Left as they were, those rows would hold an id that resolves
     * to nothing and the compiler would render them as "Unknown".
     *
     * Character *stage* rows are deliberately untouched: they have no bare-name arm, so they keep the
     * id and the project lint reports them.
     *
     * Both halves ride in one history entry, because they are one gesture. This service owns that
     * entry - only it can reconstruct the record, the cast position and the avatar's bytes - so it is
     * also the thing that drives the story sweep, rather than each caller of this method remembering
     * to.
     */
    public async deleteCharacter(id: string): Promise<boolean> {
        const character = this.characters[id];
        if (!character) {
            return false;
        }
        if (this.handedToSink({ op: "delete-character", characterId: id })) {
            // ⚠ **The sweep below does not run here, and that is the point.** Deleting a character
            // rewrites every dialogue row in the PROJECT that it speaks, across every story document,
            // and inside a session each machine derives those rows for itself from the one effect -
            // see `characterSweepLive`. Running it here as well would write the same rows twice on
            // this machine and once everywhere else.
            //
            // Nor is a history entry pushed. Inside a session undo is sending the inverse of one's own
            // operation, and an entry here would offer a second undo that writes straight to this
            // machine's store - a local edit no effect carries.
            return true;
        }

        const stored = character.toJSON();
        const index = this.characterOrder.indexOf(id);
        const thumbnailId = character.profile.getThumbnail() ?? undefined;
        const thumbnailBytes = thumbnailId ? await this.readServiceFile(thumbnailId) : null;
        const speakerName = stored.profile.name;
        // Settled while the character still exists, because the rows are found by the id that is about
        // to stop resolving. Both directions of the entry below work from this one list.
        const spokenRows = await planCharacterSpeakerFallback(this.getStoryService(), id);

        this.settleOpenEdits(id, stored as StoredCharacter);
        this.removeCharacter(id, character, thumbnailId);
        applyCharacterSpeakerFallback(this.getStoryService(), spokenRows, speakerName);

        this.getHistoryService().pushCommand(projectHistoryScope(), {
            label: {
                key: "characters.history.deleteCharacter" as TranslationKey,
                params: { name: stored.profile.name },
            },
            undo: async () => {
                if (this.opSink) {
                    // The record through the server; the rows that spoke it go back the same way,
                    // through the story service's own writes. The avatar file travels whole.
                    this.restoreRecordsThroughSink([{ id, expected: null, target: stored }], "undo");
                    if (thumbnailId && thumbnailBytes) {
                        await this.getServiceAssetsService().restoreFile(
                            thumbnailId,
                            thumbnailBytes,
                            storeWrite("workspace.shell.save.stores.characters", "notRetried"),
                        );
                    }
                    revertCharacterSpeakerFallback(this.getStoryService(), spokenRows, id, speakerName);
                    return;
                }
                if (thumbnailId && thumbnailBytes) {
                    await this.getServiceAssetsService().restoreFile(
                        thumbnailId,
                        thumbnailBytes,
                        storeWrite("workspace.shell.save.stores.characters", "notRetried"),
                    );
                }
                const restored = Character.fromJSON(stored);
                this.registerCharacter(restored, index >= 0 ? index : undefined);
                this.markDirty();
                this.emitChange();
                // After the character is back, so the rows are pointed at something that resolves.
                revertCharacterSpeakerFallback(this.getStoryService(), spokenRows, id, speakerName);
            },
            redo: () => {
                if (this.opSink) {
                    // Every machine rewrites the rows from the one deletion; see `deleteCharacter`.
                    this.restoreRecordsThroughSink([{ id, expected: stored, target: null }], "redo");
                    return;
                }
                const current = this.characters[id];
                if (!current) {
                    return;
                }
                this.removeCharacter(id, current, thumbnailId);
                applyCharacterSpeakerFallback(this.getStoryService(), spokenRows, speakerName);
            },
        });

        return true;
    }

    /**
     * Take a step over character records through the server: a step recorded while a team project
     * was offline, taken after it reconnected. Its own writes (`adoptRecord`, `registerCharacter`,
     * `removeCharacter`) would land on this machine alone, so each record goes as the operation the
     * cast's mutators send - and only while every one of them still reads as the step left it
     * (`expected`; null for "not there"). Somebody's change since refuses the whole step.
     */
    private restoreRecordsThroughSink(
        changes: readonly { id: string; expected: StoredCharacter | null; target: StoredCharacter | null }[],
        direction: "undo" | "redo",
    ): void {
        for (const { id, expected } of changes) {
            const live = this.characters[id]?.toJSON() as StoredCharacter | undefined;
            // The avatars' stamps are the live ones whatever the record says (see `adoptRecord`).
            const comparable = live && expected ? withLiveAvatarStamps(expected, live) : expected;
            if (!sameRecord(live ?? null, comparable)) {
                refuseTeamStep(this.getContext(), direction, live || !expected ? "changed" : "gone");
            }
        }
        for (const { id, target } of changes) {
            const live = this.characters[id]?.toJSON() as StoredCharacter | undefined;
            if (target === null) {
                this.handedToSink({ op: "delete-character", characterId: id });
            } else if (!live) {
                this.handedToSink({ op: "create-character", character: structuredClone(target) });
            } else {
                this.handedToSink({ op: "update-character", characterId: id, character: withLiveAvatarStamps(target, live) });
            }
        }
    }

    /** The deletion itself, so undo's `redo` and the original call cannot drift apart. */
    private removeCharacter(id: string, character: Character, thumbnailId: string | undefined): void {
        if (thumbnailId) {
            void this.getServiceAssetsService().deleteFile(thumbnailId);
        }

        delete this.characters[id];
        const index = this.characterOrder.indexOf(id);
        if (index !== -1) {
            this.characterOrder.splice(index, 1);
        }

        this.markDirty();
        this.emitChange();
    }

    /** The avatar's bytes, or null when there is nothing to read - a missing file is not fatal here. */
    private async readServiceFile(fileId: string): Promise<Uint8Array | null> {
        try {
            const result = await this.getServiceAssetsService().readRaw(fileId);
            return result.ok ? result.data : null;
        } catch {
            return null;
        }
    }

    public listGroups(): CharacterGroup[] {
        return Object.values(this.groups).sort((a, b) => a.createdAt - b.createdAt);
    }

    public getGroup(id: string): CharacterGroup | undefined {
        return ownEntry(this.groups, id);
    }

    public createGroup(name: string): CharacterGroup {
        const now = Date.now();
        const group: CharacterGroup = {
            id: this.getUuidService().generate(),
            name,
            createdAt: now,
            updatedAt: now,
        };
        // The timestamps travel inside the operation rather than being stamped by each applier, which
        // is what lets the cast digest hash them: every machine writes the numbers this one minted.
        if (this.handedToSink({ op: "set-character-group", groupId: group.id, group })) {
            return group;
        }
        this.registerGroup(group);
        this.markDirty();
        this.emitChange();
        void this.flush();
        return group;
    }

    public renameGroup(id: string, name: string): boolean {
        const group = this.groups[id];
        if (!group) {
            return false;
        }
        const renamed: CharacterGroup = { ...group, name, updatedAt: Date.now() };
        if (this.handedToSink({ op: "set-character-group", groupId: id, group: renamed })) {
            return true;
        }
        group.name = renamed.name;
        group.updatedAt = renamed.updatedAt;
        this.markDirty();
        this.emitChange();
        void this.flush();
        return true;
    }

    /**
     * Remove a group, and leave a way back.
     *
     * The group record is not the whole of what is lost: every character in it is moved out, and
     * which characters those were is not recoverable from the group afterwards. So the entry carries
     * the membership as well - undoing has to put the cast back where it was, not just re-create an
     * empty group with the same name.
     */
    public async deleteGroup(id: string): Promise<boolean> {
        const group = this.groups[id];
        if (!group) {
            return false;
        }
        const memberIds = this.listCharactersByGroup(id).map(character => character.profile.getId());
        const stored: CharacterGroup = { ...group };

        // Handed over before the history entry below is pushed, not after. Inside a session undo is
        // sending the inverse of one's own operation, and an entry here would offer a second undo
        // that writes straight to this machine's store - a local edit no effect carries, which is the
        // divergence the whole design is built to make impossible.
        if (this.handedToSink({ op: "delete-character-group", groupId: id })) {
            return true;
        }
        const membersBefore = memberIds.map(memberId => structuredClone(this.characters[memberId].toJSON()) as StoredCharacter);
        this.removeGroup(id, memberIds);
        membersBefore.forEach(before => this.settleOpenEdits(before.profile.id, before));

        this.getHistoryService().pushCommand(projectHistoryScope(), {
            label: {
                key: "characters.history.deleteGroup" as TranslationKey,
                params: { name: stored.name },
            },
            undo: () => {
                if (this.opSink) {
                    if (this.groups[id]) {
                        refuseTeamStep(this.getContext(), "undo", "changed");
                    }
                    this.handedToSink({ op: "set-character-group", groupId: id, group: { ...stored }, members: memberIds });
                    return;
                }
                this.registerGroup({ ...stored });
                for (const memberId of memberIds) {
                    this.characters[memberId]?.profile.setGroupId(id);
                }
                this.markDirty();
                this.emitChange();
                void this.flush();
            },
            redo: () => {
                if (this.opSink) {
                    if (!sameRecord(this.groups[id], stored)) {
                        refuseTeamStep(this.getContext(), "redo", this.groups[id] ? "changed" : "gone");
                    }
                    this.handedToSink({ op: "delete-character-group", groupId: id });
                    return;
                }
                this.removeGroup(id, memberIds);
            },
        });
        return true;
    }

    private removeGroup(id: string, memberIds: readonly string[]): void {
        for (const memberId of memberIds) {
            const character = this.characters[memberId];
            if (character?.profile.getGroupId() === id) {
                character.profile.setGroupId(undefined);
            }
        }
        delete this.groups[id];
        this.markDirty();
        this.emitChange();
        void this.flush();
    }

    public assignCharacterToGroup(characterId: string, groupId?: string): boolean {
        const character = this.characters[characterId];
        if (!character) {
            return false;
        }
        if (groupId && !this.groups[groupId]) {
            return false;
        }
        character.profile.setGroupId(groupId);
        this.markDirty();
        this.emitChange();
        return true;
    }

    public listCharactersByGroup(groupId?: string): Character[] {
        return this.listCharacter().filter(character => character.profile.getGroupId() === groupId);
    }

    public isDirty(): boolean {
        return this.dirty;
    }

    /**
     * Register work that has to land on the cast before a flush writes it out, and return the
     * deregistration.
     *
     * A flush is what Dev Mode, Preview and a closing window wait on before they read the project
     * from disk. Something derived from the cast that runs a moment after an edit - the dialog
     * avatars, baked once the author stops changing a pose - would otherwise miss a launch that
     * follows the edit straight away, and the game would show the line without the avatar the editor
     * already shows. `run` does the owed work now (and nothing when nothing is owed).
     */
    public registerPendingDerivedWork(run: () => Promise<void>): () => void {
        this.pendingDerivedWork.add(run);
        return () => {
            this.pendingDerivedWork.delete(run);
        };
    }

    public async flushPendingChanges(): Promise<void> {
        // First, so whatever it records on the characters goes out with this write. One that fails
        // must not stop the cast itself from being saved.
        for (const run of [...this.pendingDerivedWork]) {
            try {
                await run();
            } catch (error) {
                console.warn("[characters] derived work before a flush failed:", error);
            }
        }
        if (this.saveTimer) {
            clearTimeout(this.saveTimer);
            this.saveTimer = null;
        }
        await this.flush();
    }

    /**
     * Throw away the cast held in memory and read the character store back off the disk.
     *
     * A participant of `WorkspaceReloadService`. This service does not use the shared
     * {@link DebouncedSaver}, so the reload orchestrator cannot drop its debt for it - the 300ms
     * timer and the dirty flag are cleared here, before the read, because a character created while
     * writes were refused must not ride the next save to disk.
     *
     * {@link loadCharacters} merges rather than replaces (it is only ever called on a fresh service),
     * so the reset is this method's job: without it a character deleted on disk would come back, and
     * its asset locks would be held twice.
     */
    public async reloadFromDisk(): Promise<void> {
        if (this.saveTimer) {
            clearTimeout(this.saveTimer);
            this.saveTimer = null;
        }
        this.dirty = false;

        // Read before dropping anything: a store that cannot be read leaves the cast as it was.
        const result = await loadDocument(charactersSpec, this.storage(), charactersSpec.pathFor());
        if (result.status === "corrupt" && !this.newerStudioStore(result.error)) {
            this.reportUnreadable(result.error);
            return;
        }

        for (const id of [...this.characterOrder]) {
            delete this.characters[id];
        }
        this.characterOrder.length = 0;
        for (const id of Object.keys(this.groups)) {
            delete this.groups[id];
        }

        this.applyLoadResult(result);
        this.emitChange();
    }

    private async loadCharacters(): Promise<void> {
        this.applyLoadResult(await loadDocument(charactersSpec, this.storage(), charactersSpec.pathFor()));
    }

    /**
     * Register everything a load produced. Shared by the first load and by a working-tree reload.
     *
     * `missing` deliberately writes nothing. A project with no cast yet must not get a
     * `character.json` merely for being opened - that would be a commit in every fresh project's
     * first change list, describing nothing the author did.
     */
    private applyLoadResult(result: Awaited<ReturnType<typeof loadDocument<CharacterStoreDocument>>>): void {
        // Cleared before the branch rather than inside it: these services are singletons that re-init
        // on a project switch, and a latch left set by the previous project would make the next
        // one's first save refuse.
        this.unreadable = null;
        this.storeFromNewerStudio = false;

        if (result.status === "missing") {
            return;
        }
        if (result.status === "corrupt") {
            // A store from a newer Studio is a document this build cannot represent, so the spec
            // refuses it - but it is not damaged, and the author's cast is still worth showing. The
            // original bytes travel on the error (which is what `DocumentCorruptError.text` is for),
            // so reading them here costs no second trip to disk.
            const newer = this.newerStudioStore(result.error);
            if (!newer) {
                this.reportUnreadable(result.error);
                return;
            }
            this.storeFromNewerStudio = true;
            this.getContext().services.get<UIService>(Services.UI).showError(
                `This project's characters were saved by a newer version of NarraLeaf Studio `
                + `(store version ${newer.version}, this version reads ${CHARACTER_STORE_VERSION}). `
                + `They are shown read-only and no character change will be saved. Update Studio to edit them.`,
            );
            this.registerStore(newer.characters, newer.groups);
            return;
        }

        // The migration ran inside `spec.parse`, which is why there is no migrate call here any
        // more. `normalized` is what it left behind: false means the bytes on disk are not what
        // saving this document would write - an older schema, or the pre-canonical layout the store
        // was written in before it was a document - so the file is due a rewrite, which is exactly
        // what the dirty flag asks for.
        if (!result.normalized) {
            this.markDirty();
        }
        this.registerStore(result.document.characters, result.document.groups);
    }

    /** Take a parsed store into memory: groups first, then the cast. */
    private registerStore(characters: readonly StoredCharacter[] | undefined, groups: Record<string, CharacterGroup> | undefined): void {
        if (groups) {
            Object.values(groups).forEach(group => this.registerGroup(group));
        }
        for (const config of characters ?? []) {
            const character = Character.fromJSON(config);
            this.registerCharacter(character);
        }
    }

    /**
     * The store behind a rejected parse, if the only thing wrong with it is that it is from the
     * future.
     *
     * The spec has to refuse such a store - `migrateCharacterStore` reads a kind it does not
     * recognise as the pre-rework model and replaces the character with an empty preset, so it must
     * not run - but refusing is not the same as the file being damaged, and an author whose cast is
     * merely newer should still see it. Anything this cannot re-read is a genuinely corrupt file and
     * comes back null.
     */
    private newerStudioStore(error: DocumentCorruptError): CharacterStoreDocument | null {
        try {
            const parsed = JSON.parse(error.text) as CharacterStoreDocument | null;
            return parsed && isNewerCharacterStore(parsed.version) ? parsed : null;
        } catch {
            return null;
        }
    }

    private reportUnreadable(error: DocumentCorruptError): void {
        this.unreadable = error;
        // The dialog below says the cast could not be read and stops there, which is the right
        // amount for a modal. `reason` plus the original bytes' parse failure is the amount a
        // recovery session needs, so the same event goes to the log in full.
        reportWorkspaceAnomaly({
            source: "characters",
            operationKey: "workspace.recovery.operations.charactersRead",
            path: charactersSpec.pathFor(),
            error,
            severity: "degraded",
        });
        this.getContext().services.get<UIService>(Services.UI).showError(
            `This project's characters could not be read (${error.reason}). `
            + `A copy of the file has been set aside and nothing will be saved over it.`,
        );
    }

    /**
     * `index` puts a character back where it was, for undo. Appending instead would restore the cast
     * but silently reorder the panel, which is a second edit the author did not ask for.
     */
    private registerCharacter(character: Character, index?: number): void {
        const id = character.profile.getId();
        this.characters[id] = character;
        if (!this.characterOrder.includes(id)) {
            if (index === undefined || index > this.characterOrder.length) {
                this.characterOrder.push(id);
            } else {
                this.characterOrder.splice(index, 0, id);
            }
        }
        character.setOnChange(() => {
            if (this.interceptChange(id, character)) {
                return;
            }
            this.markDirty();
            this.emitChange();
        });
    }

    /* --------------------------------------------------------------- the live-session seam */

    /**
     * Send cast edits somewhere else, or take them back. Null restores the ordinary behaviour exactly.
     *
     * Installing one takes a snapshot of every record, because the first interception has to have
     * something to put back; removing one drops them, because outside a session they are a second
     * copy of the cast maintained for nobody.
     */
    public setOperationSink(sink: CharacterOpSink | null): void {
        this.opSink = sink;
        this.lastKnown.clear();
        this.inFlight.clear();
        if (!sink) {
            return;
        }
        for (const id of this.characterOrder) {
            const character = this.characters[id];
            if (character) {
                this.lastKnown.set(id, character.toJSON());
            }
        }
    }

    /** The cast as a live session reads it: records by id, the order, and the groups. */
    public castView(): LiveCastView {
        const characters: Record<string, StoredCharacter> = {};
        for (const id of this.characterOrder) {
            const character = this.characters[id];
            if (character) {
                characters[id] = character.toJSON();
            }
        }
        return { characters, order: [...this.characterOrder], groups: this.groups };
    }

    /**
     * Apply one operation to the store, **without consulting the sink**.
     *
     * The other side of the seam: what a live session calls when an effect arrives and the panel is
     * finally allowed to move. Everything it does goes through the same registration, locking and
     * dirty-marking an ordinary edit does - a store that changed without them is a cast the panel
     * never redraws and the disk never receives - and {@link applying} is what stops the setters it
     * uses from handing the change straight back as a second operation.
     *
     * **Nothing here enters this author's undo stack.** An effect is somebody's edit landing on this
     * machine, and an undo that offered to take it back would be offering to delete a stranger's
     * character. Inside a session, undo is sending the inverse of one's own last operation instead.
     */
    public applyLiveOp(op: LiveCharacterOp): readonly LiveDigestScope[] {
        let touched: readonly LiveDigestScope[] = [];
        this.applying = true;
        try {
            this.getHistoryService().withoutRecording(() => {
                touched = this.applyOperation(op);
            });
        } finally {
            this.applying = false;
        }
        this.markDirty();
        this.emitChange();
        return touched;
    }

    private applyOperation(op: LiveCharacterOp): readonly LiveDigestScope[] {
        switch (op.op) {
            case "create-character": {
                const record = structuredClone(op.character) as StoredCharacter;
                if (isForbiddenRecordKey(record.profile.id)) {
                    // The cast is kept by id, and nothing is filed under this one - here or in the
                    // Team server's applier. See `recordKeys.ts`.
                    return [];
                }
                const existing = ownEntry(this.characters, record.profile.id);
                if (existing) {
                    // A creation for a record already here is this machine's own operation coming
                    // back, or a retry the receipts did not cover. Adopting rather than registering a
                    // second object keeps the panels' subscriptions alive and cannot produce two
                    // members under one id.
                    existing.adopt(record);
                } else {
                    const character = Character.fromJSON(record);
                    this.registerCharacter(character);
                }
                this.lastKnown.set(record.profile.id, record);
                // Present only on the creation that undoes a deletion, and it carries the rows rather
                // than finding them: they hold a bare name now, and a name is not an identifier.
                return op.rebind ? rebindRows(this.getStoryService(), op.rebind, record.profile.id) : [];
            }

            case "update-character": {
                const character = ownEntry(this.characters, op.characterId);
                if (!character) {
                    // The host refuses an update naming a record it cannot find, so reaching this is
                    // this machine having missed the creation. Silently creating the record would
                    // hide that; the digest on the next effect is what reports it.
                    return [];
                }
                const record = structuredClone(op.character) as StoredCharacter;
                character.adopt(record);
                this.lastKnown.set(op.characterId, record);
                return [];
            }

            case "delete-character": {
                const character = ownEntry(this.characters, op.characterId);
                if (!character) {
                    // The host refuses a deletion naming a record it cannot find, so reaching this is
                    // this machine having missed the creation. The digest reports it.
                    return [];
                }
                // The name is read before the record goes, because it is what every line the character
                // spoke falls back to - and the whole point of the sweep is that a player reads those
                // lines exactly as before.
                const speakerName = character.profile.getName();
                this.removeCharacter(op.characterId, character, character.profile.getThumbnail() ?? undefined);
                this.lastKnown.delete(op.characterId);
                return sweepSpeakerName(this.getStoryService(), op.characterId, speakerName);
            }

            case "set-character-group": {
                if (isForbiddenRecordKey(op.groupId) || isForbiddenRecordKey(op.group.id)) {
                    // Refused whole, as the Team server's applier refuses it: the group is kept by
                    // id, and its members would otherwise be filed under a group that is not there.
                    return [];
                }
                this.registerGroup({ ...op.group });
                if (op.members) {
                    // Present only when the membership is part of the same gesture, which is what
                    // putting a deleted group back is. Every named member that is still here joins;
                    // one that has gone since is dropped rather than refused, because the group is
                    // still the group it was minus somebody nobody has.
                    for (const memberId of op.members) {
                        ownEntry(this.characters, memberId)?.profile.setGroupId(op.groupId);
                    }
                }
                this.refreshLastKnown();
                return [];
            }

            case "delete-character-group": {
                for (const character of this.listCharacter()) {
                    if (character.profile.getGroupId() === op.groupId) {
                        character.profile.setGroupId(undefined);
                    }
                }
                delete this.groups[op.groupId];
                this.refreshLastKnown();
                return [];
            }

            default: {
                // The vocabulary is exhaustive here and this is what says so. The callback returns
                // void, so a verb nobody applied would be a SILENT no-op: the effect lands on every
                // other machine in the room and does nothing on this one, which the digest catches
                // one message too late.
                const unapplied: never = op;
                throw new Error(`No applier for live cast operation: ${JSON.stringify(unapplied)}`);
            }
        }
    }

    /**
     * Hand one operation to the sink, if there is one that wants it.
     *
     * The single place the cast's own mutators ask, so "is this edit somebody else's to make" has one
     * answer and one spelling. Never asked while {@link applying}: an arriving effect writes through
     * the same setters, and handing that back would send the room a second copy of its own edit.
     */
    private handedToSink(op: LiveCharacterOp): boolean {
        return !this.applying && this.opSink !== null && this.opSink.handle(op);
    }

    /**
     * Turn a mutated record into an operation and put the record back.
     *
     * The interception the eighty setters need, and the whole of why it is safe: `Character` calls
     * this before it notifies any of its own subscribers, so the mutated state is never rendered.
     * What the panel shows next is the previous record - the row does not move until the effect
     * arrives - which is the same behaviour a story row has, reached a different way.
     *
     * Returns true when the change has been handed over and must not be saved.
     */
    private interceptChange(id: string, character: Character): boolean {
        const previous = this.lastKnown.get(id);
        // The setter ran on the server's copy; a record still on its way gets this edit laid over it.
        const edited = character.toJSON() as StoredCharacter;
        const base = previous ? this.inFlight.base(id, previous) : undefined;
        const next = base && previous && base !== previous ? rebaseRecord(base, previous, edited) : edited;
        if (!this.handedToSink({ op: "update-character", characterId: id, character: next })) {
            if (this.opSink) {
                // Declined - not this sink's document - so the edit stands and becomes the baseline
                // the next interception measures against.
                this.lastKnown.set(id, edited);
            }
            return false;
        }
        this.inFlight.note(id, next);
        if (previous) {
            character.adopt(previous);
        }
        return true;
    }

    /** Whether an edit this window stated for `id` has not come back from the server yet. */
    public isCharacterInFlight(id: string): boolean {
        const current = this.characters[id];
        return this.inFlight.isInFlight(id, current ? current.toJSON() as StoredCharacter : undefined);
    }

    /** Re-read every record, after an operation that could have touched more than one of them. */
    private refreshLastKnown(): void {
        if (!this.opSink) {
            return;
        }
        for (const id of this.characterOrder) {
            const character = this.characters[id];
            if (character) {
                this.lastKnown.set(id, character.toJSON());
            }
        }
    }

    private markDirty(): void {
        this.dirty = true;
        if (this.saveTimer) {
            return;
        }
        this.saveTimer = setTimeout(() => {
            this.saveTimer = null;
            void this.flush();
        }, 300);
    }

    /**
     * Subscribe to service-level changes (character/profile/group updates).
     */
    public subscribe(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    private emitChange(): void {
        this.listeners.forEach(listener => listener());
    }

    private async flush(): Promise<void> {
        if (!this.dirty) return;
        // Writing here would serialize what this build understood and drop what it did not. Refusing
        // costs the author their unsaved edit; writing costs them the characters they made in the
        // newer Studio, so the trade is not close.
        if (this.storeFromNewerStudio) return;
        if (this.unreadable) {
            // Same trade, different cause: the file is there and we could not read it, so the cast in
            // memory is empty and writing it would replace their work with nothing. The path and the
            // parser's reason are for the log; the author is told what is and is not happening.
            console.warn(`[characters] refusing to write ${this.unreadable.path}: ${this.unreadable.reason}`);
            this.getContext().services.get<UIService>(Services.UI).showError(
                translate("workspace.shell.save.refusedUnreadable", {
                    name: translate("workspace.shell.save.stores.characters"),
                }),
            );
            return;
        }
        const payload: CharacterStoreDocument = {
            version: CHARACTER_STORE_VERSION,
            characters: this.characterOrder
                .map(id => this.characters[id])
                .filter((c): c is Character => Boolean(c))
                .map(c => c.toJSON()),
            groups: { ...this.groups },
        };
        try {
            await saveDocument(charactersSpec, this.storage(), charactersSpec.pathFor(), payload);
        } catch (error) {
            // Two failures land here and they are not the same. A write failure is an I/O problem,
            // and the save-status surface has already said so - "Could not save the characters",
            // with what the disk said and that the change was not saved - so saying it again here
            // would only add the path and the system's English. A `CanonicalJsonError` means
            // something in the cast cannot be written as JSON at all - an `undefined` property,
            // which `JSON.stringify` used to drop without a word. The message names the JSON path,
            // which is what makes that kind fixable.
            if (error instanceof DocumentWriteError) {
                return;
            }
            const uiService = this.getContext().services.get<UIService>(Services.UI);
            uiService.showError("Failed to persist characters: " + (error instanceof Error ? error.message : String(error)));
            return;
        }
        this.dirty = false;
    }

    private storage(): DocumentStorage {
        return createProjectDocumentStorage(this.getContext(), storeWrite("workspace.shell.save.stores.characters", "notRetried"));
    }

    private getServiceAssetsService(): ServiceAssetsService {
        return this.getContext().services.get<ServiceAssetsService>(Services.ServiceAssets);
    }

    private getHistoryService(): HistoryService {
        return this.getContext().services.get<HistoryService>(Services.History);
    }

    private getUuidService(): UuidService {
        return this.getContext().services.get<UuidService>(Services.Uuid);
    }

    /**
     * Resolved per call rather than at init: the cast is readable long before any story document is,
     * and the only thing that needs the story library here is a deletion.
     */
    private getStoryService(): StoryService {
        return this.getContext().services.get<StoryService>(Services.Story);
    }

    private registerGroup(group: CharacterGroup): void {
        this.groups[group.id] = group;
    }
}
