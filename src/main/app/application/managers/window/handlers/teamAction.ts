/**
 * The whole of the Team protocol's IPC: five handlers for what is said, and one for bytes.
 *
 * Not five per feature - five altogether, however many features the protocol grows. A
 * call names a method the server declared it serves and carries whatever that method
 * takes; a subscription names a topic. Neither this file nor the enum beside it has
 * anything to say about comments, and it will have nothing to say about whatever comes
 * after them either.
 *
 * That is the point of the migration these arrived in. The version-control side of a
 * server needed a handler per question - projects, one project, its history, the members,
 * deleting one - and each of those cost an enum entry, a shape, a handler, a preload
 * line and a renderer type. Five questions were about the most that arrangement could
 * carry; conversations alone are six.
 *
 * The window is passed through to the manager because **a subscription belongs to a
 * window**, not to Studio: two windows may be looking at different projects on the same
 * server, and the last one to stop looking is what ends a subscription.
 *
 * **Every one of them but letting go asks first who the window is.** They all speak with the
 * account's sign-in, and that sign-in serves a (server, project) pair only once the author has said
 * so for that project. The pipe cannot tell one method from another and does not try; what it can
 * tell is the window, and `teamWindowReach.ts` is the whole of what each kind of window may reach -
 * the launcher as the account, Settings and the wizard a listing, a workspace only for a project
 * that uses the sign-in at that server, nothing else anything. A refusal carries a code the IPC
 * registry reports on, the way it reports a window naming a project that is not its own.
 * `team.unsubscribe` is the exception, because it only takes this window's own interest away.
 *
 * The sixth is {@link TeamTransferHandler}, and it is here because a file is the one thing
 * a call cannot carry - see the note on `IPCEventType.teamTransfer`. It is also the only
 * one of the six that reads a path, so it has a second thing to check: a path it is given
 * must be inside the asset content store of the project this window has open, or be the
 * transfer's own file in the folder a window carries whole files through - narrower than the
 * boundary every other file the window touches is held to, because the path is worked out from
 * what another machine said.
 */
import { constants as fsConstants } from "node:fs";
import type { FileHandle } from "node:fs/promises";
import path from "node:path";
import { unpatchedFsPromises as fs } from "../../../../../utils/unpatchedFs";

import { IPCMessageType } from "@shared/types/ipc";
import { IPCEvents, IPCEventType, RequestStatus } from "@shared/types/ipcEvents";
import type { TeamCallOutcome, TeamConnection, TeamStudioConfigOutcome, TeamSubscribeOutcome } from "@shared/types/team";
import type { TeamTransferOutcome, TeamTransferRequest } from "@shared/types/teamTransfer";
import { WindowAppType } from "@shared/types/window";

import type { TrustedBuildOutput } from "../../build/trustedBuildOutput";
import { partial } from "../../team/TeamTransfers";
import { requireTeamReach, TeamReachRefusedError } from "../../team/teamWindowReach";
import type { OpenBuildFile } from "../../team/uploadRequest";
import { AppWindow } from "../appWindow";
import { IPCHandler } from "./IPCHandler";

/**
 * Open a session with one server, and say where it stands.
 *
 * Answers immediately with whatever that is - usually `connecting` - rather than waiting
 * for the session to be ready. A screen draws the state it is given and is told again
 * when it changes; one that waited would be a screen that hangs on a server that is off.
 */
export class TeamOpenHandler extends IPCHandler<IPCEventType.teamOpen> {
    readonly name = IPCEventType.teamOpen;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        { remoteOrigin }: IPCEvents[IPCEventType.teamOpen]["data"],
    ): Promise<RequestStatus<TeamConnection>> {
        return this.tryUse(() => {
            requireTeamReach(window, remoteOrigin, { op: "open" });
            return window.app.getTeamManager().open(remoteOrigin);
        });
    }
}

/**
 * Where every server Studio knows about stands, for a list that draws all of them.
 *
 * The launcher's question: it is the picture of every server this machine is signed in to, and a
 * project's window is about one server rather than all of them.
 */
export class TeamConnectionsHandler extends IPCHandler<IPCEventType.teamConnections> {
    readonly name = IPCEventType.teamConnections;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
    ): Promise<RequestStatus<{ connections: TeamConnection[] }>> {
        return this.tryUse(() => {
            requireTeamReach(window, null, { op: "connections" });
            return { connections: window.app.getTeamManager().connections() };
        });
    }
}

/**
 * Ask a server something.
 *
 * The method and its parameters are carried through unread. What checks them is the
 * server, and what types them is `@shared/types/team` at both ends - this is a pipe, and
 * a pipe that understood its contents would be a pipe that had to be edited every time
 * the protocol grew a verb.
 */
export class TeamCallHandler extends IPCHandler<IPCEventType.teamCall> {
    readonly name = IPCEventType.teamCall;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        { remoteOrigin, method, params }: IPCEvents[IPCEventType.teamCall]["data"],
    ): Promise<RequestStatus<TeamCallOutcome>> {
        return this.tryUse(async () => {
            const { letGo } = requireTeamReach(window, remoteOrigin, { op: "call", method });
            const team = window.app.getTeamManager();
            return letGo
                ? team.letGo(remoteOrigin, method, params)
                : team.call(remoteOrigin, method, params);
        });
    }
}

/** Ask to be told about a topic, on behalf of this window. */
export class TeamSubscribeHandler extends IPCHandler<IPCEventType.teamSubscribe> {
    readonly name = IPCEventType.teamSubscribe;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        { remoteOrigin, topic }: IPCEvents[IPCEventType.teamSubscribe]["data"],
    ): Promise<RequestStatus<TeamSubscribeOutcome>> {
        return this.tryUse(async () => {
            requireTeamReach(window, remoteOrigin, { op: "subscribe" });
            return window.app.getTeamManager().subscribe(window, remoteOrigin, topic);
        });
    }
}

/**
 * Stop being told.
 *
 * Best effort on purpose: a window that is closed without getting here is tidied up by
 * the manager, which watches for windows going. This is the tidy path, not the only one.
 *
 * **Not asked who the window is.** It takes away only this window's own interest - the manager
 * keys every holder by the window that asked - and it is sent at exactly the moment a project has
 * stopped using the sign-in, when the Team panel stops following the server. Refusing it then
 * would keep the topic subscribed for a window that is no longer told anything on it.
 */
export class TeamUnsubscribeHandler extends IPCHandler<IPCEventType.teamUnsubscribe> {
    readonly name = IPCEventType.teamUnsubscribe;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        { remoteOrigin, topic }: IPCEvents[IPCEventType.teamUnsubscribe]["data"],
    ): Promise<RequestStatus<void>> {
        return this.tryUse(async () =>
            window.app.getTeamManager().unsubscribe(window, remoteOrigin, topic));
    }
}

/**
 * Move a file between this project and a server.
 *
 * ⚠ **The path is checked here rather than trusted.** Every other file this window reaches
 * goes through a grant that holds it to the project it has open; this one does not, because
 * the reading and the writing happen in the main process. So a boundary is applied by hand,
 * and it is narrower than the project: a source or a destination that is neither in the project's
 * asset content store nor the transfer's own scratch file is refused, and a window with no
 * project - a launcher, a wizard - has neither and is refused everything.
 *
 * ⚠ **The store, not the project.** The destination of a collect is worked out from a message
 * another Studio sent, so "inside the project" let a peer put a file anywhere in it - over a
 * script, a puppet runtime the editor imports, or the repository's own config. An asset's payload
 * lives under `assets/content`. Any other file that travels whole goes through a copy in the
 * project's own state folder, named by the transfer alone, and the renderer puts it where it
 * belongs through the writes it is always held to - see {@link fileIsOwnScratch}.
 *
 * And the server is held to the rule every other Team request is: bytes go to or come from a
 * server for a project that uses the sign-in held there. `status` names no server - it reads what
 * is moving on this machine - and is answered to a workspace whatever its project uses, because a
 * transfer it started outlives the answer that allowed it.
 */
export class TeamTransferHandler extends IPCHandler<IPCEventType.teamTransfer> {
    readonly name = IPCEventType.teamTransfer;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        request: IPCEvents[IPCEventType.teamTransfer]["data"],
    ): Promise<RequestStatus<TeamTransferOutcome>> {
        return this.tryUse(async () => {
            if (request.action === "status") {
                if (window.getWindowType() !== WindowAppType.Workspace) {
                    throw new TeamReachRefusedError({ kind: "none" }, { op: "transfer" });
                }
            } else {
                requireTeamReach(window, request.remoteOrigin, { op: "transfer" });
            }
            const named = fileNamedBy(request);
            if (
                named !== null
                && !(await withinAssetContent(window, named, request.action === "collect"))
                && !(await isOwnScratch(window, request))
            ) {
                return {
                    ok: false,
                    problem: {
                        kind: "unavailable",
                        detail: "that file is not one this window may move for the project it has open",
                    },
                } satisfies TeamTransferOutcome;
            }
            return window.app.getTeamManager().transfer(request);
        });
    }
}

/** The file a request is about, or null for one that is about no file. */
export function fileNamedBy(request: TeamTransferRequest): string | null {
    if (request.action === "offer") {
        return request.source;
    }
    if (request.action === "collect") {
        return request.destination;
    }
    return null;
}

/**
 * Whether a path names a file below a project's asset content store (`assets/content`).
 *
 * ⚠ **Resolved on both sides before comparing, and compared at a separator.** `…/lantern-house`
 * must not read as inside `…/lantern`, and `…/content/../../scripts` must not read as inside the
 * store either - this is the only check standing between a window and a file the main process
 * would otherwise happily read or write on its behalf.
 *
 * ⚠ **And compared again through the links on disk.** A project is a folder somebody else may
 * have made, and a link inside it - `assets`, the store itself, a shard directory, or the file -
 * would take the read or the write wherever it points while the path still spells the store. So the
 * part of each path that exists is resolved to where it really is before the second comparison; the
 * part that does not exist yet is created fresh by the transfer and cannot be a link.
 *
 * ⚠ **The second comparison starts at the project folder, not at the store.** Resolving the store
 * and comparing against that follows a link at `assets` or `assets/content` on both sides at once,
 * and every file below it then reads as inside. An author may keep a project behind a link of their
 * own; below the project, the store has to be where it is spelled.
 *
 * The store itself is not a file in it. Undefined for a window with no project: a launcher has no
 * store to be inside, so nothing is.
 */
export async function fileIsInAssetContent(projectPath: string | undefined, file: string): Promise<boolean> {
    if (projectPath === undefined || projectPath === "") {
        return false;
    }
    const store = path.resolve(projectPath, "assets", "content");
    if (!isStrictlyBelow(store, path.resolve(file))) {
        return false;
    }
    const [realProject, realFile] = await Promise.all([realpathOfExisting(projectPath), realpathOfExisting(file)]);
    return isStrictlyBelow(path.join(realProject, "assets", "content"), realFile);
}

/** What a transfer's own copy may be called: its id, a UUID as `crypto.randomUUID()` spells one. */
const SCRATCH_NAME = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/**
 * Whether the file a request names is its own copy in the project's scratch folder: exactly
 * `.nlstudio/team/outbox/<transfer id>` for a file going up, and `.nlstudio/team/inbox/<transfer id>`
 * for one coming down.
 *
 * One file per request rather than a folder to be inside of, so nothing else under `.nlstudio` is
 * reachable, nor a second transfer's file. Compared letter for letter, on a disk that folds case as
 * on one that does not: the renderer spells these names itself, so another spelling is not its own.
 * And compared again through the links on disk, for {@link fileIsInAssetContent}'s reason: for a
 * file coming down, the name its bytes are written under until all of them are there as well.
 */
export async function fileIsOwnScratch(projectPath: string | undefined, request: TeamTransferRequest): Promise<boolean> {
    if (projectPath === undefined || projectPath === "" || (request.action !== "offer" && request.action !== "collect")) {
        return false;
    }
    if (!SCRATCH_NAME.test(request.transferId)) {
        return false;
    }
    const own = [".nlstudio", "team", request.action === "offer" ? "outbox" : "inbox", request.transferId];
    const file = request.action === "offer" ? request.source : request.destination;
    if (!path.isAbsolute(file) || path.resolve(file) !== path.resolve(projectPath, ...own)) {
        return false;
    }
    const realProject = await realpathOfExisting(projectPath);
    const written = path.join(realProject, ...own);
    return await realpathOfExisting(written) === written
        && (request.action === "offer" || await realpathOfExisting(partial(written)) === partial(written));
}

function isStrictlyBelow(directory: string, file: string): boolean {
    return file.startsWith(directory.endsWith(path.sep) ? directory : directory + path.sep);
}

/** A path with its longest existing prefix replaced by where that prefix really is. */
async function realpathOfExisting(target: string): Promise<string> {
    let existing = path.resolve(target);
    const rest: string[] = [];
    for (;;) {
        try {
            return path.join(await fs.realpath(existing), ...rest);
        } catch {
            const parent = path.dirname(existing);
            if (parent === existing) {
                return path.resolve(target);
            }
            rest.unshift(path.basename(existing));
            existing = parent;
        }
    }
}

/**
 * Whether a file is in the asset content store of the project this window has open.
 *
 * For one that is `arriving`, the name its bytes are written under until all of them are there
 * ({@link partial}) is held to the store as well. That name sits beside the destination, so it
 * spells the store whenever the destination does - and a link left under it would take every byte
 * that comes down, appended wherever it points, before anything compared a digest.
 */
async function withinAssetContent(window: AppWindow, file: string, arriving: boolean): Promise<boolean> {
    const projectPath = (window.getProps() as { projectPath?: string } | undefined)?.projectPath;
    return (await fileIsInAssetContent(projectPath, file))
        && (!arriving || (await fileIsInAssetContent(projectPath, partial(file))));
}

async function isOwnScratch(window: AppWindow, request: TeamTransferRequest): Promise<boolean> {
    const props = window.getProps() as { projectPath?: string } | undefined;
    return fileIsOwnScratch(props?.projectPath, request);
}

/**
 * One account's avatar, as a `data:` URL.
 *
 * Asked of the same reach as a call: a workspace for the server its project uses the sign-in at,
 * the launcher as the account. The path is the profile's `avatarUrl` and is held to the shape
 * avatars are served under before anything is fetched - see `avatarRequest.ts`.
 */
export class TeamAvatarHandler extends IPCHandler<IPCEventType.teamAvatar> {
    readonly name = IPCEventType.teamAvatar;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        { remoteOrigin, path: avatarPath }: IPCEvents[IPCEventType.teamAvatar]["data"],
    ): Promise<RequestStatus<{ dataUrl: string | null }>> {
        return this.tryUse(async () => {
            requireTeamReach(window, remoteOrigin, { op: "avatar" });
            return { dataUrl: await window.app.getTeamManager().avatar(remoteOrigin, avatarPath) };
        });
    }
}

/**
 * Back the author's Studio settings up to a server, or read them back.
 *
 * Asked of Settings and the launcher only - the preferences are the author's, not a project's, so a
 * workspace is not given this whatever its project answered. The main process carries the document
 * and never reads it: the renderer composed it and checks what comes back.
 */
export class TeamStudioConfigHandler extends IPCHandler<IPCEventType.teamStudioConfig> {
    readonly name = IPCEventType.teamStudioConfig;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        request: IPCEvents[IPCEventType.teamStudioConfig]["data"],
    ): Promise<RequestStatus<TeamStudioConfigOutcome>> {
        return this.tryUse(async () => {
            requireTeamReach(window, request.remoteOrigin, { op: "studioConfig" });
            if (request.action === "upload" && typeof request.content !== "string") {
                throw new Error("a settings backup carries its document as text");
            }
            return await window.app.getTeamManager().studioConfig(request);
        });
    }
}

/**
 * The file to read for an artifact a window named, or null when the project's last build produced
 * no such file.
 *
 * ⚠ **The only paths a window may have read off its disk and sent.** `output` is the main process's
 * own record of the last build it ran for the project (`GameBuildManager.lastBuildOutput`) - never
 * the report beside the project, which the project's window can rewrite and a file arriving from a
 * server can replace. A path is sent only when all of these hold:
 *
 *   - it is one of the artifacts that record lists, resolved on both sides;
 *   - where it really is, links followed, lies inside where the recorded output folder really is -
 *     an output folder may sit inside the project, and a link planted at an artifact's name would
 *     otherwise send whatever it points at;
 *   - it is a regular file now. A folder (an unpacked app) is not sent: a server keeps one file per
 *     build.
 *
 * What comes back is the resolved location. ⚠ It is a name, and a name is good only for the moment
 * it was looked at: nothing is read by it. {@link openLastBuildArtifact} is what reads.
 */
export async function lastBuildArtifactFile(
    output: TrustedBuildOutput | null,
    file: string,
): Promise<string | null> {
    if (output === null || !output.outputDir || output.artifacts.length === 0) return null;
    if (typeof file !== "string" || file === "") return null;
    const wanted = path.resolve(file);
    if (!output.artifacts.some((each) => path.resolve(each) === wanted)) return null;
    try {
        const [realOutput, realFile] = await Promise.all([fs.realpath(output.outputDir), fs.realpath(wanted)]);
        if (!isStrictlyBelow(realOutput, realFile)) return null;
        return (await fs.stat(realFile)).isFile() ? realFile : null;
    } catch {
        return null;
    }
}

/**
 * For reading and nothing else. Where the platform has them: a link at the name is not followed,
 * and something that is not a file - a pipe put there to be waited on - does not hold the open up.
 */
const OPEN_ARTIFACT = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0);

/**
 * An artifact a window named, opened once and held, or null when it is not a file the project's
 * last build produced.
 *
 * ⚠ **Opened once, and everything after goes by the handle.** The output folder may sit inside the
 * project, where the project's own window can write, so the file at an artifact's name can be
 * exchanged for a link between any two looks at that name. Checking the name and then reading the
 * name would send whatever the link pointed at. So the name is checked, the file is opened, and
 * then - with the file held, where nothing done to the name can change what is held - it is proved
 * to be the one that was checked:
 *
 *   - what is held is a regular file;
 *   - the name still answers {@link lastBuildArtifactFile} with the same location;
 *   - the file at that location, the link itself rather than what it leads to, is the held one:
 *     same device, same file number. Compared as whole numbers, because a file number on Windows
 *     does not fit the kind JavaScript rounds.
 *
 * Any of them failing closes the file and answers null. The caller reads through the handle, never
 * through the name again, and closes it.
 */
export async function openLastBuildArtifact(
    output: TrustedBuildOutput | null,
    file: string,
): Promise<OpenBuildFile | null> {
    const checked = await lastBuildArtifactFile(output, file);
    if (checked === null) return null;
    let handle: FileHandle;
    try {
        handle = await fs.open(checked, OPEN_ARTIFACT);
    } catch {
        return null;
    }
    try {
        const held = await handle.stat({ bigint: true });
        if (held.isFile() && (await lastBuildArtifactFile(output, file)) === checked) {
            const named = await fs.lstat(checked, { bigint: true });
            if (named.isFile() && named.dev === held.dev && named.ino === held.ino) {
                return { handle, fileName: path.basename(checked) };
            }
        }
    } catch {
        // Whatever could not be read could not be proved either: refused below.
    }
    await handle.close().catch(() => undefined);
    return null;
}

/**
 * Put one artifact of the project's last build on its server, as a playable build.
 *
 * Reached like a transfer - a workspace for a project that uses the sign-in at that server - and the
 * file is held to {@link openLastBuildArtifact} before a byte is read: opened here, once, and read
 * through that handle. How far it has got goes back to the window that asked, a few times a second.
 */
export class TeamUploadBuildHandler extends IPCHandler<IPCEventType.teamUploadBuild> {
    readonly name = IPCEventType.teamUploadBuild;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        data: IPCEvents[IPCEventType.teamUploadBuild]["data"],
    ): Promise<RequestStatus<IPCEvents[IPCEventType.teamUploadBuild]["response"]>> {
        return this.tryUse(async () => {
            requireTeamReach(window, data.remoteOrigin, { op: "upload" });
            const projectPath = (window.getProps() as { projectPath?: string } | undefined)?.projectPath;
            if (projectPath === undefined || projectPath === "") throw new Error("This window has no project.");
            const output = await window.app.getGameBuildManager().lastBuildOutput(projectPath);
            const artifact = await openLastBuildArtifact(output, data.artifact);
            if (artifact === null) {
                throw new Error("Only a file the project's last build produced can be uploaded.");
            }
            try {
                const outcome = await window.app.getTeamManager().uploadBuild(
                    data.remoteOrigin,
                    data.projectId,
                    artifact,
                    {
                        name: data.name,
                        ...(data.note === undefined ? {} : { note: data.note }),
                        ...(data.platform === undefined ? {} : { platform: data.platform }),
                        ...(data.revision === undefined ? {} : { revision: data.revision }),
                        ...(data.latest === undefined ? {} : { latest: data.latest }),
                    },
                    (sent, total) => window.sendIpcEvent(IPCEventType.teamUploadProgress, { artifact: data.artifact, sent, total }),
                );
                if (!outcome.ok) throw new Error(outcome.message);
                return { build: outcome.value };
            } finally {
                // Opened here, so closed here, whatever the upload came to.
                await artifact.handle.close().catch(() => undefined);
            }
        });
    }
}

/** Put one picture beside the project's comments. Reached like a transfer; the picture is checked by its type and size. */
export class TeamUploadAttachmentHandler extends IPCHandler<IPCEventType.teamUploadAttachment> {
    readonly name = IPCEventType.teamUploadAttachment;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        data: IPCEvents[IPCEventType.teamUploadAttachment]["data"],
    ): Promise<RequestStatus<IPCEvents[IPCEventType.teamUploadAttachment]["response"]>> {
        return this.tryUse(async () => {
            requireTeamReach(window, data.remoteOrigin, { op: "upload" });
            const outcome = await window.app.getTeamManager().uploadAttachment(data.remoteOrigin, data.projectId, data.dataUrl);
            if (!outcome.ok) throw new Error(outcome.message);
            return outcome.value;
        });
    }
}
