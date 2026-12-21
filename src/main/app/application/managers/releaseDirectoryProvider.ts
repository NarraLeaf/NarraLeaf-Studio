import { Provider, type ResolvedUpdateFileInfo, type UpdateInfo } from "electron-updater";
// Not re-exported from the package root. electron-updater is external to the main bundle
// (project/build/main-bundles.js), so this resolves to the same module the root export comes from.
import { parseUpdateInfo, resolveFiles, type ProviderRuntimeOptions } from "electron-updater/out/providers/Provider";
import { MANIFEST_SIGNATURE_SUFFIX, verifyUpdateManifest } from "./updateManifestSignature";

/** What `setFeedURL` is handed to read updates from one release's directory. */
export interface ReleaseDirectoryFeed {
    provider: "custom";
    updateProvider: typeof ReleaseDirectoryProvider;
    /** `.../releases/download/<tag>`, on GitHub or GitCode. */
    url: string;
}

export function releaseDirectoryFeed(url: string): ReleaseDirectoryFeed {
    return { provider: "custom", updateProvider: ReleaseDirectoryProvider, url };
}

/**
 * electron-updater reading one release's directory: `latest.yml` in it, the files it lists beside it.
 *
 * Its own `generic` provider would do, but for two things GitCode will not accept. It appends
 * `?noCache=…` to the feed's URL, and GitCode answers 404 to a release file asked for with any
 * query string. And it asks for several byte ranges in one request, which GitHub has never served;
 * one range per request is what the GitHub provider has always done, so it is what this does on
 * both hosts.
 *
 * It is also where the manifest's signature is checked (`updateManifestSignature.ts`), which is
 * why every feed the updater is ever pointed at is one of these: what the updater downloads, and
 * the sha512 it holds the download to, come from the manifest this returns and from nowhere else,
 * so a manifest that does not verify ends the check before a byte of an installer is asked for.
 *
 * Everything else - the sha512 check, the blockmap lookup that makes an update incremental, the
 * staged rollout - is the base class's and the updater's, unchanged.
 */
export class ReleaseDirectoryProvider extends Provider<UpdateInfo> {
    private readonly baseUrl: URL;

    constructor(options: { url: string }, _updater: unknown, runtimeOptions: ProviderRuntimeOptions) {
        super(runtimeOptions);
        this.baseUrl = new URL(options.url.endsWith("/") ? options.url : `${options.url}/`);
    }

    override get isUseMultipleRangeRequest(): boolean {
        return false;
    }

    async getLatestVersion(): Promise<UpdateInfo> {
        const channelFile = `${this.getDefaultChannelName()}.yml`;
        const url = new URL(channelFile, this.baseUrl);
        const manifest = await this.httpRequest(url);
        if (manifest !== null) {
            // Before the manifest is parsed: nothing in an unsigned one is read, its version included.
            verifyUpdateManifest(manifest, await this.readSignature(channelFile), url.href);
        }
        return parseUpdateInfo(manifest, channelFile, url);
    }

    /** The manifest's `.sig` file, or null when the release has none. Any other failure is the request's. */
    private async readSignature(channelFile: string): Promise<string | null> {
        try {
            return await this.httpRequest(new URL(`${channelFile}${MANIFEST_SIGNATURE_SUFFIX}`, this.baseUrl));
        } catch (error) {
            if ((error as { statusCode?: unknown } | null)?.statusCode === 404) {
                return null;
            }
            throw error;
        }
    }

    resolveFiles(updateInfo: UpdateInfo): ResolvedUpdateFileInfo[] {
        return resolveFiles(updateInfo, this.baseUrl);
    }
}
