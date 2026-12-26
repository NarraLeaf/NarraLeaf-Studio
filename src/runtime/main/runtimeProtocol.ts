import path from "path";
import type { GameRuntimePackV1 } from "@shared/types/gameRuntime";
import {
    gameRuntimeBundleRuntimeEntry,
    isSealedShellFile,
    RUNTIME_HOST_FILE_PREFIXES,
} from "@shared/utils/gameRuntimeBundle";

export function resolveInsideRoot(root: string, relativePath: string): string {
    const normalizedRoot = path.resolve(root);
    const resolved = path.resolve(normalizedRoot, relativePath.replace(/^[/\\]+/, ""));
    if (resolved !== normalizedRoot && !resolved.startsWith(normalizedRoot + path.sep)) {
        throw new Error("Resolved path escapes runtime root");
    }
    return resolved;
}

export function resolveRuntimeAssetPath(appDir: string, pack: GameRuntimePackV1, assetId: string): string {
    const id = String(assetId ?? "").trim();
    if (!id) {
        throw new Error("Asset id is required");
    }
    const item = pack.assets.items[id];
    if (!item) {
        throw new Error(`Runtime asset not found: ${id}`);
    }
    return resolveInsideRoot(appDir, item.relativePath);
}

/**
 * Turn a request against a model bundle into the manifest key that actually holds the bytes, or
 * null when this is an ordinary asset request and needs no help.
 *
 * Three request shapes arrive for one bundle, and all three are keyed off the id alone - which is
 * the point: a shipped pack says which ids are bundles and nothing else about them, so everything
 * here is derived or fetched by id rather than read from a table.
 *
 * - `{id}/` is the mount. The engine is handed the bundle's directory rather than its entry file, so
 *   nothing shipped has to name the entry; the path is fetched from the payload by id.
 * - `{id}` is the same request without the slash - what a caller holding only an id builds, such as
 *   the surface preloader, or a story asset resolved before the puppet seam sees it.
 * - `{id}/{rel}` is a sibling the model's own manifest named. It normally resolves directly and
 *   reaches here only when it did not: a bundle whose entry sits in a subdirectory has its
 *   references written relative to *that* directory, so the entry's directory is tried as a second
 *   root. That fallback is what lets the mount URL be `{id}/` for a nested bundle too, and so what
 *   lets the entry path stay out of the pack entirely.
 *
 * `readEntry` is injected rather than reached for: where the entry path lives differs between a
 * protected payload and a loose one, and this has no business knowing which it is talking to.
 */
export async function resolveModelBundleKey(
    pack: GameRuntimePackV1,
    assetId: string,
    readEntry: (assetId: string) => Promise<string | null>,
): Promise<string | null> {
    const models = pack.assets.modelBundles;
    if (!models || models.length === 0 || !assetId) {
        return null;
    }
    const mounted = assetId.endsWith("/") ? assetId.slice(0, -1) : assetId;
    if (models.includes(mounted)) {
        const entry = await readEntry(mounted);
        return entry ? `${mounted}/${entry}` : null;
    }
    const slash = assetId.indexOf("/");
    if (slash <= 0 || !models.includes(assetId.slice(0, slash))) {
        return null;
    }
    const id = assetId.slice(0, slash);
    const entry = await readEntry(id);
    const entryDir = entry && entry.includes("/") ? entry.slice(0, entry.lastIndexOf("/")) : "";
    // A root-level entry means the sibling was already addressed correctly and simply is not there,
    // which is the caller's 404 to report rather than a second guess for this to make.
    return entryDir ? `${id}/${entryDir}/${assetId.slice(slash + 1)}` : null;
}

/**
 * Media types under which a browser runs what it is given, or lays it out as a page.
 *
 * Every JavaScript spelling the platform still honours, and the two document types. SVG is absent
 * on purpose: it is an image wherever the game uses one, and an image element does not run it.
 */
const ACTIVE_MEDIA_TYPE = /^(?:(?:text|application)\/(?:x-)?(?:java|ecma|j|live)script[\d.]*|text\/html|application\/xhtml\+xml)$/;

/**
 * What the asset host says about an answer: its type, and that the type is the whole story.
 *
 * An asset is data. Its bytes are whatever the project imported, or whatever a patch put in their
 * place, and its type is read off those bytes or off its name - so neither is something the host
 * can vouch for as code. Two statements keep the page from treating it as code anyway: a type that
 * would run is answered as plain bytes, and the browser is told not to work out a better type by
 * looking. Everything the game does with an asset - draw it, play it, set text in it, fetch and
 * parse it - reads the bytes and is unaffected by either.
 */
export function assetHostHeaders(contentType: string): Record<string, string> {
    const essence = contentType.split(";")[0].trim().toLowerCase();
    return {
        "Content-Type": ACTIVE_MEDIA_TYPE.test(essence) ? "application/octet-stream" : contentType,
        "X-Content-Type-Options": "nosniff",
    };
}

export function resolveRuntimeStaticPath(appDir: string, requestPath: string): string {
    const cleanPath = requestPath === "/" || requestPath === "" ? "index.html" : requestPath;
    return resolveInsideRoot(appDir, cleanPath);
}

/** The page itself, as the store and the app directory name it. */
const RUNTIME_ENTRY_DOCUMENT = "index.html";

/**
 * The entry name a `<scheme>://runtime/<path>` request may be answered with, or null when the path
 * names nothing the page is allowed to fetch.
 *
 * What the page may fetch is the shell's own files and the code the pack carries under
 * {@link RUNTIME_HOST_FILE_PREFIXES}; the app directory holds a good deal more than that - the
 * store, the file beside it, the codec, the loaders Electron opens itself - and none of it is a
 * page resource. `resolveInsideRoot` keeps a loose read inside the directory; this keeps it to the
 * files inside the directory that are the page's to ask for.
 *
 * Normalised first and judged after, so a prefix cannot be borrowed to climb out of it:
 * `plugins/../assets.bin` is judged as `assets.bin`. A path that climbs above the root names
 * nothing either.
 *
 * The entry document is not answered from here under any spelling. It has one address, and the
 * caller serves it there with the page's policy written into it; a second path that reached the
 * same file through this list would be the same document without one.
 */
export function resolveRuntimeHostFile(pathname: string): string | null {
    const raw = gameRuntimeBundleRuntimeEntry(pathname);
    if (!raw || raw.includes("\0")) {
        return null;
    }
    const name = path.posix.normalize(raw);
    if (name === ".." || name.startsWith("../") || name.startsWith("/")) {
        return null;
    }
    if (name === RUNTIME_ENTRY_DOCUMENT) {
        return null;
    }
    if (isSealedShellFile(name)) {
        return name;
    }
    return RUNTIME_HOST_FILE_PREFIXES.some(prefix => name.startsWith(prefix) && name.length > prefix.length)
        ? name
        : null;
}
