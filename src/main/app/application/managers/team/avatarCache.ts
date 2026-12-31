/**
 * Avatars kept on disk, so a face already seen stays drawable while its server is away.
 *
 * A server serves an avatar only to a signed-in caller, and the renderer holds neither the token
 * nor a way onto the network. Once the session is down - the host is not answering, the token
 * lapsed, or this installation was signed out - a picture that was only ever held in memory would
 * be lost, and the account would fall back to its monogram. It is kept here instead.
 *
 * **One picture per account, named by content hash.** The server's path already carries the
 * picture's hash (`/api/team/v1/avatars/{username}/{sha256}.{ext}`), so a changed avatar is a new
 * path and nothing here can go stale. Storing a new one sweeps the account's previous file, which
 * is what keeps the directory bounded without a separate eviction pass.
 */
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

import { UserDataNamespace } from "@shared/types/constants";

import { avatarDataUrl, avatarPathParts, sniffAvatarType, type AvatarImage } from "./avatarRequest";

/** Where the avatars are kept. */
export function avatarCacheDir(userDataDir: string): string {
    return path.join(userDataDir, UserDataNamespace.TeamAvatars);
}

/** One account's file name: the server and the account it belongs to, hashed together. */
function accountKey(remoteOrigin: string, avatarPath: string): { prefix: string; extension: string } | null {
    const parts = avatarPathParts(avatarPath);
    if (parts === null) return null;
    const prefix = createHash("sha256").update(`${remoteOrigin}\n${parts.username}`).digest("hex");
    return { prefix, extension: parts.extension };
}

/** One account's avatar as a `data:` URL, or null when nothing has been kept for it yet. */
export async function readCachedAvatar(userDataDir: string, remoteOrigin: string, avatarPath: string): Promise<string | null> {
    const key = accountKey(remoteOrigin, avatarPath);
    if (key === null) return null;
    let bytes: Buffer;
    try {
        bytes = await fs.readFile(path.join(avatarCacheDir(userDataDir), `${key.prefix}.${key.extension}`));
    } catch {
        return null;
    }
    // The same check the network answer is held to: a file that is not one of the three picture
    // types is not drawn, however it got into the directory.
    const type = sniffAvatarType(bytes);
    return type === null ? null : avatarDataUrl(bytes, type);
}

/** Keep one account's avatar, replacing whatever was kept for it before. */
export async function storeCachedAvatar(
    userDataDir: string,
    remoteOrigin: string,
    avatarPath: string,
    image: AvatarImage,
): Promise<void> {
    const key = accountKey(remoteOrigin, avatarPath);
    if (key === null) return;
    const dir = avatarCacheDir(userDataDir);
    const name = `${key.prefix}.${key.extension}`;
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, name), image.bytes);
    // One picture per account: the previous one is no longer what the server points at.
    const kept = await fs.readdir(dir).catch(() => [] as string[]);
    for (const entry of kept) {
        if (entry !== name && entry.startsWith(`${key.prefix}.`)) {
            await fs.rm(path.join(dir, entry), { force: true }).catch(() => undefined);
        }
    }
}
