// @vitest-environment jsdom
import { act } from "react";
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { setHeldAssets } from "@/lib/workspace/services/teamDocs/teamHeldAssets";

import { EditedAsset } from "./editedAsset";
import { useFreezeGuard } from "./freezeGuard";

vi.mock("../../hooks/useWorkspaceFrozen", () => ({ useWorkspaceFreeze: () => null }));
vi.mock("../../modules/agent/useAgentEditorLocks", () => ({ useAgentEditorLocks: () => null, agentLockBlocking: () => null }));

afterEach(() => act(() => setHeldAssets(new Map())));

describe("an asset a teammate has locked", () => {
    it("switches off the controls that edit it, and says who has it", () => {
        const { result } = renderHook(() => useFreezeGuard("assets/data.json"), {
            wrapper: ({ children }) => <EditedAsset assetId="a1">{children}</EditedAsset>,
        });
        expect(result.current.frozen).toBe(false);
        act(() => setHeldAssets(new Map([["a1", { name: "Bob Lin", until: 1_000 }]])));
        expect(result.current.frozen).toBe(true);
        expect(result.current.reason).toContain("Bob Lin");
        act(() => setHeldAssets(new Map()));
        expect(result.current.frozen).toBe(false);
    });

    it("leaves every other asset, and what edits no asset, alone", () => {
        act(() => setHeldAssets(new Map([["a1", { name: "Bob Lin", until: 1_000 }]])));
        const other = renderHook(() => useFreezeGuard("assets/data.json"), {
            wrapper: ({ children }) => <EditedAsset assetId="a2">{children}</EditedAsset>,
        });
        const none = renderHook(() => useFreezeGuard("assets/data.json"));
        expect(other.result.current.frozen).toBe(false);
        expect(none.result.current.frozen).toBe(false);
    });
});
