import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TeamTransferOutcome, TeamTransferRequest, TeamTransferView } from "@shared/types/teamTransfer";
import { BaseFileSystemService } from "../core/FileSystem";
import type { WorkspaceContext } from "../services";
import { createTeamFilePorts, resumeTeamTransfers } from "./teamFilePorts";

/** The main process's end of a transfer, in miniature: what is moving, and what was asked. */
const main = vi.hoisted(() => ({
    asked: [] as TeamTransferRequest[],
    transfers: [] as TeamTransferView[],
    offers: true,
    answers: true,
}));
vi.mock("@/lib/app/bridge", () => ({
    getInterface: () => ({
        team: {
            transfer: async (request: TeamTransferRequest): Promise<{ success: true; data: TeamTransferOutcome } | { success: false; error: string }> => {
                main.asked.push(request);
                if (!main.answers) return { success: false, error: "gone" };
                if (request.action === "status") return { success: true, data: { ok: true, kind: "transfers", transfers: main.transfers } };
                if (request.action === "offer") {
                    return main.offers
                        ? { success: true, data: { ok: true, kind: "offered", size: 3, digest: "abc" } }
                        : { success: true, data: { ok: false, problem: { kind: "quota", limit: 1 } } };
                }
                return { success: true, data: { ok: true, kind: "accepted" } };
            },
        },
    }),
}));

const TARGET = { remoteOrigin: "local", project: "project" };
const ctx = { project: { getConfig: () => ({ projectPath: "/project" }) } } as unknown as WorkspaceContext;
const moving = (transferId: string, state: TeamTransferView["state"]): TeamTransferView =>
    ({ transferId, label: "a file", direction: "out", bytes: 0, total: 3, state });

/** The project's scratch files, by path. */
const disk = new Set<string>();

beforeEach(() => {
    vi.useFakeTimers();
    main.asked.length = 0;
    main.transfers = [];
    main.offers = true;
    main.answers = true;
    disk.clear();
    vi.spyOn(BaseFileSystemService, "createDir").mockResolvedValue({ ok: true, data: undefined } as never);
    vi.spyOn(BaseFileSystemService, "writeRaw").mockImplementation(async path => {
        disk.add(path);
        return { ok: true, data: undefined } as never;
    });
    vi.spyOn(BaseFileSystemService, "deleteFile").mockImplementation(async path => {
        disk.delete(path);
        return { ok: true, data: undefined } as never;
    });
    vi.spyOn(BaseFileSystemService, "list").mockImplementation(async directory => ({
        ok: true,
        data: [...disk].filter(path => path.startsWith(`${directory}/`)).map(path => {
            const fileName = path.slice(directory.length + 1);
            return { name: fileName, ext: null, type: "file", fileName } as const;
        }),
    }) as never);
});
afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe("a file carried through the project's scratch folder", () => {
    it("is offered under its own transfer id, and its copy goes once every byte is up", async () => {
        const offered = await createTeamFilePorts(ctx, TARGET).offer("editor/big.json", new Uint8Array(3));
        const id = offered!.transferId;
        expect(main.asked[0]).toMatchObject({ action: "offer", transferId: id, source: `/project/.nlstudio/team/outbox/${id}` });

        main.transfers = [moving(id, "moving")];
        await vi.advanceTimersByTimeAsync(10_000);
        expect([...disk]).toEqual([`/project/.nlstudio/team/outbox/${id}`]);

        main.transfers = [moving(id, "done")];
        await vi.advanceTimersByTimeAsync(10_000);
        expect([...disk]).toEqual([]);
        expect(vi.getTimerCount()).toBe(0);
    });

    it("leaves no copy behind when the server would not take it", async () => {
        main.offers = false;
        expect(await createTeamFilePorts(ctx, TARGET).offer("editor/big.json", new Uint8Array(3))).toBeNull();
        expect([...disk]).toEqual([]);
    });

    it("goes on being sent when the project opens again, and only what nothing carries is cleared", async () => {
        disk.add("/project/.nlstudio/team/outbox/half-sent");
        disk.add("/project/.nlstudio/team/outbox/sent");
        disk.add("/project/.nlstudio/team/outbox/forgotten");
        main.transfers = [moving("half-sent", "waiting"), moving("sent", "done")];

        await resumeTeamTransfers(ctx, TARGET);

        expect([...disk]).toEqual(["/project/.nlstudio/team/outbox/half-sent"]);
        expect(main.asked.at(-1)).toEqual({ action: "resume", ...TARGET });
    });

    it("clears nothing while nobody can say what is still being carried", async () => {
        disk.add("/project/.nlstudio/team/outbox/half-sent");
        main.answers = false;
        await resumeTeamTransfers(ctx, TARGET);
        expect([...disk]).toEqual(["/project/.nlstudio/team/outbox/half-sent"]);
    });
});
