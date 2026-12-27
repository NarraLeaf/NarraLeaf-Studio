/**
 * Installing an author-supplied 2D model runtime into a project.
 *
 * Two routes, because the two runtimes Studio names cannot be obtained the same way:
 *
 * - **From an SDK archive.** The author hands over the vendor's SDK and Studio compiles the adapter on
 *   this machine. Live2D's only legal route — the Cubism Framework ships as TypeScript source and only
 *   the Core is redistributable, so no prebuilt Live2D adapter may be published by anyone. Needs a
 *   bundler, so the work happens in the host; this is the call.
 * - **From a prebuilt adapter.** The author points at a module they built themselves. The route for
 *   Spine, whose runtimes every author has to be licensed for individually, and for any runtime an
 *   author wrote. Studio leaves a README beside what it files, because it did not build the code and
 *   the directory has to be able to say so.
 *
 * Studio never downloads either. Both routes end with `<project>/runtimes/puppet/<backend>/index.js`,
 * which is what the editor lists, the pack step copies, and Dev Mode loads.
 */

import { Game } from "narraleaf-react";
import { appPrivilegedFacade } from "@/lib/app/privilegedFacade";
import { isProjectTrusted } from "@/lib/workspace/projectTrust";
import { getInterface } from "@/lib/app/bridge";
import { ProjectNameConvention } from "@/lib/workspace/project/nameConvention";
import { loadPuppetBackends } from "@/lib/ui-editor/runtime/game/puppetBackendHost";
import type { RequestStatus } from "@shared/types/ipcEvents";
import type { FsRequestResult } from "@shared/types/os";
import type { PuppetRuntimeInstallResult } from "@shared/types/puppetRuntime";
import {
    PUPPET_RUNTIME_ENTRY_FILE,
    isPuppetBackendName,
    knownPuppetRuntimeFor,
    type KnownPuppetRuntimeId,
} from "@shared/utils/puppetRuntimes";
import type { Porject } from "@/lib/workspace/project/project";
import { createPuppetBackendSource } from "./projectPuppetRuntimes";

/** Extensions offered when picking an SDK archive. */
export const SDK_ARCHIVE_EXTENSIONS = ["zip"];

/** Where a prebuilt adapter is coming from. A zip is deliberately not offered — see {@link installPrebuiltPuppetRuntime}. */
export type PrebuiltPuppetRuntimeSource =
    /** A directory to copy whole, for an adapter whose module has siblings (a wasm core, a texture). */
    | { kind: "directory"; path: string }
    /** A single self-contained `index.js`, which is what a bundled adapter usually is. */
    | { kind: "file"; path: string };

function fail(message: string): never {
    throw new Error(message);
}

/**
 * Unwrap the two-layer result the privileged facade returns, or throw with whichever layer failed.
 *
 * The layers mean different things and both have to be checked: the outer one is whether the call
 * reached the host, the inner one is whether the filesystem allowed it. A write under a frozen workspace
 * comes back as an inner refusal, so this is also what stops a freeze looking like a successful install.
 */
async function required<T>(
    operation: Promise<RequestStatus<FsRequestResult<T>>>,
    what: string,
): Promise<T> {
    const result = await operation;
    if (!result.success) {
        fail(result.error ?? `Could not ${what}`);
    }
    if (!result.data.ok) {
        fail(result.data.error?.message ?? `Could not ${what}`);
    }
    return result.data.data;
}

function runtimeDir(project: Porject, backend: string): string {
    return project.resolve(ProjectNameConvention.PuppetRuntimes, folderName(backend));
}

/**
 * A backend name as the name of its folder, or a refusal.
 *
 * Asked wherever a name becomes a path that is written, renamed or deleted - the one the author
 * typed, and equally the one a module said it registers and the one a list handed back, neither of
 * which is the author's to vouch for.
 */
function folderName(backend: string): string {
    if (!isPuppetBackendName(backend)) {
        fail(`"${backend}" cannot be a runtime folder name. Use letters, digits, dots, dashes or underscores.`);
    }
    return backend;
}

/**
 * What a runtime Studio did not build says about itself.
 *
 * The SDK route generates the whole directory and can account for every file in it. This route copies
 * the author's own, so without this the project holds someone's licensed code with nothing beside it
 * saying whose, or what has to travel with the game. The pack step publishes every file in the
 * directory, which is why "put the licence here" is a working instruction rather than advice.
 */
function prebuiltReadmeText(backend: string): string {
    const runtime = knownPuppetRuntimeFor(backend);
    const vendorNote = runtime?.id === "spine"
        ? "\nThe Spine Runtimes are licensed by Esoteric Software. Everyone who works with Spine needs "
        + "their own Spine Editor licence, and the Spine Runtimes License Agreement has to be published "
        + "with the game you ship.\n"
        : "";
    return `# ${runtime?.productName ?? backend} puppet runtime

\`${PUPPET_RUNTIME_ENTRY_FILE}\` in this directory is a runtime you supplied. NarraLeaf Studio filed it
here and did not build it: Studio ships no drawing runtime and holds no licence for one.

## Licensing

You are the party distributing this code, in the game you build from this project. Any licence text and
copyright notice it requires must be published with that game.
${vendorNote}
Every file in this directory is published with the game, so a licence text placed here beside
\`${PUPPET_RUNTIME_ENTRY_FILE}\` reaches it.

## Replacing

Remove this runtime in Studio and install it again. Nothing else in your project refers to the contents
of \`${PUPPET_RUNTIME_ENTRY_FILE}\`, only to the \`${backend}\` backend name.
`;
}

/**
 * Write that note, unless the author's own directory already carries one.
 *
 * An existing `README.md` came with the runtime and is theirs; replacing it would be Studio deleting a
 * file it did not write. A failure to write is reported and nothing more: the runtime is installed and
 * works, and rolling that back over a missing note would be the worse outcome.
 */
async function writePrebuiltReadme(directory: string, backend: string): Promise<void> {
    const target = `${directory}/README.md`;
    try {
        if (await required(appPrivilegedFacade.fs.isFileExists(target), "check the runtime directory")) {
            return;
        }
        await required(
            appPrivilegedFacade.fs.writeFileNoFollowOrCreate(target, prebuiltReadmeText(backend)),
            "write the runtime's README",
        );
    } catch (error) {
        console.warn("[installPuppetRuntime]", `could not write ${target}:`, error);
    }
}

/** Ask the author for the vendor's SDK archive. Returns null when they cancelled. */
export async function pickSdkArchive(): Promise<string | null> {
    const picked = await getInterface().fs.selectFile(SDK_ARCHIVE_EXTENSIONS, false);
    if (!picked.success || !picked.data.ok) {
        return null;
    }
    return picked.data.data[0] ?? null;
}

export async function pickPrebuiltRuntimeDirectory(): Promise<string | null> {
    const picked = await getInterface().fs.selectDirectory(false);
    if (!picked.success || !picked.data.ok) {
        return null;
    }
    return picked.data.data[0] ?? null;
}

export async function pickPrebuiltRuntimeFile(): Promise<string | null> {
    const picked = await getInterface().fs.selectFile(["js", "mjs"], false);
    if (!picked.success || !picked.data.ok) {
        return null;
    }
    return picked.data.data[0] ?? null;
}

/**
 * Compile a runtime from the vendor SDK the author supplied.
 *
 * Thin on purpose: the destination is derived in the host from the project path and authorized there,
 * so this cannot aim the write, and the host's error text is passed straight through because it is
 * written to be the author's next step ("this archive has no Core/…", "its top-level entries are: …").
 */
export async function installPuppetRuntimeFromSdk(
    project: Porject,
    runtimeId: KnownPuppetRuntimeId,
    archivePath: string,
): Promise<PuppetRuntimeInstallResult> {
    const result = await getInterface().puppetRuntimes.installSdk(
        runtimeId,
        project.getConfig().projectPath,
        archivePath,
    );
    if (!result.success || !result.data) {
        fail(result.error ?? "The runtime could not be built");
    }
    return result.data;
}

/**
 * Load a backend directory the way the game and the editor will, and report what it registers.
 *
 * The whole point of doing this at install time is that a directory which does not yield a backend is
 * *worse* than no install: it appears in the editor's runtime list, is selected by a character, packs
 * into the game, and only fails at the moment a puppet mounts — as an empty box with a console warning.
 * `loadPuppetBackends` is the tested reader of every module export shape a backend may use, so this is
 * the same reading rather than a second, quietly-different one.
 */
async function registeredBackendNames(project: Porject, backend: string): Promise<string[]> {
    const source = await createPuppetBackendSource(project, backend);
    // A registration sink only. Nothing mounts a `Player` against it; see `puppetModelSession` for why
    // that is sound.
    const game = new Game({ app: { debug: false } });
    const messages: string[] = [];
    const [loaded] = await loadPuppetBackends(game, [source], {
        log: (level, message) => {
            if (level !== "info") {
                messages.push(message);
            }
        },
    });
    if (!loaded.ok) {
        fail(loaded.error);
    }
    if (loaded.backends.length === 0) {
        fail(
            messages[0]
            ?? `${PUPPET_RUNTIME_ENTRY_FILE} loaded but registered no puppet backend. It has to export a `
            + "backend object, or a factory returning one, with a name and a mount(container, ctx) method.",
        );
    }
    return loaded.backends;
}

export type PrebuiltInstallResult = {
    /** The directory the runtime ended up in — which is the name a character must refer to. */
    backend: string;
    /** Everything the module registered. The first is {@link backend}; the rest are extras it also offers. */
    registered: string[];
    /** Set when the folder had to be renamed to match what the module actually registers. */
    renamedFrom?: string;
};

/**
 * File a prebuilt adapter into the project, and refuse to leave a broken one behind.
 *
 * A zip is not accepted. Unpacking one would have to happen in the host, and the realistic source of a
 * prebuilt adapter is the author's own build output — a `dist` directory or a single bundled file —
 * because there is nowhere legitimate to download one from for either runtime Studio names.
 *
 * Copy first, then load, because loading needs a URL the workspace window may read and the tested
 * loader takes one built from a path inside the project. A failed load rolls the copy back.
 *
 * **The folder is then renamed to the backend the module actually registers.** That is not tidiness:
 * the editor lists *directories* while the engine resolves *registered names*, so a mismatch produces a
 * character pointing at a backend nothing answers to — an empty box on stage, with the runtime looking
 * correctly installed everywhere the author can see.
 */
export async function installPrebuiltPuppetRuntime(
    project: Porject,
    requestedBackend: string,
    source: PrebuiltPuppetRuntimeSource,
): Promise<PrebuiltInstallResult> {
    const backend = folderName(requestedBackend.trim());

    // Ahead of the copy, because the load below cannot succeed for a distrusted project and the
    // rollback would leave the author with a whole directory copied, deleted, and one word of
    // explanation. Nothing about the writing is refused - distrust does not freeze a project - but
    // this route ends in running the module to learn what it registers, and that is what waits on
    // the author's say-so. The SDK route writes without loading and is not refused here.
    //
    // Said in full rather than pointed at Settings, because the connection between installing a
    // runtime and running one is not obvious from where the author is standing.
    if (!await isProjectTrusted(project.resolve())) {
        fail(
            "This project is not trusted, so Studio will not load code from it - and installing a "
            + "prebuilt runtime means loading it to find out which backend it registers. Trust the "
            + "project under Settings, then install it.",
        );
    }

    const target = runtimeDir(project, backend);
    const existed = await required(appPrivilegedFacade.fs.isDirExists(target), "check the runtime directory");
    if (existed) {
        fail(`A runtime called "${backend}" is already installed. Remove it first, or install under another name.`);
    }

    if (source.kind === "directory") {
        const entries = await required(appPrivilegedFacade.fs.list(source.path), "read that folder");
        if (!entries.some(entry => entry.type !== "directory" && entry.fileName === PUPPET_RUNTIME_ENTRY_FILE)) {
            fail(
                `That folder has no ${PUPPET_RUNTIME_ENTRY_FILE}. A puppet runtime is a folder whose `
                + `${PUPPET_RUNTIME_ENTRY_FILE} exports the backend; pick the folder that contains it.`,
            );
        }
        await required(appPrivilegedFacade.fs.copyDir(source.path, target), "copy that folder into the project");
    } else {
        await required(appPrivilegedFacade.fs.createDir(target), "create the runtime directory");
        await required(
            appPrivilegedFacade.fs.copyFile(source.path, `${target}/${PUPPET_RUNTIME_ENTRY_FILE}`),
            "copy that file into the project",
        );
    }

    let registered: string[];
    try {
        registered = await registeredBackendNames(project, backend);
    } catch (error) {
        // Rolled back so the author is left where they started rather than with a directory that looks
        // installed and cannot draw.
        await appPrivilegedFacade.fs.deleteDir(target).catch(() => undefined);
        throw error;
    }

    if (registered.includes(backend)) {
        await writePrebuiltReadme(target, backend);
        return { backend, registered };
    }
    const actual = registered[0];
    if (!isPuppetBackendName(actual)) {
        // The module names its own backend, and the folder is about to be renamed to that. A name
        // that cannot be a folder's is undone the way a module that would not load is: nothing is
        // left installed under a name no character can refer to.
        await appPrivilegedFacade.fs.deleteDir(target).catch(() => undefined);
    }
    const renamed = runtimeDir(project, actual);
    if (await required(appPrivilegedFacade.fs.isDirExists(renamed), "check the runtime directory")) {
        fail(
            `That module registers its backend as "${actual}", and a runtime by that name is already `
            + "installed. Remove that one first.",
        );
    }
    await required(appPrivilegedFacade.fs.rename(target, folderName(actual), true), `name the runtime "${actual}"`);
    await writePrebuiltReadme(renamed, actual);
    return { backend: actual, registered, renamedFrom: backend };
}

/** Remove an installed runtime. Characters referring to it keep their backend name, which is the honest outcome. */
export async function removePuppetRuntime(project: Porject, backend: string): Promise<void> {
    await required(appPrivilegedFacade.fs.deleteDir(runtimeDir(project, backend)), `remove the "${backend}" runtime`);
}
