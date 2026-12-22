/**
 * What the story compiler is handed when it runs over a produced package instead of a running game.
 *
 * Two build passes do that - the shipped-content audit and the save-anchor comparison - and both
 * read the same fields off the same pack. They used to write the input out separately, each behind a
 * cast, and the copies drifted: the audit learned that the compiler wants a voice bundle that can say
 * which language is playing and the comparison did not, so the comparison threw on every project
 * with any voice set up. One builder, with no cast, so the next thing the compiler comes to need is
 * a type error here rather than a check that quietly stops working.
 */

import type { compileStudioStoryToNlr } from "@/lib/ui-editor/runtime/game/storyCompiler";
import type { GameRuntimePackV1 } from "@shared/types/gameRuntime";
import type { StoryDocument } from "@shared/types/story";
import { listScenesInDocumentOrder } from "@shared/types/story";

type StoryCompileInput = Parameters<typeof compileStudioStoryToNlr>[0];

/**
 * The compile input for one story of a package, or null for a story with no scene to start from.
 *
 * The compiler visits every scene whatever scene it is told to start at, so which one this picks
 * decides nothing; it only has to exist.
 *
 * `locale` answers both questions a pack's data cannot: the language the text is read in and the
 * language the voices speak. In a running game each is the player's own setting; a pass over the
 * package has no player, so it says.
 */
export function packStoryCompileInput(
    pack: GameRuntimePackV1,
    document: StoryDocument,
    options: {
        locale: string;
        resolveAssetUrl: NonNullable<StoryCompileInput["resolveAssetUrl"]>;
    },
): StoryCompileInput | null {
    const sceneId = pickEntryScene(document);
    if (!sceneId) {
        return null;
    }
    const { bundle } = pack;
    const library = bundle.storyLibrary;
    return {
        document,
        sceneId,
        characters: library?.characters,
        animations: library?.animations,
        blueprintDocument: bundle.ui.localBlueprints,
        persistentVariables: bundle.ui.persistentVariables,
        savedVariables: bundle.ui.savedVariables,
        localization: bundle.localization
            ? { ...bundle.localization, getLocale: () => options.locale }
            : undefined,
        voice: bundle.voice
            ? { ...bundle.voice, getVoiceLocale: () => options.locale }
            : undefined,
        audioClips: bundle.audio?.clips,
        audioTracks: bundle.audio?.tracks,
        resolveAssetUrl: options.resolveAssetUrl,
    };
}

function pickEntryScene(document: StoryDocument): string | null {
    const entry = document.entrySceneId;
    if (entry && document.scenes?.[entry]) {
        return entry;
    }
    return listScenesInDocumentOrder(document)[0]?.id ?? null;
}
