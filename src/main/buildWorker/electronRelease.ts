import { createHash } from "crypto";
import fs from "fs";
import path from "path";
import { downloadArtifact, type Downloader } from "@electron/get";
import { HttpsProxyAgent } from "https-proxy-agent";
import type { GameBuildArch, GameBuildDesktopPlatform } from "@shared/types/gameBuild";
import { reportDownload } from "./downloadReporting";
import {
    describeElectronReleaseSource,
    electronReleasesForTarget,
    planElectronRelease,
    type ElectronReleaseArch,
    type ElectronReleasePlan,
    type ElectronReleasePlatform,
} from "./electronReleaseSource";

/**
 * Electron's release archive for a target the host's own Electron cannot serve, fetched and checked.
 *
 * Every such archive a build uses comes through {@link fetchElectronRelease}: the macOS bundle
 * Studio assembles itself, and the runtime electron-builder lays an app out from, which it is given
 * as a local file ({@link electronDistFromReleases}).
 *
 * The archive's sha256 is the one Studio carries for it (`electronReleaseSource.ts`). `@electron/get`
 * is given that checksum and validates against it, a cached copy as much as a fresh transfer, and
 * the file it returns is hashed again here. The transfer and the cache are `@electron/get`'s own.
 */

export type ReleaseLogger = (level: "info" | "warning" | "error", message: string) => void;

const TRANSFER_ID_PREFIX = "electron-release";

/**
 * How often a transfer that was cut off is started again, from the same address. An archive that
 * arrived and was refused is never asked for twice.
 */
const TRANSFER_RETRIES = 3;
const TRANSFER_RETRY_DELAY_MS = 2000;

/** A connection that has delivered nothing for this long has stalled; a slow one keeps going. */
const TRANSFER_IDLE_TIMEOUT_MS = 60_000;

export type FetchElectronReleaseInput = {
    version: string;
    platform: ElectronReleasePlatform;
    arch: ElectronReleaseArch;
    /** `build.electronMirror` as the author set it; see `planElectronRelease` for what outranks it. */
    mirror?: string;
    log?: ReleaseLogger;
    /** The process environment; a parameter for the tests. */
    env?: NodeJS.ProcessEnv;
    /** The checksum table; a parameter for the tests. */
    checksums?: Readonly<Record<string, string>>;
    /** What moves the bytes, in place of `@electron/get`'s own; a parameter for the tests. */
    downloader?: Downloader<unknown>;
    /** `@electron/get`'s cache directory, in place of its default; a parameter for the tests. */
    cacheRoot?: string;
    /** The first wait before a cut-off transfer is started again; a parameter for the tests. */
    retryDelayMs?: number;
};

/**
 * The path of the verified archive, in `@electron/get`'s cache.
 *
 * Throws when there is none to be had: an address that is refused, a file Studio carries no checksum
 * for, a transfer that failed, an archive with another sha256. A build stops on any of them.
 */
export async function fetchElectronRelease(input: FetchElectronReleaseInput): Promise<string> {
    const env = input.env ?? process.env;
    const plan = planElectronRelease({
        version: input.version,
        platform: input.platform,
        arch: input.arch,
        ...(input.mirror ? { mirror: input.mirror } : {}),
        env,
        ...(input.checksums ? { checksums: input.checksums } : {}),
    });
    const id = `${TRANSFER_ID_PREFIX}-${input.platform}-${input.arch}`;
    const agent = transferAgent(plan.url, env);
    let announced = false;
    let archive: string;
    try {
        archive = await retryInterruptedTransfer(input, plan, () => downloadArtifact({
            version: input.version,
            platform: input.platform,
            arch: input.arch,
            artifactName: "electron",
            // The planned address, whole, so the address in the build log is the one asked.
            mirrorOptions: { resolveAssetURL: async () => plan.url },
            // This file's entry only; `@electron/get` validates the archive against it.
            checksums: { [plan.fileName]: plan.sha256 },
            ...(input.cacheRoot ? { cacheRoot: input.cacheRoot } : {}),
            ...(input.downloader ? { downloader: input.downloader } : {}),
            downloadOptions: {
                quiet: true,
                timeout: { socket: TRANSFER_IDLE_TIMEOUT_MS, response: TRANSFER_IDLE_TIMEOUT_MS },
                ...(agent ? { agent } : {}),
                // Called only when there is something to download: a cached zip reports nothing,
                // which is what it should look like.
                getProgressCallback: async (progress: { transferred: number; total?: number }) => {
                    if (!announced) {
                        announced = true;
                        reportDownload({ phase: "start", id, kind: "toolchainDownload" });
                        input.log?.(
                            "info",
                            `downloading ${plan.fileName} from ${plan.url} (${describeElectronReleaseSource(plan.source)})`,
                        );
                    }
                    reportDownload({ phase: "advance", id, done: progress.transferred, total: progress.total ?? null });
                },
            },
        }));
    } catch (error) {
        throw describeFailedFetch(plan, error);
    } finally {
        if (announced) {
            reportDownload({ phase: "end", id });
        }
    }
    await requirePinnedSha256(archive, plan);
    input.log?.(
        "info",
        announced
            ? `${plan.fileName} has the sha256 Studio carries for Electron ${input.version}`
            : `using ${plan.fileName} from the download cache for ${plan.url}; `
                + `it has the sha256 Studio carries for Electron ${input.version}`,
    );
    return archive;
}

/**
 * Refuses `file` unless its sha256 is the planned one. Exported for its test.
 *
 * Hashed as a stream: the archive is over a hundred megabytes and is about to be read again by
 * whatever unpacks it.
 */
export async function requirePinnedSha256(
    file: string,
    plan: Pick<ElectronReleasePlan, "fileName" | "url" | "sha256">,
): Promise<void> {
    const hash = createHash("sha256");
    for await (const chunk of fs.createReadStream(file)) {
        hash.update(chunk as Buffer);
    }
    const digest = hash.digest("hex");
    if (digest !== plan.sha256) {
        throw new Error(
            `${plan.fileName} from ${plan.url} has sha256 ${digest}, not the ${plan.sha256} Studio carries for it; `
            + "it is not packaged",
        );
    }
}

/**
 * The runtime for one desktop target as electron-builder's `electronDist` takes it: the verified
 * archive itself, or for a universal macOS app the folder holding both halves.
 *
 * electron-builder packs a universal app once per architecture and, given a folder, extracts from it
 * the archive named for the architecture it is packing (`electron-v<version>-<platform>-<arch>.zip`,
 * the name the archives already have). `@electron/get` files both halves in one cache folder; that
 * is checked, since electron-builder copies a folder without the archive it wants as if it were an
 * unpacked Electron.
 */
export async function electronDistFromReleases(input: {
    version: string;
    platform: GameBuildDesktopPlatform;
    arch: GameBuildArch;
    mirror?: string;
    log?: ReleaseLogger;
    /** The fetch, a parameter for the tests. */
    fetch?: (request: FetchElectronReleaseInput) => Promise<string>;
}): Promise<string> {
    const fetch = input.fetch ?? fetchElectronRelease;
    const archives: string[] = [];
    for (const release of electronReleasesForTarget(input.platform, input.arch)) {
        archives.push(await fetch({
            version: input.version,
            platform: release.platform,
            arch: release.arch,
            ...(input.mirror ? { mirror: input.mirror } : {}),
            ...(input.log ? { log: input.log } : {}),
        }));
    }
    if (archives.length === 1) {
        return archives[0];
    }
    const folder = path.dirname(archives[0]);
    const stray = archives.find(archive => path.dirname(archive) !== folder);
    if (stray) {
        throw new Error(
            `The Electron archives for a universal app are in different folders (${archives.join(", ")}); `
            + "electron-builder takes both from one.",
        );
    }
    return folder;
}

/**
 * The agent for a transfer that goes through the proxy the environment names.
 *
 * `HTTPS_PROXY`: the build worker is started with the proxy Studio's network setting resolved, or
 * with the shell's when that setting is off, in that variable (see downloadProxy.ts). Only an
 * http(s) proxy is one this agent speaks; with a SOCKS address there the transfer goes direct, as
 * the worker's own `fetch` does. A loopback mirror over plain http is never proxied.
 */
export function transferAgent(
    url: string,
    env: NodeJS.ProcessEnv = process.env,
): { https: HttpsProxyAgent<string> } | undefined {
    if (!url.startsWith("https:")) {
        return undefined;
    }
    const proxy = [env.HTTPS_PROXY, env.https_proxy].map(value => value?.trim()).find(Boolean);
    if (!proxy || !/^https?:\/\//i.test(proxy)) {
        return undefined;
    }
    return { https: new HttpsProxyAgent(proxy) };
}

/** Runs `transfer`, again from the same address when the connection was cut off under it. */
async function retryInterruptedTransfer<T>(
    options: Pick<FetchElectronReleaseInput, "log" | "retryDelayMs">,
    plan: ElectronReleasePlan,
    transfer: () => Promise<T>,
): Promise<T> {
    const delay = options.retryDelayMs ?? TRANSFER_RETRY_DELAY_MS;
    for (let attempt = 0; ; attempt++) {
        try {
            return await transfer();
        } catch (error) {
            if (attempt >= TRANSFER_RETRIES || !isInterruptedTransfer(error)) {
                throw error;
            }
            options.log?.(
                "warning",
                `the download of ${plan.fileName} was interrupted (${messageOf(error)}); trying ${plan.url} again`,
            );
            await new Promise(resolve => setTimeout(resolve, delay * (attempt + 1)));
        }
    }
}

const INTERRUPTED_TRANSFER_CODES = new Set(["ECONNRESET", "ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN", "EPIPE"]);

/** A connection that dropped or a server that failed, as `got` reports them; not an answer. */
function isInterruptedTransfer(error: unknown): boolean {
    const { code, response } = error as { code?: unknown; response?: { statusCode?: unknown } };
    if (typeof code === "string" && INTERRUPTED_TRANSFER_CODES.has(code)) {
        return true;
    }
    return typeof response?.statusCode === "number" && response.statusCode >= 500;
}

/**
 * What a failed fetch says in the build log: the file and the address either way.
 *
 * A refusal is told apart from a transfer that failed by what the error carries. `@electron/get`
 * validates with sumchecker, whose errors name the file they refused in `filename`; nothing a
 * connection throws has one. A transfer that failed is worded the way Studio's other downloads word
 * theirs, which is what the console reads to point an author at the mirror settings.
 */
function describeFailedFetch(plan: ElectronReleasePlan, error: unknown): Error {
    if (typeof (error as { filename?: unknown })?.filename === "string") {
        return new Error(
            `${plan.fileName} from ${plan.url} was refused: it does not have the sha256 Studio carries for it, `
            + `${plan.sha256} (${messageOf(error)}). Nothing was cached, and no other source is tried.`,
        );
    }
    return new Error(`could not download ${plan.url} (${messageOf(error)})`);
}

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
