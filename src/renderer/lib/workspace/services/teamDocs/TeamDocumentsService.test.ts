import { describe, expect, it, vi } from "vitest";
import type { WorkspaceFreezeReason } from "../core/WorkspaceFreezeService";
import { Services, type WorkspaceContext } from "../services";
import { TeamDocumentsService } from "./TeamDocumentsService";
import type { TeamDocSync } from "./teamDocSync";

vi.mock("@/lib/app/bridge", () => ({ getInterface: () => ({}) }));

describe("looking at a past version", () => {
    /**
     * A workspace whose editors hold one text: the present's, or a version's while one is shown.
     * Leaving a version re-reads the present from disk, which takes until `reread` is called.
     */
    function workspace() {
        const disk = "present";
        const world = { held: disk, log: [] as string[] };
        let reason: WorkspaceFreezeReason | null = null;
        let reload: Promise<void> | null = null;
        let reread!: () => void;
        const watchers = new Set<(reason: WorkspaceFreezeReason | null) => void>();
        const freeze = {
            getReason: () => reason,
            onChanged: (watch: (reason: WorkspaceFreezeReason | null) => void) => {
                watchers.add(watch);
                return () => watchers.delete(watch);
            },
            showRevision: async () => {
                reason = { kind: "revision", revision: "r1" } as WorkspaceFreezeReason;
                world.held = "past";
            },
            thaw: () => {
                reason = null;
                reload = new Promise<void>(resolve => (reread = resolve)).then(() => {
                    world.held = disk;
                    world.log.push("read the present again");
                    reload = null;
                });
                for (const watch of watchers) watch(null);
            },
            freeze: async () => undefined,
        };
        const services = {
            get: (id: Services) => {
                if (id === Services.WorkspaceFreeze) return freeze;
                if (id === Services.WorkspaceReload) return { whenIdle: async () => { while (reload !== null) await reload; } };
                if (id === Services.FileSystem) return {};
                throw new Error(`No service ${id}`);
            },
        };
        const ctx = { project: { getConfig: () => ({ projectPath: "/project" }), resolve: (...parts: string[]) => parts.join("/") }, services } as unknown as WorkspaceContext;
        const sync = {
            readVersion: async () => new Map([["editor/ui.json", "past"]]),
            holdEffects: (hold: boolean) => {
                world.log.push(hold ? "held" : `applied over the ${world.held}`);
            },
            getView: () => ({ mayEdit: true }),
        } as unknown as TeamDocSync;
        const service = new TeamDocumentsService();
        Object.assign(service, { ctx, sync });
        return { world, service, freeze, reread: () => reread() };
    }

    it("applies teammates' held edits only once the editors hold the present again", async () => {
        const { world, service, reread } = workspace();
        expect(await service.previewVersion("r1")).toBe(true);

        const ending = service.endPreview();
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(world.log).toEqual(["held"]);
        reread();
        await ending;

        expect(world.log).toEqual(["held", "read the present again", "applied over the present"]);
        expect(service.getPreviewing()).toBeNull();
    });

    it("lets them go once however often leaving is asked for", async () => {
        const { world, service, reread } = workspace();
        await service.previewVersion("r1");
        const both = Promise.all([service.endPreview(), service.endPreview()]);
        await new Promise(resolve => setTimeout(resolve, 0));
        reread();
        await both;
        expect(world.log.filter(line => line.startsWith("applied"))).toEqual(["applied over the present"]);
    });

    it("goes on holding them while the view could not be left", async () => {
        const { world, service, freeze } = workspace();
        await service.previewVersion("r1");
        freeze.thaw = () => undefined;
        await service.endPreview();
        expect(world.log).toEqual(["held"]);
        expect(service.getPreviewing()).toBe("r1");
    });
});
