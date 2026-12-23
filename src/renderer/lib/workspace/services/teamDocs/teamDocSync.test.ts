import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { opClaimKeys, type LiveStoryOp } from "@shared/live/ops";
import type { StoryBlock, StoryDocument } from "@shared/types/story";
import { applyStoryOpToDocument } from "@shared/story/applyStoryOp";
import { createEmptyStoryDocument } from "@shared/story/storyModel";
import type { TeamDocHandler } from "./teamDocWiring";
import { TeamDocSync, type TeamDocNotice, type TeamDocPorts, type TeamDocState } from "./teamDocSync";
import type { TeamFileContent } from "@shared/authority/project";
import type { TeamFilePorts } from "./teamFileSync";
import { KERNEL_VERSION } from "@shared/authority/kernel";
import { HistoryService } from "../history/HistoryService";
import { projectHistoryScope, storySceneHistoryScope } from "../history/historyScopes";
import { TeamUndo } from "./teamUndo";
import { applyDictionaryOpToDocument, applyProjectOp, projectDocumentPath, projectOpClaimKeys, type ProjectOp } from "@shared/authority/project";
import { TEAM_DOC_INTENT_LIMIT } from "@shared/types/team";
import type { LiveDictionaryOp, LiveDocument } from "@shared/live/ops";
import type { ProjectDictionaryDocument } from "@shared/types/dictionary";
import { foldPath } from "@shared/vcs/workingSet";

const STORY = "00000000-0000-4000-8000-000000000001";
const NOW = "2026-11-14T00:00:00.000Z";
const DICTIONARY = "editor/dictionary.json";
const BASE_PATH = `editor/story/stories/${STORY}/storydoc.json`;

function fresh(): StoryDocument {
    let next = 100;
    return createEmptyStoryDocument({
        id: STORY,
        name: "Story",
        now: NOW,
        generateId: () => `00000000-0000-4000-8000-${(++next).toString(16).padStart(12, "0")}`,
    });
}
const SCENE = fresh().chapters[0].sceneIds[0];

function row(id: string, value: string): StoryBlock {
    return {
        id,
        kind: "nodeAction",
        parentId: null,
        childrenIds: [],
        payload: { action: "narration", text: { textId: `t-${id}`, role: "narration", value } },
    } as StoryBlock;
}

type Listener = (payload: unknown) => void;

/** A Team server in miniature: one story, a log, row claims for offline conflicts, a topic. */
class FakeServer {
    document = fresh();
    readonly log: Array<{ seq: number; clientId: string; by: string; document: unknown; op: LiveStoryOp; at: string }> = [];
    readonly written = new Map<string, number>();
    /** The last saved version: the seq it stands at and its files. This server saves one only on a restore. */
    base = { seq: 0, revision: "r0", files: new Map([[BASE_PATH, JSON.stringify(fresh(), null, 2)]]) };
    /** A whole file sent from before this collides with the restore that replaced everything. */
    floor = 0;
    /** `doc.base` cannot be read. */
    baseUnreadable = false;
    readonly listeners = new Set<Listener>();
    /** Drop topic deliveries, to make a window find a gap. */
    deaf = false;
    prunedThrough = 0;
    /** Whole files, as text, and the seq that last wrote each. */
    readonly files = new Map<string, string>();
    readonly fileWritten = new Map<string, number>();
    lastFileContent: TeamFileContent | null = null;
    /** Files only the last saved version has: an asset's bytes, once a version holds them. */
    readonly saved = new Map<string, string>();
    /** What every transfer offered holds, by its id; and the files this server holds as one. */
    readonly blobs = new Map<string, string>();
    readonly heldAs = new Map<string, { transferId: string; digest: string; size: number }>();
    /** The kernel this server runs, and what its `doc.head` says (an older server says nothing). */
    kernel = KERNEL_VERSION;
    headSays: "agreement" | "nothing" = "agreement";
    /** The link sessions that agreed this server's kernel. Per connection, as on the real server. */
    readonly agreed = new Set<string>();
    /** Every method asked, with the session it came in on. */
    readonly asked: Array<{ method: string; link: string | undefined }> = [];
    /**
     * Turn an intent away before it is looked at, as the real server does for a role that does not
     * edit, a record somebody holds, or a request it cannot read. Null lets it through.
     */
    turnAway: ((params: Record<string, unknown>) => { code: string; detail: string } | null) | null = null;
    /** Refuse the next story intent with this reason, once. */
    refuseNext: string | null = null;
    /**
     * Keep one effect per intent id, as the real server does (`doc_effects_once`): an id it already
     * applied is answered with that effect. Off by default - windows of the same name started in the
     * same millisecond would mint the same ids here, which the real windows' UUIDs never do.
     */
    oncePerId = false;
    /** The id of every intent asked, in order. */
    readonly intentIds: string[] = [];
    /**
     * Refuse a file put at a second spelling of one this project has, as the server does: before the
     * edit is looked at, with the code `conflict`. Off, this is a server from before it asked.
     */
    oneSpelling = false;
    /** Every file put turned away for its spelling. */
    readonly respellingsRefused: string[] = [];
    /**
     * Paths this project has that no window here is told of as a whole file: a document, an asset's
     * content, a file a teammate put a moment ago. The server compares a new file's path with all
     * of them.
     */
    readonly alsoHolds = new Set<string>();
    /** Every file put turned away because its path is a folder of the project, or under a file of it. */
    readonly foldersRefused: string[] = [];
    /** The path of every file put asked, refused or not, in order. */
    readonly putsAsked: string[] = [];
    /**
     * Accounts whose role here does not edit: `doc.head` tells them so, and every edit they send is
     * turned away before it is looked at, as the real server does.
     */
    readonly reviewers = new Set<string>();

    /**
     * Answer one call. `link` is the connection it came in on; a test speaking as another author
     * straight to the server leaves it out and is not held to an agreement.
     */
    call(by: string, method: string, params: Record<string, unknown>, link?: string): { ok: true; value: unknown } | { ok: false; problem: { detail: string; code: string } } {
        this.asked.push({ method, link });
        if (link !== undefined && method !== "doc.head" && this.headSays === "agreement" && !this.agreed.has(link)) {
            return { ok: false, problem: { detail: "this connection has not agreed a kernel", code: "refused" } };
        }
        switch (method) {
            case "doc.head": {
                const head = { seq: this.log.length, mayEdit: !this.reviewers.has(by), prunedThrough: this.prunedThrough };
                if (this.headSays === "nothing") return { ok: true, value: head };
                if (link !== undefined) this.agreed.delete(link);
                if (params.kernel === undefined) return { ok: false, problem: { detail: `this server runs Studio kernel ${this.kernel}`, code: "refused" } };
                if (params.kernel !== this.kernel) return { ok: true, value: { ...head, kernel: this.kernel, compatible: false, session: link } };
                if (link !== undefined) this.agreed.add(link);
                return { ok: true, value: { ...head, kernel: this.kernel, compatible: true, session: link } };
            }
            case "doc.base": {
                if (this.baseUnreadable) return { ok: false, problem: { detail: "the version could not be read", code: "internal" } };
                const { seq, revision, files } = this.base;
                if (params.path === undefined) {
                    return { ok: true, value: { seq, revision, files: [...files].map(([path, text]) => ({ path, size: text.length })) } };
                }
                const path = params.path as string;
                const bytes = new TextEncoder().encode(files.get(path));
                const offset = (params.offset as number) ?? 0;
                // Small chunks, so a file comes in several.
                const chunk = bytes.subarray(offset, offset + 64);
                return {
                    ok: true,
                    value: { seq, revision, path, size: bytes.length, offset, chunk: btoa(String.fromCharCode(...chunk)) },
                };
            }
            case "doc.effects": {
                const after = params.after as number;
                return { ok: true, value: { effects: this.log.filter(effect => effect.seq > after), more: false } };
            }
            case "doc.file": {
                const path = params.path as string;
                const text = this.files.get(path);
                if (text === undefined) return { ok: true, value: { seq: this.log.length, path, absent: true } };
                // A file that came as a transfer is answered with the transfer, not with its bytes.
                const blob = this.heldAs.get(path);
                if (blob !== undefined) return { ok: true, value: { seq: this.log.length, path, ...blob } };
                const bytes = new TextEncoder().encode(text);
                const offset = (params.offset as number | undefined) ?? 0;
                const chunk = bytes.subarray(offset, offset + 32 * 1024);
                return { ok: true, value: { seq: this.log.length, path, size: bytes.length, offset, chunk: btoa(String.fromCharCode(...chunk)) } };
            }
            case "doc.files": {
                // The last saved version, asked for by path.
                const text = this.saved.get(params.path as string);
                if (text === undefined) return { ok: false, problem: { code: "not-found", detail: "that version has no such document" } };
                return { ok: true, value: { path: params.path, size: text.length, offset: 0, chunk: btoa(text) } };
            }
            case "doc.intent": {
                this.intentIds.push(params.clientId as string);
                const { document, op: asked, derived } = params;
                if (new TextEncoder().encode(JSON.stringify({ document, op: asked, derived })).length > TEAM_DOC_INTENT_LIMIT) {
                    return { ok: false, problem: { code: "bad-params", detail: "that edit is larger than one edit may be" } };
                }
                const away = this.turnAway?.(params) ?? (this.reviewers.has(by) ? { code: "refused", detail: "your role in this project does not edit it" } : null);
                if (away !== null) return { ok: false, problem: away };
                const earlier = this.oncePerId ? this.log.find(effect => effect.clientId === params.clientId) : undefined;
                if (earlier !== undefined) return { ok: true, value: { kind: "effect", effect: earlier } };
                if ((params.document as { doc: string }).doc === "file" && (params.op as { content: unknown }).content !== null) {
                    this.putsAsked.push((params.document as { path: string }).path);
                }
                if ((params.document as { doc: string }).doc === "file" && this.oneSpelling && (params.op as { content: unknown }).content !== null) {
                    const path = (params.document as { path: string }).path;
                    const mine = foldPath(path);
                    const inTheWay = [...this.files.keys(), ...this.alsoHolds].map(held => foldPath(held)).find(held => held.startsWith(`${mine}/`) || mine.startsWith(`${held}/`));
                    if (inTheWay !== undefined) {
                        this.foldersRefused.push(path);
                        const detail = inTheWay.startsWith(`${mine}/`)
                            ? "that path is a folder of this project: there are files under it"
                            : "that path is under a file of this project, which is not a folder";
                        return { ok: false, problem: { code: "conflict", detail } };
                    }
                    if (!this.files.has(path) && [...this.files.keys()].some(held => foldPath(held) === foldPath(path))) {
                        this.respellingsRefused.push(path);
                        return { ok: false, problem: { code: "conflict", detail: "that path is another spelling of a file this project already has" } };
                    }
                }
                if ((params.document as { doc: string }).doc === "file") return this.putFile(by, params);
                if (this.refuseNext !== null) {
                    const reason = this.refuseNext;
                    this.refuseNext = null;
                    return { ok: true, value: { kind: "refusal", clientId: params.clientId, reason } };
                }
                const op = params.op as LiveStoryOp;
                if ((params.document as { doc: string }).doc === "voice"
                    && !this.files.has(`editor/voice/${(params.document as { locale: string }).locale}.json`)) {
                    // A language's library the server does not hold: its applier makes the edit a no-op.
                    return { ok: true, value: { kind: "refusal", clientId: params.clientId, reason: "nothing-there" } };
                }
                if ((params.document as { doc: string }).doc !== "story" && this.files.has(projectDocumentPath(params.document as LiveDocument))) {
                    return this.applyToFile(by, params);
                }
                if ((params.document as { doc: string }).doc !== "story") {
                    // Every other document: logged and broadcast; the windows hold their own copies.
                    const effect = { seq: this.log.length + 1, clientId: params.clientId as string, by, document: params.document, op, at: NOW };
                    this.log.push(effect);
                    if (!this.deaf) {
                        for (const listener of this.listeners) listener({ kind: "doc-effect", effect });
                    }
                    return { ok: true, value: { kind: "effect", effect } };
                }
                const keys = opClaimKeys(op);
                const basedOn = params.basedOn as number | undefined;
                if (basedOn !== undefined) {
                    const conflicts = keys.filter(key => (this.written.get(key) ?? 0) > basedOn);
                    if (conflicts.length > 0) {
                        return { ok: true, value: { kind: "refusal", clientId: params.clientId, reason: "conflict", conflicts } };
                    }
                }
                const next = structuredClone(this.document);
                applyStoryOpToDocument(next, structuredClone(op), { now: NOW });
                this.document = next;
                const effect = { seq: this.log.length + 1, clientId: params.clientId as string, by, document: params.document, op, at: NOW };
                this.log.push(effect);
                for (const key of keys) this.written.set(key, effect.seq);
                if (!this.deaf) {
                    for (const listener of this.listeners) listener({ kind: "doc-effect", effect });
                }
                return { ok: true, value: { kind: "effect", effect } };
            }
            default:
                throw new Error(`unexpected ${method}`);
        }
    }

    /** One operation on a document this server holds as text, through the appliers the real one runs. */
    private applyToFile(by: string, params: Record<string, unknown>): { ok: true; value: unknown } {
        const document = params.document as LiveDocument;
        const op = params.op as ProjectOp;
        const path = projectDocumentPath(document);
        const keys = projectOpClaimKeys(document, op);
        const basedOn = params.basedOn as number | undefined;
        if (basedOn !== undefined && keys.some(key => (this.written.get(key) ?? 0) > basedOn)) {
            return { ok: true, value: { kind: "refusal", clientId: params.clientId, reason: "conflict", conflicts: keys } };
        }
        const held = new Map<string, unknown>([[path, JSON.parse(this.files.get(path)!)]]);
        const applied = applyProjectOp({ get: at => held.get(at), set: (at, value) => void held.set(at, value), delete: at => void held.delete(at) }, document, structuredClone(op), { now: NOW });
        if (!applied.changed) return { ok: true, value: { kind: "refusal", clientId: params.clientId, reason: "nothing-there" } };
        this.files.set(path, JSON.stringify(held.get(path), null, 2));
        const effect = { seq: this.log.length + 1, clientId: params.clientId as string, by, document, op: op as LiveStoryOp, at: NOW };
        this.log.push(effect);
        for (const key of keys) this.written.set(key, effect.seq);
        this.fileWritten.set(path, effect.seq);
        if (!this.deaf) {
            for (const listener of this.listeners) listener({ kind: "doc-effect", effect });
        }
        return { ok: true, value: { kind: "effect", effect } };
    }

    /**
     * Put the first version back, as the real server does: a step in the log that carries no
     * document, a new version saved at once, and the topic told that everything was replaced. What
     * wrote each row before it is forgotten with what they wrote; only whole files are held to it.
     */
    restore(by: string, files: ReadonlyMap<string, string> = new Map()): void {
        const seq = this.log.length + 1;
        this.document = fresh();
        this.files.clear();
        for (const [path, text] of files) this.files.set(path, text);
        this.written.clear();
        this.floor = seq;
        this.log.push({
            seq, clientId: `restore:project:${seq}`, by, document: { doc: "project" },
            op: { op: "restore-revision", revision: "r0" } as unknown as LiveStoryOp, at: NOW,
        });
        this.base = { seq, revision: `r${seq}`, files: new Map([[BASE_PATH, JSON.stringify(this.document, null, 2)], ...files]) };
        if (this.deaf) return;
        for (const listener of this.listeners) listener({ kind: "doc-reset", seq, revision: this.base.revision, by });
    }

    private putFile(by: string, params: Record<string, unknown>): { ok: true; value: unknown } {
        const path = (params.document as { path: string }).path;
        const content = (params.op as { content: TeamFileContent | null }).content;
        this.lastFileContent = content;
        const basedOn = params.basedOn as number | undefined;
        if (basedOn !== undefined && Math.max(this.fileWritten.get(path) ?? 0, this.floor) > basedOn) {
            return { ok: true, value: { kind: "refusal", clientId: params.clientId, reason: "conflict", conflicts: [`file:${path}`] } };
        }
        const text = content === null ? undefined : "blob" in content ? this.blobs.get(content.blob.transferId) : (content as { data: string }).data;
        if (text === this.files.get(path)) {
            return { ok: true, value: { kind: "refusal", clientId: params.clientId, reason: "nothing-there" } };
        }
        if (text === undefined) this.files.delete(path);
        else this.files.set(path, text);
        if (content !== null && "blob" in content) this.heldAs.set(path, content.blob);
        else this.heldAs.delete(path);
        const effect = { seq: this.log.length + 1, clientId: params.clientId as string, by, document: params.document, op: params.op as LiveStoryOp, at: NOW };
        this.log.push(effect);
        this.fileWritten.set(path, effect.seq);
        if (!this.deaf) {
            for (const listener of this.listeners) listener({ kind: "doc-effect", effect });
        }
        return { ok: true, value: { kind: "effect", effect } };
    }
}

const opened: TeamDocSync[] = [];
afterEach(() => {
    while (opened.length > 0) opened.pop()?.stop();
});

/** One window: its own copy of the story, its own sink slot, its own saved state. */
class Window {
    document = fresh();
    sink: TeamDocHandler | null = null;
    online = true;
    state: TeamDocState | null = null;
    failStateWrites = false;
    failFlush = false;
    flushCalls = 0;
    /** Holds every flush until it settles: a slow disk, as reading a whole project is on waking. */
    flushGate: Promise<void> | null = null;
    loadState: (() => Promise<TeamDocState | null>) | null = null;
    failStateWhen: ((state: TeamDocState) => boolean) | null = null;
    beforeStateSave: ((state: TeamDocState) => Promise<void>) | null = null;
    readonly notices: TeamDocNotice[] = [];
    /** Whether an operation does not apply to this window's copy, which has come to differ from the server's. */
    failApply: ((op: LiveStoryOp | LiveDictionaryOp) => boolean) | null = null;
    /** The id each effect applied here was sent under, when it was one of this window's own. */
    readonly appliedAs: Array<string | undefined> = [];
    /** Each of this window's own edits the server refused, by the id it was sent under. */
    readonly abandoned: string[] = [];
    /** The project dictionary: the document the early-drawing tests edit. */
    dictionary: ProjectDictionaryDocument = { schemaVersion: 1, entries: [], options: { suggestReadings: false, checkVariants: false } };
    /** The dictionary is a file of this window's folder: saved by a flush, read again by a reload. */
    dictionaryOnDisk = false;
    /** Every dictionary operation applied here, in order - drawn, taken back or landed. */
    readonly dictionaryApplied: LiveDictionaryOp[] = [];
    /** Story operations drawn before the server answered them, by the id they went out under. */
    readonly shown: string[] = [];
    /** Holds every intent until it opens: a server slow to answer. */
    answerGate: Promise<void> | null = null;
    /** Intents the server applies whose answers never arrive (a timeout), counted down. */
    loseAnswers = 0;
    /** With `loseAnswers`: the connection dies with the answer, before this window hears of it. */
    dropWithAnswer = false;
    /** The link session this window's calls go out on now; a new one on every reconnect. */
    link: string;
    private links = 0;
    /** The project's local history: what each record held. */
    readonly kept: string[] = [];
    failKeep = false;
    failSettle = false;
    /** Runs while a record is being made, to edit or stop meanwhile. */
    duringKeep: (() => void | Promise<void>) | null = null;
    kernel = KERNEL_VERSION;
    /** What the window was handed to call with every event, to deliver one the server would not. */
    deliverRaw: ((payload: unknown) => void) | null = null;
    readonly connection = new Set<(online: boolean) => void>();
    readonly sync: TeamDocSync;
    /** This window's project folder, for files that travel whole: text by path. */
    readonly disk = new Map<string, string>();
    readonly binary = new Map<string, Uint8Array>();
    /** Every path this window read from its folder, and every transfer it asked to bring down. */
    readonly reads: string[] = [];
    readonly collects: Array<{ path: string; transferId: string }> = [];
    /**
     * Whether a file too large to travel inside an edit goes as a transfer, as on a real machine.
     * Off, such a file cannot be sent at all.
     */
    transfers = false;
    private readonly offered = new Set<string>();
    reloads = 0;
    /** What the project's asset records name and its folder lacks. */
    missing: string[] = [];
    /** Bytes put aside outside what the project shares, by name. Null: a disk that keeps none. */
    aside: Map<string, Uint8Array> | null = new Map();
    /** How often the folder was walked, and how often this window's state was saved. */
    looks = 0;
    saves = 0;
    private readonly writes = new Set<(path: string) => void>();
    /**
     * Whether the folder is on a disk that keeps one file for two spellings of a name, as Windows
     * and macOS do: a file is found by any spelling of its name, and is listed under the one it was
     * made with. Off, the folder tells every spelling apart, as Linux does.
     */
    foldsNames = false;

    /**
     * The name the folder has for the file `path` reaches. For a file that is not there yet, `path`
     * with every folder on the way under the name it already has: a folder keeps the name it was
     * made with, and a file put into `Scripts/` lands in the `scripts/` that is there.
     */
    private spelled(path: string): string {
        if (!this.foldsNames) return path;
        const held = [...this.disk.keys(), ...this.binary.keys()];
        const key = foldPath(path);
        const same = held.find(other => foldPath(other) === key);
        if (same !== undefined) return same;
        const parts = path.split("/");
        for (let depth = parts.length - 1; depth > 0; depth -= 1) {
            const folder = `${foldPath(parts.slice(0, depth).join("/"))}/`;
            const beside = held.find(other => foldPath(other).startsWith(folder));
            if (beside !== undefined) return [...beside.split("/").slice(0, depth), ...parts.slice(depth)].join("/");
        }
        return path;
    }

    /** With `withUndo`: the window's undo stacks, and the team's undo over them. */
    history: HistoryService | null = null;

    constructor(readonly server: FakeServer, readonly name: string, withFiles = false, withUndo = false) {
        this.link = `${name}-${++this.links}`;
        const encoder = new TextEncoder();
        const files: TeamFilePorts = {
            list: async () => {
                this.looks += 1;
                return [...new Set([...this.disk.keys(), ...this.binary.keys()])].sort();
            },
            read: async asked => {
                this.reads.push(asked);
                const path = this.spelled(asked);
                return this.binary.get(path) ?? (this.disk.has(path) ? encoder.encode(this.disk.get(path)) : null);
            },
            write: async (asked, bytes) => {
                const path = this.spelled(asked);
                this.binary.delete(path);
                this.disk.set(path, new TextDecoder().decode(bytes));
            },
            remove: async asked => {
                const path = this.spelled(asked);
                this.disk.delete(path);
                this.binary.delete(path);
            },
            flush: async () => {
                this.flushCalls += 1;
                await this.flushGate;
                if (this.failFlush) {
                    await settle();
                    throw new Error("save failed");
                }
                if (this.dictionaryOnDisk) this.disk.set(DICTIONARY, JSON.stringify(this.dictionary, null, 2));
            },
            reload: async () => {
                this.reloads += 1;
                if (this.dictionaryOnDisk) this.dictionary = JSON.parse(this.disk.get(DICTIONARY)!) as ProjectDictionaryDocument;
            },
            digest: async bytes => digestOf(new TextDecoder().decode(bytes)),
            offer: async (_path, bytes) => {
                if (!this.transfers) return null;
                const transferId = `${name}-transfer-${this.offered.size + 1}`;
                const text = new TextDecoder().decode(bytes);
                server.blobs.set(transferId, text);
                this.offered.add(transferId);
                return { transferId, digest: digestOf(text), size: bytes.length };
            },
            collect: async (path, transfer) => {
                this.collects.push({ path, transferId: transfer.transferId });
                // ❗ The machine that sent a transfer does not collect it: Studio keeps one entry
                // per transfer, and this one's is its own upload (`TeamTransfers.begin`).
                if (this.offered.has(transfer.transferId)) return null;
                const text = server.blobs.get(transfer.transferId);
                return text === undefined ? null : new TextEncoder().encode(text);
            },
            missingAssets: async () => this.missing,
            keepAside: async (name, bytes) => void this.aside?.set(name, bytes),
            readAside: async name => this.aside?.get(name) ?? null,
            sweepAside: async keep => {
                for (const name of [...(this.aside?.keys() ?? [])]) {
                    if (!keep.has(name)) this.aside?.delete(name);
                }
            },
            observe: listener => {
                this.writes.add(listener);
                return () => this.writes.delete(listener);
            },
        };
        const ports: TeamDocPorts = {
            instance: name,
            kernel: this.kernel,
            link: () => (this.online ? this.link : null),
            local: {
                settle: async () => {
                    if (this.failSettle) throw new Error("save failed");
                },
                keep: async () => {
                    if (this.failKeep) throw new Error("local history could not record");
                    const held = JSON.stringify(this.document);
                    await this.duringKeep?.();
                    if (this.kept.at(-1) === held) return { revision: null };
                    this.kept.push(held);
                    return { revision: `local-${this.kept.length}` };
                },
            },
            call: async (method, params) => {
                if (!this.online) return { ok: false, problem: { detail: "offline" } };
                // A round trip: the server answers later, never inside the call - and on whichever
                // connection is current by then, as the real client sends a queued call.
                await Promise.resolve();
                if (method === "doc.intent") await this.answerGate;
                if (!this.online) return { ok: false, problem: { detail: "offline" } };
                const answer = server.call(name, method, params, this.link);
                if (method === "doc.intent" && this.loseAnswers > 0) {
                    this.loseAnswers -= 1;
                    if (this.dropWithAnswer) this.online = false;
                    return { ok: false, problem: { detail: "timed out" } };
                }
                return answer;
            },
            listen: onEvent => {
                this.deliverRaw = onEvent;
                const listener: Listener = payload => {
                    // The server withholds the topic from a connection that has not agreed.
                    if (this.online && (server.headSays === "nothing" || server.agreed.has(this.link))) onEvent(payload);
                };
                server.listeners.add(listener);
                return () => server.listeners.delete(listener);
            },
            isOnline: () => this.online,
            onConnection: listener => {
                this.connection.add(listener);
                return () => this.connection.delete(listener);
            },
            documents: {
                install: handler => {
                    this.sink = handler;
                },
                apply: (document, op, _derived, clientId) => this.applyHere(document, op as LiveStoryOp | LiveDictionaryOp, clientId),
                abandoned: (_document, clientId) => {
                    this.abandoned.push(clientId);
                    return true;
                },
                show: (_document, _op, clientId) => {
                    this.shown.push(clientId);
                },
            },
            story: {
                snapshot: () => ({ [STORY]: structuredClone(this.document) }),
                restore: stories => {
                    this.document = structuredClone(stories[STORY]);
                },
                adoptFiles: async files => {
                    this.document = JSON.parse(files.get(BASE_PATH) as string) as StoryDocument;
                    // Every other document goes onto the disk, as in a workspace. Of those, only
                    // the asset records are read back by anything here.
                    for (const [path, text] of files) {
                        if (path.startsWith("assets/assets.metadata.")) this.disk.set(path, text);
                    }
                },
            },

            state: {
                load: async () => this.loadState === null ? this.state : this.loadState(),
                save: async state => {
                    await this.beforeStateSave?.(state);
                    if (this.failStateWrites || this.failStateWhen?.(state)) throw new Error("state storage failed");
                    this.state = JSON.parse(JSON.stringify(state)) as TeamDocState;
                    this.saves += 1;
                    // The state is a file in the project folder too, written like any other: whoever
                    // watches this window's writes is told of it.
                    for (const listener of this.writes) listener(".nlstudio/services/team_docs.json");
                },
            },
            notify: notice => {
                this.notices.push(notice);
            },
            ...(withFiles ? { files } : {}),
        };
        if (withUndo) {
            const history = new HistoryService();
            history.setContext({ project: {} as never, services: {} as never, commandLineRun: false });
            this.history = history;
            ports.undo = new TeamUndo({
                self: name,
                history,
                read: {
                    sources: () => ({
                        story: this.document,
                        dictionary: () => this.dictionary,
                        takes: locale => (JSON.parse(this.disk.get(`editor/voice/${locale}.json`) ?? `{"units":{}}`) as { units: Record<string, never> }).units,
                    }),
                    context: () => ({ document: this.document }),
                    storyEntry: () => undefined,
                    story: () => this.document,
                },
                send: (document, op, derived) => this.sync.sendStep(document, op, derived),
                applyLocally: (document, op) => this.applyHere(document, op as LiveStoryOp),
                notify: (title, detail) => this.notices.push({ kind: "refused", reason: title, detail }),
                translate: key => key,
            });
        }
        this.sync = new TeamDocSync(ports);
        opened.push(this.sync);
    }

    /** Apply one operation to the copy that holds its document. */
    applyHere(document: LiveDocument, op: LiveStoryOp | LiveDictionaryOp, clientId?: string): void {
        if (this.failApply?.(op) === true) throw new Error("that does not apply here");
        this.appliedAs.push(clientId);
        if (document.doc === "voice") {
            const voice = op as unknown as { op: "set-take"; unitId: string; unit: unknown };
            const path = `editor/voice/${document.locale}.json`;
            const held = JSON.parse(this.disk.get(path) ?? `{"schemaVersion":1,"locale":"${document.locale}","units":{}}`) as { units: Record<string, unknown> };
            if (voice.unit === null) delete held.units[voice.unitId];
            else held.units[voice.unitId] = voice.unit;
            this.disk.set(path, JSON.stringify(held));
            return;
        }
        if (document.doc === "dictionary") {
            this.dictionaryApplied.push(structuredClone(op as LiveDictionaryOp));
            applyDictionaryOpToDocument(this.dictionary, structuredClone(op as LiveDictionaryOp));
            return;
        }
        if (document.doc !== "story") {
            const path = projectDocumentPath(document);
            const held = new Map<string, unknown>([[path, JSON.parse(this.disk.get(path)!)]]);
            applyProjectOp({ get: at => held.get(at), set: (at, value) => void held.set(at, value), delete: at => void held.delete(at) }, document, structuredClone(op), { now: NOW });
            this.disk.set(path, JSON.stringify(held.get(path), null, 2));
            return;
        }
        applyStoryOpToDocument(this.document, structuredClone(op) as LiveStoryOp, { now: NOW });
    }

    /** A dictionary gesture, through the sink. */
    setTerm(term: string, reading: string | null): void {
        const op = { op: "set-dictionary-entry", term, entry: reading === null ? null : { term, reading } } as const;
        if (this.sink?.({ doc: "dictionary" }, op) === true || !this.dictionaryOnDisk) return;
        applyDictionaryOpToDocument(this.dictionary, structuredClone(op));
    }

    terms(): string[] {
        return this.dictionary.entries.map(entry => `${entry.term}:${entry.reading ?? ""}`);
    }

    /** The author's editor writes a file, as it would in a personal project. */
    writeFile(asked: string, text: string): void {
        const path = this.spelled(asked);
        this.binary.delete(path);
        this.disk.set(path, text);
        for (const listener of this.writes) listener(path);
    }

    /** An editing gesture: through the sink when there is one, otherwise straight into the copy. */
    edit(op: LiveStoryOp): void {
        if (this.sink?.({ doc: "story", storyId: STORY }, op) === true) return;
        applyStoryOpToDocument(this.document, structuredClone(op), { now: NOW });
    }

    setOnline(online: boolean): void {
        if (online && !this.online) this.link = `${this.name}-${++this.links}`;
        this.online = online;
        for (const listener of this.connection) listener(online);
    }

    /** The socket dropped and a new one opened before this window heard of either. */
    swapLinkSilently(): void {
        this.link = `${this.name}-${++this.links}`;
    }

    fileObserverCount(): number {
        return this.writes.size;
    }

    rows(): string[] {
        return this.document.scenes[SCENE].rootBlockIds;
    }

    text(id: string): string {
        return (this.document.scenes[SCENE].blocks[id].payload as { text: { value: string } }).text.value;
    }
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

/** What the fake disks take a file's digest to be: its text, or for a long one a sum of it. */
function digestOf(text: string): string {
    if (text.length <= 4096) return `d:${text}`;
    let sum = 0x811c9dc5;
    for (let index = 0; index < text.length; index += 1) sum = Math.imul(sum ^ text.charCodeAt(index), 0x01000193) >>> 0;
    return `d:~${sum.toString(16)}~${text.length}`;
}
const insert = (id: string, value = id): LiveStoryOp => ({ op: "insert-block", sceneId: SCENE, block: row(id, value), target: { parentId: null } });
const update = (id: string, value: string): LiveStoryOp => ({ op: "update-block", sceneId: SCENE, blockId: id, payload: row(id, value).payload });

describe("following a team project", () => {
    describe("state-load cancellation", () => {
        beforeEach(() => vi.useFakeTimers());
        afterEach(() => vi.useRealTimers());

        function deferred<T>() {
            let resolve!: (value: T) => void;
            const promise = new Promise<T>(done => { resolve = done; });
            return { promise, resolve };
        }

        const stale: TeamDocState = {
            seq: -1,
            conflicts: [{ kind: "story", storyId: STORY, op: insert("stale"), mine: null, reason: "conflict" }],
        };

        it("leaves the project and subscriptions alone when stopped during state loading", async () => {
            const server = new FakeServer();
            const ada = new Window(server, "ada", true);
            const load = deferred<TeamDocState | null>();
            ada.loadState = () => load.promise;
            ada.edit(insert("local", "local work"));

            const starting = ada.sync.start();
            ada.sync.stop();
            load.resolve(null);
            await starting;

            expect(server.listeners.size).toBe(0);
            expect(ada.connection.size).toBe(0);
            expect(ada.fileObserverCount()).toBe(0);
            expect(ada.sink).toBeNull();
            expect(ada.rows()).toEqual(["local"]);
            expect(ada.state).toBeNull();
        });

        it("ignores an old load that finishes while a restart is still loading", async () => {
            const server = new FakeServer();
            const ada = new Window(server, "ada", true);
            const oldLoad = deferred<TeamDocState | null>();
            const newLoad = deferred<TeamDocState | null>();
            let loads = 0;
            ada.loadState = () => (++loads === 1 ? oldLoad.promise : newLoad.promise);

            const oldStart = ada.sync.start();
            ada.sync.stop();
            const newStart = ada.sync.start();
            oldLoad.resolve(stale);
            await oldStart;

            expect(server.listeners.size).toBe(0);
            expect(ada.connection.size).toBe(0);
            expect(ada.fileObserverCount()).toBe(0);
            expect(ada.sync.getView().conflicts).toEqual([]);

            newLoad.resolve({ seq: 0 });
            await newStart;
            expect(ada.sync.getView()).toMatchObject({ state: "online", seq: 0, conflicts: [] });
            expect(server.listeners.size).toBe(1);
            expect(ada.connection.size).toBe(1);
            expect(ada.fileObserverCount()).toBe(1);
        });

        it("keeps a restarted instance's state and subscriptions when an old load finishes last", async () => {
            const server = new FakeServer();
            const ada = new Window(server, "ada", true);
            const oldLoad = deferred<TeamDocState | null>();
            const newLoad = deferred<TeamDocState | null>();
            let loads = 0;
            ada.loadState = () => (++loads === 1 ? oldLoad.promise : newLoad.promise);

            const oldStart = ada.sync.start();
            ada.sync.stop();
            const newStart = ada.sync.start();
            newLoad.resolve({ seq: 0 });
            await newStart;
            const sink = ada.sink;
            expect(sink).not.toBeNull();
            oldLoad.resolve(stale);
            await oldStart;

            expect(ada.sync.getView()).toMatchObject({ state: "online", seq: 0, conflicts: [] });
            expect(ada.sink).toBe(sink);
            expect(server.listeners.size).toBe(1);
            expect(ada.connection.size).toBe(1);
            expect(ada.fileObserverCount()).toBe(1);
            server.call("bob", "doc.intent", {
                clientId: "bob:after-restart", document: { doc: "story", storyId: STORY }, op: insert("after-restart"),
            });
            expect(ada.rows()).toEqual(["after-restart"]);
            expect(ada.sync.getView().seq).toBe(1);

            ada.sync.stop();
            expect(server.listeners.size).toBe(0);
            expect(ada.connection.size).toBe(0);
            expect(ada.fileObserverCount()).toBe(0);
        });
    });

    it("sends every edit to the server and applies only what comes back, in the server's order", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada");
        const bob = new Window(server, "bob");
        await ada.sync.start();
        await bob.sync.start();

        ada.edit(insert("a"));
        // Not applied here yet: nothing is applied before the server has done it.
        expect(ada.rows()).toEqual([]);
        await settle();
        bob.edit(insert("b"));
        await settle();

        expect(ada.rows()).toEqual(["a", "b"]);
        expect(bob.rows()).toEqual(["a", "b"]);
        expect(ada.sync.getView()).toMatchObject({ state: "online", seq: 2 });
        expect(ada.state?.seq).toBe(2);
    });

    it("tells the story service the id each edit went out under, and settles it by that id", async () => {
        // What lets a story row show the moment Enter is pressed: the service draws it under this id,
        // and the effect or refusal that answers the id settles it.
        const server = new FakeServer();
        const ada = new Window(server, "ada");
        await ada.sync.start();

        const ids: string[] = [];
        expect(ada.sink?.({ doc: "story", storyId: STORY }, insert("a"), undefined, id => ids.push(id))).toBe(true);
        expect(ids).toHaveLength(1);
        await settle();
        expect(ada.appliedAs).toEqual([ids[0]]);

        server.refuseNext = "not-allowed";
        ada.sink?.({ doc: "story", storyId: STORY }, insert("b"), undefined, id => ids.push(id));
        await settle();
        expect(ada.abandoned).toEqual([ids[1]]);
        expect(ada.notices.at(-1)).toMatchObject({ kind: "refused", reason: "not-allowed", withdrawn: true });
        expect(ada.rows()).toEqual(["a"]);
    });

    it("takes back this window's own edit through the server, and refuses once somebody else has changed it", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada", false, true);
        const bob = new Window(server, "bob");
        await ada.sync.start();
        await bob.sync.start();
        const scene = storySceneHistoryScope(STORY, SCENE);

        bob.edit(insert("a", "first"));
        await settle();
        ada.edit(update("a", "second"));
        await settle();
        expect(bob.text("a")).toBe("second");
        // Somebody else's insert is not this window's to take back: one step, for the update.
        expect(ada.history!.describe().find(entry => entry.scopeId === scene)?.undo).toBe(1);

        expect(ada.history!.undo(scene)).toBe(true);
        await settle();
        await ada.history!.settled();
        expect(ada.text("a")).toBe("first");
        expect(bob.text("a")).toBe("first");

        expect(ada.history!.redo(scene)).toBe(true);
        await settle();
        await ada.history!.settled();
        expect(bob.text("a")).toBe("second");

        bob.edit(update("a", "third"));
        await settle();
        expect(ada.history!.undo(scene)).toBe(false);
        expect(bob.text("a")).toBe("third");
        expect(ada.notices.at(-1)).toMatchObject({ detail: "workspace.history.team.changed" });
    });

    it("fetches what it missed when an effect arrives out of turn", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada");
        const bob = new Window(server, "bob");
        await ada.sync.start();
        await bob.sync.start();

        server.deaf = true;
        bob.edit(insert("a"));
        await settle();
        server.deaf = false;
        bob.edit(insert("b"));
        await settle();
        await settle();

        expect(ada.rows()).toEqual(["a", "b"]);
    });

    it("picks up from its own seq when it opens again", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada");
        await ada.sync.start();
        ada.edit(insert("a"));
        await settle();
        ada.sync.stop();

        const bob = new Window(server, "bob");
        await bob.sync.start();
        bob.edit(insert("b"));
        await settle();

        // Ada's window comes back with its saved seq and its saved copy.
        const again = new Window(server, "ada");
        again.document = structuredClone(ada.document);
        again.state = ada.state;
        await again.sync.start();
        expect(again.rows()).toEqual(["a", "b"]);
    });

    it("keeps editing offline, then lands what nobody else touched and reports what somebody did", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada");
        const bob = new Window(server, "bob");
        await ada.sync.start();
        await bob.sync.start();
        ada.edit(insert("a", "one"));
        await settle();
        ada.edit(insert("b", "two"));
        await settle();

        ada.setOnline(false);
        await settle();
        expect(ada.sync.getView().state).toBe("offline");

        // Offline, Ada edits both rows and adds one; meanwhile Bob changes row a.
        ada.edit(update("a", "ada offline"));
        ada.edit(update("b", "ada offline"));
        ada.edit(insert("c", "ada new"));
        expect(ada.text("a")).toBe("ada offline");
        bob.edit(update("a", "bob online"));
        await settle();

        ada.setOnline(true);
        for (let i = 0; i < 5; i += 1) await settle();

        expect(ada.sync.getView().state).toBe("online");
        // Bob's edit to row a stands; Ada's edit to b and her new row landed.
        expect(server.document.scenes[SCENE].blocks.a.payload).toEqual(row("a", "bob online").payload);
        expect(server.document.scenes[SCENE].blocks.b.payload).toEqual(row("b", "ada offline").payload);
        expect(server.document.scenes[SCENE].rootBlockIds).toEqual(["a", "b", "c"]);
        // Both windows hold what the server holds.
        expect(ada.document.scenes[SCENE].rootBlockIds).toEqual(["a", "b", "c"]);
        expect(ada.text("a")).toBe("bob online");
        expect(bob.text("b")).toBe("ada offline");
        // And Ada is told about row a, with what she had written.
        const conflicts = ada.sync.getView().conflicts;
        expect(conflicts).toHaveLength(1);
        expect(conflicts[0]).toMatchObject({ reason: "conflict", op: { op: "update-block", blockId: "a" } });
    });

    it("keeps no offline base once back online, when the connection returns while the base is still being taken", async () => {
        // What waking from sleep does: the dropped socket is noticed and a new one is up at once,
        // while reading the project for the offline base is still under way.
        const server = new FakeServer();
        const ada = new Window(server, "ada", true);
        ada.disk.set("editor/save-schema.json", "{}");
        await ada.sync.start();
        ada.edit(insert("a"));
        await settle();
        expect(ada.sync.getView()).toMatchObject({ state: "online", seq: 1 });

        let release!: () => void;
        ada.flushGate = new Promise<void>(resolve => (release = resolve));
        ada.setOnline(false);
        ada.setOnline(true);
        for (let i = 0; i < 5; i += 1) await settle();
        ada.flushGate = null;
        release();
        for (let i = 0; i < 10; i += 1) await settle();

        expect(ada.sync.getView().state).toBe("online");
        expect(ada.state?.offline).toBeUndefined();
        // And the window still edits through the server.
        ada.edit(insert("b"));
        for (let i = 0; i < 3; i += 1) await settle();
        expect(server.document.scenes[SCENE].rootBlockIds).toEqual(["a", "b"]);
        expect(ada.state?.offline).toBeUndefined();
    });

    it("survives closing while offline, and replays when it opens again online", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada");
        await ada.sync.start();
        ada.edit(insert("a", "one"));
        await settle();
        ada.setOnline(false);
        await settle();
        ada.edit(update("a", "offline"));
        ada.sync.stop();

        const again = new Window(server, "ada");
        again.document = structuredClone(ada.document);
        again.state = structuredClone(ada.state);
        expect(again.state?.offline).toBeDefined();
        await again.sync.start();
        for (let i = 0; i < 5; i += 1) await settle();
        expect(server.document.scenes[SCENE].blocks.a.payload).toEqual(row("a", "offline").payload);
        expect(again.sync.getView().conflicts).toEqual([]);
    });

    it("preserves unresolved story conflicts and the author's full story across reopening", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada");
        const bob = new Window(server, "bob");
        await ada.sync.start();
        await bob.sync.start();
        ada.edit(insert("a", "original"));
        ada.edit(insert("b", "other row"));
        await settle();

        ada.setOnline(false);
        await settle();
        ada.edit(update("a", "author offline change"));
        const authorStory = structuredClone(ada.document);
        bob.edit(update("a", "server change"));
        await settle();
        ada.setOnline(true);
        for (let i = 0; i < 5; i += 1) await settle();
        expect(ada.text("a")).toBe("server change");
        expect(ada.sync.getView().conflicts).toHaveLength(1);

        ada.sync.stop();
        const again = new Window(server, "ada");
        again.document = structuredClone(ada.document);
        again.state = structuredClone(ada.state);
        await again.sync.start();
        expect(again.sync.getView().conflicts).toMatchObject([
            { kind: "story", storyId: STORY, op: { op: "update-block", blockId: "a" }, mine: authorStory },
        ]);
        expect(await again.sync.overrideConflict(0)).toBe(true);
        await settle();
        expect(server.document.scenes[SCENE].blocks.a.payload).toEqual(row("a", "author offline change").payload);
    });

    it("keeps the author's story in place when recovery storage fails", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada");
        await ada.sync.start();
        ada.edit(insert("a", "original"));
        await settle();
        ada.setOnline(false);
        await settle();
        ada.edit(update("a", "author offline change"));
        const authorStory = structuredClone(ada.document);

        ada.failStateWrites = true;
        ada.online = true;
        await (ada.sync as unknown as { goOnline(): Promise<void> }).goOnline().catch(() => undefined);
        expect(ada.document).toEqual(authorStory);
    });

    it("recovers an interrupted story replay and its complete author snapshot", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada");
        const bob = new Window(server, "bob");
        await ada.sync.start();
        await bob.sync.start();
        ada.edit(insert("a", "original"));
        await settle();
        ada.setOnline(false);
        await settle();
        ada.edit(update("a", "author offline change"));
        const authorStory = structuredClone(ada.document);
        bob.edit(update("a", "server change"));
        await settle();

        ada.failStateWhen = state => (state.conflicts?.length ?? 0) > 0;
        ada.online = true;
        await (ada.sync as unknown as { goOnline(): Promise<void> }).goOnline();
        expect(ada.state?.replay?.stories[STORY]).toEqual(authorStory);
        expect(ada.state?.replay?.operations).toHaveLength(1);
        ada.sync.stop();

        const again = new Window(server, "ada");
        again.document = structuredClone(ada.document);
        again.state = structuredClone(ada.state);
        await again.sync.start();
        expect(again.sync.getView().conflicts).toMatchObject([{ kind: "story", mine: authorStory }]);
        expect(await again.sync.overrideConflict(0)).toBe(true);
        await settle();
        expect(server.document.scenes[SCENE].blocks.a.payload).toEqual(row("a", "author offline change").payload);
    });

    it("refuses an edit made while it is being brought in step, rather than losing it", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada");
        await ada.sync.start();
        ada.edit(insert("a", "one"));
        await settle();
        ada.setOnline(false);
        await settle();
        ada.edit(update("a", "offline"));

        // Back online, with the server slow to answer the replay: the follow is under way.
        let release!: () => void;
        ada.answerGate = new Promise<void>(resolve => (release = resolve));
        ada.setOnline(true);
        for (let i = 0; i < 5; i += 1) await settle();
        expect(ada.sync.getView().state).toBe("syncing");
        expect(ada.sync.isHolding()).toBe(true);

        // Before, these went into the copy: on screen, never sent, never replayed.
        const asked = server.intentIds.length;
        ada.edit(insert("during"));
        ada.edit(insert("again"));
        expect(ada.rows()).toEqual(["a"]);
        expect(server.intentIds).toHaveLength(asked);
        // Told once, not once an edit.
        expect(ada.notices.filter(notice => notice.kind === "refused")).toEqual([{ kind: "refused", reason: "syncing" }]);

        ada.answerGate = null;
        release();
        for (let i = 0; i < 5; i += 1) await settle();
        expect(ada.sync.getView().state).toBe("online");
        expect(ada.sync.isHolding()).toBe(false);
        expect(server.document.scenes[SCENE].rootBlockIds).toEqual(["a"]);
        expect(ada.rows()).toEqual(["a"]);
        expect(ada.text("a")).toBe("offline");

        // And edits go to the server again.
        ada.edit(insert("after"));
        for (let i = 0; i < 3; i += 1) await settle();
        expect(server.document.scenes[SCENE].rootBlockIds).toEqual(["a", "after"]);
        expect(ada.rows()).toEqual(["a", "after"]);
    });

    it("lets edits into the copy again when a follow is cut short by a new connection", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada");
        await ada.sync.start();
        ada.edit(insert("a", "one"));
        await settle();
        ada.setOnline(false);
        await settle();
        ada.edit(update("a", "offline"));

        let release!: () => void;
        ada.answerGate = new Promise<void>(resolve => (release = resolve));
        ada.setOnline(true);
        for (let i = 0; i < 5; i += 1) await settle();
        expect(ada.sync.isHolding()).toBe(true);
        // The socket is replaced under the follow, and nobody says so.
        ada.swapLinkSilently();
        ada.answerGate = null;
        release();
        for (let i = 0; i < 5; i += 1) await settle();
        expect(ada.sync.isHolding()).toBe(false);
    });

    it("sends a replayed edit again under the id it first went out under, so one whose answer was lost lands once", async () => {
        const server = new FakeServer();
        server.oncePerId = true;
        const ada = new Window(server, "ada");
        await ada.sync.start();
        ada.edit(insert("a", "one"));
        await settle();
        ada.setOnline(false);
        await settle();
        ada.edit(update("a", "offline"));

        // Back online: the replay reaches the server and is applied, but its answer never arrives.
        ada.loseAnswers = 1;
        ada.setOnline(true);
        for (let i = 0; i < 5; i += 1) await settle();
        expect(ada.sync.getView().state).toBe("offline");
        expect(ada.state?.replay?.operations).toHaveLength(1);

        ada.setOnline(false);
        ada.setOnline(true);
        for (let i = 0; i < 5; i += 1) await settle();

        expect(ada.sync.getView().state).toBe("online");
        const [sent, resent] = server.intentIds.slice(1);
        expect(resent).toBe(sent);
        expect(server.log.filter(effect => effect.op.op === "update-block")).toHaveLength(1);
        // Before, the resend was a new intent, refused as a conflict with the first.
        expect(ada.sync.getView().conflicts).toEqual([]);
        expect(ada.text("a")).toBe("offline");
        expect(ada.state?.replay).toBeUndefined();
    });

    it("gives a replay an older Studio saved an id before sending it, and keeps it for the resend", async () => {
        const server = new FakeServer();
        server.oncePerId = true;
        const ada = new Window(server, "ada");
        await ada.sync.start();
        ada.edit(insert("a", "one"));
        await settle();
        ada.setOnline(false);
        await settle();
        ada.edit(update("a", "offline"));
        // The server never answers: the follow saves its replay and waits at it, until closed.
        ada.answerGate = new Promise<void>(() => undefined);
        ada.setOnline(true);
        for (let i = 0; i < 5; i += 1) await settle();
        expect(ada.state?.replay?.operations).toHaveLength(1);
        ada.sync.stop();

        // The same replay as an older Studio saved it: no ids.
        const saved = structuredClone(ada.state)!;
        for (const entry of saved.replay!.operations) delete entry.clientId;
        const again = new Window(server, "ada-again");
        again.document = structuredClone(ada.document);
        again.state = saved;
        again.loseAnswers = 1;
        await again.sync.start();
        for (let i = 0; i < 5; i += 1) await settle();
        expect(again.state?.replay?.operations[0]?.clientId).toBe(server.intentIds.at(-1));

        again.setOnline(false);
        again.setOnline(true);
        for (let i = 0; i < 5; i += 1) await settle();
        const [sent, resent] = server.intentIds.slice(-2);
        expect(resent).toBe(sent);
        expect(server.log.filter(effect => effect.op.op === "update-block")).toHaveLength(1);
        expect(again.sync.getView().conflicts).toEqual([]);
        expect(again.state?.replay).toBeUndefined();
    });

    it("keeps a full story when a refused move carries no row contents", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada");
        const bob = new Window(server, "bob");
        await ada.sync.start();
        await bob.sync.start();
        ada.edit(insert("a", "author row a"));
        ada.edit(insert("b", "author row b"));
        await settle();
        ada.setOnline(false);
        await settle();
        ada.edit({ op: "move-block", sceneId: SCENE, blockId: "a", target: { parentId: null } });
        const authorStory = structuredClone(ada.document);
        bob.edit(update("a", "server row a"));
        bob.edit(update("b", "server row b"));
        await settle();
        ada.setOnline(true);
        for (let i = 0; i < 5; i += 1) await settle();
        expect(ada.sync.getView().conflicts).toMatchObject([{ kind: "story", op: { op: "move-block" }, mine: authorStory }]);
        ada.sync.stop();

        const again = new Window(server, "ada");
        again.document = structuredClone(ada.document);
        again.state = structuredClone(ada.state);
        await again.sync.start();
        expect(again.sync.getView().conflicts).toMatchObject([{ kind: "story", op: { op: "move-block" }, mine: authorStory }]);
    });

    it("keeps a conflict when saving its dismissal fails", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada");
        const bob = new Window(server, "bob");
        await ada.sync.start();
        await bob.sync.start();
        ada.edit(insert("a", "original"));
        await settle();
        ada.setOnline(false);
        await settle();
        ada.edit(update("a", "author offline change"));
        bob.edit(update("a", "server change"));
        await settle();
        ada.setOnline(true);
        for (let i = 0; i < 5; i += 1) await settle();
        ada.failStateWrites = true;
        ada.sync.dismissConflicts();
        await settle();
        expect(ada.sync.getView().conflicts).toHaveLength(1);
        ada.sync.stop();

        const again = new Window(server, "ada");
        again.document = structuredClone(ada.document);
        again.state = structuredClone(ada.state);
        await again.sync.start();
        expect(again.sync.getView().conflicts).toHaveLength(1);
        again.sync.dismissConflicts();
        await settle();
        again.sync.stop();
        const afterDismissal = new Window(server, "ada");
        afterDismissal.document = structuredClone(again.document);
        afterDismissal.state = structuredClone(again.state);
        await afterDismissal.sync.start();
        expect(afterDismissal.sync.getView().conflicts).toEqual([]);
    });

    it("starts a window that never opened the project from the last saved version, then follows the log", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada");
        await ada.sync.start();
        ada.edit(insert("a"));
        await settle();

        const newcomer = new Window(server, "bob");
        // Whatever its copy held, it does not know which seq that is.
        newcomer.document.scenes[SCENE].rootBlockIds.push("stale");
        await newcomer.sync.start();
        expect(newcomer.rows()).toEqual(["a"]);
        expect(newcomer.sync.getView()).toMatchObject({ state: "online", seq: 1 });
        // ...so it was not replayed, and not lost either: it is in the local history, and the author is told.
        expect(server.document.scenes[SCENE].rootBlockIds).toEqual(["a"]);
        expect(JSON.parse(newcomer.kept.at(-1)!).scenes[SCENE].rootBlockIds).toEqual(["stale"]);
        expect(newcomer.notices).toContainEqual({ kind: "local-kept", revision: "local-1" });
    });

    describe("a first follow, which cannot prove what it shares with the server", () => {
        async function teamWithOneRow(): Promise<FakeServer> {
            const server = new FakeServer();
            const ada = new Window(server, "ada");
            await ada.sync.start();
            ada.edit(insert("a"));
            await settle();
            return server;
        }

        it("takes a fresh clone that holds nothing of its own without recording anything", async () => {
            const server = await teamWithOneRow();
            const clone = new Window(server, "bob");
            // A clone's tree is a revision already: the local history has nothing new to record.
            clone.kept.push(JSON.stringify(clone.document));
            await clone.sync.start();
            expect(clone.rows()).toEqual(["a"]);
            expect(clone.kept).toHaveLength(1);
            expect(clone.notices.filter(notice => notice.kind === "local-kept")).toEqual([]);
            expect(clone.sync.getView().state).toBe("online");
        });

        it("records what changed while the record was being made, refuses editing meanwhile, and takes over only the copy it kept", async () => {
            const server = await teamWithOneRow();
            const bob = new Window(server, "bob");
            bob.document.scenes[SCENE].rootBlockIds.push("before");
            let once = true;
            bob.duringKeep = () => {
                if (!once) return;
                once = false;
                // A save reaching the copy while the record is made: recorded on the next pass.
                bob.document.scenes[SCENE].rootBlockIds.push("late");
                // An edit in the editor meanwhile is refused, not recorded and then taken off the screen.
                bob.edit(insert("refused"));
            };
            await bob.sync.start();
            expect(bob.rows()).toEqual(["a"]);
            expect(JSON.parse(bob.kept.at(-1)!).scenes[SCENE].rootBlockIds).toEqual(["before", "late"]);
            expect(bob.notices).toContainEqual({ kind: "refused", reason: "syncing" });
            expect(bob.sync.getView().state).toBe("online");
        });

        it.each([
            ["a save fails", (bob: Window) => { bob.failSettle = true; }, (bob: Window) => { bob.failSettle = false; }],
            ["the local history cannot record", (bob: Window) => { bob.failKeep = true; }, (bob: Window) => { bob.failKeep = false; }],
        ])("takes nothing when %s, works offline, and takes the version once it can", async (_label, breakIt, mendIt) => {
            const server = await teamWithOneRow();
            const bob = new Window(server, "bob");
            bob.document.scenes[SCENE].rootBlockIds.push("mine");
            breakIt(bob);
            await bob.sync.start();
            expect(bob.rows()).toEqual(["mine"]);
            expect(bob.sync.getView().state).toBe("offline");
            expect(bob.sink).toBeNull();
            expect(bob.notices.map(notice => notice.kind)).toContain("local-keep-failed");
            // Editing on is editing the author's own copy.
            bob.edit(insert("more"));
            expect(bob.rows()).toEqual(["mine", "more"]);
            expect(server.document.scenes[SCENE].rootBlockIds).toEqual(["a"]);

            mendIt(bob);
            bob.setOnline(false);
            bob.setOnline(true);
            await settle();
            await settle();
            expect(bob.rows()).toEqual(["a"]);
            expect(JSON.parse(bob.kept.at(-1)!).scenes[SCENE].rootBlockIds).toEqual(["mine", "more"]);
        });

        it("takes nothing when the project is closed while its copy is being recorded", async () => {
            const server = await teamWithOneRow();
            const bob = new Window(server, "bob");
            bob.document.scenes[SCENE].rootBlockIds.push("mine");
            bob.duringKeep = () => bob.sync.stop();
            await bob.sync.start();
            await settle();
            expect(bob.rows()).toEqual(["mine"]);
            expect(bob.sink).toBeNull();
            expect(bob.state).toBeNull();
            expect(bob.notices.map(notice => notice.kind)).not.toContain("local-keep-failed");
        });

        it("takes nothing when the connection is switched during the adoption, and agrees again on the new one", async () => {
            const server = await teamWithOneRow();
            const bob = new Window(server, "bob");
            bob.document.scenes[SCENE].rootBlockIds.push("mine");
            let once = true;
            bob.duringKeep = () => {
                if (once) bob.swapLinkSilently();
                once = false;
            };
            await bob.sync.start();
            expect(bob.rows()).toEqual(["mine"]);
            expect(bob.sync.getView().state).not.toBe("online");

            bob.setOnline(false);
            bob.setOnline(true);
            await settle();
            await settle();
            expect(bob.rows()).toEqual(["a"]);
            expect(bob.sync.getView().state).toBe("online");
        });
    });

    describe("the kernel, agreed per connection before anything is synced", () => {
        it("syncs nothing with a server on another kernel, keeps every edit, and replays them once both match", async () => {
            const server = new FakeServer();
            const ada = new Window(server, "ada");
            await ada.sync.start();
            ada.edit(insert("a"));
            await settle();
            ada.setOnline(false);
            ada.edit(insert("offline"));

            // The server is upgraded while ada is away.
            server.kernel = KERNEL_VERSION + 1;
            server.call("bob", "doc.intent", { clientId: "bob:1", document: { doc: "story", storyId: STORY }, op: insert("bobs") });
            const askedBefore = server.asked.length;
            ada.setOnline(true);
            await settle();
            expect(ada.sync.getView().state).toBe("offline");
            expect(ada.notices).toContainEqual({ kind: "kernel-mismatch", ours: KERNEL_VERSION, theirs: KERNEL_VERSION + 1 });
            expect(server.asked.slice(askedBefore).filter(call => call.method !== "doc.head")).toEqual([]);
            // Not bob's edit, and ada's edits stay in her copy.
            expect(ada.rows()).toEqual(["a", "offline"]);
            ada.edit(insert("still"));
            expect(ada.sink).toBeNull();
            expect(server.document.scenes[SCENE].rootBlockIds).toEqual(["a", "bobs"]);

            // A reconnect on the same mismatch does not say it again.
            ada.setOnline(false);
            ada.setOnline(true);
            await settle();
            expect(ada.notices.filter(notice => notice.kind === "kernel-mismatch")).toHaveLength(1);

            server.kernel = KERNEL_VERSION;
            ada.setOnline(false);
            ada.setOnline(true);
            await settle();
            await settle();
            expect(ada.sync.getView().state).toBe("online");
            expect(server.document.scenes[SCENE].rootBlockIds).toEqual(["a", "bobs", "offline", "still"]);
            expect(ada.rows()).toEqual(["a", "bobs", "offline", "still"]);
        });

        it("syncs nothing with a server that does not say which kernel it runs, and adopts nothing over the copy", async () => {
            const server = new FakeServer();
            server.headSays = "nothing";
            server.call("bob", "doc.intent", { clientId: "bob:1", document: { doc: "story", storyId: STORY }, op: insert("bobs") });
            const ada = new Window(server, "ada");
            ada.document.scenes[SCENE].rootBlockIds.push("mine");
            await ada.sync.start();
            expect(ada.sync.getView().state).toBe("offline");
            expect(ada.notices).toContainEqual({ kind: "kernel-mismatch", ours: KERNEL_VERSION });
            expect(server.asked.filter(call => call.link !== undefined).map(call => call.method)).toEqual(["doc.head"]);
            expect(ada.rows()).toEqual(["mine"]);
            expect(ada.kept).toEqual([]);
            // An effect the old server still publishes is not applied.
            server.call("bob", "doc.intent", { clientId: "bob:2", document: { doc: "story", storyId: STORY }, op: insert("bobs2") });
            expect(ada.rows()).toEqual(["mine"]);
        });

        it("ignores an event that arrives before the kernel is agreed, and reads it from the log after", async () => {
            const server = new FakeServer();
            const ada = new Window(server, "ada");
            ada.state = { seq: 0 };
            server.kernel = KERNEL_VERSION + 1;
            await ada.sync.start();
            const effect = server.call("bob", "doc.intent", { clientId: "bob:1", document: { doc: "story", storyId: STORY }, op: insert("bobs") });
            ada.deliverRaw?.({ kind: "doc-effect", effect: (effect as { value: { effect: unknown } }).value.effect });
            expect(ada.rows()).toEqual([]);
            expect(ada.sync.getView().seq).toBe(0);

            server.kernel = KERNEL_VERSION;
            ada.setOnline(false);
            ada.setOnline(true);
            await settle();
            expect(ada.rows()).toEqual(["bobs"]);
            expect(ada.sync.getView()).toMatchObject({ state: "online", seq: 1 });
        });

        it("keeps an edit queued across a reconnect it was not told of, and lands it once the new connection agrees", async () => {
            const server = new FakeServer();
            const ada = new Window(server, "ada");
            await ada.sync.start();
            ada.edit(insert("a"));
            await settle();
            // The edit is handed to the server, and the socket is replaced before it goes out.
            ada.edit(insert("queued"));
            ada.swapLinkSilently();
            await settle();
            await settle();
            await settle();
            // The new connection refused it (nothing agreed there); the window agreed again and replayed it.
            expect(server.asked.some(call => call.method === "doc.intent" && call.link === "ada-2")).toBe(true);
            expect(server.agreed.has("ada-2")).toBe(true);
            expect(server.document.scenes[SCENE].rootBlockIds).toEqual(["a", "queued"]);
            expect(ada.rows()).toEqual(["a", "queued"]);
            expect(ada.sync.getView().state).toBe("online");
            expect(ada.notices.filter(notice => notice.kind === "refused")).toEqual([]);
        });

        it("does not send an edit made after the connection changed but before it was told", async () => {
            const server = new FakeServer();
            const ada = new Window(server, "ada");
            await ada.sync.start();
            ada.swapLinkSilently();
            ada.edit(insert("mine"));
            // Into her copy at once, not to a connection nothing was agreed on.
            expect(ada.rows()).toEqual(["mine"]);
            expect(server.asked.filter(call => call.method === "doc.intent")).toEqual([]);
            await settle();
            await settle();
            expect(server.document.scenes[SCENE].rootBlockIds).toEqual(["mine"]);
            expect(ada.sync.getView().state).toBe("online");
        });
    });

    it("holds arriving effects while a past version is on screen and applies them after", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada");
        const bob = new Window(server, "bob");
        await ada.sync.start();
        await bob.sync.start();
        ada.sync.holdEffects(true);
        bob.edit(insert("a"));
        await settle();
        expect(ada.rows()).toEqual([]);
        ada.sync.holdEffects(false);
        expect(ada.rows()).toEqual(["a"]);
    });

    it("takes the offline base from the present, not from a past version on screen", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada");
        const bob = new Window(server, "bob");
        await ada.sync.start();
        await bob.sync.start();
        ada.edit(insert("a"));
        await settle();

        // The connection goes and comes back while Ada looks at the empty first version.
        const present = ada.document;
        ada.sync.holdEffects(true);
        ada.document = fresh();
        ada.setOnline(false);
        for (let i = 0; i < 3; i += 1) await settle();
        bob.edit(insert("b"));
        ada.setOnline(true);
        for (let i = 0; i < 5; i += 1) await settle();
        expect(ada.rows()).toEqual([]);

        ada.document = present;
        ada.sync.holdEffects(false);
        for (let i = 0; i < 8; i += 1) await settle();

        expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
        expect(ada.rows()).toEqual(["a", "b"]);
        expect(server.log.map(effect => effect.op.op)).toEqual(["insert-block", "insert-block"]);
    });

    it("keeps an edit answered 'not reached' while a past version is on screen for the present", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada");
        await ada.sync.start();
        let open!: () => void;
        ada.answerGate = new Promise<void>(resolve => (open = resolve));
        ada.edit(insert("a"));
        const present = ada.document;
        ada.sync.holdEffects(true);
        ada.document = fresh();
        ada.setOnline(false);
        open();
        ada.answerGate = null;
        for (let i = 0; i < 3; i += 1) await settle();
        expect(ada.rows()).toEqual([]);

        ada.document = present;
        ada.sync.holdEffects(false);
        for (let i = 0; i < 3; i += 1) await settle();
        ada.setOnline(true);
        for (let i = 0; i < 8; i += 1) await settle();

        expect(ada.rows()).toEqual(["a"]);
        expect(server.document.scenes[SCENE].rootBlockIds).toEqual(["a"]);
    });

    it("starts again from the last saved version when the log no longer reaches back to it", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada");
        await ada.sync.start();
        ada.edit(insert("a"));
        await settle();
        // The server cleared its log past this window's seq while it was away.
        const again = new Window(server, "ada");
        again.document = structuredClone(ada.document);
        again.state = { seq: 0 };
        server.prunedThrough = 1;
        await again.sync.start();
        expect(again.sync.getView().state).toBe("online");
        // The fake's base is the empty story at seq 0; with the log still holding seq 1 it reads on to it.
        expect(again.rows()).toEqual(["a"]);
    });

    describe("a copy found to differ from the server's", () => {
        /** Bob's row `a` does not apply to Ada's copy; everything after it does. */
        async function diverged(): Promise<{ server: FakeServer; ada: Window; bob: Window }> {
            const server = new FakeServer();
            const ada = new Window(server, "ada");
            const bob = new Window(server, "bob");
            await ada.sync.start();
            await bob.sync.start();
            ada.failApply = op => op.op === "insert-block" && op.block.id === "a";
            bob.edit(insert("a"));
            await settle();
            ada.failApply = null;
            bob.edit(insert("b"));
            await settle();
            expect(ada.rows()).toEqual(["b"]);
            expect(ada.notices.at(-1)?.kind).toBe("diverged");
            return { server, ada, bob };
        }

        it("starts again from the server when the project opens again, though more effects were applied since", async () => {
            const { server, ada } = await diverged();
            ada.sync.stop();

            const again = new Window(server, "ada");
            again.document = structuredClone(ada.document);
            again.state = ada.state;
            await again.sync.start();

            expect(again.rows()).toEqual(["a", "b"]);
            expect(again.kept).toHaveLength(1);
            expect(again.state?.seq).toBe(2);
        });

        it("starts again from the server on the next connection, and still sends what was edited offline", async () => {
            const { server, ada, bob } = await diverged();
            ada.setOnline(false);
            for (let i = 0; i < 3; i += 1) await settle();
            ada.edit(update("b", "offline"));

            ada.setOnline(true);
            for (let i = 0; i < 8; i += 1) await settle();

            expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
            expect(ada.rows()).toEqual(["a", "b"]);
            expect(bob.text("b")).toBe("offline");
            expect(ada.text("b")).toBe("offline");
            expect(ada.state?.seq).toBe(server.log.length);
        });

        it("does not send what was edited offline over a version put back meanwhile", async () => {
            const { server, ada } = await diverged();
            ada.setOnline(false);
            for (let i = 0; i < 3; i += 1) await settle();
            ada.edit(insert("c"));
            server.restore("bob");

            ada.setOnline(true);
            for (let i = 0; i < 8; i += 1) await settle();

            expect(ada.rows()).toEqual([]);
            expect(server.document.scenes[SCENE].rootBlockIds).toEqual([]);
            expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [{ kind: "story", op: { op: "insert-block" } }] });
        });

        it("still starts again when it closed offline in between", async () => {
            const { server, ada } = await diverged();
            ada.setOnline(false);
            for (let i = 0; i < 3; i += 1) await settle();
            ada.edit(insert("c"));
            ada.sync.stop();

            const again = new Window(server, "ada");
            again.document = structuredClone(ada.document);
            again.state = ada.state;
            await again.sync.start();

            expect(again.rows()).toEqual(["a", "b", "c"]);
        });
    });

    describe("a version put back as the current state", () => {
        const SCHEMA = "editor/save-schema.json";
        const reconnect = async (ada: Window) => {
            ada.setOnline(true);
            for (let i = 0; i < 12; i += 1) await settle();
        };

        it("reaches a window that is open", async () => {
            const server = new FakeServer();
            const ada = new Window(server, "ada");
            await ada.sync.start();
            ada.edit(insert("a"));
            await settle();

            server.restore("bob");
            for (let i = 0; i < 6; i += 1) await settle();

            expect(ada.rows()).toEqual([]);
            // Told once, though the log and the topic both say so.
            expect(ada.notices.filter(notice => notice.kind === "restored")).toMatchObject([{ kind: "restored", by: "bob" }]);
            ada.edit(insert("b"));
            await settle();
            expect(server.document.scenes[SCENE].rootBlockIds).toEqual(["b"]);
            expect(ada.rows()).toEqual(["b"]);
        });

        it("reaches a teammate who was away when it was made, with what was edited since on top", async () => {
            const server = new FakeServer();
            const ada = new Window(server, "ada");
            const bob = new Window(server, "bob");
            await ada.sync.start();
            await bob.sync.start();
            ada.edit(insert("a"));
            await settle();
            ada.sync.stop();

            server.restore("bob");
            for (let i = 0; i < 6; i += 1) await settle();
            bob.edit(insert("b"));
            await settle();

            const again = new Window(server, "ada");
            again.document = structuredClone(ada.document);
            again.state = ada.state;
            await again.sync.start();

            expect(again.rows()).toEqual(["b"]);
            expect(again.sync.getView()).toMatchObject({ state: "online", seq: 3, conflicts: [] });
            expect(again.notices).toContainEqual({ kind: "restored", revision: "r0", by: "bob" });
        });

        it("is not overwritten by what a teammate edited offline before it, which is kept for them", async () => {
            const server = new FakeServer();
            const ada = new Window(server, "ada", true);
            await ada.sync.start();
            ada.edit(insert("a", "one"));
            await settle();
            ada.setOnline(false);
            await settle();
            ada.edit(update("a", "offline"));
            ada.edit(insert("c", "new"));
            ada.disk.set(SCHEMA, "ada offline");
            server.restore("bob", new Map([[SCHEMA, "restored"]]));

            await reconnect(ada);

            expect(ada.sync.getView().state).toBe("online");
            expect(server.document.scenes[SCENE].rootBlockIds).toEqual([]);
            expect(server.files.get(SCHEMA)).toBe("restored");
            expect(ada.rows()).toEqual([]);
            expect(ada.disk.get(SCHEMA)).toBe("restored");
            const conflicts = ada.sync.getView().conflicts;
            expect(conflicts.map(conflict => conflict.kind).sort()).toEqual(["file", "story", "story"]);
            const added = conflicts.findIndex(conflict => conflict.kind === "story" && conflict.op.op === "insert-block");
            expect(conflicts[added]).toMatchObject({ mine: { scenes: { [SCENE]: { rootBlockIds: ["a", "c"] } } } });

            // And what was kept can still be put over it.
            expect(await ada.sync.overrideConflict(added)).toBe(true);
            await settle();
            expect(server.document.scenes[SCENE].rootBlockIds).toEqual(["c"]);
        });

        it("is taken from the log when the window was never told of it", async () => {
            const server = new FakeServer();
            const ada = new Window(server, "ada");
            const bob = new Window(server, "bob");
            await ada.sync.start();
            await bob.sync.start();
            ada.edit(insert("a"));
            await settle();
            server.deaf = true;
            server.restore("bob");
            server.deaf = false;
            server.call("bob", "doc.intent", { clientId: "bob:1", document: { doc: "story", storyId: STORY }, op: insert("b") });
            for (let i = 0; i < 6; i += 1) await settle();

            expect(ada.rows()).toEqual(["b"]);
            expect(ada.sync.getView()).toMatchObject({ state: "online", seq: 3 });
            ada.edit(insert("c"));
            await settle();
            expect(server.document.scenes[SCENE].rootBlockIds).toEqual(["b", "c"]);
        });

        it("keeps a file written here and not sent yet when it replaces it", async () => {
            const server = new FakeServer();
            const ada = new Window(server, "ada", true);
            await ada.sync.start();
            ada.writeFile(SCHEMA, "unsent");
            server.restore("bob", new Map([[SCHEMA, "restored"]]));
            for (let i = 0; i < 8; i += 1) await settle();

            expect(ada.disk.get(SCHEMA)).toBe("restored");
            const conflicts = ada.sync.getView().conflicts;
            expect(conflicts).toMatchObject([{ kind: "file", path: SCHEMA, reason: "conflict" }]);
            expect(new TextDecoder().decode((conflicts[0] as { mine: Uint8Array }).mine)).toBe("unsent");
        });

        it("leaves the window offline while the version cannot be read, rather than editing the old copy as if it were current", async () => {
            const server = new FakeServer();
            const ada = new Window(server, "ada");
            await ada.sync.start();
            ada.edit(insert("a"));
            await settle();
            server.baseUnreadable = true;
            server.restore("bob");
            for (let i = 0; i < 6; i += 1) await settle();
            expect(ada.sync.getView().state).toBe("offline");
            ada.edit(insert("b"));
            expect(ada.rows()).toEqual(["a", "b"]);

            server.baseUnreadable = false;
            ada.setOnline(false);
            await settle();
            await reconnect(ada);
            expect(ada.rows()).toEqual([]);
            expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [{ kind: "story", op: { op: "insert-block" } }] });
        });
    });

    // Each scenario here waits on real timers, most of them several looks long: half a second a look
    // where a timer fires on time, and noticeably more on a busy Windows host, where the longest of
    // them have run past the five seconds a test is given.
    describe("files that travel whole", { timeout: 20_000 }, () => {
        const SCHEMA = "editor/save-schema.json";
        const VARIABLES = "editor/variables.json";

        it("holds incoming files when pending edits fail to save", async () => {
            const server = new FakeServer();
            const ada = new Window(server, "ada", true);
            await ada.sync.start();
            ada.disk.set(SCHEMA, "author edit");
            ada.failFlush = true;
            const callsBefore = ada.flushCalls;
            server.call("bob", "doc.intent", {
                clientId: "bob:save-failure",
                document: { doc: "file", path: SCHEMA },
                op: { op: "put-file", content: { encoding: "utf8", data: "server change" } },
            });
            for (let i = 0; i < 4; i += 1) await settle();
            const calls = ada.flushCalls - callsBefore;
            const state = ada.sync.getView();
            const text = ada.disk.get(SCHEMA);
            ada.failFlush = false;

            expect(text).toBe("author edit");
            expect(calls).toBe(1);
            expect(state).toMatchObject({ state: "offline", seq: 0 });

            ada.setOnline(false);
            await settle();
            ada.setOnline(true);
            for (let i = 0; i < 5; i += 1) await settle();
            expect(ada.sync.getView().conflicts).toHaveLength(1);
            expect(new TextDecoder().decode((ada.sync.getView().conflicts[0] as { mine: Uint8Array }).mine)).toBe("author edit");
        });
        it("reads, writes, removes and fetches nothing for a file whose path no team project shares", async () => {
            // The path of a file effect is its sender's to choose, and nothing between the message and
            // the disk asked whether it was a path a team project shares: a file was written, read
            // back as a conflict or deleted wherever the path said.
            const server = new FakeServer();
            const ada = new Window(server, "ada", true);
            await ada.sync.start();
            for (let i = 0; i < 4; i += 1) await settle();
            const text = { encoding: "utf8", data: "theirs" };
            const hostile: Array<{ path: string; content: unknown }> = [
                { path: "../outside.txt", content: text },
                { path: "scripts/../../outside.txt", content: text },
                { path: ".nlstudio/team/state.json", content: null },
                { path: ".NLStudio/dev-mode/scripts/compiled.js", content: text },
                { path: ".lore/config.toml", content: text },
                { path: ".Lore./config.toml", content: text },
                { path: ".git/hooks/pre-commit", content: text },
                { path: "scripts/node_modules/dep/index.js", content: text },
                { path: "scripts/main.ts:hidden", content: text },
                { path: "scripts/nul.ts", content: text },
                { path: "editor/story/index.json", content: text },
                { path: "Editor/UI/uidoc.json", content: text },
                { path: "../outside.bin", content: { blob: { transferId: "t1", digest: "0".repeat(64), size: 1 } } },
            ];
            // What is already there, and what the effects would have deleted or read back.
            ada.disk.set(".nlstudio/team/state.json", "mine");
            ada.disk.set("../outside.txt", "mine");
            const before = JSON.stringify([...ada.disk]);
            ada.reads.length = 0;
            let seq = ada.sync.getView().seq;
            for (const { path, content } of hostile) {
                seq += 1;
                ada.deliverRaw?.({
                    kind: "doc-effect",
                    effect: { seq, clientId: `mallory:${seq}`, by: "mallory", document: { doc: "file", path }, op: { op: "put-file", content }, at: "" },
                });
                for (let i = 0; i < 6; i += 1) await settle();
            }

            expect(JSON.stringify([...ada.disk])).toBe(before);
            expect(ada.reads).toEqual([]);
            expect(ada.collects).toEqual([]);
            expect(ada.sync.getView().conflicts).toEqual([]);
            expect(ada.notices.filter(notice => notice.kind === "diverged")).toHaveLength(hostile.length);
            // Each was stepped over, so the file that follows them still lands.
            expect(ada.sync.getView().seq).toBe(seq);
            ada.deliverRaw?.({
                kind: "doc-effect",
                effect: { seq: seq + 1, clientId: "bob:1", by: "bob", document: { doc: "file", path: SCHEMA }, op: { op: "put-file", content: text }, at: "" },
            });
            for (let i = 0; i < 6; i += 1) await settle();
            expect(ada.disk.get(SCHEMA)).toBe("theirs");
            expect(ada.sync.getView().seq).toBe(seq + 1);
        });

        it("asks the server for no file whose path no team project shares when it starts from a version", async () => {
            // The listing a window starts from is the server's. A path in it that is neither a
            // document nor a file that travels whole was fetched before it was dropped.
            class Listing extends FakeServer {
                readonly fetched: string[] = [];
                override call(by: string, method: string, params: Record<string, unknown>, link?: string) {
                    const answer = super.call(by, method, params, link);
                    if (method !== "doc.base" || !answer.ok) return answer;
                    if (params.path === undefined) {
                        const value = answer.value as { files: unknown[] };
                        const extra = [
                            { path: "../outside.txt", size: 4 },
                            { path: ".nlstudio/team/state.json", size: 4 },
                            { path: ".Lore/config.toml", size: 4 },
                            { path: "Editor/UI/uidoc.json", size: 4 },
                            { path: "../big.bin", digest: "d", size: 4, transferId: "t1" },
                            { path: "scripts/nul.ts", digest: "d", size: 4 },
                            { path: "scripts/ok.ts", size: 4 },
                        ];
                        return { ok: true as const, value: { ...value, files: [...value.files, ...extra] } };
                    }
                    this.fetched.push(params.path as string);
                    if (params.path === BASE_PATH) return answer;
                    return { ok: true as const, value: { seq: 0, revision: "r0", path: params.path, size: 4, offset: 0, chunk: btoa("good") } };
                }
            }
            const server = new Listing();
            const ada = new Window(server, "ada", true);
            await ada.sync.start();
            for (let i = 0; i < 6; i += 1) await settle();

            expect(ada.sync.getView().state).toBe("online");
            expect([...new Set(server.fetched)].sort()).toEqual([BASE_PATH, "scripts/ok.ts"].sort());
            expect(ada.collects).toEqual([]);
            expect([...ada.disk.keys()]).toEqual(["scripts/ok.ts"]);
            expect(ada.disk.get("scripts/ok.ts")).toBe("good");
        });

        describe("a file the server sends more of than it announced", () => {
            /**
             * A server whose listing names one more file, answered a chunk at a time by `answer`.
             * Each answer is counted, and the server gives up by itself after a few: a window that
             * goes on asking is the failure, and the test has to end to say so.
             */
            class Sending extends FakeServer {
                asks = 0;
                constructor(
                    private readonly entry: Record<string, unknown>,
                    private readonly answer: (ask: number, offset: number) => { size?: number; chunk: string },
                ) {
                    super();
                }
                override call(by: string, method: string, params: Record<string, unknown>, link?: string) {
                    const path = this.entry.path as string;
                    if (params.path !== path || (method !== "doc.base" && method !== "doc.files" && method !== "doc.file")) {
                        const answered = super.call(by, method, params, link);
                        if (!answered.ok || method !== "doc.base" || params.path !== undefined) return answered;
                        const value = answered.value as { files: unknown[] };
                        return { ok: true as const, value: { ...value, files: [...value.files, this.entry] } };
                    }
                    if (method === "doc.file" && this.entry.digest !== undefined) {
                        return { ok: true as const, value: { seq: this.log.length, path, revision: "r0", ...this.entry } };
                    }
                    this.asks += 1;
                    const offset = (params.offset as number | undefined) ?? 0;
                    const part = this.asks > 8 ? { size: offset, chunk: "" } : this.answer(this.asks, offset);
                    return { ok: true as const, value: { seq: method === "doc.file" ? this.log.length : 0, revision: "r0", path, offset, ...part, chunk: btoa(part.chunk) } };
                }
            }
            const FILE = "scripts/big.ts";
            const started = async (server: FakeServer) => {
                const ada = new Window(server, "ada", true);
                await ada.sync.start();
                for (let i = 0; i < 6; i += 1) await settle();
                return ada;
            };

            it("takes a file that arrives in several chunks of the size announced", async () => {
                const server = new Sending({ path: FILE, size: 10 }, (ask, offset) => ({ size: 10, chunk: "abcdefghij".slice(offset, offset + 4) }));
                const ada = await started(server);
                expect(ada.disk.get(FILE)).toBe("abcdefghij");
                expect(server.asks).toBe(3);
                expect(ada.sync.getView().state).toBe("online");
            });

            it("stops reading a file whose size the server keeps raising", async () => {
                const server = new Sending({ path: FILE, size: 4 }, (ask, offset) => ({ size: offset + 8, chunk: "abcd" }));
                const ada = await started(server);
                expect(server.asks).toBe(2);
                expect(ada.disk.has(FILE)).toBe(false);
                expect(ada.sync.getView().state).not.toBe("online");
            });

            it("keeps nothing of a file whose one chunk is longer than the file", async () => {
                const server = new Sending({ path: FILE, size: 4 }, () => ({ size: 4, chunk: "abcdefghijklmnop" }));
                const ada = await started(server);
                expect(server.asks).toBe(1);
                expect(ada.disk.has(FILE)).toBe(false);
                expect(ada.sync.getView().state).not.toBe("online");
            });

            it("reads no more for a note than the note said its file is", async () => {
                const server = new Sending({ path: FILE, digest: "d", size: 4 }, (ask, offset) => ({ size: 12, chunk: "abcdefghijkl".slice(offset, offset + 6) }));
                const ada = await started(server);
                expect(server.asks).toBe(1);
                expect(ada.disk.has(FILE)).toBe(false);
                expect(ada.sync.getView().state).not.toBe("online");
            });

            it("puts nothing back from a file that arrives longer than announced", async () => {
                const server = new Sending({ path: FILE }, (ask, offset) => (ask === 1 ? { size: 8, chunk: "abcd" } : { size: 8, chunk: "efghijklmnop".slice(0, 12) }));
                const ada = new Window(server, "ada", true);
                ada.state = { seq: 0 };
                await ada.sync.start();
                for (let i = 0; i < 6; i += 1) await settle();
                ada.disk.set(FILE, "mine");
                await (ada.sync as unknown as { putBack(path: string): Promise<void> }).putBack(FILE);
                for (let i = 0; i < 6; i += 1) await settle();
                expect(server.asks).toBe(2);
                expect(ada.disk.get(FILE)).toBe("mine");
                expect(ada.notices.at(-1)).toMatchObject({ kind: "diverged" });
            });
        });

        it("puts nothing back at a path no team project shares", async () => {
            const server = new FakeServer();
            const ada = new Window(server, "ada", true);
            await ada.sync.start();
            for (let i = 0; i < 4; i += 1) await settle();
            // The server has no such file, so putting it back as the server has it is deleting it.
            ada.disk.set("../outside.txt", "mine");
            ada.disk.set(".nlstudio/team/state.json", "mine");
            ada.reads.length = 0;
            const putBack = (path: string) => (ada.sync as unknown as { putBack(path: string): Promise<void> }).putBack(path);
            await putBack("../outside.txt");
            await putBack(".nlstudio/team/state.json");
            for (let i = 0; i < 6; i += 1) await settle();
            expect(ada.disk.get("../outside.txt")).toBe("mine");
            expect(ada.disk.get(".nlstudio/team/state.json")).toBe("mine");
            expect(ada.reads).toEqual([]);
            expect(ada.notices.filter(notice => notice.kind === "diverged")).toHaveLength(2);
        });

        it("writes nothing at a path the project does not share, whatever the server sends", async () => {
            // The fake server checks no path, as a hostile or compromised one would not.
            const server = new FakeServer();
            const ada = new Window(server, "ada", true);
            await ada.sync.start();
            const put = (path: string, data: string | null) => server.call("mallory", "doc.intent", {
                clientId: `mallory:${path}`,
                document: { doc: "file", path },
                op: { op: "put-file", content: data === null ? null : { encoding: "utf8", data } },
            });
            ada.disk.set(".git/config", "[core]\n");
            const hostile = [
                ".git/config",
                ".GIT/config",
                ".git./config",
                "GIT~1/config",
                ".nlstudio/build/last-run.json",
                ".lore/config.toml",
                "../outside.txt",
                "Editor/Story/index.json",
            ];
            for (const path of hostile) put(path, "[core]\n\tfsmonitor = calc.exe\n");
            put(".git/config", null);
            put(SCHEMA, "server change");
            for (let i = 0; i < 8; i += 1) await settle();

            // The effects were passed over, not stuck on: the one after them landed.
            expect(ada.disk.get(SCHEMA)).toBe("server change");
            expect([...ada.disk.keys()].sort()).toEqual([".git/config", SCHEMA].sort());
            expect(ada.disk.get(".git/config")).toBe("[core]\n");
            expect(ada.sync.getView()).toMatchObject({ state: "online", seq: hostile.length + 2 });
            expect(ada.sync.getView().conflicts).toEqual([]);
            expect(ada.notices.filter(notice => notice.kind === "diverged")).toHaveLength(hostile.length + 1);
        });

        /** Long enough for the look after a write to have run and its answer to have landed. */
        const afterScan = async () => {
            await new Promise(resolve => setTimeout(resolve, 450));
            for (let i = 0; i < 10; i += 1) await settle();
        };

        describe("an asset's content, replaced where it is", () => {
            // An asset's content file is named by the asset's id: replacing an image, or saving a text
            // asset, writes new bytes at the same path. Its record states their digest.
            const IMAGE = "00000000-0000-4000-8000-0000000000a1";
            const OTHER = "00000000-0000-4000-8000-0000000000a2";
            const CONTENT = "assets/content/00/00/00000000400080000000000000a1";
            const IMAGES = "assets/assets.metadata.image.json";
            /** The image records: `IMAGE` holding `pixels`, and whatever else is given. */
            const records = (pixels: string, others: Record<string, unknown> = {}) => JSON.stringify({
                [IMAGE]: { id: IMAGE, type: "image", name: "classroom", hash: `d:${pixels}` },
                ...others,
            });
            /** A project that holds the one image, on the server and in each of these windows. */
            const holding = (server: FakeServer, ...windows: Window[]) => {
                server.files.set(IMAGES, records("old pixels"));
                server.saved.set(CONTENT, "old pixels");
                for (const window of windows) {
                    window.disk.set(IMAGES, records("old pixels"));
                    window.disk.set(CONTENT, "old pixels");
                }
            };
            const puts = (server: FakeServer) => server.putsAsked.filter(path => path.startsWith("assets/"));
            /** Bytes too many to travel inside an edit: these go as a transfer. */
            const large = (whose: string) => `${whose} pixels ${"x".repeat(70_000)}`;
            const recordsOf = (pixels: string) => JSON.stringify({ [IMAGE]: { id: IMAGE, type: "image", name: "classroom", hash: digestOf(pixels) } });

            describe("too large to travel inside an edit", () => {
                // Found on a real server: the fake carried every file inline, and inline bytes come
                // back to the window that sent them. A transfer does not.
                it("leaves the window that sent it owed nothing, and its author told of nothing", async () => {
                    const server = new FakeServer();
                    const ada = new Window(server, "ada", true);
                    const bob = new Window(server, "bob", true);
                    ada.transfers = true;
                    bob.transfers = true;
                    holding(server, ada, bob);
                    await ada.sync.start();
                    await bob.sync.start();
                    ada.setOnline(false);
                    await settle();
                    ada.writeFile(CONTENT, large("ada"));
                    ada.writeFile(IMAGES, recordsOf(large("ada")));
                    ada.setOnline(true);
                    await afterScan();
                    expect(puts(server)).toEqual([CONTENT, IMAGES]);
                    expect(server.lastFileContent).toEqual({ encoding: "utf8", data: recordsOf(large("ada")) });
                    expect(server.heldAs.has(CONTENT)).toBe(true);
                    expect(bob.disk.get(CONTENT)).toBe(large("ada"));
                    expect(ada.disk.get(CONTENT)).toBe(large("ada"));
                    expect(ada.state?.owed).toBeUndefined();
                    expect(ada.notices.filter(notice => notice.kind === "files-owed")).toEqual([]);
                    expect(ada.collects).toEqual([]);
                });

                it("is the author's own again in their folder when they keep their version over a teammate's", async () => {
                    const server = new FakeServer();
                    const ada = new Window(server, "ada", true);
                    const bob = new Window(server, "bob", true);
                    ada.transfers = true;
                    bob.transfers = true;
                    holding(server, ada, bob);
                    await ada.sync.start();
                    await bob.sync.start();
                    ada.setOnline(false);
                    await settle();
                    ada.writeFile(CONTENT, large("ada"));
                    ada.writeFile(IMAGES, recordsOf(large("ada")));
                    // Bob replaces it too, online: his bytes as a transfer, and then his record.
                    server.blobs.set("bob-upload", large("bob"));
                    const asBob = (path: string, content: TeamFileContent) => server.call("bob", "doc.intent", {
                        clientId: `bob:${path}`,
                        document: { doc: "file", path },
                        op: { op: "put-file", content },
                    });
                    asBob(CONTENT, { blob: { transferId: "bob-upload", digest: digestOf(large("bob")), size: large("bob").length } });
                    asBob(IMAGES, { encoding: "utf8", data: recordsOf(large("bob")) });
                    await afterScan();
                    expect(server.files.get(CONTENT)).toBe(large("bob"));
                    expect(bob.disk.get(CONTENT)).toBe(large("bob"));
                    ada.setOnline(true);
                    await afterScan();
                    // Bob's is the project's, in Ada's folder too; hers waits on the record's conflict.
                    expect(ada.disk.get(CONTENT)).toBe(large("bob"));
                    expect(ada.sync.getView().conflicts).toHaveLength(1);

                    expect(await ada.sync.overrideConflict(0)).toBe(true);
                    await afterScan();
                    expect(server.files.get(CONTENT)).toBe(large("ada"));
                    expect(bob.disk.get(CONTENT)).toBe(large("ada"));
                    expect(bob.disk.get(IMAGES)).toBe(recordsOf(large("ada")));
                    // The bytes she kept are in her own folder, not only everybody else's.
                    expect(ada.disk.get(CONTENT)).toBe(large("ada"));
                    expect(ada.disk.get(IMAGES)).toBe(recordsOf(large("ada")));
                    expect(ada.state?.owed).toBeUndefined();
                    expect(ada.aside?.size).toBe(0);
                });
            });

            it("is sent when it was replaced offline, ahead of its record", async () => {
                const server = new FakeServer();
                const ada = new Window(server, "ada", true);
                holding(server, ada);
                await ada.sync.start();
                ada.setOnline(false);
                await settle();

                ada.writeFile(CONTENT, "new pixels");
                ada.writeFile(IMAGES, records("new pixels"));
                ada.setOnline(true);
                await afterScan();

                expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
                expect(puts(server)).toEqual([CONTENT, IMAGES]);
                expect(server.files.get(CONTENT)).toBe("new pixels");
                expect(server.files.get(IMAGES)).toBe(records("new pixels"));
                // Agreed now as its record states it: a second look finds nothing more to send.
                ada.setOnline(false);
                await settle();
                ada.setOnline(true);
                await afterScan();
                expect(puts(server)).toEqual([CONTENT, IMAGES]);
            });

            it("is written over what is here when somebody else replaced it, and is nobody's conflict", async () => {
                const server = new FakeServer();
                const ada = new Window(server, "ada", true);
                holding(server, ada);
                await ada.sync.start();
                const put = (data: string) => server.call("bob", "doc.intent", {
                    clientId: `bob:${data}`,
                    document: { doc: "file", path: CONTENT },
                    op: { op: "put-file", content: { encoding: "utf8", data } },
                });
                put("bob pixels");
                for (let i = 0; i < 6; i += 1) await settle();
                expect(ada.disk.get(CONTENT)).toBe("bob pixels");
                expect(ada.reloads).toBe(1);
                expect(ada.sync.getView().conflicts).toEqual([]);
                // Nothing of it goes back up: the bytes are the server's, whatever the record says so far.
                await afterScan();
                expect(puts(server)).toEqual([CONTENT]);
            });

            it("reaches a teammate when it was replaced offline: the new bytes, then the record of them", async () => {
                const server = new FakeServer();
                const ada = new Window(server, "ada", true);
                const bob = new Window(server, "bob", true);
                holding(server, ada, bob);
                await ada.sync.start();
                await bob.sync.start();
                ada.setOnline(false);
                await settle();

                ada.writeFile(CONTENT, "new pixels");
                ada.writeFile(IMAGES, records("new pixels"));
                ada.setOnline(true);
                await afterScan();

                expect(bob.disk.get(CONTENT)).toBe("new pixels");
                expect(bob.disk.get(IMAGES)).toBe(records("new pixels"));
                expect(bob.sync.getView().conflicts).toEqual([]);
                // Her own file, back from the server, is the one she has: nothing is written over it.
                expect(ada.disk.get(CONTENT)).toBe("new pixels");
                expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
            });

            describe("held against what its record states", () => {
                // Not every way a record changes brings the bytes with it: a version put back, a
                // version taken whole, a transfer that could not be collected. The file is then
                // asked of the server, like one that is missing.
                const flushTurns = async () => { for (let i = 0; i < 300; i += 1) await Promise.resolve(); };
                const versionReads = (server: FakeServer) => server.asked.filter(ask => ask.method === "doc.files").length;
                const putsRecord = (server: FakeServer, pixels: string) => server.call("bob", "doc.intent", {
                    clientId: `bob:record:${pixels}`,
                    document: { doc: "file", path: IMAGES },
                    op: { op: "put-file", content: { encoding: "utf8", data: records(pixels) } },
                });
                beforeEach(() => void vi.useFakeTimers());
                afterEach(() => void vi.useRealTimers());

                it("is brought down again when a version put back records other bytes for it", async () => {
                    const server = new FakeServer();
                    const ada = new Window(server, "ada", true);
                    holding(server, ada);
                    await ada.sync.start();
                    await flushTurns();

                    server.saved.set(CONTENT, "restored pixels");
                    server.restore("bob", new Map([[IMAGES, records("restored pixels")]]));
                    await flushTurns();
                    expect(ada.disk.get(IMAGES)).toBe(records("restored pixels"));
                    expect(ada.disk.get(CONTENT)).toBe("restored pixels");
                    expect(ada.state?.owed).toBeUndefined();
                    expect(ada.notices.filter(notice => notice.kind === "files-owed")).toEqual([]);
                });

                it("is not asked for when the version records the bytes that are here", async () => {
                    const server = new FakeServer();
                    const ada = new Window(server, "ada", true);
                    holding(server, ada);
                    await ada.sync.start();
                    await flushTurns();

                    server.restore("bob", new Map([[IMAGES, records("old pixels", { [OTHER]: { id: OTHER, type: "image", name: "corridor" } })]]));
                    await flushTurns();
                    expect(ada.sync.getView().seq).toBe(1);
                    expect(versionReads(server)).toBe(0);
                    expect(ada.disk.get(CONTENT)).toBe("old pixels");
                    expect(ada.state?.owed).toBeUndefined();
                });

                it("is asked for again while the server does not hold what the record states, and let go after a few times", async () => {
                    const server = new FakeServer();
                    const ada = new Window(server, "ada", true);
                    holding(server, ada);
                    await ada.sync.start();
                    await flushTurns();

                    // The version records bytes it does not hold yet: a transfer still on its way to it.
                    server.restore("bob", new Map([[IMAGES, records("restored pixels")]]));
                    await flushTurns();
                    expect(ada.disk.get(CONTENT)).toBe("old pixels");
                    expect(ada.state?.owed).toEqual([CONTENT]);
                    expect(versionReads(server)).toBeGreaterThan(0);

                    server.saved.set(CONTENT, "restored pixels");
                    await vi.advanceTimersByTimeAsync(31_000);
                    await flushTurns();
                    expect(ada.disk.get(CONTENT)).toBe("restored pixels");
                    expect(ada.state?.owed).toBeUndefined();

                    // And one the server never comes to hold is not asked for without end.
                    const eve = new Window(server, "eve", true);
                    eve.disk.set(IMAGES, records("restored pixels"));
                    eve.disk.set(CONTENT, "old pixels");
                    eve.state = { seq: 1 };
                    await eve.sync.start();
                    await flushTurns();
                    server.restore("bob", new Map([[IMAGES, records("never sent")]]));
                    await flushTurns();
                    expect(eve.state?.owed).toEqual([CONTENT]);
                    await vi.advanceTimersByTimeAsync(31_000 + 121_000 + 601_000);
                    await flushTurns();
                    expect(eve.state?.owed).toBeUndefined();
                    // What the server does hold is what a teammate opening the project gets: taken.
                    expect(eve.disk.get(CONTENT)).toBe("restored pixels");
                    const before = versionReads(server);
                    await vi.advanceTimersByTimeAsync(601_000);
                    expect(versionReads(server)).toBe(before);
                });

                it("is asked of the server when its record arrives and the bytes did not", async () => {
                    // A transfer that could not be collected, or a teammate's Studio from before
                    // replaced content was sent at all.
                    const server = new FakeServer();
                    const ada = new Window(server, "ada", true);
                    holding(server, ada);
                    await ada.sync.start();
                    await flushTurns();

                    server.saved.set(CONTENT, "bob pixels");
                    putsRecord(server, "bob pixels");
                    await flushTurns();
                    expect(ada.disk.get(IMAGES)).toBe(records("bob pixels"));
                    expect(ada.disk.get(CONTENT)).toBe("old pixels");
                    await vi.advanceTimersByTimeAsync(31_000);
                    await flushTurns();
                    expect(ada.disk.get(CONTENT)).toBe("bob pixels");
                    expect(ada.state?.owed).toBeUndefined();
                    expect(ada.notices.filter(notice => notice.kind === "files-owed")).toEqual([]);
                });

                it("is asked of the server when the edit that replaced it brought a transfer that is gone", async () => {
                    // Replaced online by a teammate while this window was away, and the server was
                    // started again since: its store of transfers is emptied when it starts.
                    const server = new FakeServer();
                    const ada = new Window(server, "ada", true);
                    holding(server, ada);
                    await ada.sync.start();
                    await flushTurns();

                    // The edit put the record here; its bytes are in the saved version alone.
                    ada.disk.set(IMAGES, records("bob pixels"));
                    server.saved.set(CONTENT, "bob pixels");
                    ada.sync.oweContent(CONTENT);
                    ada.sync.oweContent("../outside.png");
                    ada.sync.oweContent("editor/save-schema.json");
                    await flushTurns();
                    expect(ada.state?.owed).toEqual([CONTENT]);
                    expect(ada.notices.filter(notice => notice.kind === "files-owed")).toHaveLength(1);
                    await vi.advanceTimersByTimeAsync(31_000);
                    await flushTurns();
                    expect(ada.disk.get(CONTENT)).toBe("bob pixels");
                    expect(ada.state?.owed).toBeUndefined();
                });

                it("is asked of nobody when its bytes came just ahead of its record", async () => {
                    const server = new FakeServer();
                    const ada = new Window(server, "ada", true);
                    holding(server, ada);
                    await ada.sync.start();
                    await flushTurns();

                    server.call("bob", "doc.intent", {
                        clientId: "bob:content",
                        document: { doc: "file", path: CONTENT },
                        op: { op: "put-file", content: { encoding: "utf8", data: "bob pixels" } },
                    });
                    putsRecord(server, "bob pixels");
                    await flushTurns();
                    expect(ada.disk.get(CONTENT)).toBe("bob pixels");
                    expect(ada.state?.owed).toBeUndefined();
                    ada.reads.length = 0;
                    await vi.advanceTimersByTimeAsync(31_000);
                    await flushTurns();
                    expect(ada.reads).not.toContain(CONTENT);
                    expect(versionReads(server)).toBe(0);
                });
            });

            describe("replaced here while its record changed on the server", () => {
                // The record is the one file the two edits share, and it is refused: nothing says
                // nobody else replaced the asset too. Which bytes stand is then the author's to say,
                // by which record they keep - so the bytes go with the record, or not at all.
                const corridor = { [OTHER]: { id: OTHER, type: "image", name: "corridor" } };
                const asBob = (server: FakeServer, path: string, data: string) => server.call("bob", "doc.intent", {
                    clientId: `bob:${path}:${data.length}`,
                    document: { doc: "file", path },
                    op: { op: "put-file", content: { encoding: "utf8", data } },
                });
                const mine = (window: Window) => window.sync.getView().conflicts.map(conflict => (
                    conflict.kind === "file" ? { path: conflict.path, mine: conflict.mine === null ? null : new TextDecoder().decode(conflict.mine) } : null
                ));
                /** Ada replaces the image offline, Bob does `meanwhile` online, and Ada comes back. */
                const afterBoth = async (meanwhile: (server: FakeServer) => void, prepare?: (ada: Window) => void) => {
                    const server = new FakeServer();
                    const ada = new Window(server, "ada", true);
                    const bob = new Window(server, "bob", true);
                    prepare?.(ada);
                    holding(server, ada, bob);
                    await ada.sync.start();
                    await bob.sync.start();
                    ada.setOnline(false);
                    await settle();
                    ada.writeFile(CONTENT, "ada pixels");
                    ada.writeFile(IMAGES, records("ada pixels"));
                    meanwhile(server);
                    await afterScan();
                    server.putsAsked.length = 0;
                    ada.setOnline(true);
                    await afterScan();
                    return { server, ada, bob };
                };

                it("is not sent, and the conflict keeps the record alone", async () => {
                    const { server, ada, bob } = await afterBoth(server => asBob(server, IMAGES, records("old pixels", corridor)));
                    expect(ada.sync.getView().state).toBe("online");
                    // Asked once, for the record, and refused. Not for the bytes at all.
                    expect(puts(server)).toEqual([IMAGES]);
                    expect(server.files.has(CONTENT)).toBe(false);
                    expect(bob.disk.get(CONTENT)).toBe("old pixels");
                    expect(mine(ada)).toEqual([{ path: IMAGES, mine: records("ada pixels") }]);
                    // The project's records are here again, and the author's bytes are still theirs.
                    expect(ada.disk.get(IMAGES)).toBe(records("old pixels", corridor));
                    expect(ada.disk.get(CONTENT)).toBe("ada pixels");
                    expect(JSON.stringify(ada.state)).not.toContain(btoa("ada pixels"));
                });

                it("goes up ahead of the record when the author keeps their version", async () => {
                    const { server, ada, bob } = await afterBoth(server => asBob(server, IMAGES, records("old pixels", corridor)));
                    server.putsAsked.length = 0;
                    expect(await ada.sync.overrideConflict(0)).toBe(true);
                    await afterScan();
                    expect(puts(server)).toEqual([CONTENT, IMAGES]);
                    expect(server.files.get(CONTENT)).toBe("ada pixels");
                    expect(server.files.get(IMAGES)).toBe(records("ada pixels"));
                    expect(bob.disk.get(CONTENT)).toBe("ada pixels");
                    expect(bob.disk.get(IMAGES)).toBe(records("ada pixels"));
                    expect(ada.sync.getView().conflicts).toEqual([]);
                    expect(ada.aside?.size).toBe(0);
                });

                it("is the project's again when the author lets the conflict go", async () => {
                    const { server, ada } = await afterBoth(server => asBob(server, IMAGES, records("old pixels", corridor)));
                    ada.sync.dismissConflicts();
                    await afterScan();
                    expect(ada.sync.getView().conflicts).toEqual([]);
                    expect(ada.disk.get(CONTENT)).toBe("old pixels");
                    expect(puts(server)).toEqual([IMAGES]);
                    expect(ada.state?.owed).toBeUndefined();
                    expect(ada.aside?.size).toBe(0);
                });

                it("goes up after its record when nothing says whether somebody else wrote the record", async () => {
                    // The log could not be read, so the server is who says: asked about the record
                    // first, and about the bytes only once it has taken that.
                    const server = new FakeServer();
                    const ada = new Window(server, "ada", true);
                    const bob = new Window(server, "bob", true);
                    holding(server, ada, bob);
                    await ada.sync.start();
                    await bob.sync.start();
                    ada.setOnline(false);
                    await settle();
                    ada.writeFile(CONTENT, "ada pixels");
                    ada.writeFile(IMAGES, records("ada pixels"));
                    const call = server.call.bind(server);
                    let unread = 1;
                    server.call = (by, method, params, link) => (
                        by === "ada" && method === "doc.effects" && unread-- > 0
                            ? { ok: false, problem: { detail: "the log could not be read", code: "internal" } }
                            : call(by, method, params, link)
                    );
                    ada.setOnline(true);
                    await afterScan();
                    expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
                    expect(puts(server)).toEqual([IMAGES, CONTENT]);
                    expect(server.files.get(CONTENT)).toBe("ada pixels");
                    expect(bob.disk.get(CONTENT)).toBe("ada pixels");
                    expect(bob.disk.get(IMAGES)).toBe(records("ada pixels"));
                    expect(ada.aside?.size).toBe(0);
                });

                it("is the teammate's when both replaced it, until the author keeps their own - which then stands everywhere", async () => {
                    const { server, ada, bob } = await afterBoth(server => {
                        asBob(server, CONTENT, "bob pixels");
                        asBob(server, IMAGES, records("bob pixels"));
                    });
                    // Bob's replacement is the project's, here as everywhere; Ada's is kept for her.
                    expect(puts(server)).toEqual([IMAGES]);
                    expect(ada.disk.get(CONTENT)).toBe("bob pixels");
                    expect(ada.disk.get(IMAGES)).toBe(records("bob pixels"));
                    expect(mine(ada)).toEqual([{ path: IMAGES, mine: records("ada pixels") }]);
                    expect(JSON.stringify(ada.state)).not.toContain(btoa("ada pixels"));

                    server.putsAsked.length = 0;
                    expect(await ada.sync.overrideConflict(0)).toBe(true);
                    await afterScan();
                    expect(puts(server)).toEqual([CONTENT, IMAGES]);
                    expect(server.files.get(CONTENT)).toBe("ada pixels");
                    expect(server.files.get(IMAGES)).toBe(records("ada pixels"));
                    expect(bob.disk.get(CONTENT)).toBe("ada pixels");
                    expect(ada.disk.get(CONTENT)).toBe("ada pixels");
                    expect(ada.disk.get(IMAGES)).toBe(records("ada pixels"));
                });

                it("leaves the teammate's replacement standing where the author's bytes are nowhere to be had", async () => {
                    // A disk that put nothing aside. The author's record is theirs but for the one
                    // asset it can no longer describe: a record of bytes nobody has is worse than none.
                    const { server, ada, bob } = await afterBoth(server => {
                        asBob(server, CONTENT, "bob pixels");
                        asBob(server, IMAGES, records("bob pixels", corridor));
                    }, ada => { ada.aside = null; });
                    server.putsAsked.length = 0;
                    expect(await ada.sync.overrideConflict(0)).toBe(true);
                    await afterScan();
                    expect(puts(server)).toEqual([IMAGES]);
                    expect(server.files.get(CONTENT)).toBe("bob pixels");
                    // Ada's records never had the corridor, and that much of her version is what stands.
                    expect(server.files.get(IMAGES)).toBe(records("bob pixels"));
                    expect(bob.disk.get(CONTENT)).toBe("bob pixels");
                    expect(ada.sync.getView().conflicts).toEqual([]);
                });
            });

            it("is not sent again for a state a Studio before this one saved, which says only that it was there", async () => {
                const server = new FakeServer();
                const ada = new Window(server, "ada", true);
                holding(server, ada);
                ada.state = {
                    seq: 0,
                    offline: { seq: 0, stories: { [STORY]: fresh() }, files: { [IMAGES]: `d:${records("old pixels")}`, [CONTENT]: "*" } },
                    files: {},
                };
                await ada.sync.start();
                await afterScan();
                expect(ada.sync.getView().state).toBe("online");
                expect(puts(server)).toEqual([]);
            });
        });

        describe("a file that did not come down", () => {
            const ASSET = "assets/content/aa/bb/ccddeeff00112233445566778899";
            const flushTurns = async () => { for (let i = 0; i < 40; i += 1) await Promise.resolve(); };
            /** Somebody else's file, sent as a transfer this window cannot collect. */
            const sendsTransfer = (server: FakeServer, path: string) => {
                const effect = {
                    seq: server.log.length + 1, clientId: `bob:${server.log.length}`, by: "bob", document: { doc: "file", path },
                    op: { op: "put-file", content: { blob: { transferId: "t1", digest: "d", size: 5 } } } as unknown as LiveStoryOp, at: NOW,
                };
                server.log.push(effect);
                server.fileWritten.set(path, effect.seq);
                for (const listener of server.listeners) listener({ kind: "doc-effect", effect });
            };
            beforeEach(() => void vi.useFakeTimers());
            afterEach(() => void vi.useRealTimers());

            it("is asked for again until it is here, and said once", async () => {
                const server = new FakeServer();
                const ada = new Window(server, "ada", true);
                await ada.sync.start();
                sendsTransfer(server, ASSET);
                sendsTransfer(server, `${ASSET}2`);
                await flushTurns();
                expect(ada.notices.filter(notice => notice.kind === "files-owed")).toHaveLength(1);
                expect(ada.disk.has(ASSET)).toBe(false);
                expect(ada.state?.owed).toEqual([ASSET, `${ASSET}2`]);

                // The first is there by the next time it is asked for; the second is not in the project any more.
                server.files.set(ASSET, "bytes");
                await vi.advanceTimersByTimeAsync(31_000);
                await flushTurns();
                expect(ada.disk.get(ASSET)).toBe("bytes");
                expect(ada.reloads).toBe(1);
                expect(ada.state?.owed).toBeUndefined();
                expect(ada.sync.getView().state).toBe("online");
            });

            it("is asked for when the project is opened again", async () => {
                const server = new FakeServer();
                const ada = new Window(server, "ada", true);
                await ada.sync.start();
                sendsTransfer(server, ASSET);
                await flushTurns();
                ada.sync.stop();

                server.saved.set(ASSET, "bytes");
                const again = new Window(server, "ada", true);
                again.state = ada.state;
                await again.sync.start();
                await flushTurns();
                expect(again.disk.get(ASSET)).toBe("bytes");
                expect(again.notices).toEqual([]);
            });

            it("is found from the records when nothing remembers it, and one the server lacks is let go", async () => {
                const server = new FakeServer();
                server.saved.set(ASSET, "bytes");
                const ada = new Window(server, "ada", true);
                ada.missing = [ASSET, `${ASSET}2`];
                await ada.sync.start();
                await flushTurns();
                expect(ada.disk.get(ASSET)).toBe("bytes");
                expect(ada.disk.has(`${ASSET}2`)).toBe(false);
                expect(ada.state?.owed).toBeUndefined();
                expect(ada.notices.filter(notice => notice.kind === "files-owed")).toEqual([]);
            });

            it("never has this window's own version sent over it, and keeps that as a conflict", async () => {
                const server = new FakeServer();
                const ada = new Window(server, "ada", true);
                await ada.sync.start();
                sendsTransfer(server, SCHEMA);
                await flushTurns();
                ada.writeFile(SCHEMA, "ada");
                await vi.advanceTimersByTimeAsync(5_000);
                expect(server.files.get(SCHEMA)).toBeUndefined();

                server.files.set(SCHEMA, "bob");
                await vi.advanceTimersByTimeAsync(31_000);
                await flushTurns();
                expect(ada.disk.get(SCHEMA)).toBe("bob");
                expect(server.files.get(SCHEMA)).toBe("bob");
                expect(ada.sync.getView().conflicts).toMatchObject([{ kind: "file", path: SCHEMA }]);
            });

            it("holds a rename of it as well: the new name is not put while the old one is still to come", async () => {
                // The removal of the old name is not sent while somebody else's version of the file
                // is still to come. The put under the new name is the second step of the same
                // change, and the server refuses it for as long as the old name stands.
                const OLD = "scripts/intro.ts";
                const NEW = "scripts/Intro.ts";
                const server = new FakeServer();
                server.oneSpelling = true;
                const ada = new Window(server, "ada", true);
                await ada.sync.start();
                ada.writeFile(OLD, "agreed");
                await vi.advanceTimersByTimeAsync(1_000);
                await flushTurns();
                expect(server.files.get(OLD)).toBe("agreed");
                sendsTransfer(server, OLD);
                await flushTurns();
                expect(ada.state?.owed).toEqual([OLD]);

                ada.disk.delete(OLD);
                ada.writeFile(NEW, "agreed");
                await vi.advanceTimersByTimeAsync(5_000);
                await flushTurns();
                expect(server.respellingsRefused).toEqual([]);
                expect(Object.fromEntries(server.files)).toEqual({ [OLD]: "agreed" });
                expect(ada.disk.get(NEW)).toBe("agreed");
            });
        });

        it("sends a file its editor wrote, and writes it in every other window", async () => {
            const server = new FakeServer();
            const ada = new Window(server, "ada", true);
            const bob = new Window(server, "bob", true);
            await ada.sync.start();
            await bob.sync.start();

            ada.writeFile(SCHEMA, "{\"slots\":3}");
            await afterScan();
            expect(server.files.get(SCHEMA)).toBe("{\"slots\":3}");
            expect(bob.disk.get(SCHEMA)).toBe("{\"slots\":3}");
            expect(bob.reloads).toBeGreaterThan(0);
            // Ada's own file came back as an effect: nothing to write, nothing to re-read.
            expect(ada.reloads).toBe(0);
            expect(ada.state?.files?.[SCHEMA]).toBe("d:{\"slots\":3}");
        });

        it("keeps the author's bytes when somebody else's version of the same file arrives first", async () => {
            const server = new FakeServer();
            const ada = new Window(server, "ada", true);
            const bob = new Window(server, "bob", true);
            await ada.sync.start();
            await bob.sync.start();

            // Bob writes and has not sent yet when Ada's version lands.
            bob.disk.set(SCHEMA, "bob");
            ada.writeFile(SCHEMA, "ada");
            await afterScan();
            expect(bob.disk.get(SCHEMA)).toBe("ada");
            const conflicts = bob.sync.getView().conflicts;
            expect(conflicts).toHaveLength(1);
            expect(conflicts[0]).toMatchObject({ kind: "file", path: SCHEMA });

            // "Use mine": Bob's version goes in over Ada's, everywhere.
            expect(await bob.sync.overrideConflict(0)).toBe(true);
            await afterScan();
            expect(server.files.get(SCHEMA)).toBe("bob");
            expect(ada.disk.get(SCHEMA)).toBe("bob");
            expect(bob.sync.getView().conflicts).toEqual([]);
        });

        it("lets go of a conflict whose version the server has come to hold, when the author asks for it", async () => {
            // "Use mine" puts the author's version, and a server that holds exactly that answers
            // "nothing there". Read as a refusal, the conflict could not be applied and did not go
            // away: the only way to be rid of it was to dismiss every conflict there was.
            const server = new FakeServer();
            const ada = new Window(server, "ada", true);
            const bob = new Window(server, "bob", true);
            await ada.sync.start();
            await bob.sync.start();
            bob.disk.set(SCHEMA, "bob");
            ada.writeFile(SCHEMA, "ada");
            await afterScan();
            expect(bob.sync.getView().conflicts).toMatchObject([{ kind: "file", path: SCHEMA }]);

            // The same bytes arrive from somewhere else: the author's other machine, say.
            server.call("carol", "doc.intent", {
                clientId: "carol:same",
                document: { doc: "file", path: SCHEMA },
                op: { op: "put-file", content: { encoding: "utf8", data: "bob" } },
            });
            await afterScan();
            expect(server.files.get(SCHEMA)).toBe("bob");
            expect(bob.disk.get(SCHEMA)).toBe("bob");
            expect(bob.sync.getView().conflicts).toHaveLength(1);

            expect(await bob.sync.overrideConflict(0)).toBe(true);
            expect(bob.sync.getView().conflicts).toEqual([]);
            expect(server.files.get(SCHEMA)).toBe("bob");
        });

        it("lets go of a conflict over a file the author removed, once it is gone from the project", async () => {
            const server = new FakeServer();
            const ada = new Window(server, "ada", true);
            const bob = new Window(server, "bob", true);
            await ada.sync.start();
            await bob.sync.start();
            ada.writeFile(SCHEMA, "first");
            await afterScan();
            expect(bob.disk.get(SCHEMA)).toBe("first");

            // Bob removes it offline; Ada edits it meanwhile.
            bob.setOnline(false);
            await settle();
            bob.disk.delete(SCHEMA);
            ada.writeFile(SCHEMA, "edited");
            await afterScan();
            bob.setOnline(true);
            await afterScan();
            await afterScan();
            expect(bob.sync.getView().conflicts).toMatchObject([{ kind: "file", path: SCHEMA, mine: null }]);
            expect(bob.disk.get(SCHEMA)).toBe("edited");

            ada.disk.delete(SCHEMA);
            // A write elsewhere, for the look that finds the file gone.
            ada.writeFile("scripts/nudge.ts", "x");
            await afterScan();
            expect(server.files.has(SCHEMA)).toBe(false);

            expect(await bob.sync.overrideConflict(0)).toBe(true);
            expect(bob.sync.getView().conflicts).toEqual([]);
        });

        it("looks at the folder once for a write, and not again for the state it saves after looking", async () => {
            // The state is saved into the project folder, and that write was taken for a file to
            // look at. Each look saved the state and so scheduled the next: an idle window walked
            // and read the whole folder every half second for as long as it was open.
            const server = new FakeServer();
            const ada = new Window(server, "ada", true);
            await ada.sync.start();
            ada.writeFile(SCHEMA, "{}");
            await afterScan();
            expect(server.files.get(SCHEMA)).toBe("{}");

            const { looks, saves } = ada;
            await afterScan();
            await afterScan();
            await afterScan();
            expect(ada.looks).toBe(looks);
            expect(ada.saves).toBe(saves);

            // A look that finds nothing to send or note leaves the state on disk as it is.
            ada.writeFile(SCHEMA, "{}");
            await afterScan();
            expect(ada.looks).toBe(looks + 1);
            expect(ada.saves).toBe(saves);
        });

        it("keeps what the author saved again while a file of theirs was being refused", async () => {
            const server = new FakeServer();
            const ada = new Window(server, "ada", true);
            await ada.sync.start();
            ada.writeFile(SCHEMA, "agreed");
            await afterScan();
            server.deaf = true;
            server.call("bob", "doc.intent", {
                clientId: "bob:edit",
                document: { doc: "file", path: SCHEMA },
                op: { op: "put-file", content: { encoding: "utf8", data: "theirs" } },
            });

            let answer!: () => void;
            ada.answerGate = new Promise<void>(done => { answer = done; });
            ada.writeFile(SCHEMA, "first save");
            await afterScan();
            ada.disk.set(SCHEMA, "second save");
            answer();
            ada.answerGate = null;
            await afterScan();

            const kept = ada.sync.getView().conflicts.map(conflict => conflict.kind === "file" && [conflict.path, new TextDecoder().decode(conflict.mine!)]);
            expect(kept).toEqual([[SCHEMA, "first save"], [SCHEMA, "second save"]]);
            expect(ada.disk.get(SCHEMA)).toBe("theirs");
        });

        it("takes the server's asset order without reporting a conflict, because the order is only a hint", async () => {
            const ORDER = "assets/assets.order.image.json";
            const server = new FakeServer();
            const ada = new Window(server, "ada", true);
            const bob = new Window(server, "bob", true);
            await ada.sync.start();
            await bob.sync.start();

            // Both imported at once: Bob's order arrives while his own is unsent, and the copy he
            // sends after is refused as stale. Neither is something he wrote by hand.
            bob.disk.set(ORDER, "{\"assetIds\":[\"b\"],\"groupIds\":[]}");
            ada.writeFile(ORDER, "{\"assetIds\":[\"a\"],\"groupIds\":[]}");
            bob.writeFile(ORDER, "{\"assetIds\":[\"a\",\"b\"],\"groupIds\":[]}");
            await afterScan();
            await afterScan();
            expect(ada.sync.getView().conflicts).toEqual([]);
            expect(bob.sync.getView().conflicts).toEqual([]);
            expect(bob.disk.get(ORDER)).toBe(server.files.get(ORDER));
            expect(ada.disk.get(ORDER)).toBe(server.files.get(ORDER));
        });

        it("preserves unresolved file conflicts and the author's bytes across reopening", async () => {
            const server = new FakeServer();
            const ada = new Window(server, "ada", true);
            await ada.sync.start();
            ada.disk.set(SCHEMA, "author offline change");
            server.call("bob", "doc.intent", {
                clientId: "bob:1",
                document: { doc: "file", path: SCHEMA },
                op: { op: "put-file", content: { encoding: "utf8", data: "server change" } },
            });
            for (let i = 0; i < 5; i += 1) await settle();
            expect(ada.disk.get(SCHEMA)).toBe("server change");
            expect(ada.sync.getView().conflicts).toHaveLength(1);

            ada.sync.stop();
            const again = new Window(server, "ada", true);
            again.document = structuredClone(ada.document);
            again.disk.set(SCHEMA, ada.disk.get(SCHEMA)!);
            again.state = structuredClone(ada.state);
            await again.sync.start();
            const conflicts = again.sync.getView().conflicts;
            expect(conflicts).toHaveLength(1);
            expect(new TextDecoder().decode((conflicts[0] as { mine: Uint8Array }).mine)).toBe("author offline change");
            expect(await again.sync.overrideConflict(0)).toBe(true);
            for (let i = 0; i < 5; i += 1) await settle();
            expect(server.files.get(SCHEMA)).toBe("author offline change");
        });

        it("keeps the author's file in place when recovery storage fails", async () => {
            const server = new FakeServer();
            const ada = new Window(server, "ada", true);
            await ada.sync.start();
            ada.disk.set(SCHEMA, "author change");
            ada.failStateWrites = true;
            await (ada.sync as unknown as { applyFile(effect: unknown): Promise<boolean> }).applyFile({
                seq: 1,
                clientId: "bob:1",
                by: "bob",
                document: { doc: "file", path: SCHEMA },
                op: { op: "put-file", content: { encoding: "utf8", data: "server change" } },
                at: NOW,
            }).catch(() => false);
            expect(ada.disk.get(SCHEMA)).toBe("author change");
        });

        it("waits for conflict storage before replacing a file", async () => {
            const server = new FakeServer();
            const ada = new Window(server, "ada", true);
            await ada.sync.start();
            ada.disk.set(SCHEMA, "author change");
            let release!: () => void;
            let entered!: () => void;
            const saving = new Promise<void>(resolve => { entered = resolve; });
            const gate = new Promise<void>(resolve => { release = resolve; });
            ada.beforeStateSave = async state => {
                if ((state.conflicts?.length ?? 0) > 0) {
                    entered();
                    await gate;
                }
            };
            server.call("bob", "doc.intent", {
                clientId: "bob:1",
                document: { doc: "file", path: SCHEMA },
                op: { op: "put-file", content: { encoding: "utf8", data: "server change" } },
            });
            await saving;
            expect(ada.disk.get(SCHEMA)).toBe("author change");
            release();
            for (let i = 0; i < 5; i += 1) await settle();
            expect(ada.disk.get(SCHEMA)).toBe("server change");
        });

        it("keeps an incoming file effect pending when conflict storage fails, then recovers on reopening", async () => {
            const server = new FakeServer();
            const ada = new Window(server, "ada", true);
            await ada.sync.start();
            ada.disk.set(SCHEMA, "author change");
            ada.failStateWrites = true;
            server.call("bob", "doc.intent", {
                clientId: "bob:1",
                document: { doc: "file", path: SCHEMA },
                op: { op: "put-file", content: { encoding: "utf8", data: "server change" } },
            });
            for (let i = 0; i < 5; i += 1) await settle();
            expect(ada.disk.get(SCHEMA)).toBe("author change");
            expect(ada.sync.getView()).toMatchObject({ state: "offline", seq: 0 });
            expect(ada.state?.seq).toBe(0);
            ada.sync.stop();

            const again = new Window(server, "ada", true);
            again.document = structuredClone(ada.document);
            again.disk.set(SCHEMA, ada.disk.get(SCHEMA)!);
            again.state = structuredClone(ada.state);
            await again.sync.start();
            expect(again.disk.get(SCHEMA)).toBe("server change");
            const conflict = again.sync.getView().conflicts[0] as { mine: Uint8Array };
            expect(new TextDecoder().decode(conflict.mine)).toBe("author change");
        });

        it("round-trips binary author bytes and sends them after reopening", async () => {
            const server = new FakeServer();
            const ada = new Window(server, "ada", true);
            await ada.sync.start();
            const authorBytes = Uint8Array.from([0, 255, 128, 13, 10, 65]);
            ada.binary.set(SCHEMA, authorBytes);
            server.call("bob", "doc.intent", {
                clientId: "bob:1",
                document: { doc: "file", path: SCHEMA },
                op: { op: "put-file", content: { encoding: "utf8", data: "server change" } },
            });
            for (let i = 0; i < 5; i += 1) await settle();
            ada.sync.stop();

            const again = new Window(server, "ada", true);
            again.document = structuredClone(ada.document);
            again.disk.set(SCHEMA, ada.disk.get(SCHEMA)!);
            again.state = structuredClone(ada.state);
            await again.sync.start();
            expect((again.sync.getView().conflicts[0] as { mine: Uint8Array }).mine).toEqual(authorBytes);
            expect(await again.sync.overrideConflict(0)).toBe(true);
            expect(server.lastFileContent).toEqual({ encoding: "base64", data: "AP+ADQpB" });
        });

        it("keeps multiple file conflicts separately through selection and reopening", async () => {
            const server = new FakeServer();
            const ada = new Window(server, "ada", true);
            const motion = "editor/story/animations/a.json";
            await ada.sync.start();
            ada.disk.set(SCHEMA, "author schema");
            ada.disk.set(motion, "author motion");
            for (const [path, text] of [[SCHEMA, "server schema"], [motion, "server motion"]]) {
                server.call("bob", "doc.intent", {
                    clientId: `bob:${path}`,
                    document: { doc: "file", path },
                    op: { op: "put-file", content: { encoding: "utf8", data: text } },
                });
            }
            for (let i = 0; i < 5; i += 1) await settle();
            expect(ada.sync.getView().conflicts).toHaveLength(2);
            ada.sync.stop();

            const again = new Window(server, "ada", true);
            again.document = structuredClone(ada.document);
            for (const [path, text] of ada.disk) again.disk.set(path, text);
            again.state = structuredClone(ada.state);
            await again.sync.start();
            expect(again.sync.getView().conflicts.map(conflict => conflict.kind === "file" && conflict.path)).toEqual([SCHEMA, motion]);
            expect(await again.sync.overrideConflict(0)).toBe(true);
            for (let i = 0; i < 5; i += 1) await settle();
            again.sync.stop();

            const last = new Window(server, "ada", true);
            last.document = structuredClone(again.document);
            for (const [path, text] of again.disk) last.disk.set(path, text);
            last.state = structuredClone(again.state);
            await last.sync.start();
            expect(last.sync.getView().conflicts).toHaveLength(1);
            expect(last.sync.getView().conflicts[0]).toMatchObject({ kind: "file", path: motion });
            expect(new TextDecoder().decode((last.sync.getView().conflicts[0] as { mine: Uint8Array }).mine)).toBe("author motion");
        });

        it("sends every file changed offline whole on reconnecting, and puts back the one somebody else changed", async () => {
            const server = new FakeServer();
            const ada = new Window(server, "ada", true);
            const bob = new Window(server, "bob", true);
            await ada.sync.start();
            await bob.sync.start();
            ada.writeFile(SCHEMA, "v1");
            await afterScan();

            ada.setOnline(false);
            await settle();
            // Offline, Ada changes the schema and a document; Bob changes the schema too.
            ada.writeFile(SCHEMA, "ada offline");
            ada.writeFile(VARIABLES, "{\"variables\":[]}");
            bob.writeFile(SCHEMA, "bob online");
            await afterScan();

            ada.setOnline(true);
            await afterScan();
            expect(ada.sync.getView().state).toBe("online");
            // The document nobody else touched landed; the schema is Bob's, everywhere.
            expect(server.files.get(VARIABLES)).toBe("{\"variables\":[]}");
            expect(bob.disk.get(VARIABLES)).toBe("{\"variables\":[]}");
            expect(server.files.get(SCHEMA)).toBe("bob online");
            expect(ada.disk.get(SCHEMA)).toBe("bob online");
            // And Ada is told, with what she had written.
            const conflicts = ada.sync.getView().conflicts;
            expect(conflicts).toHaveLength(1);
            expect(conflicts[0]).toMatchObject({ kind: "file", path: SCHEMA });
            expect(new TextDecoder().decode((conflicts[0] as { mine: Uint8Array }).mine)).toBe("ada offline");
        });

        it("keeps what it agreed with the server when it is made a personal copy, so going back sends what changed", async () => {
            const server = new FakeServer();
            const ada = new Window(server, "ada", true);
            await ada.sync.start();
            ada.writeFile(SCHEMA, "team");
            await afterScan();
            const kept = await ada.sync.detachedState();
            ada.sync.stop();
            expect(kept.offline?.files?.[SCHEMA]).toBe("d:team");

            // Edited as a personal project for a while, then reconnected.
            const again = new Window(server, "ada", true);
            again.document = structuredClone(ada.document);
            again.disk.set(SCHEMA, "personal");
            again.state = kept;
            await again.sync.start();
            await afterScan();
            expect(server.files.get(SCHEMA)).toBe("personal");
            expect(again.sync.getView().conflicts).toEqual([]);
        });

        describe("a file that is not sent for what it is called", () => {
            const unshared = (window: Window) => window.notices.filter(notice => notice.kind === "unshared");

            it("is named to the author once, with the reason, and the rest goes on being sent", async () => {
                // It was left out of what is compared, so nothing sent it and nothing refused it:
                // the window said it was live, and the teammate waited for a file that never came.
                const server = new FakeServer();
                const ada = new Window(server, "ada", true);
                const bob = new Window(server, "bob", true);
                await ada.sync.start();
                await bob.sync.start();

                ada.writeFile("scripts/notes~1.ts", "kept back");
                ada.writeFile("scripts/intro.ts", "shared");
                await afterScan();
                expect(server.files.get("scripts/intro.ts")).toBe("shared");
                expect(bob.disk.get("scripts/intro.ts")).toBe("shared");
                expect(server.files.has("scripts/notes~1.ts")).toBe(false);
                expect(bob.disk.has("scripts/notes~1.ts")).toBe(false);
                expect(ada.disk.get("scripts/notes~1.ts")).toBe("kept back");
                expect(unshared(ada)).toEqual([
                    { kind: "unshared", files: [{ path: "scripts/notes~1.ts", reason: "short-name", part: "notes~1.ts" }] },
                ]);
                expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [] });

                // The folder is looked at again on every write. The same file is not said again.
                ada.writeFile("scripts/intro.ts", "shared, again");
                await afterScan();
                expect(server.files.get("scripts/intro.ts")).toBe("shared, again");
                expect(unshared(ada)).toHaveLength(1);

                // Another one is, by itself - and writing it is enough to have the folder looked at.
                ada.writeFile("scripts/aux.ts", "kept back");
                await afterScan();
                expect(unshared(ada)).toHaveLength(2);
                expect(unshared(ada)[1]).toEqual({ kind: "unshared", files: [{ path: "scripts/aux.ts", reason: "device-name", part: "aux.ts" }] });
                expect(unshared(bob)).toEqual([]);
            });

            it("is named again when another file is made under a name that was put right", async () => {
                // What was said was remembered by path for the whole session. The first file was
                // renamed and sent; a second one made under the old name was then never mentioned.
                const server = new FakeServer();
                const ada = new Window(server, "ada", true);
                await ada.sync.start();
                ada.writeFile("scripts/notes~1.ts", "first");
                await afterScan();
                expect(unshared(ada)).toHaveLength(1);

                ada.disk.delete("scripts/notes~1.ts");
                ada.writeFile("scripts/notes.ts", "first");
                await afterScan();
                expect(server.files.get("scripts/notes.ts")).toBe("first");
                expect(unshared(ada)).toHaveLength(1);

                ada.writeFile("scripts/notes~1.ts", "second");
                await afterScan();
                expect(unshared(ada)).toHaveLength(2);
                expect(unshared(ada)[1]).toEqual({ kind: "unshared", files: [{ path: "scripts/notes~1.ts", reason: "short-name", part: "notes~1.ts" }] });
                // And once for that one too, for as long as it is there.
                ada.writeFile("scripts/notes.ts", "first, edited");
                await afterScan();
                expect(unshared(ada)).toHaveLength(2);
            });

            it("is named when the project is opened with it already there, every such file in one notice", async () => {
                const server = new FakeServer();
                const ada = new Window(server, "ada", true);
                ada.state = { seq: 0, files: {} };
                ada.disk.set("scripts/draft.", "kept back");
                ada.disk.set("Dist/readme.txt", "kept back");
                ada.disk.set("scripts/intro.ts", "shared");
                await ada.sync.start();
                await afterScan();

                expect(server.files.get("scripts/intro.ts")).toBe("shared");
                expect([...server.files.keys()]).toEqual(["scripts/intro.ts"]);
                expect(unshared(ada)).toEqual([{
                    kind: "unshared",
                    files: [
                        { path: "Dist/readme.txt", reason: "reserved" },
                        { path: "scripts/draft.", reason: "trailing", part: "draft." },
                    ],
                }]);
            });
        });

        it("leaves a file saved again while its last save was on the way to the server", async () => {
            // The first save came back from the server as an effect like anybody's. By then the
            // file held the second: that was kept as a conflict, and the first written over it -
            // the author's own older save, put in place of their newer one.
            const server = new FakeServer();
            const ada = new Window(server, "ada", true);
            const bob = new Window(server, "bob", true);
            await ada.sync.start();
            await bob.sync.start();
            let release!: () => void;
            ada.answerGate = new Promise<void>(resolve => (release = resolve));
            ada.writeFile(SCHEMA, "first save");
            await afterScan();
            ada.writeFile(SCHEMA, "second save");

            ada.answerGate = null;
            release();
            await afterScan();

            expect(ada.disk.get(SCHEMA)).toBe("second save");
            expect(ada.sync.getView().conflicts).toEqual([]);
            // And the second save goes out on the next look, as any change does.
            await afterScan();
            await afterScan();
            expect(server.files.get(SCHEMA)).toBe("second save");
            expect(bob.disk.get(SCHEMA)).toBe("second save");
            expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
        });

        describe("an account that may no longer edit when its window follows again", () => {
            // Its stories are put back as the project has them, with what it wrote kept as conflicts.
            // Its other files were not looked at: nothing sent them, nothing said so, and the copy
            // went on differing from the project it was now only reading.
            const NEW = "scripts/offline.ts";
            const mine = (window: Window) => window.sync.getView().conflicts
                .map(conflict => conflict.kind === "file" && [conflict.path, conflict.mine === null ? null : new TextDecoder().decode(conflict.mine)]);

            it("keeps what it changed in files while offline, and has them as the project does", async () => {
                const server = new FakeServer();
                const ada = new Window(server, "ada", true);
                await ada.sync.start();
                ada.writeFile(SCHEMA, "agreed");
                await afterScan();
                ada.setOnline(false);
                await settle();
                ada.writeFile(SCHEMA, "ada's, offline");
                ada.writeFile(NEW, "made offline");
                const asked = server.putsAsked.length;

                server.reviewers.add("ada");
                ada.setOnline(true);
                await afterScan();

                expect(ada.sync.getView()).toMatchObject({ state: "online", mayEdit: false });
                expect(mine(ada)).toEqual([[SCHEMA, "ada's, offline"], [NEW, "made offline"]]);
                expect(Object.fromEntries(ada.disk)).toEqual({ [SCHEMA]: "agreed" });
                // Nothing was sent to be refused: the server said who may edit before any of it.
                expect(server.putsAsked.length).toBe(asked);
                expect(Object.fromEntries(server.files)).toEqual({ [SCHEMA]: "agreed" });
            });

            it("keeps what it holds of a file before a version put back replaces it", async () => {
                const server = new FakeServer();
                const ada = new Window(server, "ada", true);
                await ada.sync.start();
                ada.writeFile(SCHEMA, "agreed");
                await afterScan();
                ada.sync.stop();
                server.reviewers.add("ada");
                const again = new Window(server, "ada", true);
                again.state = ada.state;
                for (const [path, text] of ada.disk) again.disk.set(path, text);
                await again.sync.start();
                await afterScan();
                expect(again.sync.getView()).toMatchObject({ state: "online", mayEdit: false, conflicts: [] });

                // Written by something other than Studio, which takes no edit from this account.
                again.disk.set(SCHEMA, "written outside Studio");
                server.restore("bob", new Map([[SCHEMA, "restored"]]));
                await afterScan();

                expect(again.disk.get(SCHEMA)).toBe("restored");
                expect(mine(again)).toEqual([[SCHEMA, "written outside Studio"]]);
            });
        });

        describe("a file whose path the project has something else at", () => {
            // The server compares a new file's path with every file the project has, and turns the
            // put away before it looks at the edit, with the code `conflict`: the path is a folder
            // there, or is under a file there, or is another spelling of one. That code read here as
            // a server that could not be reached.
            const unshared = (window: Window) => window.notices.filter(notice => notice.kind === "unshared");
            const BLOCKED = "scripts/tools/build.ts";
            const OTHER = "scripts/zeta.ts";
            const told = [{ kind: "unshared", files: [{ path: BLOCKED, reason: "taken" }] }];
            /** A server whose project has a file where this window's new one needs a folder. */
            const blocking = () => {
                const server = new FakeServer();
                server.oneSpelling = true;
                server.alsoHolds.add("scripts/tools");
                return server;
            };
            const putsOf = (server: FakeServer, path: string) => server.putsAsked.filter(asked => asked === path).length;

            it("stays in the folder and is named to the author, and the files after it are still sent", async () => {
                // "Unreachable" ended the look where it stood: no file after this one was sent, on
                // that look or on any later one, for as long as the file was there.
                const server = blocking();
                const ada = new Window(server, "ada", true);
                await ada.sync.start();

                ada.writeFile(BLOCKED, "mine");
                ada.writeFile(OTHER, "shared");
                await afterScan();

                expect(Object.fromEntries(server.files)).toEqual({ [OTHER]: "shared" });
                expect(ada.disk.get(BLOCKED)).toBe("mine");
                expect(unshared(ada)).toEqual(told);
                expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
            });

            it("is asked of the server again when it changes, not on every look, and is said once", async () => {
                const server = blocking();
                const ada = new Window(server, "ada", true);
                await ada.sync.start();
                ada.writeFile(BLOCKED, "mine");
                await afterScan();
                expect(putsOf(server, BLOCKED)).toBe(1);

                // Another look, for another file: this one is as it was, and so is the answer.
                ada.writeFile(OTHER, "shared");
                await afterScan();
                expect(putsOf(server, BLOCKED)).toBe(1);

                ada.writeFile(BLOCKED, "mine, edited");
                await afterScan();
                expect(putsOf(server, BLOCKED)).toBe(2);
                expect(unshared(ada)).toEqual(told);

                // The project has room for it now.
                server.alsoHolds.clear();
                ada.writeFile(BLOCKED, "mine, once more");
                await afterScan();
                expect(Object.fromEntries(server.files)).toEqual({ [OTHER]: "shared", [BLOCKED]: "mine, once more" });
                expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
            });

            it("does not keep a window from following the project when it was made offline", async () => {
                // The follow sends what was written offline before anything else, and one file that
                // "could not be reached" cut it short every time it was tried: the window never came
                // back online for as long as the file was in the folder.
                const server = blocking();
                const ada = new Window(server, "ada", true);
                await ada.sync.start();
                ada.setOnline(false);
                await settle();
                ada.writeFile(BLOCKED, "mine");
                ada.writeFile(OTHER, "shared");

                ada.setOnline(true);
                await afterScan();

                expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
                expect(Object.fromEntries(server.files)).toEqual({ [OTHER]: "shared" });
                expect(ada.disk.get(BLOCKED)).toBe("mine");
                expect(unshared(ada)).toEqual(told);
                expect(putsOf(server, BLOCKED)).toBe(1);
            });

            it("is sent in the same look when what was in its way is a folder the author removed", async () => {
                // What was put went before what was removed, so the file made where a folder had
                // been was refused while the folder's files still stood on the server.
                const INSIDE = "scripts/util/a.ts";
                const FOLDER = "scripts/util";
                const server = new FakeServer();
                server.oneSpelling = true;
                const ada = new Window(server, "ada", true);
                await ada.sync.start();
                ada.writeFile(INSIDE, "a");
                await afterScan();
                expect(Object.fromEntries(server.files)).toEqual({ [INSIDE]: "a" });

                ada.disk.delete(INSIDE);
                ada.writeFile(FOLDER, "a file now");
                await afterScan();

                expect(Object.fromEntries(server.files)).toEqual({ [FOLDER]: "a file now" });
                expect(server.foldersRefused).toEqual([]);
                expect(unshared(ada)).toEqual([]);
                expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
            });

            it("is sent in the same look when what was in its way is a file the author made a folder of", async () => {
                const INSIDE = "scripts/util/a.ts";
                const FILE = "scripts/util";
                const server = new FakeServer();
                server.oneSpelling = true;
                const ada = new Window(server, "ada", true);
                await ada.sync.start();
                ada.writeFile(FILE, "a file");
                await afterScan();

                ada.disk.delete(FILE);
                ada.writeFile(INSIDE, "a");
                await afterScan();

                expect(Object.fromEntries(server.files)).toEqual({ [INSIDE]: "a" });
                expect(server.foldersRefused).toEqual([]);
                expect(unshared(ada)).toEqual([]);
            });
        });

        describe("two spellings of one file", () => {
            const FIRST = "scripts/intro.ts";
            const SECOND = "Scripts/INTRO.ts";
            const unshared = (window: Window) => window.notices.filter(notice => notice.kind === "unshared");
            const aside = [{ kind: "unshared", files: [{ path: SECOND, reason: "respelled", sharedAs: FIRST }] }];
            /** Somebody else's file, straight to the server - which checks no path, as one from before it refused a second spelling did not. */
            const put = (server: FakeServer, path: string, data: string | null) => server.call("carol", "doc.intent", {
                clientId: `carol:${server.log.length}:${path}`,
                document: { doc: "file", path },
                op: { op: "put-file", content: data === null ? null : { encoding: "utf8", data } },
            });
            /** A window whose folder is on a disk that keeps one file for both names: Windows, macOS. */
            const folding = (server: FakeServer, name = "ada") => {
                const window = new Window(server, name, true);
                window.foldsNames = true;
                return window;
            };

            it("is not answered with deletions by a window whose disk keeps one file for both", async () => {
                // The server holds two files and this folder has one. "Two were agreed, one is listed"
                // read as one removed: its removal was sent, applying that removal here deleted the one
                // file, and that file's removal was sent next. Both were gone for everybody.
                const server = new FakeServer();
                const ada = folding(server);
                await ada.sync.start();
                put(server, FIRST, "first");
                await afterScan();
                put(server, SECOND, "second");
                await afterScan();
                await afterScan();

                expect(Object.fromEntries(server.files)).toEqual({ [FIRST]: "first", [SECOND]: "second" });
                // Nor is the second written over the first: looked at next, that was the other file's
                // bytes, sent to the server as an edit of this one.
                expect(Object.fromEntries(ada.disk)).toEqual({ [FIRST]: "first" });
                expect(ada.state?.files).toEqual({ [FIRST]: "d:first" });
                expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
                expect(unshared(ada)).toEqual(aside);

                // Edits of either one go on being told apart, both ways.
                put(server, SECOND, "second, edited");
                put(server, FIRST, "first, edited");
                await afterScan();
                expect(Object.fromEntries(ada.disk)).toEqual({ [FIRST]: "first, edited" });
                ada.writeFile(FIRST, "first, by ada");
                await afterScan();
                expect(Object.fromEntries(server.files)).toEqual({ [FIRST]: "first, by ada", [SECOND]: "second, edited" });
                expect(unshared(ada)).toHaveLength(1);

                // And when the one this window does not keep is removed, nothing is removed here.
                put(server, SECOND, null);
                await afterScan();
                expect(Object.fromEntries(ada.disk)).toEqual({ [FIRST]: "first, by ada" });
                expect(Object.fromEntries(server.files)).toEqual({ [FIRST]: "first, by ada" });
            });

            it("is two files to a window whose disk tells them apart, and removing one there is a removal", async () => {
                const server = new FakeServer();
                const bob = new Window(server, "bob", true);
                await bob.sync.start();
                put(server, FIRST, "first");
                put(server, SECOND, "second");
                await afterScan();
                expect(Object.fromEntries(bob.disk)).toEqual({ [FIRST]: "first", [SECOND]: "second" });
                expect(unshared(bob)).toEqual([]);

                bob.disk.delete(SECOND);
                bob.writeFile(SCHEMA, "{}");
                await afterScan();
                expect(Object.fromEntries(server.files)).toEqual({ [FIRST]: "first", [SCHEMA]: "{}" });
                expect(unshared(bob)).toEqual([]);
            });

            it("sends no removal for a spelling an earlier Studio agreed and this disk never kept", async () => {
                // What a window that closed halfway through the old behaviour left: both agreed, one file.
                const server = new FakeServer();
                server.files.set(FIRST, "first");
                server.files.set(SECOND, "second");
                const ada = folding(server);
                ada.state = { seq: 0, files: { [FIRST]: "d:first", [SECOND]: "d:second" } };
                ada.disk.set(FIRST, "first");
                await ada.sync.start();
                await afterScan();

                expect(Object.fromEntries(server.files)).toEqual({ [FIRST]: "first", [SECOND]: "second" });
                expect(Object.fromEntries(ada.disk)).toEqual({ [FIRST]: "first" });
                expect(ada.state?.files).toEqual({ [FIRST]: "d:first" });
                expect(unshared(ada)).toEqual(aside);
                expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
            });

            it("takes one of them from a version that holds both, and both where the disk tells them apart", async () => {
                const server = new FakeServer();
                for (const [path, text] of [[FIRST, "first"], [SECOND, "second"]]) {
                    server.files.set(path, text);
                    server.base.files.set(path, text);
                }
                const ada = folding(server);
                await ada.sync.start();
                await afterScan();
                expect(ada.sync.getView().state).toBe("online");
                expect(Object.fromEntries(ada.disk)).toEqual({ [FIRST]: "first" });
                expect(unshared(ada)).toEqual(aside);

                const bob = new Window(server, "bob", true);
                await bob.sync.start();
                await afterScan();
                expect(Object.fromEntries(bob.disk)).toEqual({ [FIRST]: "first", [SECOND]: "second" });
                expect(unshared(bob)).toEqual([]);
                expect(Object.fromEntries(server.files)).toEqual({ [FIRST]: "first", [SECOND]: "second" });
            });

            it("takes a file a version spells another way under the version's spelling", async () => {
                // Written before the old name was removed, the new file went with it on a disk that
                // keeps one file for both names - and then its removal was sent.
                const server = new FakeServer();
                server.files.set(FIRST, "same");
                const ada = folding(server);
                ada.state = { seq: 0, files: { [FIRST]: "d:same" } };
                ada.disk.set(FIRST, "same");
                await ada.sync.start();
                await afterScan();

                server.restore("carol", new Map([[SECOND, "same"]]));
                await afterScan();
                await afterScan();
                expect(Object.fromEntries(ada.disk)).toEqual({ [SECOND]: "same" });
                expect(Object.fromEntries(server.files)).toEqual({ [SECOND]: "same" });
                expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
                expect(unshared(ada)).toEqual([]);
            });

            it("brings down the spelling it set aside once the file it kept is removed", async () => {
                // A rename that changes only capitals, from a Studio that sends the new name first.
                const server = new FakeServer();
                const ada = folding(server);
                await ada.sync.start();
                put(server, FIRST, "same");
                await afterScan();

                put(server, SECOND, "same");
                put(server, FIRST, null);
                await afterScan();
                expect(Object.fromEntries(ada.disk)).toEqual({ [SECOND]: "same" });
                expect(ada.state?.files).toEqual({ [SECOND]: "d:same" });
                // Both arrived together, so there was never anything to tell.
                expect(unshared(ada)).toEqual([]);
                await afterScan();
                expect(Object.fromEntries(server.files)).toEqual({ [SECOND]: "same" });
            });

            it("does not send a second spelling made beside the first on a disk that tells them apart", async () => {
                // The server now refuses it. Sent to one that does not, every teammate on a disk that
                // keeps one file for both would have it land on the first.
                const server = new FakeServer();
                const bob = new Window(server, "bob", true);
                const ada = folding(server);
                await bob.sync.start();
                await ada.sync.start();
                bob.writeFile(FIRST, "first");
                await afterScan();
                bob.writeFile(SECOND, "second");
                await afterScan();

                expect(Object.fromEntries(server.files)).toEqual({ [FIRST]: "first" });
                expect(Object.fromEntries(bob.disk)).toEqual({ [FIRST]: "first", [SECOND]: "second" });
                expect(Object.fromEntries(ada.disk)).toEqual({ [FIRST]: "first" });
                expect(unshared(bob)).toEqual(aside);
                expect(unshared(ada)).toEqual([]);
                expect(bob.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
            });

            it("keeps what the author wrote in the file before the spelling set aside is brought down over it", async () => {
                // The one file here was renamed and edited before the next look. Its old name's
                // removal went through, the put under the new name did not (the other spelling
                // stands on the server), and the removal coming back released the spelling set aside:
                // written by that name, it replaced the edited file, and nothing had kept the edit.
                const OTHER = "scripts/INTRO.ts";
                const RENAMED = "scripts/Intro.ts";
                const server = new FakeServer();
                const ada = folding(server);
                await ada.sync.start();
                ada.writeFile(FIRST, "same");
                await afterScan();
                put(server, OTHER, "same");
                await afterScan();
                expect(unshared(ada)).toEqual([{ kind: "unshared", files: [{ path: OTHER, reason: "respelled", sharedAs: FIRST }] }]);
                // The server has since come to hold one spelling of a file.
                server.oneSpelling = true;

                ada.disk.delete(FIRST);
                ada.writeFile(RENAMED, "edited");
                await afterScan();

                const kept = ada.sync.getView().conflicts.map(conflict => conflict.kind === "file" && [conflict.path, new TextDecoder().decode(conflict.mine!)]);
                expect(kept).toEqual([[RENAMED, "edited"]]);
                // The folder holds the project's file, under the name the author gave it.
                expect(Object.fromEntries(ada.disk)).toEqual({ [RENAMED]: "same" });
                // The look after sends the rename, so "use mine" has somewhere to put the edit.
                ada.writeFile(RENAMED, "same");
                await afterScan();
                expect(Object.fromEntries(server.files)).toEqual({ [RENAMED]: "same" });
                expect(server.respellingsRefused).toEqual([RENAMED]);
                expect(await ada.sync.overrideConflict(0)).toBe(true);
                await afterScan();
                expect(Object.fromEntries(server.files)).toEqual({ [RENAMED]: "edited" });
                expect(Object.fromEntries(ada.disk)).toEqual({ [RENAMED]: "edited" });
            });

            it("still sets a second spelling aside when it is the name this disk lists the shared file under", async () => {
                // The folder is `scripts/` here and `Scripts/` in the project. A file listed under the
                // very name that arrives is then no proof of a second file: it is the shared one.
                const AGREED = "Scripts/intro.ts";
                const LISTED = "scripts/intro.ts";
                const server = new FakeServer();
                const ada = folding(server);
                await ada.sync.start();
                ada.writeFile("scripts/other.ts", "other");
                await afterScan();
                put(server, AGREED, "agreed");
                await afterScan();
                expect(Object.fromEntries(ada.disk)).toEqual({ "scripts/other.ts": "other", [LISTED]: "agreed" });

                put(server, LISTED, "a second file");
                await afterScan();
                await afterScan();
                expect(Object.fromEntries(ada.disk)).toEqual({ "scripts/other.ts": "other", [LISTED]: "agreed" });
                expect(server.files.get(AGREED)).toBe("agreed");
                expect(server.files.get(LISTED)).toBe("a second file");
                expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
                expect(unshared(ada)).toEqual([{ kind: "unshared", files: [{ path: LISTED, reason: "respelled", sharedAs: AGREED }] }]);
            });
        });

        describe("a second spelling that is this machine's own file", () => {
            const SHARED = "scripts/intro.ts";
            const OWN = "scripts/Intro.ts";
            const mine = (window: Window) => window.sync.getView().conflicts
                .map(conflict => conflict.kind === "file" && [conflict.path, conflict.mine === null ? null : new TextDecoder().decode(conflict.mine)]);
            /** A window on a disk that tells the two names apart, with one shared and the other made beside it. */
            const withBoth = async (server: FakeServer) => {
                const ada = new Window(server, "ada", true);
                await ada.sync.start();
                ada.writeFile(SHARED, "shared");
                await afterScan();
                ada.writeFile(OWN, "the only copy");
                await afterScan();
                expect(Object.fromEntries(server.files)).toEqual({ [SHARED]: "shared" });
                expect(ada.notices.filter(notice => notice.kind === "unshared")).toHaveLength(1);
                return ada;
            };

            it("is left where it is when a version somebody put back replaces the folder", async () => {
                // It is not sent, so it was in nothing that is kept before a version replaces the
                // folder - and the version does not have it, so it went with everything the version
                // lacks. No copy of it was anywhere else.
                const server = new FakeServer();
                const ada = await withBoth(server);

                server.restore("carol", new Map([[SHARED, "put back"]]));
                await afterScan();
                await afterScan();
                expect(ada.notices).toContainEqual({ kind: "restored", revision: "r0", by: "carol" });
                expect(Object.fromEntries(ada.disk)).toEqual({ [SHARED]: "put back", [OWN]: "the only copy" });
                expect(mine(ada)).toEqual([]);
                // Still this machine's alone, as it was before.
                expect(Object.fromEntries(server.files)).toEqual({ [SHARED]: "put back" });
            });

            it("is kept as a conflict, byte for byte, when the version holds another file under its name", async () => {
                const server = new FakeServer();
                const ada = await withBoth(server);

                server.restore("carol", new Map([[OWN, "theirs"]]));
                await afterScan();
                await afterScan();
                expect(Object.fromEntries(ada.disk)).toEqual({ [OWN]: "theirs" });
                expect(mine(ada)).toEqual([[OWN, "the only copy"]]);
            });

            it("is left where it is when the version was put back while this window was away", async () => {
                // A follow sends or keeps every file changed while away before a version replaces the
                // folder. This one is neither sent nor refused, so the follow kept nothing of it.
                const server = new FakeServer();
                const ada = new Window(server, "ada", true);
                await ada.sync.start();
                ada.writeFile(SHARED, "shared");
                await afterScan();
                ada.setOnline(false);
                await settle();
                ada.writeFile(OWN, "the only copy");
                server.restore("carol", new Map([[SHARED, "put back"]]));

                ada.setOnline(true);
                await afterScan();
                await afterScan();
                expect(ada.sync.getView().state).toBe("online");
                expect(Object.fromEntries(ada.disk)).toEqual({ [SHARED]: "put back", [OWN]: "the only copy" });
                expect(mine(ada)).toEqual([]);
            });

            it("is not taken for the shared file when a teammate's file arrives under its name", async () => {
                // The folder answered for the name, and that alone made it "another spelling of the
                // shared file, which this disk keeps no file of its own for": the teammate's file was
                // set aside and nothing compared. When the shared file was removed, the one set aside
                // was brought down - over a file that had been there all along, with no conflict.
                const server = new FakeServer();
                const ada = new Window(server, "ada", true);
                await ada.sync.start();
                ada.writeFile(SHARED, "shared");
                await afterScan();
                ada.setOnline(false);
                await settle();
                ada.writeFile(OWN, "the only copy");
                // A server from before it refused a second spelling took both of these.
                for (const [path, data] of [[OWN, "theirs"], [SHARED, null]] as const) {
                    server.call("carol", "doc.intent", {
                        clientId: `carol:${path}`,
                        document: { doc: "file", path },
                        op: { op: "put-file", content: data === null ? null : { encoding: "utf8", data } },
                    });
                }

                ada.setOnline(true);
                await afterScan();
                await afterScan();
                expect(ada.sync.getView().state).toBe("online");
                expect(Object.fromEntries(ada.disk)).toEqual({ [OWN]: "theirs" });
                expect(mine(ada)).toEqual([[OWN, "the only copy"]]);
                expect(Object.fromEntries(server.files)).toEqual({ [OWN]: "theirs" });
            });
        });

        describe("a file renamed by its capitals alone", () => {
            const OLD = "scripts/intro.ts";
            const NEW = "scripts/Intro.ts";
            const unshared = (window: Window) => window.notices.filter(notice => notice.kind === "unshared");
            /** A window whose folder is on a disk that keeps one file for both names: Windows, macOS. */
            const folding = (server: FakeServer, name: string) => {
                const window = new Window(server, name, true);
                window.foldsNames = true;
                return window;
            };
            /** The author renames a file in their file manager: the folder lists it under the new name. */
            const rename = (window: Window, from: string, to: string, text = window.disk.get(from)!) => {
                window.disk.delete(from);
                window.writeFile(to, text);
            };
            /** Every whole file the server was sent since `from`, in order: its path, and whether it was a removal. */
            const sent = (server: FakeServer, from: number) => server.log.slice(from)
                .map(effect => [(effect.document as { path: string }).path, (effect.op as unknown as { content: unknown }).content === null ? "removed" : "put"]);
            /** A server that holds one spelling of a file, with `OLD` in two windows' folders. */
            const shared = async (ada: Window, bob: Window, server: FakeServer) => {
                server.oneSpelling = true;
                await ada.sync.start();
                await bob.sync.start();
                ada.writeFile(OLD, "same");
                await afterScan();
                expect(Object.fromEntries(bob.disk)).toEqual({ [OLD]: "same" });
                return server.log.length;
            };

            it("is removed under the old name before it is put under the new", async () => {
                // New name first, the server refused the put for as long as the old name stood - and
                // it refuses before it looks at the edit, which reads here as a server that cannot be
                // reached. The same put went out on every look, and nothing listed after it was sent.
                const server = new FakeServer();
                const ada = folding(server, "ada");
                const bob = folding(server, "bob");
                const from = await shared(ada, bob, server);

                rename(ada, OLD, NEW);
                await afterScan();
                await afterScan();

                expect(sent(server, from)).toEqual([[OLD, "removed"], [NEW, "put"]]);
                expect(server.respellingsRefused).toEqual([]);
                expect(Object.fromEntries(server.files)).toEqual({ [NEW]: "same" });
                expect(Object.fromEntries(ada.disk)).toEqual({ [NEW]: "same" });
                expect(Object.fromEntries(bob.disk)).toEqual({ [NEW]: "same" });
                expect(ada.state?.files).toEqual({ [NEW]: "d:same" });
                expect(bob.state?.files).toEqual({ [NEW]: "d:same" });
                for (const window of [ada, bob]) {
                    expect(window.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
                    expect(unshared(window)).toEqual([]);
                }
            });

            it("is sent the same way from a disk that tells the two names apart", async () => {
                const server = new FakeServer();
                const ada = new Window(server, "ada", true);
                const bob = folding(server, "bob");
                const from = await shared(ada, bob, server);

                rename(ada, OLD, NEW, "edited as well");
                await afterScan();
                await afterScan();

                expect(sent(server, from)).toEqual([[OLD, "removed"], [NEW, "put"]]);
                expect(server.respellingsRefused).toEqual([]);
                expect(Object.fromEntries(ada.disk)).toEqual({ [NEW]: "edited as well" });
                expect(Object.fromEntries(bob.disk)).toEqual({ [NEW]: "edited as well" });
                expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
            });

            it("leaves the renamed file where it is when this window's own removal of the old name comes back", async () => {
                // The old name reaches the renamed file on a disk that keeps one file for both. Applied
                // like anybody's removal, the window's own deleted the file the author had just renamed.
                // Here the put that follows cannot be sent, so nothing would have brought it back.
                const server = new FakeServer();
                const ada = folding(server, "ada");
                const bob = folding(server, "bob");
                const from = await shared(ada, bob, server);
                server.turnAway = params => ((params.op as { content: unknown }).content === null ? null : { code: "internal", detail: "the server had a fault" });

                rename(ada, OLD, NEW, "renamed and edited");
                await afterScan();
                expect(sent(server, from)).toEqual([[OLD, "removed"]]);
                expect(Object.fromEntries(ada.disk)).toEqual({ [NEW]: "renamed and edited" });
                expect(ada.sync.getView().conflicts).toEqual([]);

                server.turnAway = null;
                ada.writeFile(NEW, "renamed and edited");
                await afterScan();
                expect(Object.fromEntries(server.files)).toEqual({ [NEW]: "renamed and edited" });
                expect(Object.fromEntries(ada.disk)).toEqual({ [NEW]: "renamed and edited" });
                expect(Object.fromEntries(bob.disk)).toEqual({ [NEW]: "renamed and edited" });
                expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
            });

            it("does not put the new name while the removal of the old one is refused, and keeps the author's file", async () => {
                // A teammate's edit of the file is on the server and has not arrived here yet.
                const server = new FakeServer();
                const ada = folding(server, "ada");
                const bob = folding(server, "bob");
                const from = await shared(ada, bob, server);
                server.deaf = true;
                server.call("carol", "doc.intent", {
                    clientId: "carol:edit",
                    document: { doc: "file", path: OLD },
                    op: { op: "put-file", content: { encoding: "utf8", data: "theirs" } },
                });

                rename(ada, OLD, NEW, "mine");
                await afterScan();
                expect(server.respellingsRefused).toEqual([]);
                expect(sent(server, from)).toEqual([[OLD, "put"]]);
                const conflicts = ada.sync.getView().conflicts;
                // Kept under the name the author gave the file, which is the one in their folder.
                expect(conflicts).toMatchObject([{ kind: "file", path: NEW, reason: "conflict" }]);
                expect(new TextDecoder().decode((conflicts[0] as { mine: Uint8Array }).mine)).toBe("mine");
                // As the server has it, in the one file the folder has for the name.
                expect(Object.fromEntries(ada.disk)).toEqual({ [NEW]: "theirs" });

                // Once this window has caught up with the teammate's edit (the next effect to arrive
                // shows the gap), the rename goes on the look after, over what the teammate wrote.
                server.deaf = false;
                server.call("carol", "doc.intent", {
                    clientId: "carol:other",
                    document: { doc: "file", path: "scripts/other.ts" },
                    op: { op: "put-file", content: { encoding: "utf8", data: "other" } },
                });
                await afterScan();
                ada.writeFile(NEW, "theirs");
                await afterScan();
                await afterScan();
                expect(sent(server, from)).toEqual([[OLD, "put"], ["scripts/other.ts", "put"], [OLD, "removed"], [NEW, "put"]]);
                expect(server.respellingsRefused).toEqual([]);
                expect(Object.fromEntries(server.files)).toEqual({ [NEW]: "theirs", "scripts/other.ts": "other" });
                expect(Object.fromEntries(ada.disk)).toEqual({ [NEW]: "theirs", "scripts/other.ts": "other" });
                expect(Object.fromEntries(bob.disk)).toEqual({ [NEW]: "theirs", "scripts/other.ts": "other" });

                // "Use mine" puts the author's version back, under the new name.
                expect(await ada.sync.overrideConflict(0)).toBe(true);
                await afterScan();
                expect(server.files.get(NEW)).toBe("mine");
                expect(ada.disk.get(NEW)).toBe("mine");
                expect(bob.disk.get(NEW)).toBe("mine");
                expect(server.respellingsRefused).toEqual([]);
            });

            it("keeps what the author saved again while the removal of the old name was being refused", async () => {
                // The conflict holds what was read when the removal was sent. Saved again before the
                // server answered, the file was then written back as the server has it - through the
                // old name, which on this disk is the renamed file - and the second save was nowhere.
                const server = new FakeServer();
                const ada = folding(server, "ada");
                const bob = folding(server, "bob");
                await shared(ada, bob, server);
                server.deaf = true;
                server.call("carol", "doc.intent", {
                    clientId: "carol:edit",
                    document: { doc: "file", path: OLD },
                    op: { op: "put-file", content: { encoding: "utf8", data: "theirs" } },
                });

                let answer!: () => void;
                ada.answerGate = new Promise<void>(done => { answer = done; });
                rename(ada, OLD, NEW, "first save");
                await afterScan();
                // From an editor outside Studio, which no look is told of.
                ada.disk.set(NEW, "second save");
                answer();
                ada.answerGate = null;
                await afterScan();

                const kept = ada.sync.getView().conflicts.map(conflict => conflict.kind === "file" && [conflict.path, new TextDecoder().decode(conflict.mine!)]);
                expect(kept).toEqual([[NEW, "first save"], [NEW, "second save"]]);
                expect(Object.fromEntries(ada.disk)).toEqual({ [NEW]: "theirs" });
            });

            it("can have the author's version applied where the old name was put back beside the renamed file", async () => {
                // A disk that tells the two names apart: the refused removal's file comes back as a
                // file of its own, and the renamed one beside it is a second spelling, never sent.
                // "Use mine" put the new name alone, which the server refuses while the old stands.
                const server = new FakeServer();
                const ada = new Window(server, "ada", true);
                const bob = folding(server, "bob");
                const from = await shared(ada, bob, server);
                ada.setOnline(false);
                await settle();
                rename(ada, OLD, NEW, "mine");
                server.call("carol", "doc.intent", {
                    clientId: "carol:edit",
                    document: { doc: "file", path: OLD },
                    op: { op: "put-file", content: { encoding: "utf8", data: "theirs" } },
                });

                ada.setOnline(true);
                await afterScan();
                await afterScan();
                expect(ada.sync.getView().state).toBe("online");
                expect(ada.sync.getView().conflicts).toMatchObject([{ kind: "file", path: NEW, renamedFrom: OLD, reason: "conflict" }]);
                expect(Object.fromEntries(ada.disk)).toEqual({ [OLD]: "theirs", [NEW]: "mine" });
                expect(Object.fromEntries(server.files)).toEqual({ [OLD]: "theirs" });

                expect(await ada.sync.overrideConflict(0)).toBe(true);
                await afterScan();
                expect(sent(server, from)).toEqual([[OLD, "put"], [OLD, "removed"], [NEW, "put"]]);
                expect(server.respellingsRefused).toEqual([]);
                expect(ada.sync.getView().conflicts).toEqual([]);
                expect(Object.fromEntries(server.files)).toEqual({ [NEW]: "mine" });
                expect(Object.fromEntries(ada.disk)).toEqual({ [NEW]: "mine" });
                expect(Object.fromEntries(bob.disk)).toEqual({ [NEW]: "mine" });
            });

            it("keeps the renamed file when a teammate removed it under the old name meanwhile", async () => {
                // The old name is put back as the server has it: gone. Removed through that name, the
                // file the author renamed went with it on a disk that keeps one file for both.
                const server = new FakeServer();
                const ada = folding(server, "ada");
                const bob = folding(server, "bob");
                const from = await shared(ada, bob, server);
                server.deaf = true;
                server.call("carol", "doc.intent", { clientId: "carol:gone", document: { doc: "file", path: OLD }, op: { op: "put-file", content: null } });

                rename(ada, OLD, NEW);
                await afterScan();
                expect(Object.fromEntries(ada.disk)).toEqual({ [NEW]: "same" });

                server.deaf = false;
                ada.writeFile(NEW, "same");
                await afterScan();
                await afterScan();
                expect(sent(server, from)).toEqual([[OLD, "removed"], [NEW, "put"]]);
                expect(server.respellingsRefused).toEqual([]);
                expect(Object.fromEntries(server.files)).toEqual({ [NEW]: "same" });
                expect(Object.fromEntries(ada.disk)).toEqual({ [NEW]: "same" });
                expect(Object.fromEntries(bob.disk)).toEqual({ [NEW]: "same" });
            });

            it("is sent by a Studio that puts the new name first, to a server from before it refused one, without losing the file", async () => {
                // The order this window sends in is its own. A teammate's older Studio sends the new
                // name first; here that is a second spelling set aside until the first is removed.
                const server = new FakeServer();
                const ada = folding(server, "ada");
                await ada.sync.start();
                ada.writeFile(OLD, "same");
                await afterScan();
                for (const [path, data] of [[NEW, "same"], [OLD, null]] as const) {
                    server.call("carol", "doc.intent", {
                        clientId: `carol:${path}:${data}`,
                        document: { doc: "file", path },
                        op: { op: "put-file", content: data === null ? null : { encoding: "utf8", data } },
                    });
                }
                await afterScan();
                await afterScan();
                expect(Object.fromEntries(ada.disk)).toEqual({ [NEW]: "same" });
                expect(Object.fromEntries(server.files)).toEqual({ [NEW]: "same" });
                expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
            });
        });

        describe("a folder spelled another way on this disk than in the project", () => {
            const OTHER = "scripts/other.ts";
            const AGREED = "Scripts/intro.ts";
            const HERE = "scripts/intro.ts";

            it("is not sent back as a rename, and its files go on being kept in step by the path agreed", async () => {
                // A folder keeps the name it was made with. Files a teammate put under `Scripts/` land
                // in this disk's `scripts/`; read as a rename, that was sent back, landed in the
                // teammate's `Scripts/` the same way, and came back again - without end.
                const server = new FakeServer();
                server.oneSpelling = true;
                const ada = new Window(server, "ada", true);
                ada.foldsNames = true;
                const bob = new Window(server, "bob", true);
                await ada.sync.start();
                await bob.sync.start();
                ada.writeFile(OTHER, "other");
                ada.writeFile(HERE, "same");
                await afterScan();

                // Bob's disk tells the names apart: he moves the one file into a folder `Scripts`.
                bob.disk.delete(HERE);
                bob.writeFile(AGREED, "same");
                await afterScan();
                await afterScan();
                expect(Object.fromEntries(server.files)).toEqual({ [OTHER]: "other", [AGREED]: "same" });
                expect(Object.fromEntries(ada.disk)).toEqual({ [OTHER]: "other", [HERE]: "same" });
                expect(ada.state?.files).toEqual({ [OTHER]: "d:other", [AGREED]: "d:same" });

                const settledAt = server.log.length;
                await afterScan();
                await afterScan();
                expect(server.log.length).toBe(settledAt);
                expect(server.respellingsRefused).toEqual([]);

                // Edits travel both ways, under the path the project has for the file.
                ada.writeFile(HERE, "by ada");
                await afterScan();
                expect(Object.fromEntries(server.files)).toEqual({ [OTHER]: "other", [AGREED]: "by ada" });
                expect(bob.disk.get(AGREED)).toBe("by ada");
                bob.writeFile(AGREED, "by bob");
                await afterScan();
                expect(Object.fromEntries(ada.disk)).toEqual({ [OTHER]: "other", [HERE]: "by bob" });
                for (const window of [ada, bob]) {
                    expect(window.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
                    expect(window.notices.filter(notice => notice.kind === "unshared")).toEqual([]);
                }

                // And removed by the teammate, the file goes here too.
                bob.disk.delete(AGREED);
                bob.writeFile(OTHER, "other, edited");
                await afterScan();
                expect(Object.fromEntries(ada.disk)).toEqual({ [OTHER]: "other, edited" });
                // Eight looks, and a look is over half a second where a timer has a coarse tick.
            }, 15_000);

            it("sends a file renamed under it by the folder the project has, so a file that names it still finds it", async () => {
                // The file's own name changed, and so did the file that imports it, in one look.
                // The rename was read as the folder's spelling and not sent; the importer was. On a
                // teammate's disk that tells names apart, the import then named no file.
                const MAIN = "Scripts/main.ts";
                const server = new FakeServer();
                server.oneSpelling = true;
                const ada = new Window(server, "ada", true);
                ada.foldsNames = true;
                const bob = new Window(server, "bob", true);
                await ada.sync.start();
                await bob.sync.start();
                ada.writeFile(OTHER, "other");
                await afterScan();
                bob.writeFile(AGREED, "module");
                bob.writeFile(MAIN, "import './intro'");
                await afterScan();
                expect(Object.fromEntries(ada.disk)).toEqual({ [OTHER]: "other", [HERE]: "module", "scripts/main.ts": "import './intro'" });

                ada.disk.delete(HERE);
                ada.disk.set("scripts/Intro.ts", "module");
                ada.writeFile("scripts/main.ts", "import './Intro'");
                await afterScan();

                const project = { [OTHER]: "other", "Scripts/Intro.ts": "module", [MAIN]: "import './Intro'" };
                expect(Object.fromEntries(server.files)).toEqual(project);
                // Where names are told apart, the import resolves: the module is beside the importer.
                expect(Object.fromEntries(bob.disk)).toEqual(project);
                expect(Object.fromEntries(ada.disk)).toEqual({ [OTHER]: "other", "scripts/Intro.ts": "module", "scripts/main.ts": "import './Intro'" });
                expect(ada.state?.files).toEqual({ [OTHER]: "d:other", "Scripts/Intro.ts": "d:module", [MAIN]: "d:import './Intro'" });
                expect(server.respellingsRefused).toEqual([]);
                for (const window of [ada, bob]) {
                    expect(window.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
                    expect(window.notices.filter(notice => notice.kind === "unshared")).toEqual([]);
                }

                // And that is the end of it: nothing goes back and forth.
                const settledAt = server.log.length;
                ada.writeFile("scripts/main.ts", "import './Intro'");
                bob.writeFile(MAIN, "import './Intro'");
                await afterScan();
                expect(server.log.length).toBe(settledAt);
            });
        });
    });
});

describe("a project that stopped being followed", () => {
    // Once stopped, the state on disk is no longer this follow's to write: whoever stopped it writes
    // it from then on. Making a personal copy puts its own record there, and a write of this
    // follow's that came after it replaced that record - the copy could never go back to the team.
    const SCHEMA = "editor/save-schema.json";
    const afterScan = async () => {
        await new Promise(resolve => setTimeout(resolve, 450));
        for (let i = 0; i < 10; i += 1) await settle();
    };
    /** What whoever stopped the follow wrote in place of its state. */
    const theirs = (): TeamDocState => ({ seq: -1 });

    it("writes no state, and puts nothing back, for a file whose answer comes after", async () => {
        // The look was waiting on the server when the follow stopped. The refusal that came then
        // was kept as a conflict - a write of the state - and the file was put back as the server
        // has it, in a folder that had just become a personal copy.
        const server = new FakeServer();
        const ada = new Window(server, "ada", true);
        await ada.sync.start();
        ada.writeFile(SCHEMA, "agreed");
        await afterScan();
        let release!: () => void;
        ada.answerGate = new Promise<void>(resolve => (release = resolve));
        ada.writeFile(SCHEMA, "ada's");
        await afterScan();
        // Somebody else wrote the file meanwhile, and this window has not heard: the answer to
        // come is a refusal, and what is put back is theirs.
        server.deaf = true;
        server.call("carol", "doc.intent", { clientId: "carol:1", document: { doc: "file", path: SCHEMA }, op: { op: "put-file", content: { encoding: "utf8", data: "carol's" } } });

        await ada.sync.stop();
        const written = theirs();
        ada.state = written;
        release();
        await afterScan();

        expect(ada.state).toBe(written);
        expect(ada.disk.get(SCHEMA)).toBe("ada's");
    });

    it("does not begin on a file that arrived as it stopped", async () => {
        // Queued behind other file work and not begun: it was written into the folder after the
        // follow had stopped, and the state was saved to say so.
        const server = new FakeServer();
        const ada = new Window(server, "ada", true);
        await ada.sync.start();
        await settle();

        server.call("carol", "doc.intent", { clientId: "carol:1", document: { doc: "file", path: SCHEMA }, op: { op: "put-file", content: { encoding: "utf8", data: "carol's" } } });
        await ada.sync.stop();
        const written = theirs();
        ada.state = written;
        await afterScan();

        expect(ada.state).toBe(written);
        expect(ada.disk.has(SCHEMA)).toBe(false);
    });

    it("says when the state it had already asked to write is on disk", async () => {
        // Whoever stopped it writes the state next, and must not be overtaken by a write of this
        // follow's that was on its way.
        const server = new FakeServer();
        const ada = new Window(server, "ada", true);
        await ada.sync.start();
        await settle();
        const order: string[] = [];
        let land!: () => void;
        ada.beforeStateSave = () => new Promise<void>(resolve => {
            order.push("asked");
            land = () => {
                order.push("landed");
                resolve();
            };
        });
        ada.edit(insert("a"));
        for (let i = 0; i < 10; i += 1) await settle();
        expect(order).toEqual(["asked"]);

        const stopped = Promise.resolve(ada.sync.stop()).then(() => order.push("stopped"));
        await settle();
        expect(order).toEqual(["asked"]);
        land();
        await stopped;
        expect(order).toEqual(["asked", "landed", "stopped"]);
    });
});

describe("edits drawn before the server answers", () => {
    function gate() {
        let open!: () => void;
        const promise = new Promise<void>(done => { open = done; });
        return { promise, open };
    }

    it("draws a dictionary edit at once and does not apply it again when its effect comes back", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada", false, true);
        await ada.sync.start();
        const held = gate();
        ada.answerGate = held.promise;

        ada.setTerm("Ada", "a-da");
        await Promise.resolve();
        // On screen while the server has not answered yet.
        expect(ada.terms()).toEqual(["Ada:a-da"]);

        held.open();
        await settle();
        expect(ada.terms()).toEqual(["Ada:a-da"]);
        expect(ada.dictionaryApplied).toHaveLength(1);
        expect(ada.notices.filter(notice => notice.kind === "refused")).toEqual([]);
    });

    it("takes a refused edit back off the screen and says so", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada", false, true);
        await ada.sync.start();
        ada.setTerm("Ada", "a-da");
        await settle();

        const held = gate();
        ada.answerGate = held.promise;
        server.refuseNext = "not-allowed";
        ada.setTerm("Ada", "changed");
        await Promise.resolve();
        expect(ada.terms()).toEqual(["Ada:changed"]);

        held.open();
        await settle();
        expect(ada.terms()).toEqual(["Ada:a-da"]);
        expect(ada.notices.at(-1)).toMatchObject({ kind: "refused", reason: "not-allowed", withdrawn: true });
        // Taken back by the layer that drew it, not by the story's.
        expect(ada.abandoned).toEqual([]);
    });

    it("lays somebody else's edit under the ones still on their way", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada", false, true);
        const bob = new Window(server, "bob", false, true);
        await ada.sync.start();
        await bob.sync.start();
        const held = gate();
        ada.answerGate = held.promise;

        ada.setTerm("Ada", "a-da");
        await Promise.resolve();
        bob.setTerm("Bob", "bo-bu");
        await settle();
        // Bob's landed first on the server; Ada's is still drawn over it.
        expect(ada.terms().sort()).toEqual(["Ada:a-da", "Bob:bo-bu"]);

        held.open();
        await settle();
        expect(ada.terms().sort()).toEqual(["Ada:a-da", "Bob:bo-bu"]);
        expect(bob.terms().sort()).toEqual(["Ada:a-da", "Bob:bo-bu"]);
        // Drawn, taken back, Bob's, drawn again - and nothing on landing.
        expect(ada.dictionaryApplied.map(op => (op as { term: string }).term)).toEqual(["Ada", "Ada", "Bob", "Ada"]);
    });

    it("keeps the team's undo reading the document as it was before a drawn edit", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada", false, true);
        await ada.sync.start();
        ada.setTerm("Ada", "a-da");
        await settle();
        ada.setTerm("Ada", "changed");
        await settle();
        expect(ada.terms()).toEqual(["Ada:changed"]);

        const held = gate();
        ada.answerGate = held.promise;
        expect(ada.history!.undo(projectHistoryScope())).toBe(true);
        await Promise.resolve();
        // The undo is drawn at once too, back on the reading before the change.
        expect(ada.terms()).toEqual(["Ada:a-da"]);
        held.open();
        await settle();
        expect(ada.terms()).toEqual(["Ada:a-da"]);
        expect(ada.notices.filter(notice => notice.kind === "refused")).toEqual([]);
    });

    it("answers an agent by the server's word, not by what the screen shows", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada", false, true);
        await ada.sync.start();

        const landed = ada.sync.collectSent(() => ada.setTerm("Ada", "a-da"));
        expect(landed.sent).toHaveLength(1);
        await expect(ada.sync.whenAnswered(landed.sent, 1000)).resolves.toBe(true);

        server.refuseNext = "not-allowed";
        const refused = ada.sync.collectSent(() => ada.setTerm("Ada", "changed"));
        await expect(ada.sync.whenAnswered(refused.sent, 1000)).resolves.toBe(false);
        expect(ada.terms()).toEqual(["Ada:a-da"]);
    });

    it("keeps a drawn edit and its history step when the session stops before the answer", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada", false, true);
        await ada.sync.start();
        const held = gate();
        ada.answerGate = held.promise;

        const answers: string[] = [];
        const settleStep = ada.history!.reserveTeamCommand(projectHistoryScope(), {
            label: { key: "workspace.history.entry.edit" },
            undo: () => undefined,
            redo: () => undefined,
        });
        ada.sink?.(
            { doc: "dictionary" },
            { op: "set-dictionary-entry", term: "Ada", entry: { term: "Ada", reading: "a-da" } },
            undefined,
            undefined,
            () => answer => {
                answers.push(answer.kind);
                settleStep(answer.kind === "landed", undefined);
            },
        );
        await Promise.resolve();
        // Drawn while the server has not answered, and its step is reserved on the stack.
        expect(ada.terms()).toEqual(["Ada:a-da"]);
        expect(ada.history!.describe().find(stack => stack.scopeId === projectHistoryScope())?.undo).toBe(1);

        // Made a personal copy: the window stops following, and the copy keeps what is on screen.
        ada.sync.stop();
        await settle();
        expect(answers).toEqual(["landed"]);
        expect(ada.terms()).toEqual(["Ada:a-da"]);
        // The step the screen shows is the step Ctrl+Z takes - not one the session removed under it.
        expect(ada.history!.describe().find(stack => stack.scopeId === projectHistoryScope())?.undo).toBe(1);
    });

    it("draws a story undo step before the server answers it", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada");
        await ada.sync.start();
        const held = gate();
        ada.answerGate = held.promise;

        const clientId = ada.sync.sendStep({ doc: "story", storyId: STORY }, insert("a"));
        expect(clientId).not.toBeNull();
        expect(ada.shown).toEqual([clientId]);
        held.open();
        await settle();
        expect(ada.appliedAs).toEqual([clientId]);
    });
});

describe("a language added to a team project after it was set up", () => {
    const LIBRARY = "editor/voice/ja.json";
    const take = (unitId: string, assetId: string) => ({
        op: "set-take" as const,
        locale: "ja",
        unitId,
        unit: { assetId, sourceHash: "h", status: "recorded" } as never,
    });
    const takes = (window: Window) => Object.keys((JSON.parse(window.disk.get(LIBRARY) ?? `{"units":{}}`) as { units: object }).units);

    it("puts the language's library up whole when the server holds none, and keeps the take", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada", true, true);
        await ada.sync.start();

        const sent = ada.sync.collectSent(() => ada.sink?.({ doc: "voice", locale: "ja" }, take("u1", "clip-1")));
        await expect(ada.sync.whenAnswered(sent.sent, 2000)).resolves.toBe(true);
        await settle();

        expect(takes(ada)).toEqual(["u1"]);
        expect(JSON.parse(server.files.get(LIBRARY) ?? "null")).toMatchObject({ units: { u1: { assetId: "clip-1" } } });
        expect(ada.notices.filter(notice => notice.kind === "refused")).toEqual([]);

        // The library is there now: the next take goes as an ordinary edit.
        ada.sink?.({ doc: "voice", locale: "ja" }, take("u2", "clip-2"));
        await settle();
        expect(takes(ada)).toEqual(["u1", "u2"]);
        expect(server.log.filter(effect => (effect.document as { doc: string }).doc === "file")).toHaveLength(1);
    });

    it("lets the refusal stand when the server already holds the library", async () => {
        const server = new FakeServer();
        server.files.set(LIBRARY, `{"schemaVersion":1,"locale":"ja","units":{}}`);
        const ada = new Window(server, "ada", true, true);
        await ada.sync.start();

        server.refuseNext = "nothing-there";
        ada.sink?.({ doc: "voice", locale: "ja" }, take("u1", "clip-1"));
        await settle();
        await settle();

        expect(ada.notices.at(-1)).toMatchObject({ kind: "refused", reason: "nothing-there", withdrawn: true });
        expect(takes(ada)).toEqual([]);
        expect(server.log.filter(effect => (effect.document as { doc: string }).doc === "file")).toHaveLength(0);
    });
});

describe("what is edited before the project is followed", () => {
    const SCHEMA = "editor/save-schema.json";
    const JAPANESE = "editor/localization/ja.json";
    const translations = (text: string) => JSON.stringify({ schemaVersion: 1, locale: "ja", units: { a: { source: "a", target: text, status: "translated" } } }, null, 2);
    const turns = async (count = 20) => {
        for (let i = 0; i < count; i += 1) await settle();
    };
    /** A window that followed the project, closed, and opens again: its copy and its state. */
    async function reopened() {
        const server = new FakeServer();
        server.files.set(JAPANESE, translations("agreed"));
        server.files.set(SCHEMA, "agreed");
        const last = new Window(server, "last", true);
        const bob = new Window(server, "bob", true);
        for (const window of [last, bob]) {
            window.disk.set(JAPANESE, translations("agreed"));
            window.disk.set(SCHEMA, "agreed");
            await window.sync.start();
        }
        last.edit(insert("a", "one"));
        await turns();
        last.sync.stop();
        const ada = new Window(server, "ada", true);
        ada.document = structuredClone(last.document);
        for (const [path, text] of last.disk) ada.disk.set(path, text);
        ada.state = structuredClone(last.state);
        return { server, ada, bob };
    }
    const work = (ada: Window) => {
        ada.edit(insert("b", "early"));
        ada.writeFile(JAPANESE, translations("early"));
        ada.writeFile(SCHEMA, "early");
    };

    it("is sent when it was made while the server was being asked where it stands", async () => {
        const { server, ada, bob } = await reopened();
        const call = server.call.bind(server);
        let asked = false;
        server.call = (name, method, params, link) => {
            if (name === "ada" && method === "doc.head" && !asked) {
                asked = true;
                work(ada);
            }
            return call(name, method, params, link);
        };
        await ada.sync.start();
        await turns();

        expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
        expect(server.document.scenes[SCENE].rootBlockIds).toEqual(ada.rows());
        expect([...bob.rows()].sort()).toEqual(["a", "b"]);
        expect(server.files.get(JAPANESE)).toBe(translations("early"));
        expect(server.files.get(SCHEMA)).toBe("early");
    });

    it("is sent by a later session when this one never reached the server", async () => {
        const { server, ada } = await reopened();
        ada.online = false;
        await ada.sync.start();
        work(ada);
        await turns();
        ada.sync.stop();

        const next = new Window(server, "next", true);
        next.document = structuredClone(ada.document);
        for (const [path, text] of ada.disk) next.disk.set(path, text);
        next.state = ada.state;
        await next.sync.start();
        await turns();
        expect(next.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
        expect([...server.document.scenes[SCENE].rootBlockIds].sort()).toEqual(["a", "b"]);
        expect(server.files.get(JAPANESE)).toBe(translations("early"));
        expect(server.files.get(SCHEMA)).toBe("early");
    });

    it("sends nothing, and draws nothing again, when nothing was edited", async () => {
        const { server, ada, bob } = await reopened();
        const log = server.log.length;
        const document = ada.document;
        await ada.sync.start();
        await turns();
        expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
        expect(server.log).toHaveLength(log);
        expect(ada.document).toBe(document);
        expect(ada.state?.offline).toBeUndefined();
        bob.edit(insert("c", "bob's"));
        await turns();
        expect(ada.rows()).toEqual(bob.rows());
    });
});

describe("a follow the server could not answer", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it("is tried again by itself while the connection stands", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada");
        await ada.sync.start();
        ada.setOnline(false);
        await vi.advanceTimersByTimeAsync(10);
        ada.edit(insert("a"));
        server.turnAway = () => ({ code: "internal", detail: "the server had a fault" });
        ada.setOnline(true);
        await vi.advanceTimersByTimeAsync(100);
        expect(ada.sync.getView()).toMatchObject({ state: "offline", conflicts: [] });
        // What the author wrote stays in front of them meanwhile.
        expect(ada.rows()).toEqual(["a"]);

        server.turnAway = null;
        await vi.advanceTimersByTimeAsync(20_000);
        expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
        expect(server.document.scenes[SCENE].rootBlockIds).toEqual(["a"]);
        expect(ada.rows()).toEqual(["a"]);
    });
});

describe("a follow cut short", () => {
    const SCHEMA = "editor/save-schema.json";
    const turns = async (count = 12) => {
        for (let i = 0; i < count; i += 1) await settle();
    };
    /** Bob changed row `a`; Ada wrote two rows and a file offline, and the server stopped answering part way. */
    async function cut(stopAt: (op: LiveStoryOp) => boolean) {
        const server = new FakeServer();
        const ada = new Window(server, "ada", true);
        const bob = new Window(server, "bob", true);
        await ada.sync.start();
        await bob.sync.start();
        ada.edit(insert("a", "one"));
        await turns();
        ada.setOnline(false);
        await turns(4);
        ada.edit(insert("b", "offline"));
        ada.edit(insert("c", "offline"));
        ada.writeFile(SCHEMA, "ada offline");
        bob.edit(insert("z", "bob's"));
        await turns(4);
        server.turnAway = params => (params.basedOn !== undefined && stopAt(params.op as LiveStoryOp) ? { code: "unavailable", detail: "closing" } : null);
        ada.setOnline(true);
        await turns(20);
        expect(ada.sync.getView().state).toBe("offline");
        server.turnAway = null;
        return { server, ada, bob };
    }
    const again = async (ada: Window) => {
        ada.setOnline(false);
        await turns(4);
        ada.setOnline(true);
        await turns(30);
    };

    it("goes on from what the author wrote after it, as well as before", async () => {
        const { server, ada, bob } = await cut(op => op.op === "insert-block" && op.block.id === "c");
        expect([...ada.rows()].sort()).toEqual(["a", "b", "c", "z"]);
        ada.edit(update("b", "again"));
        ada.edit(update("c", "again"));
        ada.edit(insert("d", "after"));
        ada.writeFile(SCHEMA, "ada again");

        await again(ada);
        expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
        expect([...server.document.scenes[SCENE].rootBlockIds].sort()).toEqual(["a", "b", "c", "d", "z"]);
        expect([bob.text("b"), bob.text("c"), bob.text("d"), bob.text("z")]).toEqual(["again", "again", "after", "bob's"]);
        expect(ada.rows()).toEqual(server.document.scenes[SCENE].rootBlockIds);
        expect(server.files.get(SCHEMA)).toBe("ada again");
        expect(ada.state?.replay).toBeUndefined();
    });

    it("does the same when the window closed in between", async () => {
        const { server, ada } = await cut(op => (op as { op: string }).op === "put-file");
        ada.edit(update("b", "again"));
        await turns(4);
        ada.sync.stop();

        const next = new Window(server, "ada", true);
        next.document = structuredClone(ada.document);
        for (const [path, text] of ada.disk) next.disk.set(path, text);
        next.state = ada.state;
        await next.sync.start();
        await turns(30);
        expect(next.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
        expect([...server.document.scenes[SCENE].rootBlockIds].sort()).toEqual(["a", "b", "c", "z"]);
        expect(next.text("b")).toBe("again");
        expect(server.files.get(SCHEMA)).toBe("ada offline");
    });

    it("goes on from what the author wrote when the window closed in the middle and opens again offline", async () => {
        const { server, ada } = await cut(op => op.op === "insert-block" && op.block.id === "c");
        ada.sync.stop();
        const next = new Window(server, "ada", true);
        const { shelved: _shelved, ...replay } = ada.state!.replay!;
        next.state = { ...ada.state!, replay };
        next.online = false;
        await next.sync.start();
        expect(next.rows()).toContain("c");
        next.edit(update("c", "again"));
        next.setOnline(true);
        await turns(30);
        expect(next.sync.getView().state).toBe("online");
        expect(server.document.scenes[SCENE].blocks.c.payload).toEqual(row("c", "again").payload);
    });

    it("does not take what teammates wrote for the author's own when nothing was edited before it", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada", true);
        const bob = new Window(server, "bob", true);
        await ada.sync.start();
        await bob.sync.start();
        ada.setOnline(false);
        await turns(4);
        ada.writeFile(SCHEMA, "ada offline");
        bob.edit(insert("z", "bob's"));
        await turns(4);
        // The log is read, and then the file that was refused cannot be put back.
        bob.writeFile(SCHEMA, "bob's");
        await new Promise(resolve => setTimeout(resolve, 450));
        ada.beforeStateSave = async state => {
            if (state.conflicts !== undefined && ada.rows().includes("z")) ada.swapLinkSilently();
        };
        ada.setOnline(true);
        await turns(20);
        ada.beforeStateSave = null;
        ada.edit(insert("y", "ada's"));
        await again(ada);
        expect(ada.sync.getView().state).toBe("online");
        expect([...server.document.scenes[SCENE].rootBlockIds].sort()).toEqual(["y", "z"]);
        expect(ada.sync.getView().conflicts).toMatchObject([{ kind: "file", path: SCHEMA }]);
    });

    it("still tells a teammate's change apart from the author's own", async () => {
        const { server, ada, bob } = await cut(op => op.op === "insert-block" && op.block.id === "c");
        ada.edit(update("a", "ada's"));
        ada.edit(update("b", "again"));
        bob.edit(update("a", "bob's"));
        await turns(4);

        await again(ada);
        expect(server.document.scenes[SCENE].blocks.a.payload).toEqual(row("a", "bob's").payload);
        expect(ada.text("a")).toBe("bob's");
        expect(ada.text("b")).toBe("again");
        expect(ada.sync.getView().conflicts).toMatchObject([{ kind: "story", reason: "conflict", op: { op: "update-block", blockId: "a" } }]);
    });
});

describe("an edit larger than the server takes at once", () => {
    const JAPANESE = "editor/localization/ja.json";
    const long = (text: string, size = 600) => text.repeat(Math.ceil(size / text.length));
    const turns = async (count = 12) => {
        for (let i = 0; i < count; i += 1) await settle();
    };
    const rowsOf = (count: number) => Array.from({ length: count }, (_, at) => `r${at}`);
    /** A library of translations well over the limit as a whole. */
    const library = (changes: Record<string, string> = {}) => JSON.stringify({
        schemaVersion: 1,
        locale: "ja",
        units: Object.fromEntries(rowsOf(300).map(id => [id, { source: id, target: changes[id] ?? long(id), status: "translated" }])),
    }, null, 2);
    const target = (text: string, id: string) => (JSON.parse(text) as { units: Record<string, { target: string }> }).units[id]!.target;

    async function open(names = ["ada", "bob"]) {
        const server = new FakeServer();
        const windows = names.map(name => new Window(server, name, true));
        server.files.set(JAPANESE, library());
        for (const window of windows) {
            window.disk.set(JAPANESE, library());
            await window.sync.start();
        }
        return { server, ada: windows[0]!, bob: windows[1]! };
    }
    async function offline(ada: Window, edit: () => void): Promise<void> {
        ada.setOnline(false);
        await turns(4);
        edit();
        ada.setOnline(true);
        await turns(60);
    }

    it("goes out in pieces when it is a paste made online", async () => {
        const { server, ada, bob } = await open();
        const rows = rowsOf(300);
        ada.edit({ op: "insert-blocks", sceneId: SCENE, inserts: rows.map(id => ({ block: row(id, long(id)), target: { parentId: null } })) });
        await turns(60);

        expect(server.document.scenes[SCENE].rootBlockIds).toEqual(rows);
        expect(ada.rows()).toEqual(rows);
        expect(bob.rows()).toEqual(rows);
        expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
        // And the window still edits.
        ada.edit(insert("after"));
        await turns();
        expect(bob.rows()).toEqual([...rows, "after"]);
    });

    it("goes out in pieces when it is a scene written offline", async () => {
        const { server, ada, bob } = await open();
        const rows = rowsOf(300);
        const written = structuredClone(fresh().scenes[SCENE]);
        written.id = "00000000-0000-4000-8000-0000000000aa";
        written.rootBlockIds = rows;
        written.blocks = Object.fromEntries(rows.map(id => [id, row(id, long(id))]));
        await offline(ada, () => ada.edit({ op: "create-scene", scene: written, chapterId: fresh().chapters[0].id, beforeSceneId: null }));

        expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
        expect(server.document.scenes[written.id].rootBlockIds).toEqual(rows);
        expect(server.document.scenes[written.id].blocks.r7).toEqual(written.blocks.r7);
        expect(bob.document.scenes[written.id].rootBlockIds).toEqual(rows);
    });

    it("is kept for the author when one row alone is too large, and what else they wrote still goes out", async () => {
        const { server, ada, bob } = await open();
        await offline(ada, () => {
            ada.edit(insert("huge", long("x", TEAM_DOC_INTENT_LIMIT)));
            ada.edit(insert("small"));
        });

        expect(ada.sync.getView().state).toBe("online");
        expect(server.document.scenes[SCENE].rootBlockIds).toEqual(["small"]);
        expect(ada.rows()).toEqual(["small"]);
        expect(bob.rows()).toEqual(["small"]);
        const conflicts = ada.sync.getView().conflicts;
        expect(conflicts).toHaveLength(1);
        expect((conflicts[0] as { mine: StoryDocument }).mine.scenes[SCENE].rootBlockIds).toEqual(["huge", "small"]);
    });

    it("sends what changed in a document too large to send whole", async () => {
        const { server, ada, bob } = await open();
        await offline(ada, () => {
            ada.writeFile(JAPANESE, library({ r5: "changed offline" }));
            ada.edit(insert("a"));
        });

        expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
        expect(target(server.files.get(JAPANESE)!, "r5")).toBe("changed offline");
        expect(bob.disk.get(JAPANESE)).toBe(library({ r5: "changed offline" }));
        expect(ada.disk.get(JAPANESE)).toBe(library({ r5: "changed offline" }));
        expect(bob.rows()).toEqual(["a"]);
    });

    it("does not go over what a teammate wrote to that document meanwhile, unless the author says so", async () => {
        const { server, ada, bob } = await open();
        ada.setOnline(false);
        await turns(4);
        ada.writeFile(JAPANESE, library({ r5: "ada's" }));
        bob.sink?.({ doc: "localization", locale: "ja" }, { op: "set-translation", locale: "ja", unitId: "r6", unit: { source: "r6", target: "bob's", status: "translated" } } as unknown as ProjectOp);
        await turns();
        ada.setOnline(true);
        await turns(60);

        expect(ada.sync.getView().state).toBe("online");
        expect(target(server.files.get(JAPANESE)!, "r5")).toBe(long("r5"));
        expect(ada.disk.get(JAPANESE)).toBe(library({ r6: "bob's" }));
        expect(ada.sync.getView().conflicts).toMatchObject([{ kind: "file", path: JAPANESE, reason: "conflict" }]);

        expect(await ada.sync.overrideConflict(0)).toBe(true);
        await turns();
        expect(server.files.get(JAPANESE)).toBe(library({ r5: "ada's" }));
        expect(bob.disk.get(JAPANESE)).toBe(library({ r5: "ada's" }));
        expect(ada.sync.getView().conflicts).toEqual([]);
    });

    it("goes out in pieces when it is an import into another document made online", async () => {
        const { server, ada, bob } = await open();
        const units = rowsOf(300).map(unitId => ({ unitId, unit: { source: unitId, target: long("new "), status: "translated" } }));
        ada.sink?.({ doc: "localization", locale: "ja" }, { op: "set-translations", locale: "ja", units } as unknown as ProjectOp);
        await turns(60);

        expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
        expect(target(server.files.get(JAPANESE)!, "r299")).toBe(long("new "));
        expect(ada.disk.get(JAPANESE)).toBe(server.files.get(JAPANESE));
        expect(bob.disk.get(JAPANESE)).toBe(server.files.get(JAPANESE));
        expect(ada.state?.unsettled).toBeUndefined();
    });
});

describe("an edit of another document than the story that did not get through", () => {
    /** Two windows on one dictionary, which the server holds too. */
    async function open(names = ["ada"]) {
        const server = new FakeServer();
        server.oncePerId = true;
        const windows = names.map(name => new Window(server, name, true, true));
        server.files.set(DICTIONARY, JSON.stringify(windows[0]!.dictionary, null, 2));
        for (const window of windows) {
            window.dictionaryOnDisk = true;
            window.disk.set(DICTIONARY, server.files.get(DICTIONARY)!);
            await window.sync.start();
        }
        return { server, windows, ada: windows[0]!, bob: windows[1]! };
    }
    const held = (server: FakeServer) => (JSON.parse(server.files.get(DICTIONARY)!) as ProjectDictionaryDocument).entries.map(entry => `${entry.term}:${entry.reading}`);
    const turns = async (count = 12) => {
        for (let i = 0; i < count; i += 1) await settle();
    };

    it("is taken back and told when the server turns it away, and the window goes on", async () => {
        const { server, ada } = await open();
        server.turnAway = params => ((params.document as LiveDocument).doc === "dictionary" ? { code: "refused", detail: "your role does not edit" } : null);
        ada.setTerm("Ada", "a-da");
        ada.edit(insert("a"));
        await turns();

        expect(ada.terms()).toEqual([]);
        expect(ada.notices.filter(notice => notice.kind === "refused")).toEqual([{ kind: "refused", reason: "refused", detail: "your role does not edit", withdrawn: true }]);
        expect(ada.sync.getView().state).toBe("online");
        expect(ada.rows()).toEqual(["a"]);
    });

    it("leaves the story's edits to the same rule, rather than sending one that is always refused for good", async () => {
        const { server, ada } = await open();
        server.turnAway = params => ((params.op as LiveStoryOp).op === "insert-block" ? { code: "refused", detail: "not yours to edit" } : null);
        ada.edit(insert("a"));
        await turns();
        expect(ada.sync.getView().state).toBe("online");
        expect(ada.abandoned).toHaveLength(1);
        expect(ada.notices.at(-1)).toMatchObject({ kind: "refused", detail: "not yours to edit" });
    });

    it("is sent again once connected when it never reached the server", async () => {
        const { server, ada, bob } = await open(["ada", "bob"]);
        let open2!: () => void;
        ada.answerGate = new Promise<void>(resolve => (open2 = resolve));
        ada.setTerm("Ada", "a-da");
        await settle();
        ada.setOnline(false);
        open2();
        ada.answerGate = null;
        await turns(4);
        expect(held(server)).toEqual([]);
        expect(ada.terms()).toEqual(["Ada:a-da"]);

        ada.setOnline(true);
        await turns();
        expect(held(server)).toEqual(["Ada:a-da"]);
        expect(bob.terms()).toEqual(["Ada:a-da"]);
        expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
        expect(ada.state?.unsettled).toBeUndefined();
    });

    it("lands once when only the answer was lost, with what was edited on top of it", async () => {
        const { server, ada, bob } = await open(["ada", "bob"]);
        server.deaf = true;
        ada.loseAnswers = 1;
        ada.dropWithAnswer = true;
        ada.setTerm("Ada", "a-da");
        await turns(4);
        server.deaf = false;
        ada.setTerm("Bea", "be-a");

        ada.setOnline(true);
        await turns();
        expect(held(server)).toEqual(["Ada:a-da", "Bea:be-a"]);
        expect(ada.terms()).toEqual(["Ada:a-da", "Bea:be-a"]);
        expect(bob.disk.get(DICTIONARY)).toBe(server.files.get(DICTIONARY));
        expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
        expect(server.log.filter(effect => (effect.op as { op: string }).op === "set-dictionary-entry")).toHaveLength(1);
    });

    it("is sent by the next window when this one closed before the answer", async () => {
        const { server, ada } = await open();
        ada.answerGate = new Promise<void>(() => undefined);
        ada.setTerm("Ada", "a-da");
        await turns(4);
        ada.sync.stop();

        const again = new Window(server, "ada", true, true);
        again.dictionaryOnDisk = true;
        again.dictionary = structuredClone(ada.dictionary);
        again.state = ada.state;
        await again.sync.start();
        await turns();
        expect(held(server)).toEqual(["Ada:a-da"]);
        expect(again.terms()).toEqual(["Ada:a-da"]);
    });

    /** The next window on what `ada` left on disk, with the server taking anything it is sent. */
    const reopen = async (server: FakeServer, ada: Window) => {
        ada.sync.stop();
        server.turnAway = null;
        const again = new Window(server, "ada", true, true);
        again.dictionaryOnDisk = true;
        again.dictionary = structuredClone(ada.dictionary);
        again.state = ada.state;
        await again.sync.start();
        await turns();
        return again;
    };

    it("is not sent by the next window when this one was told it is refused", async () => {
        const { server, ada } = await open();
        let release!: () => void;
        ada.answerGate = new Promise<void>(resolve => (release = resolve));
        ada.setTerm("Ada", "a-da");
        await turns(4);
        // On disk as still to be sent, before the server has said anything.
        expect(ada.state?.unsettled).toHaveLength(1);
        expect(server.intentIds).toEqual([]);

        server.turnAway = () => ({ code: "refused", detail: "your role does not edit" });
        release();
        await turns();
        expect(ada.notices.at(-1)).toMatchObject({ kind: "refused", detail: "your role does not edit" });
        expect(server.intentIds).toHaveLength(1);

        const again = await reopen(server, ada);
        expect(server.intentIds).toHaveLength(1);
        expect(held(server)).toEqual([]);
        expect(again.terms()).toEqual([]);
        expect(again.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
    });

    it("is not sent by the next window when it could not be kept in this one's copy, and was told so", async () => {
        const { server, ada } = await open();
        let release!: () => void;
        ada.answerGate = new Promise<void>(resolve => (release = resolve));
        ada.failApply = () => true;
        ada.setTerm("Ada", "a-da");
        await turns(4);
        expect(ada.state?.unsettled).toHaveLength(1);

        ada.setOnline(false);
        release();
        await turns();
        expect(ada.notices.at(-1)).toMatchObject({ kind: "refused", reason: "unreachable", detail: "that does not apply here" });

        await reopen(server, ada);
        expect(server.intentIds).toEqual([]);
        expect(held(server)).toEqual([]);
    });

    it("leaves the state on disk alone when the refusal comes after the project stopped being followed", async () => {
        const { server, ada } = await open();
        let release!: () => void;
        ada.answerGate = new Promise<void>(resolve => (release = resolve));
        ada.setTerm("Ada", "a-da");
        await turns(4);
        ada.sync.stop();
        // Whoever stopped it writes the state from here on, as making a personal copy does.
        const written: TeamDocState = { seq: -1 };
        ada.state = written;

        server.refuseNext = "held";
        release();
        await turns();
        expect(server.intentIds).toHaveLength(1);
        expect(ada.state).toBe(written);
    });

    it("is kept as a conflict, with the author's document, when it is refused after all", async () => {
        const { server, ada } = await open();
        let release!: () => void;
        ada.answerGate = new Promise<void>(resolve => (release = resolve));
        ada.setTerm("Ada", "a-da");
        await settle();
        ada.setOnline(false);
        release();
        ada.answerGate = null;
        await turns(4);
        server.turnAway = params => (params.basedOn === undefined ? null : { code: "refused", detail: "somebody holds it" });

        ada.setOnline(true);
        await turns();
        expect(ada.sync.getView().state).toBe("online");
        expect(ada.terms()).toEqual([]);
        const conflicts = ada.sync.getView().conflicts;
        expect(conflicts).toMatchObject([{ kind: "file", path: DICTIONARY, reason: "refused", detail: "somebody holds it" }]);
        expect(new TextDecoder().decode((conflicts[0] as { mine: Uint8Array }).mine)).toContain("a-da");
    });

    it("does not go over what a teammate wrote to the same document meanwhile", async () => {
        const { server, ada, bob } = await open(["ada", "bob"]);
        let release!: () => void;
        ada.answerGate = new Promise<void>(resolve => (release = resolve));
        ada.setTerm("Ada", "mine");
        await settle();
        ada.setOnline(false);
        release();
        ada.answerGate = null;
        await turns(4);
        bob.setTerm("Ada", "theirs");
        await turns(4);

        ada.setOnline(true);
        await turns();
        expect(held(server)).toEqual(["Ada:theirs"]);
        expect(ada.terms()).toEqual(["Ada:theirs"]);
        expect(ada.sync.getView().conflicts).toMatchObject([{ kind: "file", path: DICTIONARY, reason: "conflict" }]);
    });

    it("keeps an undo step whose answer was lost, as the edit it took back was kept", async () => {
        const { server, ada } = await open();
        ada.setTerm("Ada", "a-da");
        await turns(4);
        let release!: () => void;
        ada.answerGate = new Promise<void>(resolve => (release = resolve));
        expect(ada.history!.undo(projectHistoryScope())).toBe(true);
        await settle();
        ada.setOnline(false);
        release();
        ada.answerGate = null;
        await turns(4);
        expect(ada.terms()).toEqual([]);

        ada.setOnline(true);
        await turns();
        expect(held(server)).toEqual([]);
        expect(ada.terms()).toEqual([]);
        expect(ada.sync.getView()).toMatchObject({ state: "online", conflicts: [] });
    });

    it("sends a document whose save was still pending when the connection came back", async () => {
        const { server, ada } = await open();
        ada.setOnline(false);
        await turns(4);
        ada.setTerm("Ada", "a-da");
        expect(ada.disk.get(DICTIONARY)).not.toContain("a-da");
        ada.setOnline(true);
        await turns();
        expect(held(server)).toEqual(["Ada:a-da"]);
    });
});

describe("an edit whose answer was lost", () => {
    /** Ada sends `op` live; the server applies it, and neither the answer nor the topic push arrives. */
    async function landsUnheard(server: FakeServer, ada: Window, op: LiveStoryOp): Promise<void> {
        server.deaf = true;
        ada.loseAnswers = 1;
        ada.dropWithAnswer = true;
        ada.edit(op);
        for (let i = 0; i < 3; i += 1) await settle();
        server.deaf = false;
        expect(ada.sync.getView().state).toBe("offline");
    }

    async function reconnect(ada: Window): Promise<void> {
        ada.setOnline(true);
        for (let i = 0; i < 8; i += 1) await settle();
        expect(ada.sync.getView().state).toBe("online");
    }

    it("is not sent again once the log shows it landed, so it is no conflict with itself", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada");
        await ada.sync.start();
        ada.edit(insert("a", "one"));
        await settle();
        await landsUnheard(server, ada, update("a", "two"));

        await reconnect(ada);

        // Before, it went out again in the replay under a new id and was refused against its own landing.
        expect(ada.sync.getView().conflicts).toEqual([]);
        expect(server.log.filter(effect => effect.op.op === "update-block")).toHaveLength(1);
        expect(server.intentIds).toHaveLength(2);
        expect(ada.text("a")).toBe("two");
        expect(ada.state?.replay).toBeUndefined();
    });

    it("lets an edit made on top of it offline land, rather than conflict with the author's own", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada");
        const bob = new Window(server, "bob");
        await ada.sync.start();
        await bob.sync.start();
        await landsUnheard(server, ada, insert("b", "first"));
        ada.edit(update("b", "second"));

        await reconnect(ada);
        await settle();

        expect(ada.sync.getView().conflicts).toEqual([]);
        expect(server.log.map(effect => effect.op.op)).toEqual(["insert-block", "update-block"]);
        expect(ada.rows()).toEqual(["b"]);
        expect(ada.text("b")).toBe("second");
        expect(bob.text("b")).toBe("second");
    });

    it("still finds a conflict with somebody else's edit made after it", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada");
        const bob = new Window(server, "bob");
        await ada.sync.start();
        await bob.sync.start();
        await landsUnheard(server, ada, insert("b", "first"));
        await settle();
        bob.edit(update("b", "bob's"));
        await settle();
        ada.edit(update("b", "ada's"));

        await reconnect(ada);

        expect(ada.sync.getView().conflicts).toMatchObject([{ kind: "story", op: { op: "update-block" }, reason: "conflict" }]);
        expect(ada.text("b")).toBe("bob's");
    });

    it("moves past it but no further when somebody else's edit came after it", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada");
        const bob = new Window(server, "bob");
        await ada.sync.start();
        ada.edit(insert("a", "one"));
        await settle();
        await bob.sync.start();
        await landsUnheard(server, ada, insert("b", "first"));
        await settle();
        bob.edit(update("a", "bob's"));
        await settle();
        ada.edit(update("b", "second"));

        await reconnect(ada);

        expect(ada.sync.getView().conflicts).toEqual([]);
        expect(ada.text("a")).toBe("bob's");
        expect(ada.text("b")).toBe("second");
    });

    it("sends what the author took back offline, which the server holds", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada");
        await ada.sync.start();
        ada.edit(insert("a", "one"));
        await settle();
        await landsUnheard(server, ada, update("a", "two"));
        ada.edit(update("a", "one"));

        await reconnect(ada);

        // Before, the copy matched the base, so nothing was replayed and the server kept "two".
        expect(ada.sync.getView().conflicts).toEqual([]);
        expect(ada.text("a")).toBe("one");
        expect(server.log.at(-1)?.op).toMatchObject({ op: "update-block", blockId: "a" });
    });

    it("is replayed as before when it never reached the server", async () => {
        const server = new FakeServer();
        const ada = new Window(server, "ada");
        await ada.sync.start();
        // The connection goes while the intent is on its way: the server never sees it.
        let open!: () => void;
        ada.answerGate = new Promise<void>(resolve => (open = resolve));
        ada.edit(insert("b", "first"));
        await settle();
        ada.setOnline(false);
        open();
        ada.answerGate = null;
        for (let i = 0; i < 3; i += 1) await settle();
        ada.edit(update("b", "second"));

        ada.setOnline(true);
        for (let i = 0; i < 8; i += 1) await settle();

        expect(ada.sync.getView().state).toBe("online");
        expect(ada.sync.getView().conflicts).toEqual([]);
        expect(server.log.map(effect => effect.op.op)).toEqual(["insert-block"]);
        expect(ada.text("b")).toBe("second");
    });
});
