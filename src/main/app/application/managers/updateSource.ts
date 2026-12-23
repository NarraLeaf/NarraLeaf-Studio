import type { UpdateSourcePreference } from "@shared/constants/update";
import { MANIFEST_SIGNATURE_SUFFIX, UpdateSignatureError, verifyUpdateManifest } from "./updateManifestSignature";
import { compareVersions, isPrereleaseVersion } from "./updateVersions";

/**
 * Where an update is downloaded from: GitHub, where every release is published, or GitCode, which
 * holds the same files (`.github/workflows/mirror-gitcode.yml` copies each release there).
 *
 * GitHub is unreachable or crawls from much of mainland China, and putting a proxy in front of it
 * does not help: the Cloudflare one the download page used to offer has no node there, so its
 * requests land in Los Angeles and a 300 MB installer arrives at tens of kilobytes a second.
 * GitCode serves release files from a CDN inside China and is the slow one everywhere else.
 *
 * There is no setting, because nobody can be expected to know which of the two their network
 * favours today. Both are asked for their newest version; when both have it, a few seconds of the
 * installer are downloaded from each at once and the faster one is used. When only one answers,
 * that one. Either way the bytes are checked against the sha512 in the feed beside them, and the
 * feed against a signature neither host can make (`updateManifestSignature.ts`), so the choice is
 * about speed, never about trust in one host over the other. A source whose feed does not verify
 * has no version to offer: it is passed over while the other source has a signed one, and is the
 * reason the check fails when there is nothing else - unless its version is no newer than this
 * Studio, when there is nothing to install from it and so nothing to refuse ({@link NOTHING_NEWER}).
 *
 * Both are read as a release *directory* - `.../releases/download/<tag>/` - rather than through
 * electron-updater's GitHub provider, for one reason that matters a great deal on a slow network:
 * the old version's blockmap, which is what turns a full download into a ~15 MB incremental one,
 * is found by replacing the new version number with the old one in the installer's URL. That only
 * lands on a real file when the URL carries the tag.
 */

export type UpdateSourceId = Exclude<UpdateSourcePreference, "auto">;

/** What one source has to offer. */
export interface UpdateOffer {
    source: UpdateSourceId;
    /** The newest version the source holds, without the `v`. */
    version: string;
    /** The release's directory; `latest.yml` and the files it lists sit in it. */
    feedUrl: string;
    /** The installer `latest.yml` points at, used to time a short download. */
    installerUrl: string;
    /** The release's own page, for "Release notes". */
    releaseUrl: string;
}

/**
 * The source's newest release will not verify, and is no newer than the Studio asking.
 *
 * Every release up to 1.9.0 is unsigned, and a beta is never the newest finished one, so a Studio
 * that is a beta ahead of them would otherwise report a failed check for as long as it is one.
 * Nothing of such a release is used: the updater is not pointed at it, and what is said is only
 * that there is no update. A host that lies about its version can hold an update back that way, as
 * it can by not answering, or by serving an old release that is signed. It cannot install anything.
 */
export const NOTHING_NEWER = "nothing-newer";

/** What asking one source comes to: an offer, {@link NOTHING_NEWER}, or null when it has none. */
export type UpdateAnswer = UpdateOffer | typeof NOTHING_NEWER | null;

export type UpdateFetch = (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<Response>;

const OWNER_REPO = "NarraLeaf/NarraLeaf-Studio";
const GITHUB = `https://github.com/${OWNER_REPO}`;
const GITCODE = `https://gitcode.com/${OWNER_REPO}`;
const GITCODE_RELEASES_API = `https://api.gitcode.com/api/v5/repos/${OWNER_REPO}/releases`;

/**
 * The feed electron-updater reads on this platform: `latest.yml` on Windows, `latest-mac.yml` on
 * macOS, and `latest-linux.yml` on Linux x64 (`latest-linux-<arch>.yml` elsewhere). Its provider
 * derives the same name (`getDefaultChannelName`), so the version compared here is the version the
 * updater then downloads.
 */
export function channelFile(
    platform: NodeJS.Platform = process.platform,
    arch: NodeJS.Architecture = process.arch,
): string {
    if (platform === "darwin") {
        return "latest-mac.yml";
    }
    if (platform === "linux") {
        return `latest-linux${arch === "x64" ? "" : `-${arch}`}.yml`;
    }
    return "latest.yml";
}

/** A version as a release tag carries it; anything else in a feed's `version` is not put in a URL. */
const RELEASE_VERSION = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.+-]+)?$/;

/** Long enough for a slow network to answer a few hundred bytes, short enough not to stall a check. */
const ASK_TIMEOUT_MS = 15_000;
/** How long each source is timed for, and the most it is asked for in that time. */
export const PROBE_WINDOW_MS = 4_000;
export const PROBE_MAX_BYTES = 4 * 1024 * 1024;

/**
 * `version` and `path` from a `latest*.yml`. Read by hand rather than with a YAML parser: these two
 * are top-level scalars, and a proxy that answers with an HTML page instead must read as nothing.
 */
export function readFeed(text: string): { version: string; path: string } | null {
    const field = (name: string): string | null => {
        const match = new RegExp(`^${name}:[ \\t]*(.+?)[ \\t]*$`, "m").exec(text);
        return match ? match[1].replace(/^(['"])(.*)\1$/, "$2") : null;
    };
    const version = field("version");
    const file = field("path");
    return version && file ? { version, path: file } : null;
}

function offerFrom(source: UpdateSourceId, origin: string, tag: string, feedText: string): UpdateOffer | null {
    const feed = readFeed(feedText);
    // A feed that disagrees with its own tag is not one to install from.
    if (!feed || feed.version !== tag.replace(/^v/i, "")) {
        return null;
    }
    const feedUrl = `${origin}/releases/download/${tag}`;
    return {
        source,
        version: feed.version,
        feedUrl,
        installerUrl: `${feedUrl}/${encodeURIComponent(feed.path)}`,
        releaseUrl: source === "github" ? `${origin}/releases/tag/${tag}` : `${origin}/releases/${tag}`,
    };
}

async function readText(fetcher: UpdateFetch, url: string, headers?: Record<string, string>): Promise<string | null> {
    const response = await fetcher(url, { headers, signal: AbortSignal.timeout(ASK_TIMEOUT_MS) });
    if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        return null;
    }
    return response.text();
}

/**
 * A feed's bytes as served, or null when it is not there. Bytes rather than text, because the
 * signature is over exactly what the release holds and decoding is allowed to drop a byte-order mark.
 */
async function readFeedBytes(fetcher: UpdateFetch, url: string): Promise<Buffer | null> {
    const response = await fetcher(url, { signal: AbortSignal.timeout(ASK_TIMEOUT_MS) });
    if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        return null;
    }
    return Buffer.from(await response.arrayBuffer());
}

/** A verified feed's text, as `Response.text()` would have given it: without a byte-order mark. */
function feedText(bytes: Buffer): string {
    return bytes.toString("utf8").replace(/^\uFEFF/, "");
}

/**
 * Check a feed against the signature beside it in its release; throws an `UpdateSignatureError`
 * when there is none or it does not verify. A release without the file answers 404, which is the
 * signature being missing. Any other answer is the source failing to answer, as it is for the feed.
 */
async function verifyFeed(fetcher: UpdateFetch, feed: Buffer, feedUrl: string): Promise<void> {
    const signatureUrl = `${feedUrl}${MANIFEST_SIGNATURE_SUFFIX}`;
    const response = await fetcher(signatureUrl, { signal: AbortSignal.timeout(ASK_TIMEOUT_MS) });
    if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        if (response.status !== 404) {
            throw new Error(`${signatureUrl} answered ${response.status}`);
        }
    }
    verifyUpdateManifest(feed, response.ok ? await response.text() : null, feedUrl);
}

/**
 * {@link verifyFeed}, answering false for a feed that does not verify when every version it goes by
 * is one this Studio already has or is past. For any other the refusal is thrown.
 */
async function verifiesOrIsNotNewer(fetcher: UpdateFetch, feed: Buffer, feedUrl: string, versions: string[], currentVersion?: string): Promise<boolean> {
    try {
        await verifyFeed(fetcher, feed, feedUrl);
        return true;
    } catch (error) {
        const known = currentVersion !== undefined && versions.every(version =>
            RELEASE_VERSION.test(version) && compareVersions(version, currentVersion) <= 0);
        if (error instanceof UpdateSignatureError && known) {
            return false;
        }
        throw error;
    }
}

/**
 * GitHub's newest release, through the `latest/download` redirect rather than the API: the API
 * allows sixty unauthenticated requests an hour per address, and a school or an office shares one.
 */
async function askGitHub(fetcher: UpdateFetch, feedFile = channelFile(), currentVersion?: string): Promise<UpdateAnswer> {
    const bytes = await readFeedBytes(fetcher, `${GITHUB}/releases/latest/download/${feedFile}`);
    const text = bytes ? feedText(bytes) : null;
    const feed = text ? readFeed(text) : null;
    if (!bytes || !text || !feed || !RELEASE_VERSION.test(feed.version)) {
        return null;
    }
    // The version is read before the signature is checked, and only to find the signature: it is
    // asked for by tag, so that a release published between the two requests cannot pair one
    // release's feed with the next one's signature. The offer is made from the feed once it verifies.
    const tag = `v${feed.version}`;
    if (!await verifiesOrIsNotNewer(fetcher, bytes, `${GITHUB}/releases/download/${tag}/${feedFile}`, [feed.version], currentVersion)) {
        return NOTHING_NEWER;
    }
    return offerFrom("github", GITHUB, tag, text);
}

/** A finished version's tag. One with a suffix (`v2.0.0-Beta`) is a pre-release. */
const RELEASE_TAG = /^v\d+\.\d+\.\d+$/;

/**
 * The tag of GitCode's newest eligible release, or null.
 *
 * What GitCode calls latest can be a pre-release, which GitHub's `latest` never is. A stable Studio
 * must not follow one, so the list is asked for then, and the newest version in it that is not a
 * pre-release is taken. A pre-release build may follow GitCode's latest pre-release.
 */
async function newestGitCodeTag(fetcher: UpdateFetch, allowPrerelease = false): Promise<string | null> {
    const tagOf = (release: unknown): string => {
        const { tag_name: tag, prerelease } = (release ?? {}) as { tag_name?: unknown; prerelease?: unknown };
        if (typeof tag !== "string") {
            return "";
        }
        if (allowPrerelease) {
            return tag.startsWith("v") && RELEASE_VERSION.test(tag.slice(1)) ? tag : "";
        }
        return prerelease !== true && RELEASE_TAG.test(tag) ? tag : "";
    };
    const ask = async (url: string): Promise<unknown> => {
        const text = await readText(fetcher, url);
        return text ? JSON.parse(text) : null;
    };
    try {
        const latest = await ask(`${GITCODE_RELEASES_API}/latest`);
        if (tagOf(latest)) {
            return tagOf(latest);
        }
        if (typeof (latest as { tag_name?: unknown } | null)?.tag_name !== "string") {
            return null;
        }
        const list = await ask(GITCODE_RELEASES_API);
        return (Array.isArray(list) ? list : []).map(tagOf).filter(Boolean)
            .reduce<string | null>((best, tag) => (best && compareVersions(best, tag) >= 0 ? best : tag), null);
    } catch {
        return null;
    }
}

/**
 * GitCode's newest release. It has no `latest/download` redirect, so the tag comes from its API
 * (which answers without a token), and then the feed from the tag. A release whose feed is not
 * there yet is one still being copied, and counts as not having the version. A feed that is there
 * must verify: this throws an `UpdateSignatureError` for one that does not, unless neither its tag
 * nor what it says is newer than `currentVersion`.
 */
export async function askGitCode(
    fetcher: UpdateFetch,
    feedFile = channelFile(),
    currentVersion?: string,
    allowPrerelease = false,
): Promise<UpdateAnswer> {
    const tag = await newestGitCodeTag(fetcher, allowPrerelease);
    if (!tag) {
        return null;
    }
    // GitCode answers 404 to a release file asked for with any query string, so none is added.
    const feedUrl = `${GITCODE}/releases/download/${tag}/${feedFile}`;
    const bytes = await readFeedBytes(fetcher, feedUrl);
    const text = bytes ? feedText(bytes) : null;
    const feed = text ? readFeed(text) : null;
    // A page a proxy put in the feed's place is still nothing, rather than an update without a signature.
    if (!bytes || !text || !feed) {
        return null;
    }
    if (!await verifiesOrIsNotNewer(fetcher, bytes, feedUrl, [feed.version, tag.replace(/^v/i, "")], currentVersion)) {
        return NOTHING_NEWER;
    }
    return offerFrom("gitcode", GITCODE, tag, text);
}

/**
 * Bytes per second over a short download from the start of `url`, or 0 when nothing arrived.
 *
 * Measured from the request rather than the first byte, so a source that takes seconds to connect
 * is charged for it - which is what the download would be charged too.
 */
export async function timeDownload(fetcher: UpdateFetch, url: string, windowMs = PROBE_WINDOW_MS, maxBytes = PROBE_MAX_BYTES): Promise<number> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), windowMs);
    const started = Date.now();
    let bytes = 0;
    try {
        const response = await fetcher(url, { headers: { Range: `bytes=0-${maxBytes - 1}` }, signal: controller.signal });
        if (!response.ok || !response.body) {
            return 0;
        }
        const reader = response.body.getReader();
        try {
            while (bytes < maxBytes) {
                const { done, value } = await reader.read();
                if (done) {
                    break;
                }
                bytes += value.byteLength;
            }
        } finally {
            reader.cancel().catch(() => undefined);
        }
    } catch {
        // The window closing aborts the read; what arrived until then is the measurement.
    } finally {
        clearTimeout(timer);
        controller.abort();
    }
    return (bytes * 1000) / Math.max(Date.now() - started, 1);
}

export interface ChooseUpdateSourceOptions {
    fetch: UpdateFetch;
    currentVersion: string;
    log: (message: string) => void;
    /** The source this session already settled on for a version, so a recheck does not time again. */
    remembered?: { version: string; source: UpdateSourceId } | null;
    timeDownload?: (url: string) => Promise<number>;
    /** The author's choice in Settings; `auto` or absent asks both. */
    preference?: UpdateSourcePreference;
    /**
     * A source a download of a version just failed from. While the other source has that version
     * too, it is used without timing either: the next attempt should not be a repeat of the failure.
     */
    avoid?: { version: string; source: UpdateSourceId } | null;
    /** The feed to read; this platform's (see {@link channelFile}) when absent. */
    feedFile?: string;
}

/**
 * The source to update from, or null when none answered. A source chosen in Settings is the only
 * one asked: whoever picked it knows something about their network that a few seconds of timing
 * might not.
 *
 * Only a source whose feed is signed has anything to offer. One whose feed does not verify is
 * logged and left out; when that leaves no offer at all, the refusal is thrown rather than
 * reported as nobody answering, so the check fails with the reason and never goes on to read an
 * unsigned feed from anywhere else. Failing that, {@link NOTHING_NEWER} when a source said so.
 *
 * The newest version wins: a release being copied to GitCode is briefly missing there, and an
 * update should not wait for the copy when GitHub can serve it. Only when both hold the newest
 * version, and it is newer than this one, are they timed. A stable Studio only considers stable
 * offers; a prerelease build may also follow prereleases.
 */
export async function chooseUpdateSource(options: ChooseUpdateSourceOptions): Promise<UpdateAnswer> {
    const refusals: UpdateSignatureError[] = [];
    const ask = (source: UpdateSourceId, run: () => Promise<UpdateAnswer>) => run().catch(error => {
        if (error instanceof UpdateSignatureError) {
            refusals.push(error);
            options.log(`${source} is not offering a signed update: ${error.message}`);
            return null;
        }
        options.log(`${source} did not answer: ${error instanceof Error ? error.message : String(error)}`);
        return null;
    });
    const preference = options.preference ?? "auto";
    const answers = await Promise.all([
        preference !== "gitcode" ? ask("github", () => askGitHub(options.fetch, options.feedFile, options.currentVersion)) : null,
        preference !== "github" ? ask("gitcode", () => askGitCode(options.fetch, options.feedFile, options.currentVersion, isPrereleaseVersion(options.currentVersion))) : null,
    ]);
    const offers = answers.filter((answer): answer is UpdateOffer => answer !== null && answer !== NOTHING_NEWER);
    if (offers.length === 0) {
        if (refusals.length > 0) {
            throw refusals[0];
        }
        return answers.includes(NOTHING_NEWER) ? NOTHING_NEWER : null;
    }
    const candidates = isPrereleaseVersion(options.currentVersion)
        ? offers
        : offers.filter(offer => !isPrereleaseVersion(offer.version));
    if (candidates.length === 0) {
        return null;
    }

    const newest = candidates.reduce((best, offer) => compareVersions(offer.version, best.version) > 0 ? offer : best).version;
    const holders = candidates.filter(offer => compareVersions(offer.version, newest) === 0);
    if (holders.length === 1 || compareVersions(newest, options.currentVersion) <= 0) {
        return holders[0];
    }
    if (options.avoid?.version === newest) {
        const other = holders.find(offer => offer.source !== options.avoid?.source);
        if (other) {
            options.log(`${newest} from ${other.source}: the download from ${options.avoid.source} failed`);
            return other;
        }
    }
    if (options.remembered?.version === newest) {
        const again = holders.find(offer => offer.source === options.remembered?.source);
        if (again) {
            return again;
        }
    }

    const time = options.timeDownload ?? ((url: string) => timeDownload(options.fetch, url));
    const rates = await Promise.all(holders.map(offer => time(offer.installerUrl)));
    let pick = 0;
    rates.forEach((rate, index) => {
        if (rate > rates[pick]) {
            pick = index;
        }
    });
    options.log(`${newest} from ${holders[pick].source} (${holders.map((offer, index) => `${offer.source} ${formatRate(rates[index])}`).join(", ")})`);
    return holders[pick];
}

function formatRate(bytesPerSecond: number): string {
    return bytesPerSecond >= 1024 * 1024
        ? `${(bytesPerSecond / (1024 * 1024)).toFixed(1)} MB/s`
        : `${Math.round(bytesPerSecond / 1024)} KB/s`;
}
