import { createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
    buildPlayerIndexHtml,
    buildPlayerManifest,
    playerPackageSignatureStatement,
    type PlayerPackageIndex,
} from "@shared/player/playerPackage";
import { packagePlayerGame } from "./packagePlayerGame";
import {
    generatePlayerPublisherKeyPem,
    loadPlayerPublisherKey,
    playerKeyBackupFileName,
    playerPublisherFingerprint,
    signPlayerPackageIndex,
} from "./playerSigning";

const SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

function verifies(index: PlayerPackageIndex): boolean {
    const signature = index.signature!;
    const publicKey = createPublicKey({
        key: Buffer.concat([SPKI_PREFIX, Buffer.from(signature.publicKey, "base64url")]),
        format: "der",
        type: "spki",
    });
    return verify(null, playerPackageSignatureStatement(index), publicKey, Buffer.from(signature.value, "base64url"));
}

/**
 * The index of the Player repository's `fixtures/minimal-signed.nlgame`, signed there by
 * `@narraleaf/player-format`. Verifying it here is what holds Studio's statement to the Player's:
 * one changed byte in either and this stops verifying.
 */
const PLAYER_SIGNED_FIXTURE_INDEX: PlayerPackageIndex = {
    format: "narraleaf-player.game-package",
    version: 1,
    gameId: "@narraleaf/fixture",
    createdAt: "2026-01-01T00:00:00.000Z",
    directories: ["assets"],
    files: [
        { path: "manifest.json", size: 250, sha256: "7c9678d8c65e989a1a784b59889bba8cda87d5e7da917cf88c2b672fafd7d060" },
        { path: "assets/hello.txt", size: 88, sha256: "7a27e40bc766465e4c0260f7e92672313caff80685735dfea6888eede4c69009" },
        { path: "index.html", size: 198, sha256: "c8a3ef69f9190e1ee3ae85b2d9fff7980bd63597e3e43afd78fbb46e487bb032" },
        { path: "player.js", size: 89, sha256: "42183c7b5406e2ad7f1f8c200efbf47408bda7c6eca7a65503d406ef68edff32" },
    ],
    signature: {
        algorithm: "ed25519",
        publicKey: "pGny6KCTG4UXFKjDZWyMNRVumbGfD-Icc0hEV3Z5wI8",
        value: "1SIKKnmkP3z5vQjBUyzref1KTplDEC8VgDhCMGKzARsrFvy2VRa7Mv-aqaaPKtocOSbgSPVP-q3kP_KOqJVMDA",
    },
};

describe("Player publisher signatures", () => {
    it("verifies a package the Player's own tooling signed", () => {
        expect(verifies(PLAYER_SIGNED_FIXTURE_INDEX)).toBe(true);
        expect(verifies({ ...PLAYER_SIGNED_FIXTURE_INDEX, gameId: "@narraleaf/other" })).toBe(false);
        expect(playerPublisherFingerprint(PLAYER_SIGNED_FIXTURE_INDEX.signature!.publicKey))
            .toBe("B692 B234 BEE2 409D 105C 1BD0 E4F9 7B06");
    });

    it("loads a generated key and signs what it is given", () => {
        const key = loadPlayerPublisherKey(generatePlayerPublisherKeyPem());
        expect(key.publicKey).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(key.fingerprint).toMatch(/^([0-9A-F]{4} ){7}[0-9A-F]{4}$/);
        const { signature: _drop, ...unsigned } = PLAYER_SIGNED_FIXTURE_INDEX;
        const signed = signPlayerPackageIndex(unsigned, key);
        expect(signed.signature?.publicKey).toBe(key.publicKey);
        expect(verifies(signed)).toBe(true);
    });

    it("refuses a key that is not Ed25519 or not a key", () => {
        const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
        expect(() => loadPlayerPublisherKey(privateKey.export({ type: "pkcs8", format: "pem" })))
            .toThrow(/Ed25519/);
        expect(() => loadPlayerPublisherKey("not a key")).toThrow(/readable private key/);
    });
});

describe("playerKeyBackupFileName", () => {
    it("keeps the author's own words, CJK included", () => {
        expect(playerKeyBackupFileName("UI 测试发行者")).toBe("UI-测试发行者-player-key.pem");
        expect(playerKeyBackupFileName("ミューバカ")).toBe("ミューバカ-player-key.pem");
        expect(playerKeyBackupFileName("Mewbaka Games")).toBe("Mewbaka-Games-player-key.pem");
    });

    it("replaces only what a file name cannot hold", () => {
        expect(playerKeyBackupFileName("a/b\\c:d*e?f\"g<h>i|j")).toBe("a-b-c-d-e-f-g-h-i-j-player-key.pem");
        expect(playerKeyBackupFileName("  ..名前\t\n  ")).toBe("名前-player-key.pem");
    });

    it("falls back when nothing usable is left, and caps the length", () => {
        expect(playerKeyBackupFileName("///")).toBe("player-publisher-player-key.pem");
        expect(Array.from(playerKeyBackupFileName("长".repeat(200)))).toHaveLength(60 + "-player-key.pem".length);
    });
});

describe("packagePlayerGame signing", () => {
    let root: string;
    let sourceDir: string;

    beforeEach(async () => {
        root = await mkdtemp(path.join(os.tmpdir(), "nlstudio-player-sign-"));
        sourceDir = path.join(root, "web");
        await mkdir(sourceDir, { recursive: true });
        await writeFile(path.join(sourceDir, "index.html"), '<!doctype html><script src="./web.js"></script>');
    });

    afterEach(async () => {
        await rm(root, { recursive: true, force: true });
    });

    const write = async (signingKeyFile?: string) => {
        const packagePath = path.join(root, `game-${Math.random()}.nlgame`);
        const result = await packagePlayerGame({
            sourceDir,
            packagePath,
            manifest: buildPlayerManifest({
                gameId: "@mewbaka/my-game",
                title: "My Game",
                author: "Mewbaka",
                version: "1.0.0",
                allowQuickStart: true,
            }),
            indexHtml: buildPlayerIndexHtml(await readFile(path.join(sourceDir, "index.html"), "utf-8")),
            playerScript: "/* player bridge */",
            ...(signingKeyFile ? { signingKeyFile } : {}),
        });
        const bytes = await readFile(packagePath);
        const length = bytes.readUInt32LE(bytes.byteLength - 4);
        const index = JSON.parse(bytes.subarray(bytes.byteLength - 4 - length, bytes.byteLength - 4).toString("utf-8"));
        return { result, index: index as PlayerPackageIndex, packagePath };
    };

    it("signs with the key file it is given and reports the fingerprint", async () => {
        const keyFile = path.join(root, "key.pem");
        const pem = generatePlayerPublisherKeyPem();
        await writeFile(keyFile, pem);
        const { result, index } = await write(keyFile);
        expect(result.fingerprint).toBe(loadPlayerPublisherKey(pem).fingerprint);
        expect(verifies(index)).toBe(true);
    });

    it("writes an unsigned package without a key", async () => {
        const { result, index } = await write();
        expect(result.fingerprint).toBeNull();
        expect(index.signature).toBeUndefined();
    });

    it("refuses a missing key before writing anything", async () => {
        const packagePath = path.join(root, "never.nlgame");
        await expect(packagePlayerGame({
            sourceDir,
            packagePath,
            manifest: buildPlayerManifest({
                gameId: "@mewbaka/my-game",
                title: "My Game",
                author: "Mewbaka",
                version: "1.0.0",
                allowQuickStart: true,
            }),
            indexHtml: buildPlayerIndexHtml(await readFile(path.join(sourceDir, "index.html"), "utf-8")),
            playerScript: "/* player bridge */",
            signingKeyFile: path.join(root, "gone.pem"),
        })).rejects.toThrow(/could not be read/);
        await expect(readFile(packagePath)).rejects.toThrow();
    });
});
