/**
 * Avatars across a lost connection.
 *
 * An avatar is read with the session's token, so once the token is gone or the server stops
 * answering, a picture that lived only in memory would fall back to the monogram. What was read
 * once is kept on disk instead: these cases pin that a lost session reads the kept picture, and
 * that a read which kept nothing is asked for again.
 */
import { EventEmitter } from "events";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { VcsServerSession } from "@shared/types/vcs";

import { readCachedAvatar } from "./avatarCache";
import { avatarDataUrl } from "./avatarRequest";
import { TeamManager } from "./TeamManager";

const state = vi.hoisted(() => ({ fetchAvatarImage: vi.fn() }));

vi.mock("./avatarRequest", async importOriginal => {
    const actual = await importOriginal<typeof import("./avatarRequest")>();
    return {
        ...actual,
        fetchAvatarImage: (...args: Parameters<typeof actual.fetchAvatarImage>) => state.fetchAvatarImage(...args),
    };
});

const ORIGIN = "lore://team.example.lan:41337";
const HASH = "a".repeat(64);
const AVATAR = `/api/team/v1/avatars/ada/${HASH}.png`;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]);

const SERVER: VcsServerSession = {
    authUrl: "https://team.example.lan:54080",
    remoteOrigin: ORIGIN,
    account: {
        userId: "u1",
        displayName: "Ada Lovelace",
        username: "ada",
        email: "",
        identity: "Ada Lovelace",
        expiresAt: 0,
    },
    signedInAt: 1,
};

let dirs: string[] = [];

async function tempDir(): Promise<string> {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "nl-team-avatar-"));
    dirs.push(dir);
    return dir;
}

function managerFor(dir: string, token: string | null): TeamManager {
    const app = {
        windowManager: { events: new EventEmitter(), getWindows: () => [] },
        logger: { info: () => undefined, debug: () => undefined },
        getGlobalState: () => ({ get: () => undefined, set: () => undefined }),
        getAppInfo: () => ({ version: "0.0.0-test" }),
        getUserDataDir: () => dir,
    };
    return new TeamManager(app as never, () => [SERVER], { tokenFor: () => token, wake: null });
}

beforeEach(() => {
    state.fetchAvatarImage.mockReset();
});

afterEach(async () => {
    await Promise.all(dirs.map((dir) => fs.rm(dir, { recursive: true, force: true })));
    dirs = [];
});

describe("TeamManager.avatar", () => {
    it("keeps an avatar read from the server, so the same face is drawn once the token has gone", async () => {
        const dir = await tempDir();
        state.fetchAvatarImage.mockResolvedValue({ bytes: PNG, type: "image/png" });
        await expect(managerFor(dir, "a-token").avatar(ORIGIN, AVATAR)).resolves.toBe(avatarDataUrl(PNG, "image/png"));
        await expect(readCachedAvatar(dir, ORIGIN, AVATAR)).resolves.toBe(avatarDataUrl(PNG, "image/png"));

        state.fetchAvatarImage.mockClear();
        await expect(managerFor(dir, null).avatar(ORIGIN, AVATAR)).resolves.toBe(avatarDataUrl(PNG, "image/png"));
        expect(state.fetchAvatarImage).not.toHaveBeenCalled();
    });

    it("falls back to the kept avatar when the server cannot be reached", async () => {
        const dir = await tempDir();
        state.fetchAvatarImage.mockResolvedValue({ bytes: PNG, type: "image/png" });
        await managerFor(dir, "a-token").avatar(ORIGIN, AVATAR);

        state.fetchAvatarImage.mockResolvedValue(null);
        await expect(managerFor(dir, "a-token").avatar(ORIGIN, AVATAR)).resolves.toBe(avatarDataUrl(PNG, "image/png"));
    });

    it("asks the server again after a read that kept nothing, since the server may only have been away", async () => {
        const dir = await tempDir();
        state.fetchAvatarImage.mockResolvedValue(null);
        const manager = managerFor(dir, "a-token");
        await expect(manager.avatar(ORIGIN, AVATAR)).resolves.toBeNull();
        await expect(manager.avatar(ORIGIN, AVATAR)).resolves.toBeNull();
        expect(state.fetchAvatarImage).toHaveBeenCalledTimes(2);
    });

    it("reads nothing for a path that is not an avatar's", async () => {
        const dir = await tempDir();
        await expect(managerFor(dir, "a-token").avatar(ORIGIN, "/api/team/v1/projects")).resolves.toBeNull();
        expect(state.fetchAvatarImage).not.toHaveBeenCalled();
    });
});
