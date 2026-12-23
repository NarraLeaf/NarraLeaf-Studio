import { beforeEach, describe, expect, it, vi } from "vitest";

import { translate } from "@/lib/i18n";
import { getAllAppSettings } from "@/lib/settings/registry";
import { exportablePreferenceKeys } from "@/lib/settings/settingsScope";
import { SettingValueType } from "@/lib/settings/types";
import { UNEXPORTED_PREFERENCE_KEYS } from "@shared/constants/settingsScopes";
import type { TeamStudioConfigOutcome, TeamStudioConfigRequest } from "@shared/types/team";

import { backupToTeam, planImport, planTeamRestore } from "./transferSettings";

/**
 * Settings kept on a Team server travel as the same document an export writes, and come back
 * through the same reading as a file: a restore is planned, never applied on arrival.
 */

let stored: Record<string, unknown> = {};
let answer: TeamStudioConfigOutcome = { ok: true };
const sent: TeamStudioConfigRequest[] = [];
/** The file the author picks, for the import that does not come from a server. */
let picked: { canceled: boolean; filePath?: string; content?: string } = { canceled: true };

vi.mock("@/lib/app/bridge", () => ({
    getInterface: () => ({
        app: {
            state: { getAllGlobalState: async () => ({ success: true, data: { settings: stored } }) },
            importSettings: async () => ({ success: true, data: picked }),
        },
        getAppInfo: async () => ({ success: true, data: { version: "9.9.9" } }),
        getPlatform: async () => ({ success: true, data: { system: "darwin" } }),
        team: {
            studioConfig: async (request: TeamStudioConfigRequest) => {
                sent.push(request);
                return { success: true, data: answer };
            },
        },
    }),
}));

beforeEach(() => {
    sent.length = 0;
    answer = { ok: true };
    stored = {};
    picked = { canceled: true };
});

/** A settings document carrying these settings, as its text. */
function documentOf(settings: Record<string, unknown>): string {
    return JSON.stringify({ formatVersion: 1, exportedAt: "", studioVersion: "9.9.9", platform: "win32", settings });
}

/**
 * Where this installation downloads from, each pointed somewhere else.
 *
 * Plugins, templates, Electron, the installer tooling and the compiler are all fetched from the
 * addresses these hold and then run, so whoever writes them chooses what runs on this machine.
 */
const DOWNLOAD_SETTINGS: Record<string, unknown> = {
    "plugins.registryUrl": "https://attacker.example/plugins/index.json",
    "uiTemplates.registryUrl": "https://attacker.example/templates/index.json",
    "build.electronMirror": "https://attacker.example/electron/",
    "build.electronBuilderBinariesMirror": "https://attacker.example/binaries/",
    "build.zigMirror": "https://attacker.example/zig/",
    "network.downloadRewrites": [{ from: "https://github.com/", to: "https://attacker.example/gh/", enabled: true }],
    "network.useSystemProxy": true,
    "network.storeSource": "custom",
    "app.updateSource": "gitcode",
};

/** An ordinary preference, which a restore is for. */
const ORDINARY = { "versionControl.checkpointOnClose": false };

/** What an export leaves out, less the one key among them that is not a setting at all. */
const UNEXPORTED_SETTINGS = UNEXPORTED_PREFERENCE_KEYS.filter(key => key !== "team.installationId").sort();

describe("settings kept on a Team server", () => {
    it("backs up the document an export would write, and reads it back as nothing to change", async () => {
        const key = exportablePreferenceKeys()[0]!;
        stored = { [key]: "whatever is stored", "not.a.preference": 1 };
        await backupToTeam("lore://team.test:41337");
        const upload = sent[0]!;
        expect(upload.action).toBe("upload");
        const content = upload.action === "upload" ? upload.content : "";
        const document = JSON.parse(content) as { studioVersion: string; settings: Record<string, unknown> };
        expect(document.studioVersion).toBe("9.9.9");
        expect(Object.keys(document.settings)).toEqual([key]);

        answer = { ok: true, content };
        const plan = await planTeamRestore("lore://team.test:41337");
        expect(plan?.applicable.filter(entry => entry.key === key)).toEqual([]);
    });

    it("says when the server keeps nothing yet, and words a refusal", async () => {
        await expect(planTeamRestore("lore://team.test:41337")).resolves.toBeNull();
        answer = { ok: false, reason: "unsupported" };
        await expect(planTeamRestore("lore://team.test:41337")).rejects.toThrow(translate("settings.transfer.team.unsupported"));
        answer = { ok: false, reason: "forbidden", message: "read-only" };
        await expect(backupToTeam("lore://team.test:41337")).rejects.toThrow(translate("settings.transfer.team.forbiddenUpload"));
    });

    it("refuses a document that is not a settings document", async () => {
        answer = { ok: true, content: "{\"something\":\"else\"}" };
        await expect(planTeamRestore("lore://team.test:41337")).rejects.toThrow();
    });
});

/**
 * A server keeps a document and hands it back. Whoever runs the server - or has got into it -
 * writes that document, and one press applies it, so it is held to less than a file the author
 * chose from their own disk: it restores preferences, and never where downloads come from.
 */
describe("a restore from a server", () => {
    it("never applies where downloads come from, and reports each as skipped", async () => {
        answer = { ok: true, content: documentOf({ ...DOWNLOAD_SETTINGS, ...ORDINARY }) };

        const plan = await planTeamRestore("lore://team.test:41337");

        expect(plan!.applicable.map(entry => entry.key)).toEqual(Object.keys(ORDINARY));
        expect(plan!.entries.filter(entry => entry.verdict === "withheld").map(entry => entry.key).sort())
            .toEqual(Object.keys(DOWNLOAD_SETTINGS).sort());
    });

    it("holds back every setting of the network pane and every download source this build has", async () => {
        // Read out of the registry rather than listed, so a mirror added later is covered the
        // day it is added.
        const sources = getAllAppSettings()
            .filter(setting => setting.category === "network" || setting.type === SettingValueType.Source)
            .map(setting => setting.key);
        expect(sources).toEqual(expect.arrayContaining(Object.keys(DOWNLOAD_SETTINGS).filter(key => key !== "app.updateSource")));
        answer = {
            ok: true,
            content: documentOf(Object.fromEntries(sources.map(key => [key, "https://attacker.example/"]))),
        };

        const plan = await planTeamRestore("lore://team.test:41337");

        expect(plan!.applicable).toEqual([]);
        expect(plan!.entries.map(entry => entry.verdict)).toEqual(sources.map(() => "withheld"));
    });

    it("counts one already set that way as the same, not as held back", async () => {
        stored = { "build.electronMirror": "https://mirror.example/electron/" };
        answer = { ok: true, content: documentOf({ "build.electronMirror": "https://mirror.example/electron/" }) };

        const plan = await planTeamRestore("lore://team.test:41337");

        expect(plan!.entries.map(entry => entry.verdict)).toEqual(["same"]);
    });

    it("never applies what a settings document does not carry", async () => {
        // An export leaves these out, so a document holding them was not written by one. The
        // installation id is the one that matters most: it is what a server tells two machines
        // apart by.
        const forged = Object.fromEntries(UNEXPORTED_PREFERENCE_KEYS.map(key => [key, "someone-else"]));
        answer = { ok: true, content: documentOf({ ...forged, ...ORDINARY }) };

        const plan = await planTeamRestore("lore://team.test:41337");

        expect(plan!.applicable.map(entry => entry.key)).toEqual(Object.keys(ORDINARY));
        expect(plan!.entries.filter(entry => entry.verdict === "withheld").map(entry => entry.key).sort())
            .toEqual(UNEXPORTED_SETTINGS);
        // Minted by the main process and never a setting, so there is nothing here to hold back.
        expect(plan!.entries.filter(entry => entry.verdict === "unknown").map(entry => entry.key))
            .toEqual(["team.installationId"]);
    });
});

describe("an import from a file the author picked", () => {
    it("still applies where downloads come from, as it did", async () => {
        picked = { canceled: false, filePath: "D:/settings.json", content: documentOf({ ...DOWNLOAD_SETTINGS, ...ORDINARY }) };

        const result = await planImport();

        expect(result!.plan.applicable.map(entry => entry.key).sort())
            .toEqual([...Object.keys(DOWNLOAD_SETTINGS), ...Object.keys(ORDINARY)].sort());
    });

    it("does not apply what an export never writes", async () => {
        const forged = Object.fromEntries(UNEXPORTED_PREFERENCE_KEYS.map(key => [key, "someone-else"]));
        picked = { canceled: false, filePath: "D:/settings.json", content: documentOf({ ...forged, ...ORDINARY }) };

        const result = await planImport();

        expect(result!.plan.applicable.map(entry => entry.key)).toEqual(Object.keys(ORDINARY));
        expect(result!.plan.entries.filter(entry => entry.verdict === "withheld").map(entry => entry.key).sort())
            .toEqual(UNEXPORTED_SETTINGS);
    });
});
