import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { avatarCacheDir, readCachedAvatar, storeCachedAvatar } from "./avatarCache";
import { avatarDataUrl } from "./avatarRequest";

const HASH = "a".repeat(64);
const NEXT_HASH = "b".repeat(64);
const ORIGIN = "lore://team.example.lan:41337";
const OTHER_ORIGIN = "lore://other.example.lan:41337";
const AVATAR = `/api/team/v1/avatars/lightdust/${HASH}.png`;
const NEXT_AVATAR = `/api/team/v1/avatars/lightdust/${NEXT_HASH}.jpg`;
const OTHER_AVATAR = `/api/team/v1/avatars/sinyoo/${HASH}.png`;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x01]);

let dirs: string[] = [];

async function tempDir(): Promise<string> {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "nl-avatar-cache-"));
    dirs.push(dir);
    return dir;
}

afterEach(async () => {
    await Promise.all(dirs.map((dir) => fs.rm(dir, { recursive: true, force: true })));
    dirs = [];
});

describe("the avatar cache on disk", () => {
    it("keeps a picture and reads it back as a data URL", async () => {
        const dir = await tempDir();
        await storeCachedAvatar(dir, ORIGIN, AVATAR, { bytes: PNG, type: "image/png" });
        await expect(readCachedAvatar(dir, ORIGIN, AVATAR)).resolves.toBe(avatarDataUrl(PNG, "image/png"));
    });

    it("has nothing for an account that was never kept, or for another server's account of the same name", async () => {
        const dir = await tempDir();
        await expect(readCachedAvatar(dir, ORIGIN, AVATAR)).resolves.toBeNull();
        await storeCachedAvatar(dir, ORIGIN, AVATAR, { bytes: PNG, type: "image/png" });
        await expect(readCachedAvatar(dir, OTHER_ORIGIN, AVATAR)).resolves.toBeNull();
    });

    it("keeps one account's picture beside another's", async () => {
        const dir = await tempDir();
        await storeCachedAvatar(dir, ORIGIN, AVATAR, { bytes: PNG, type: "image/png" });
        await storeCachedAvatar(dir, ORIGIN, OTHER_AVATAR, { bytes: JPEG, type: "image/jpeg" });
        await expect(readCachedAvatar(dir, ORIGIN, AVATAR)).resolves.toBe(avatarDataUrl(PNG, "image/png"));
        await expect(readCachedAvatar(dir, ORIGIN, OTHER_AVATAR)).resolves.toBe(avatarDataUrl(JPEG, "image/jpeg"));
        await expect(fs.readdir(avatarCacheDir(dir))).resolves.toHaveLength(2);
    });

    it("replaces the account's previous picture when a new one is stored", async () => {
        const dir = await tempDir();
        await storeCachedAvatar(dir, ORIGIN, AVATAR, { bytes: PNG, type: "image/png" });
        await storeCachedAvatar(dir, ORIGIN, NEXT_AVATAR, { bytes: JPEG, type: "image/jpeg" });
        await expect(readCachedAvatar(dir, ORIGIN, AVATAR)).resolves.toBeNull();
        await expect(readCachedAvatar(dir, ORIGIN, NEXT_AVATAR)).resolves.toBe(avatarDataUrl(JPEG, "image/jpeg"));
        await expect(fs.readdir(avatarCacheDir(dir))).resolves.toHaveLength(1);
    });

    it("refuses a kept file whose bytes are not a picture", async () => {
        const dir = await tempDir();
        await storeCachedAvatar(dir, ORIGIN, AVATAR, { bytes: PNG, type: "image/png" });
        const kept = await fs.readdir(avatarCacheDir(dir));
        await fs.writeFile(path.join(avatarCacheDir(dir), kept[0]), "<svg xmlns='http://www.w3.org/2000/svg'/>");
        await expect(readCachedAvatar(dir, ORIGIN, AVATAR)).resolves.toBeNull();
    });

    it("ignores a path that is not an avatar's", async () => {
        const dir = await tempDir();
        await expect(readCachedAvatar(dir, ORIGIN, "/api/team/v1/projects")).resolves.toBeNull();
        await storeCachedAvatar(dir, ORIGIN, "/api/team/v1/projects", { bytes: PNG, type: "image/png" });
        await expect(fs.readdir(avatarCacheDir(dir))).rejects.toThrow();
    });
});
