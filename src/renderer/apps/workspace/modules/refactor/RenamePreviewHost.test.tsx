// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStoryExpressionScope, parseStoryExpression } from "@shared/utils/storyExpressionParser";
import type { ResolvedRename } from "@/lib/workspace/services/refactor/resolveRename";
import { requestNamedRename } from "./renameRequests";
import { RenamePreviewHost } from "./RenamePreviewHost";

/**
 * A name typed into a name box: written there and then when nothing else spells it, previewed with
 * the new name filled in when a condition does - writing it alone would leave the condition reading a
 * variable that no longer exists.
 */

const { resolve } = vi.hoisted(() => ({ resolve: vi.fn() }));

vi.mock("@/apps/workspace/context", () => ({
    useWorkspace: () => ({ context: { services: { get: () => ({ register: () => () => {} }) } }, isInitialized: true }),
}));
vi.mock("@/lib/workspace/services/refactor/resolveRename", async original => ({
    ...await original<typeof import("@/lib/workspace/services/refactor/resolveRename")>(),
    resolveRenameRequest: resolve,
}));

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

const REF = { scope: "persistent" as const, variableId: "v1" };
const SCOPE = createStoryExpressionScope([{ name: "clears", ref: REF }], { scenes: [] });

function resolved(withCondition: boolean): ResolvedRename {
    const block = {
        id: "row",
        kind: "control",
        parentId: null,
        childrenIds: [],
        payload: {
            control: "conditionBranch",
            branch: "if",
            condition: { kind: "expression", expression: parseStoryExpression("clears > 1", SCOPE).expression },
        },
    };
    const scene = { id: "scene", name: "Hall", rootBlockIds: withCondition ? ["row"] : [], blocks: withCondition ? { row: block } : {} };
    return {
        subject: { kind: "variable", ref: REF, name: "clears", declaration: { source: "registry", entryId: "v1" } },
        stories: [{ id: "story", name: "Main", document: { id: "story", chapters: [{ id: "chapter", name: "One", sceneIds: ["scene"] }], scenes: { scene } } }],
        registry: [{ id: "v1", scope: "persistent", name: "clears", storageKey: "clears", valueType: "number", defaultValue: 0 }],
        blueprints: null,
        taken: [],
    } as unknown as ResolvedRename;
}

async function rename(answer: ResolvedRename): Promise<() => void> {
    resolve.mockResolvedValue(answer);
    const plainly = vi.fn();
    render(<RenamePreviewHost />);
    await act(async () => {
        requestNamedRename({ kind: "variable", ref: REF }, "runs", plainly);
    });
    return plainly;
}

describe("a rename from a name box", () => {
    it("writes the name at once when nothing else spells it", async () => {
        const plainly = await rename(resolved(false));
        expect(plainly).toHaveBeenCalledOnce();
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("opens the preview with the new name when a condition spells the old one", async () => {
        const plainly = await rename(resolved(true));
        expect(plainly).not.toHaveBeenCalled();
        expect(screen.getByRole("dialog").textContent).toContain("runs > 1");
        expect(screen.getByDisplayValue("runs")).toBeTruthy();
    });

    it("writes the name itself where no preview is mounted", () => {
        const plainly = vi.fn();
        requestNamedRename({ kind: "variable", ref: REF }, "runs", plainly);
        expect(plainly).toHaveBeenCalledOnce();
    });
});
