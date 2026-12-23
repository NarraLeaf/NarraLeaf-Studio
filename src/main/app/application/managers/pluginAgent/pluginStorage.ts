import fs from "fs/promises";
import path from "path";
import { UserDataNamespace } from "@shared/types/constants";
import type {
    PluginStorageListResult,
    PluginStorageReadResult,
    PluginStorageRef,
    PluginStorageRemoveResult,
    PluginStorageWriteResult,
} from "@shared/types/pluginCapabilities";
import type { App } from "../../../app";
import type { AppWindow } from "../window/appWindow";
import { windowProjectPath } from "../../utils/windowProject";
import { requireWindowProjectStore } from "../../utils/windowProjectStore";
import { devModeProjectDirectoryName } from "../window/handlers/devModeSaveAction";

/**
 * The JSON documents a plugin keeps on this machine, for the project the window has open.
 *
 * ## Why not inside the project
 *
 * A project is version controlled. Anything a plugin kept in its tree would be committed with the
 * author's work and travel to everyone the project is shared with - a conversation an author had
 * with a model about the project would sit in the repository and in every clone of it. So the store
 * lives under the machine's data directory instead, keyed by the project's identity the same way
 * the Dev Mode stores are, and never becomes project content.
 *
 * ## What keeps one plugin out of another's store
 *
 * The directory is the plugin's id - the manifest format keeps that to `[a-z0-9-]` segments - and
 * the actor main resolved is the only place it comes from: nothing in a payload can name another
 * plugin's store. The capability check stands in front of every call as well.
 *
 * ## One file per namespace
 *
 * `plugin-storage/project-<hash>/<pluginId>/<namespace>.json` holds every key of that namespace as
 * one JSON object, written whole through a temporary file and renamed into place, so a crash leaves
 * the previous version rather than half of the new one. Writes to one file are serialised here,
 * because each is a read-modify-write of the same document.
 *
 * ## A file that is not a store any more
 *
 * One cut short or edited by hand would refuse every read and write of its namespace from then on.
 * It is renamed beside itself and the call that met it fails, saying so; the next one starts an
 * empty store. A file a newer Studio wrote is whole and is left where it is.
 *
 * Comments in English per project convention.
 */

/** The most one value may take once written as JSON. */
const VALUE_MAX_BYTES = 4 * 1024 * 1024;

/** The most keys one namespace may hold. */
const KEYS_MAX = 64;

const NAMESPACE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

type StoreDocument = { version: 1; values: Record<string, unknown> };

function checkNamespace(namespace: unknown): string {
    if (typeof namespace !== "string" || namespace.length === 0 || namespace.length > 64 || !NAMESPACE_PATTERN.test(namespace)) {
        throw new Error("A storage namespace is 1 to 64 characters of letters, digits, '.', '_' or '-', starting with a letter or digit.");
    }
    return namespace;
}

function checkRef(ref: PluginStorageRef | undefined): { namespace: string; key: string } {
    const namespace = checkNamespace(ref?.namespace);
    const key = ref?.key;
    if (typeof key !== "string" || key.length === 0 || key.length > 128 || !KEY_PATTERN.test(key)) {
        throw new Error("A storage key is 1 to 128 characters of letters, digits, '.', '_' or '-', starting with a letter or digit.");
    }
    return { namespace, key };
}

function serializeValue(value: unknown): string {
    let serialized: string | undefined;
    try {
        serialized = JSON.stringify(value);
    } catch (error) {
        throw new Error(`The value could not be written as JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (serialized === undefined) {
        throw new Error("A stored value must be a JSON value.");
    }
    if (Buffer.byteLength(serialized, "utf8") > VALUE_MAX_BYTES) {
        throw new Error("A stored value is at most 4 MB as JSON.");
    }
    return serialized;
}

export class PluginStorage {
    /** The writes in flight to each file, so two calls cannot interleave a read-modify-write. */
    private readonly queues = new Map<string, Promise<unknown>>();
    private tempCounter = 0;

    constructor(private readonly app: App) {}

    public async read(window: AppWindow, pluginId: string, ref: PluginStorageRef): Promise<PluginStorageReadResult> {
        const { namespace, key } = checkRef(ref);
        const file = await this.fileOf(window, pluginId, namespace);
        const document = await this.exclusive(file, () => this.load(file));
        return document && Object.prototype.hasOwnProperty.call(document.values, key)
            ? { found: true, value: document.values[key] }
            : { found: false };
    }

    public async list(window: AppWindow, pluginId: string, namespace: string): Promise<PluginStorageListResult> {
        const file = await this.fileOf(window, pluginId, checkNamespace(namespace));
        const document = await this.exclusive(file, () => this.load(file));
        return { keys: document ? Object.keys(document.values) : [] };
    }

    public async write(window: AppWindow, pluginId: string, ref: PluginStorageRef, value: unknown): Promise<PluginStorageWriteResult> {
        const { namespace, key } = checkRef(ref);
        const serialized = serializeValue(value);
        const file = await this.fileOf(window, pluginId, namespace);
        return this.exclusive(file, async () => {
            const document = (await this.load(file)) ?? { version: 1, values: {} };
            if (!Object.prototype.hasOwnProperty.call(document.values, key) && Object.keys(document.values).length >= KEYS_MAX) {
                throw new Error(`The namespace "${namespace}" already holds ${KEYS_MAX} keys. Remove a key you no longer need first.`);
            }
            document.values[key] = JSON.parse(serialized);
            await this.store(file, document);
            return { bytes: Buffer.byteLength(serialized, "utf8") };
        });
    }

    public async remove(window: AppWindow, pluginId: string, ref: PluginStorageRef): Promise<PluginStorageRemoveResult> {
        const { namespace, key } = checkRef(ref);
        const file = await this.fileOf(window, pluginId, namespace);
        return this.exclusive(file, async () => {
            const document = await this.load(file);
            if (!document || !Object.prototype.hasOwnProperty.call(document.values, key)) {
                return { removed: false };
            }
            delete document.values[key];
            await this.store(file, document);
            return { removed: true };
        });
    }

    private async fileOf(window: AppWindow, pluginId: string, namespace: string): Promise<string> {
        if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(pluginId)) {
            throw new Error("This plugin id cannot name a storage directory.");
        }
        const projectPath = windowProjectPath(window);
        if (!projectPath) {
            throw new Error("This window has no project open, and a plugin's storage belongs to a project.");
        }
        const ref = await requireWindowProjectStore(window, { projectPath });
        return path.join(
            this.app.getUserDataDir(),
            UserDataNamespace.PluginStorage,
            devModeProjectDirectoryName(ref),
            pluginId,
            `${namespace}.json`,
        );
    }

    private async load(file: string): Promise<StoreDocument | null> {
        let text: string;
        try {
            text = await fs.readFile(file, "utf8");
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") {
                return null;
            }
            throw error;
        }
        let newer = false;
        try {
            const parsed = JSON.parse(text) as Partial<Omit<StoreDocument, "version">> & { version?: unknown };
            newer = typeof parsed?.version === "number" && parsed.version > 1;
            if (!parsed || parsed.version !== 1 || typeof parsed.values !== "object" || parsed.values === null || Array.isArray(parsed.values)) {
                throw new Error("unexpected shape");
            }
            return { version: 1, values: parsed.values as Record<string, unknown> };
        } catch (error) {
            const reason = error instanceof Error ? error.message : String(error);
            if (newer) {
                throw new Error(`The plugin storage file could not be read: ${file} was written by a newer Studio.`);
            }
            const kept = `${file}.unreadable-${new Date().toISOString().replace(/[:.]/g, "-")}`;
            await fs.rename(file, kept);
            throw new Error(`The plugin storage file could not be read: ${reason}. It was kept as ${kept}, and the store is empty from here on.`);
        }
    }

    private async store(file: string, document: StoreDocument): Promise<void> {
        await fs.mkdir(path.dirname(file), { recursive: true });
        this.tempCounter += 1;
        const temp = `${file}.${process.pid}.${this.tempCounter}.tmp`;
        await fs.writeFile(temp, JSON.stringify(document), "utf8");
        await fs.rename(temp, file);
    }

    /** One task per file at a time: every write is a read-modify-write of the same document. */
    private exclusive<T>(file: string, task: () => Promise<T>): Promise<T> {
        const previous = this.queues.get(file) ?? Promise.resolve();
        const run = previous.then(task, task);
        this.queues.set(file, run.then(() => undefined, () => undefined));
        return run;
    }
}
