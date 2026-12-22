import crypto from "crypto";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VcsServerProbe } from "@shared/types/vcs";
import { buildSelfSignedCertificate } from "../../../../buildWorker/mobile/x509";
import type { BaseApp } from "../../baseApp";
import { acceptedDirectory, authorityDirectory, describeAuthority, writeAuthorityCertificate } from "./authorityTrust";
import { VcsManager } from "./VcsManager";

/**
 * Who may have an authority installed into this account's trust store, and which one.
 *
 * The install is the one thing in Studio that changes a setting of the operating system, and what
 * it installs is believed for every name from then on. The question is put to the author in a
 * window of Studio's own - but that window is renderer code, and the manager used to install any
 * `.crt` in Studio's own directory for any caller. A probe writes one there for whatever host it is
 * pointed at, so a script in any window could probe a host it controlled and install that host's
 * authority with nothing shown to anybody.
 *
 * These drive the manager directly. The install command is a stand-in that records what it was
 * handed: nothing here may reach the real trust store.
 */

const install = vi.hoisted(() => ({
    /**
     * The command of every install that was run, as a person would type it. The command and not
     * the arguments: where Studio can only say what to run (Linux) there are no arguments, and the
     * certificate's path is in the command on every platform.
     */
    ran: [] as string[],
    probe: { value: null as unknown },
}));

// ⚠ The real command writes to this account's trust store. It is replaced here, and starting a
// process at all is made an error below, so a mock that failed to apply fails the test rather than
// installing a certificate minted by it.
vi.mock("./authorityTrust", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    runAuthorityInstall: async (plan: { command: string }) => {
        install.ran.push(plan.command);
        return { installed: true, output: "" };
    },
}));

vi.mock("child_process", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    spawn: () => {
        throw new Error("this test starts no process");
    },
}));

vi.mock("./serverDiscovery", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    probeVcsServer: async () => install.probe.value,
}));

vi.mock("./backend", () => ({
    requireVcsBackend: async () => ({}),
    getVcsAvailability: async () => ({ available: true }),
}));

vi.mock("electron", () => ({
    shell: { openExternal: async () => undefined },
    safeStorage: { isEncryptionAvailable: () => false },
}));

/** A self-signed certificate for `commonName`, as the PEM a probe would write. */
function certificate(commonName: string): { pem: string; fingerprint: string } {
    const pair = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
    const der = buildSelfSignedCertificate({
        commonName,
        serialNumber: crypto.randomBytes(8),
        notBefore: new Date(Date.now() - 60_000),
        notAfter: new Date(Date.now() + 60 * 60_000),
        subjectPublicKeyInfoDer: Buffer.from(pair.publicKey.export({ type: "spki", format: "der" })),
        privateKey: pair.privateKey,
    });
    const base64 = der.toString("base64").replace(/(.{64})/g, "$1\n").trim();
    const pem = `-----BEGIN CERTIFICATE-----\n${base64}\n-----END CERTIFICATE-----\n`;
    return { pem, fingerprint: new crypto.X509Certificate(pem).fingerprint256 };
}

let userDataDir = "";
let manager: VcsManager;

function app(): BaseApp {
    const noop = () => undefined;
    const state = new Map<string, unknown>();
    return {
        logger: { info: noop, warn: noop, error: noop, debug: noop },
        getGlobalState: () => ({
            get: (key: string) => state.get(key),
            set: (key: string, value: unknown) => { state.set(key, value); },
        }),
        getUserDataDir: () => userDataDir,
        projectTrustManager: { isTrusted: () => true },
    } as unknown as BaseApp;
}

/** What a probe answers about a server whose authority this machine does not know, written as a probe writes it. */
async function untrusted(host: string): Promise<Extract<VcsServerProbe, { kind: "untrusted" }>> {
    const { pem, fingerprint } = certificate(`NarraLeaf Team CA on ${host}`);
    const certificatePath = await writeAuthorityCertificate(userDataDir, fingerprint, pem, host);
    return {
        kind: "untrusted",
        address: `nlteam://${host}:54080`,
        authority: describeAuthority({
            fingerprint,
            expected: "",
            subject: `NarraLeaf Team CA on ${host}`,
            expiresAt: "",
            certificatePath,
        }),
        discovery: null,
    };
}

/** A window, as far as the record of requests is concerned: something with an identity. */
const aWindow = (name: string): object => ({ name });

beforeEach(async () => {
    userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), "nls-authority-consent-"));
    install.ran.length = 0;
    manager = new VcsManager(app());
});

afterEach(async () => {
    await fs.rm(userDataDir, { recursive: true, force: true });
});

describe("installing a server's authority", () => {
    it("is done for the trust window that was raised for the authority a probe found", async () => {
        const asker = aWindow("settings");
        const prompt = aWindow("trust prompt");
        const found = await untrusted("team.example.lan");
        install.probe.value = found;
        await manager.probeServer("nlteam://team.example.lan", asker);

        const request = manager.takeAuthorityTrustRequest(asker, found.authority.fingerprint);
        expect(request).toEqual({ address: found.address, authority: found.authority });
        manager.putAuthorityTrustRequestTo(prompt, request!);
        const outcome = await manager.trustAuthority(found.authority.path, prompt);

        expect(outcome.installed).toBe(true);
        expect(install.ran).toHaveLength(1);
        expect(install.ran[0]).toContain(found.authority.path);
        await expect(fs.access(path.join(acceptedDirectory(userDataDir), path.basename(found.authority.path))))
            .resolves.toBeUndefined();
    });

    it("is refused to a window that only probed: nothing was shown to anybody", async () => {
        const asker = aWindow("workspace");
        const found = await untrusted("attacker.example");
        install.probe.value = found;
        await manager.probeServer("nlteam://attacker.example", asker);

        await expect(manager.trustAuthority(found.authority.path, asker)).rejects.toThrow();
        await expect(manager.trustAuthority(found.authority.path, aWindow("another window"))).rejects.toThrow();

        expect(install.ran).toEqual([]);
        await expect(fs.access(acceptedDirectory(userDataDir))).rejects.toThrow();
    });

    it("is refused for any certificate but the one the trust window was raised for", async () => {
        const asker = aWindow("settings");
        const prompt = aWindow("trust prompt");
        const shown = await untrusted("team.example.lan");
        const other = await untrusted("attacker.example");
        install.probe.value = shown;
        await manager.probeServer("nlteam://team.example.lan", asker);
        manager.putAuthorityTrustRequestTo(prompt, manager.takeAuthorityTrustRequest(asker, shown.authority.fingerprint)!);

        await expect(manager.trustAuthority(other.authority.path, prompt)).rejects.toThrow();
        await expect(manager.trustAuthority(path.join(os.tmpdir(), "elsewhere.crt"), prompt)).rejects.toThrow();

        expect(install.ran).toEqual([]);
    });

    it("is refused when the file no longer holds the certificate whose fingerprint was shown", async () => {
        const asker = aWindow("settings");
        const prompt = aWindow("trust prompt");
        const shown = await untrusted("team.example.lan");
        install.probe.value = shown;
        await manager.probeServer("nlteam://team.example.lan", asker);
        manager.putAuthorityTrustRequestTo(prompt, manager.takeAuthorityTrustRequest(asker, shown.authority.fingerprint)!);
        await fs.writeFile(shown.authority.path, certificate("somebody else").pem, "utf-8");

        await expect(manager.trustAuthority(shown.authority.path, prompt)).rejects.toThrow();

        expect(install.ran).toEqual([]);
    });

    it("is refused once the trust window has closed", async () => {
        const asker = aWindow("settings");
        const prompt = aWindow("trust prompt");
        const found = await untrusted("team.example.lan");
        install.probe.value = found;
        await manager.probeServer("nlteam://team.example.lan", asker);
        manager.putAuthorityTrustRequestTo(prompt, manager.takeAuthorityTrustRequest(asker, found.authority.fingerprint)!);

        manager.settleAuthorityTrustRequest(prompt);

        await expect(manager.trustAuthority(found.authority.path, prompt)).rejects.toThrow();
        expect(install.ran).toEqual([]);
    });
});

describe("the request a probe raises", () => {
    it("is for the window that asked, about the authority that probe found, once", async () => {
        const asker = aWindow("settings");
        const found = await untrusted("team.example.lan");
        install.probe.value = found;
        await manager.probeServer("nlteam://team.example.lan", asker);

        expect(manager.takeAuthorityTrustRequest(aWindow("another window"), found.authority.fingerprint)).toBeNull();
        expect(manager.takeAuthorityTrustRequest(asker, "AA:BB:CC")).toBeNull();
        expect(manager.takeAuthorityTrustRequest(asker, found.authority.fingerprint)).not.toBeNull();
        // Taken: one request raises one window.
        expect(manager.takeAuthorityTrustRequest(asker, found.authority.fingerprint)).toBeNull();
    });

    it("is withdrawn when the same window's next probe answers something else", async () => {
        const asker = aWindow("settings");
        const found = await untrusted("team.example.lan");
        install.probe.value = found;
        await manager.probeServer("nlteam://team.example.lan", asker);
        install.probe.value = { kind: "unreachable", detail: "" };
        await manager.probeServer("nlteam://elsewhere.example", asker);

        expect(manager.takeAuthorityTrustRequest(asker, found.authority.fingerprint)).toBeNull();
    });

    it("is not raised by a probe nobody's window asked for", async () => {
        const found = await untrusted("team.example.lan");
        install.probe.value = found;

        await manager.probeServer("nlteam://team.example.lan");

        // The file is on disk, as it always was, and that alone installs nothing.
        await expect(fs.access(path.join(authorityDirectory(userDataDir), path.basename(found.authority.path))))
            .resolves.toBeUndefined();
        await expect(manager.trustAuthority(found.authority.path, aWindow("any window"))).rejects.toThrow();
        expect(install.ran).toEqual([]);
    });
});
