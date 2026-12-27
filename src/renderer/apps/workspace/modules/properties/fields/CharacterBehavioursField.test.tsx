// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Character } from "@/lib/workspace/services/character/Character";
import { CharacterProfile } from "@/lib/workspace/services/character/CharacterProfile";
import { Services } from "@/lib/workspace/services/services";
import type { CharacterEditorContext } from "../schemas/characterSchema";
import { CharacterBehavioursField } from "./CharacterBehavioursField";

/**
 * The behaviours a character carries: rows are written one after another without going back to the
 * pointer, and applying a preset to the whole cast says what it did - the panel shows one of them.
 */

const { characters, commitCharacterRecords, info, workspace } = vi.hoisted(() => {
    const characters: unknown[] = [];
    const commitCharacterRecords = vi.fn(() => 2);
    const info = vi.fn();
    const services: Record<string, unknown> = {
        character: { subscribe: () => () => {}, listCharacter: () => characters, commitCharacterRecords },
        ui: { notifications: { info } },
    };
    return { characters, commitCharacterRecords, info, workspace: { services: { get: (id: string) => services[id] ?? null } } };
});

vi.mock("@/apps/workspace/context", () => ({
    useWorkspace: () => ({ context: workspace, isInitialized: true }),
    useOptionalWorkspace: () => null,
}));
vi.mock("@/lib/story/useProjectAudioTracks", () => ({ useProjectAudioTracks: () => [] }));
vi.mock("@/apps/workspace/modules/blueprint-lite/hooks/useBlueprintDocumentRevision", () => ({ useBlueprintDocumentRevision: () => 0 }));
vi.mock("@/lib/app/bridge", () => ({
    getInterface: () => ({
        app: {
            state: {
                getGlobalState: async () => ({ success: true, data: { value: undefined } }),
                setGlobalState: async () => ({ success: true, data: undefined }),
                onGlobalStateChanged: () => ({ cancel: () => {} }),
            },
        },
    }),
}));

beforeAll(() => {
    expect([Services.Character, Services.UI]).toEqual(["character", "ui"]);
});
afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

function mount() {
    const alice = Character.fromJSON({ profile: CharacterProfile.create("char-alice", "Alice").toJSON() });
    characters.splice(0, characters.length, alice);
    alice.profile.setBehaviours({ startSpeaking: [] });
    const data = { character: alice, thumbnailUrl: null, poses: [] } as CharacterEditorContext;
    const view = render(<CharacterBehavioursField data={data} onChange={async () => {}} />);
    return { alice, view };
}

describe("CharacterBehavioursField", () => {
    it("opens the next line after Enter, and none after the field is left", () => {
        const { alice, view } = mount();
        fireEvent.click(view.getByText("Add command…"));
        const field = () => view.container.querySelector("textarea");
        const write = (line: string) => fireEvent.change(field()!, { target: { value: line } });

        write("/front Alice ");
        fireEvent.keyDown(field()!, { key: "Enter" });
        expect(alice.profile.getBehaviours()?.startSpeaking).toHaveLength(1);
        expect(field()?.value).toMatch(/^[/@]$/);

        write("");
        fireEvent.blur(field()!);
        expect(field()).toBeNull();
    });

    it("says how many characters a preset landed on, and that it changed none", () => {
        const { view } = mount();
        const applyToAll = () => {
            fireEvent.click(view.getByText("Apply preset"));
            fireEvent.mouseEnter(view.getByText("Apply to all characters"));
            fireEvent.click(view.getAllByText("Dim when not speaking").at(-1)!);
        };
        applyToAll();
        expect(commitCharacterRecords).toHaveBeenCalledOnce();
        expect(info).toHaveBeenLastCalledWith("Applied \"Dim when not speaking\" to 2 characters");

        commitCharacterRecords.mockReturnValueOnce(0);
        applyToAll();
        expect(info).toHaveBeenLastCalledWith("Every character already has \"Dim when not speaking\"");
    });
});
