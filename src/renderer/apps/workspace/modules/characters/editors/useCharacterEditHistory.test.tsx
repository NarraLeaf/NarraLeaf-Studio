// @vitest-environment jsdom
/**
 * Undo for the character editor's own edits, over the real history and character services: every
 * edit is in exactly one step, whatever else reaches the project's stack while its run is open.
 */
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TranslationKey } from "@shared/i18n";
import { applyAutoFrames } from "@/lib/workspace/services/character/avatarAutoFrame";
import type { StoredCharacter } from "@/lib/workspace/services/character/types";
import { CharacterService } from "@/lib/workspace/services/core/CharacterService";
import { HistoryService } from "@/lib/workspace/services/history/HistoryService";
import { projectHistoryScope } from "@/lib/workspace/services/history/historyScopes";
import { Services, type WorkspaceContext } from "@/lib/workspace/services/services";
import { useCharacterEditHistory } from "./useCharacterEditHistory";

vi.mock("@/lib/app/writeFreeze", () => ({ getProjectWriteFreeze: () => null }));

const SCOPE = projectHistoryScope();
const LABEL = { key: "characters.history.autoFrameAvatars" as TranslationKey, params: { name: "Mei" } };

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

async function openEditor() {
    const history = new HistoryService();
    const service = new CharacterService();
    let nextId = 0;
    const services: Partial<Record<Services, unknown>> = {
        [Services.History]: history,
        [Services.Character]: service,
        [Services.Uuid]: { generate: () => `id-${++nextId}` },
        [Services.UI]: { showError: vi.fn() },
        [Services.ServiceAssets]: { deleteFile: vi.fn(async () => ({ ok: true })), writeRaw: vi.fn(async () => ({ ok: true })) },
        [Services.FileSystem]: { write: vi.fn(async () => ({ ok: true })) },
        [Services.Story]: { listStories: () => [] },
    };
    const context = { project: { resolve: () => "/p" }, services: { get: (id: Services) => services[id] }, commandLineRun: false } as unknown as WorkspaceContext;
    history.setContext(context);
    service.setContext(context);
    const mei = await service.createCharacter("Mei");
    const appearance = mei.profile.appearance;
    const pose = appearance.createPose("idle")!;
    appearance.setPoseAsset(pose.id, "old-art");
    appearance.setAvatar(pose.id, { baked: "h-old" });
    const editor = renderHook(() => useCharacterEditHistory(context, mei));
    history.clearScope(SCOPE);
    return {
        history,
        service,
        mei,
        appearance,
        pose,
        editor,
        undo: async () => { history.undo(SCOPE); await history.settled(); },
        redo: async () => { history.redo(SCOPE); await history.settled(); },
        steps: () => history.describe().find(stack => stack.scopeId === SCOPE)?.undo ?? 0,
        art: () => appearance.getPose(pose.id)?.assetId,
        framed: () => Boolean(appearance.getPose(pose.id)?.portrait),
        /** The framing found for a picture; `follows` is the run after an art edit, without it the button. */
        frame: (follows = false) => service.commitCharacterRecord(applyAutoFrames(mei, new Map([
            [pose.id, { selection: { poseId: pose.id }, crop: { x: 0, y: 0, w: 0.2, h: 0.2 } }],
        ])) as StoredCharacter, LABEL, follows
            ? before => before.profile.appearance.getPose(pose.id)?.assetId !== appearance.getPose(pose.id)?.assetId
            : undefined),
    };
}

describe("the character editor's undo", () => {
    it.each([100, 900, 20_000])("takes a new picture and the framing found for it %i ms later as one step", async delay => {
        const e = await openEditor();
        e.mei.profile.setColor("#112233");
        vi.advanceTimersByTime(2000);
        e.appearance.setPoseAsset(e.pose.id, "new-art");
        vi.advanceTimersByTime(delay);
        e.frame(true);
        e.appearance.setAvatar(e.pose.id, { baked: "h-new" });
        vi.advanceTimersByTime(2000);
        expect(e.steps()).toBe(2);
        expect(e.history.peekUndo(SCOPE)?.key).toBe("characters.history.editCharacter");
        await e.undo();
        expect([e.art(), e.framed()]).toEqual(["old-art", false]);
        await e.redo();
        expect([e.art(), e.framed()]).toEqual(["new-art", true]);
        await e.undo();
        await e.undo();
        expect(e.steps()).toBe(0);
    });

    it("keeps the framing apart from an edit made after the picture", async () => {
        const e = await openEditor();
        e.appearance.setPoseAsset(e.pose.id, "new-art");
        vi.advanceTimersByTime(2000);
        e.mei.profile.setColor("#112233");
        vi.advanceTimersByTime(2000);
        e.frame(true);
        expect(e.steps()).toBe(3);
        await e.undo();
        expect([e.art(), e.framed(), e.mei.profile.getColor()]).toEqual(["new-art", false, "#112233"]);
    });

    it.each([100, 900])("keeps an art change in a step of its own when the author frames it %i ms later", async delay => {
        const e = await openEditor();
        e.appearance.setPoseAsset(e.pose.id, "new-art");
        vi.advanceTimersByTime(delay);
        e.frame();
        vi.advanceTimersByTime(2000);
        expect(e.steps()).toBe(2);
        await e.undo();
        expect([e.art(), e.framed()]).toEqual(["new-art", false]);
        await e.undo();
        expect([e.art(), e.framed()]).toEqual(["old-art", false]);
        await e.redo();
        await e.redo();
        expect([e.art(), e.framed()]).toEqual(["new-art", true]);
    });

    it("keeps an edit when a step on another stack is recorded meanwhile", async () => {
        const e = await openEditor();
        e.appearance.setPoseAsset(e.pose.id, "new-art");
        e.history.pushCommand("blueprint:other", { label: LABEL, undo: () => undefined, redo: () => undefined });
        vi.advanceTimersByTime(2000);
        await e.undo();
        expect(e.art()).toBe("old-art");
    });

    it("takes back the edit just made when undo is pressed before the run went quiet", async () => {
        const e = await openEditor();
        e.appearance.setPoseAsset(e.pose.id, "second-art");
        vi.advanceTimersByTime(2000);
        e.appearance.setPoseAsset(e.pose.id, "third-art");
        expect(e.history.canUndo(SCOPE)).toBe(true);
        await e.undo();
        expect(e.art()).toBe("second-art");
        await e.redo();
        expect(e.art()).toBe("third-art");
    });

    it("leaves no step for a bake, so undo acts on the edit and redo survives the bake after it", async () => {
        const e = await openEditor();
        e.appearance.setPoseAsset(e.pose.id, "new-art");
        vi.advanceTimersByTime(800);
        e.appearance.setAvatar(e.pose.id, { baked: "h-new" });
        vi.advanceTimersByTime(2000);
        expect(e.steps()).toBe(1);
        await e.undo();
        expect(e.art()).toBe("old-art");
        e.appearance.setAvatar(e.pose.id, { baked: "h-old" });
        vi.advanceTimersByTime(2000);
        expect(e.history.canRedo(SCOPE)).toBe(true);
        await e.redo();
        expect(e.art()).toBe("new-art");
    });

    it("does not record a rename twice, or a step the editor's setters and a gesture share", async () => {
        const e = await openEditor();
        await e.service.renameCharacter(e.mei.profile.getId(), "Mei Lin");
        vi.advanceTimersByTime(2000);
        expect(e.steps()).toBe(1);

        const before = structuredClone(e.mei.toJSON()) as StoredCharacter;
        e.appearance.addPoses([{ name: "smile", assetId: "smile-art" }]);
        e.service.recordCharacterEdit(e.mei.profile.getId(), before, LABEL);
        vi.advanceTimersByTime(2000);
        expect(e.steps()).toBe(2);
    });

    it("gives a group's deletion one step, with an open edit under it", async () => {
        const e = await openEditor();
        const group = await e.service.createGroup("Cast");
        e.service.assignCharacterToGroup(e.mei.profile.getId(), group.id);
        vi.advanceTimersByTime(2000);
        const start = e.steps();
        e.appearance.setPoseAsset(e.pose.id, "new-art");
        await e.service.deleteGroup(group.id);
        vi.advanceTimersByTime(2000);
        expect(e.steps()).toBe(start + 2);
        await e.undo();
        expect([e.art(), e.mei.profile.getGroupId()]).toEqual(["new-art", group.id]);
        await e.undo();
        expect(e.art()).toBe("old-art");
    });
});
