// @vitest-environment jsdom
/**
 * The field is not the only writer of the entrance defaults: adding a picture refits them, and undo
 * restores them. It has to show what the character holds, not what it held when the field mounted.
 */
import { act, cleanup, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { StoryTransformProps } from "@shared/types/story";
import { Character } from "@/lib/workspace/services/character/Character";
import { CharacterProfile } from "@/lib/workspace/services/character/CharacterProfile";
import type { CharacterEditorContext } from "../schemas/characterSchema";
import { CharacterEntranceField } from "./CharacterEntranceField";

vi.mock("@/lib/i18n", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    useTranslation: () => ({ t: (key: string) => key, locale: "en" }),
}));

vi.mock("@/apps/workspace/context", () => ({
    useWorkspace: () => ({ context: null, isInitialized: false }),
}));

vi.mock("@/lib/workspace/hooks/useCompositedSprite", () => ({
    useCompositedSprite: () => ({ url: null, size: null }),
}));

vi.mock("@/apps/workspace/modules/story-motion/StoryMotionEditorTab", () => ({
    resolveStoryMotionStageSize: () => ({ width: 1920, height: 1080 }),
}));

vi.mock("@/apps/workspace/modules/story/scene-editor/TransformChannelEditor", () => ({
    TransformChannelEditor: ({ value }: { value: { to: StoryTransformProps } }) => <output>{String(value.to.zoom)}</output>,
}));

vi.mock("./CharacterEntrancePreview", () => ({
    SPRITE_COMPOSITE_PX: 512,
    CharacterEntrancePreview: ({ value }: { value?: StoryTransformProps }) => <div data-testid="preview">{String(value?.zoom)}</div>,
}));

afterEach(cleanup);

function characterAt(id: string, zoom: number): Character {
    const made = Character.fromJSON({ profile: CharacterProfile.create(id, id, "preset").toJSON() });
    made.profile.setEntranceTransform({ zoom });
    return made;
}

const field = (character: Character) => (
    <CharacterEntranceField data={{ character } as unknown as CharacterEditorContext} onChange={() => undefined} />
);

it("shows defaults written from elsewhere while it is open", () => {
    const mio = characterAt("mio", 0.668);
    render(field(mio));
    act(() => mio.profile.setEntranceTransform({ zoom: 0.624 }));
    expect(screen.getByRole("status").textContent).toBe("0.624");
    expect(screen.getByTestId("preview").textContent).toBe("0.624");
});

it("shows defaults written while another character was selected", () => {
    const mio = characterAt("mio", 0.668);
    const aoi = characterAt("aoi", 1.5);
    const view = render(field(mio));
    view.rerender(field(aoi));
    mio.profile.setEntranceTransform({ zoom: 0.624 });
    view.rerender(field(mio));
    expect(screen.getByRole("status").textContent).toBe("0.624");
});
