import { indexStoryVoiceUnits, type StoryVoiceIndex } from "./storyVoiceIndex";
import { INLINE_IMAGE_RENDERER_ID, type InlineImageRenderData } from "./inlineImageWord";
import { canPlaceBlockUnder } from "@shared/story/storyModel";
import { restoreJumpChildren } from "@shared/story/normalizeStoryDocument";
import { storyTextOutlineFilter } from "@shared/story/textOutline";
import { foldInlineFades, inlineFadesAtBlockStart } from "@shared/story/inlineExpressionFade";
import {
    BlurDissolve,
    Character,
    Condition,
    Control,
    Darkness,
    Exposure,
    DevTools,
    Dissolve,
    FadeIn,
    Image,
    Lambda,
    Layer,
    Mask,
    Menu,
    Narrator,
    Pause,
    Persistent,
    Puppet,
    Push,
    Reveal,
    RuleReveal,
    Scene,
    Script,
    Sentence,
    Sound,
    Story,
    Text,
    TextEvent,
    ThroughColor,
    Transform,
    Vfx,
    Video,
    Word,
} from "narraleaf-react";
import type { MaskPattern } from "narraleaf-react";
import { resolveBrandColorValue } from "@shared/brand/brandRegistry";
import { weatherRefIdentity } from "@shared/weather/bakeKey";
import type { WeatherSeedRef } from "@shared/weather/model";
import type { CharacterAppearanceSummary, DevModeCharacterSummary } from "@shared/types/devMode";
import type { DialogAvatarResolverContext } from "narraleaf-react";
import { resolvePoseEntry, resolveTagSelection } from "@shared/utils/characterVariant";
import { parseStoryEasing } from "@shared/utils/storyEasing";
import { storyMarksToWordConfig } from "@shared/utils/storyTextMarks";
import {
    clampInlineImageHeight,
    cleanStoryInlineImage,
    STORY_INLINE_IMAGE_DEFAULT_HEIGHT_EM,
    STORY_INLINE_IMAGE_WORD_TEXT,
} from "@shared/utils/storyInlineImage";
import {
    characterAvatarKeyFromTags,
    resolveCharacterAvatarReference,
    resolveDefaultCharacterAvatarReference,
    resolveOffStageCharacterAvatarReference,
} from "@shared/utils/characterAvatar";
import type {
    StoryActionableKind,
    StoryActionableTargetRef,
    StoryActionPayload,
    StoryAnimationAsset,
    StoryAnimationKeyframe,
    StoryAnimationSequence,
    StoryAnimationTimeline,
    StoryAnimationTrack,
    StoryAnimationTrackProperty,
    StoryBlock,
    StoryBlockId,
    StoryCharacterTagSelection,
    StoryConditionRef,
    StoryControlPayload,
    StoryDisplayableTargetRef,
    StoryDocument,
    StoryEndingPage,
    StoryExpr,
    StoryExpression,
    StoryInlineEvent,
    StoryInlineImage,
    StoryInterpolationRef,
    StoryLayerRef,
    StoryRichRun,
    StoryLiteralValue,
    StoryScene,
    StorySceneId,
    StorySavedVariableDefinition,
    StorySceneVariableDefinition,
    StoryTextMarks,
    StoryTextSegment,
    StoryTransitionRef,
    StoryTransformSequenceProps,
    StoryTransformProps,
    StoryTransformRef,
    StoryVariableRef,
    StoryVariableValueType,
} from "@shared/types/story";
import {
    BGM_STAGE_OBJECT_NAME,
    actionableStageRefName,
    collectStoryExpressionInvocations,
    collectStoryExpressionVariables,
    declaresStageObject,
    displayableStageRefName,
    groupSameMotionTarget,
    duplicateSceneLabels,
    isStoryExpressionEvaluable,
    storyVisitedRefId,
    layerActionTargetRef,
    listScenesInDocumentOrder,
    sceneLabelNames,
    sceneRuntimeName,
    resolveDisplayableTargetRef,
    resolveStoryLayerRef,
    revealCreates,
    sceneLayerFollow,
    sceneLayerStack,
    sceneLayerZIndex,
    sceneVariableDefs,
    soundStageObjectName,
    storyPersistentDefs,
    storyTransitionKindOf,
    storyVariableRefKey,
    videoLeaveFadeMs,
    videoPlayWaits,
} from "@shared/types/story";
import type { StoryExpressionEnv } from "@shared/utils/storyExpressionEval";
import { compareStoryCondition, evaluateStoryExpression, isTruthy, strictEquals, toDisplayString } from "@shared/utils/storyExpressionEval";
import type { BlueprintDocument } from "@shared/types/blueprint/document";
import type { PersistentVariableRuntimeTable, SavedVariableRuntimeTable } from "@shared/types/variables/registry";
import {
    buildMergedPersistentView,
    mergedPersistentStorageKeys,
    type MergedPersistentView,
} from "@shared/variables/mergedPersistentView";
import type { GameLocalizationBundle } from "@shared/types/localization";
import { resolveLocaleChain } from "@shared/types/localization";
import type { GameVoiceBundle } from "@shared/types/voice";
import type { AudioClipRegion } from "@shared/types/audio";
import { clipSoundConfig, clipVolume } from "@shared/types/audio";
import type { AudioTrackChannel, AudioTrackPlayback, ProjectAudioTrack } from "@shared/types/audioTrack";
import {
    AUDIO_TRACK_CHANNELS,
    AUDIO_TRACK_ID_VOICE,
    BUILTIN_AUDIO_TRACKS,
    audioTrackDisplayName,
    resolveAudioTrack,
    resolveAudioTrackChain,
    resolveAudioTrackPlayback,
} from "@shared/types/audioTrack";
import { parseTranslatedRuns } from "@shared/utils/localizationText";
import { resolveStoryAssetVariant, resolveStoryGroupRunMode, type StoryAssetVariants } from "@shared/types/story";
import { isStoryInputWaitPayload, resolveStoryRumble, type StoryInputActionPayload } from "@shared/types/story";
import type { StoryInputHost } from "@/lib/ui-editor/runtime/input/storyInputHost";
import { coerceStoryPageResult, type StoryPageHost } from "./storyPageRow";
import {
    composeStoryFilter,
    isEmptyStoryTransformProps,
    splitStoryTransformChange,
    foldStoryTransformLook,
    storyTransformPropsConflicts,
    storyTransformPropsToNlr,
} from "@shared/story/transformProps";
import { withCharacterEntranceDefaults } from "@shared/story/characterEntrance";
import {
    behaviourRowOverridden,
    characterBehaviourPresenceChange,
    characterBehaviourStageNames,
    handWrittenChannelsBeforeLine,
    hasCharacterBehaviourRows,
    speakingRowSkipsBehaviours,
    speakingRowSpeaker,
    storyRowStageChannels,
    type CharacterBehaviourEvent,
    type CharacterBehaviours,
} from "@shared/story/characterBehaviours";
import { CUSTOM_COMMAND_ROW_SEPARATOR } from "@shared/story/customCommands";
import {
    boolProp,
    characterStageName,
    getCharacterStageObjectName,
    getInlineTransformProps as getInlineTransformPropsShared,
    getPresetPosition,
    injectVisibilityDefault,
    normalizeObjectName,
    numberProp,
    stringProp,
    timelineToNlrTransformSequences,
    toNlrTransformSequence,
} from "./storyTransformProps";
// The look library sits beside the command spec and the inspector that pick from it; the compile is
// its third reader rather than its owner, which is the same relation `storyReplace` already has with
// the scene editor's find/replace model.
import { resolveStoryCameraLook, resolveStoryCameraLookOscillation, storyCameraLookTweens } from "@/lib/ui-editor/runtime/game/cameraLookPresets";
import { neutralStoryCameraLensProps, resolveStoryCameraLensSteps } from "@/lib/ui-editor/runtime/game/cameraLensPresets";
import type {
    StageSnapshotDisplayable,
    StageSnapshotEffects,
    StageSnapshotMusic,
    StageSnapshotRename,
    StageSnapshotSound,
    StageSnapshotSoundState,
    StoryStageSnapshot,
} from "./storyStageSnapshot";
import { collectSavedVariableView, savedVariableDefsFromView } from "./storyStageSnapshot";
import {
    collectStoryPlaybackPlan,
    groupPlaybackStepsByNvl,
    type StoryPlaybackPlan,
    type StoryPlaybackStop,
} from "./storyPlaybackWalk";
import type { ScriptCtx } from "narraleaf-react";
import {
    compileStoryActionBlueprintToScript,
    collectSceneStoryActionFns,
    evaluateStoryActionBlueprintValueSync,
    type CompileStoryActionScriptInput,
    type StoryActionFnCatalog,
    type StoryDevtoolsBridge,
} from "./storyActionBlueprint";
import {
    getStoryCompilePasses,
    type CompileBlockView,
    type EngineAction,
    type RuntimeFlag,
    type SceneCompileContext as PluginSceneCompileContext,
    type StageImage,
} from "./storyCompilePass";
import { getStoryPluginAction } from "./storyPluginActions";
import { createStoryAwaitedAction } from "./storyAwaitedAction";
import { waitForPuppetModel } from "./puppetEntranceWait";
import {
    createStoryVisitedPersistent,
    isStoryVisited,
    markStoryVisitedStatement,
    STORY_VISITED_OPTIONS_KEY,
    STORY_VISITED_SCENES_KEY,
    type StoryVisitedContent,
} from "./storyVisited";
// Every diagnostic is worded here, in the language of the window the compile runs in: Studio's own
// language in Dev Mode and the scene preview, the shell's in a packaged game (the runtime bundle
// aliases this module to its shim, which speaks the game's language). An author reads these in the Issues panel, so they are never the
// compiler's own English and never carry an id.
import { translate } from "@/lib/i18n";
import type { InterpolationParams, LocaleCode, TranslationKey } from "@shared/i18n";
import { playerWordsLocale, translatePlayerWords } from "@/lib/ui-editor/runtime/localization/playerWords";
import { authoredNameOrNull } from "@shared/utils/generatedId";
import { classifyAssetFailure } from "../assetResolution";
import { sceneMusicElementId, STORY_CAMERA_ELEMENT_ID } from "./stableElementIds";

/**
 * App-level persistent variable bridge (shared with UI blueprints). `get` reads a cached snapshot
 * synchronously (for conditions); `set` may be async. Absent outside Dev Mode host persistence.
 *
 * `get` answers a declared variable nothing has stored yet with the author's default - the host's
 * persistence scope does that for every reader, so the story reads through it rather than keeping a
 * default table of its own (`ScopeStoreBridge.persistenceGet`). `undefined` means an undeclared key,
 * or a declared one with no default.
 */
export type StoryPersistenceBridge = {
    get: (storageKey: string) => unknown;
    set: (storageKey: string, value: unknown) => void | Promise<void>;
};

/**
 * What an `/ending` row hands the host when it runs.
 *
 * Carries the row's own values and nothing derived: the id is the identity everything records
 * against, the name is what a screen shows, and the page is the row's override of the build's own
 * ending page. Resolving the page against the build is the host's job, because the build is what the
 * host knows and the compiler deliberately does not.
 */
export type StoryEndingReach = {
    /** The `ending` row's block id. */
    endingId: string;
    /** Trimmed display name. Empty when the author has not named the ending. */
    name: string;
    page?: StoryEndingPage;
};

/** Single NLR Storable namespace holding all Story "saved" variables. */
const SAVED_PERSISTENT_NAMESPACE = "__nlr_story_saved__";

/**
 * Every declared persistent variable's storage key - the set a persistent reference is validated
 * against. Persistent variables come from two authoring surfaces until the project-level
 * registry lands: story `//persis` declaration rows and the blueprint document's own persistent
 * variables. Both key host persistence by `storageKey`, so the reference (also keyed by storageKey)
 * checks membership here; a miss is an undeclared variable and gets the same diagnostic as a missing
 * scene/saved one.
 */
/**
 * The merged persistent view for a compile: the registry (blueprint-declared, baked into the bundle)
 * unioned with the story `/persis` declaration rows. Reference validation reads its storage
 * keys; a display name declared in both surfaces is reported as a collision diagnostic.
 */
function collectPersistentView(document: StoryDocument, persistentVariables?: PersistentVariableRuntimeTable): MergedPersistentView {
    return buildMergedPersistentView(
        Object.values(persistentVariables ?? {}),
        Object.values(storyPersistentDefs(document)),
    );
}

function pushPersistentNameCollisionDiagnostics(diagnostics: NlrStoryCompileDiagnostic[], view: MergedPersistentView): void {
    for (const collision of view.nameCollisions) {
        pushDiagnostic(
            diagnostics,
            "warning",
            undefined,
            say("story.compile.variable.persistentCollision", { name: collision.name }),
        );
    }
}

/**
 * The saved twin of {@link pushPersistentNameCollisionDiagnostics}. `saved` became a registry scope
 * alongside `persistent`, so it inherited the same two-surface ambiguity: one display name can now be
 * declared once in the variables panel and once as a `/save` row, and an author reading either row
 * has no way to tell which one a reference points at.
 */
function pushSavedNameCollisionDiagnostics(diagnostics: NlrStoryCompileDiagnostic[], view: MergedPersistentView): void {
    for (const collision of view.nameCollisions) {
        pushDiagnostic(
            diagnostics,
            "warning",
            undefined,
            say("story.compile.variable.savedCollision", { name: collision.name }),
        );
    }
}

/**
 * The saved namespace's seed record: every declared saved variable's default, keyed by storage key.
 *
 * `?? null` rather than "skip when absent", unlike the persistent defaults: the NLR Storable namespace
 * is created once from this record, so a key missing here is a key the namespace never holds, and a
 * later read of a default-less variable would come back `undefined` instead of empty.
 */
function collectSavedDefaults(savedVariables: Record<string, StorySavedVariableDefinition>): Record<string, StoryLiteralValue> {
    const defaults: Record<string, StoryLiteralValue> = {};
    for (const saved of Object.values(savedVariables)) {
        defaults[saved.storageKey] = saved.defaultValue ?? null;
    }
    return defaults;
}

/**
 * Game localization input: the bundle payload (locales + translation tables)
 * plus a synchronous current-locale getter (host persistence snapshot). Text
 * segments with translations compile to dynamic NLR Words that re-resolve on
 * every render, so switching the language applies immediately - no recompile.
 */
export type StoryLocalizationRuntime = GameLocalizationBundle & {
    getLocale: () => string;
};

/** Compile-scoped resolver over {@link StoryLocalizationRuntime} with precomputed fallback chains. */
type SceneLocalizationResolver = {
    hasTranslation: (textId: string) => boolean;
    /** Translated text for the current locale, or null to render the source-language prompt. */
    resolve: (textId: string) => string | null;
    /**
     * The asset a materialised set reference resolves to for the current locale.
     *
     * Lives beside {@link resolve} because it answers the same question about the same moment: a
     * line's words and the picture behind it are in one language, and two places reading the locale
     * separately is how they come to disagree.
     */
    variant: (variants: StoryAssetVariants | undefined, assetId: string) => string | null;
    /**
     * The catalogue language Studio's own words are drawn in for the current locale - the words the
     * story puts in front of the player where the author wrote none (see `playerWords.ts`).
     */
    playerWordsLocale: () => LocaleCode | null;
};

function createSceneLocalizationResolver(input: StoryLocalizationRuntime): SceneLocalizationResolver {
    const chains = new Map<string, string[]>();
    for (const locale of input.locales) {
        chains.set(locale.code, resolveLocaleChain(input, locale.code));
    }
    // Hosts hand this in through a cast (`as Parameters<typeof compileStudioStoryToNlr>[0]`), so a
    // bundle payload with no `getLocale` on it reaches here typed as if it had one. Reading the
    // source locale in that case keeps a compile walking instead of throwing halfway down a story.
    const activeLocale = () => (typeof input.getLocale === "function" ? input.getLocale() : input.sourceLocale);
    return {
        hasTranslation: textId => Object.values(input.tables).some(table => Boolean(table[textId])),
        variant: (variants, assetId) =>
            resolveStoryAssetVariant(variants, assetId, activeLocale(), input.sourceLocale),
        playerWordsLocale: () => playerWordsLocale(input, activeLocale()),
        resolve: textId => {
            const locale = activeLocale();
            const chain = chains.get(locale) ?? resolveLocaleChain(input, locale);
            for (const code of chain) {
                const target = input.tables[code]?.[textId];
                if (target) {
                    return target;
                }
            }
            return null;
        },
    };
}

/**
 * Game voice input: the bundle payload (voice languages + per-language unit-id →
 * asset-id tables) plus a current voice-language getter. Distinct from
 * localization on purpose - dub language and subtitle language are separate.
 */
export type StoryVoiceRuntime = GameVoiceBundle & {
    getVoiceLocale: () => string;
};

/**
 * What replaying one voice take needs: the clip, its speaker's bus, and the take's volume when its
 * gain turns it down - a replay is a fresh `Sound`, so that volume has to be handed to it again.
 */
export type VoicePlayback = { src: string; busId: string; volume?: number };

/**
 * Resolve EVERY voice language's clips (unit id → asset id) into unit id → URL maps.
 *
 * All languages, not just the active one, and that is what makes switching dub language a runtime
 * act rather than a recompile. URL resolution is an id-to-`nlr://` rewrite, not a load, so carrying
 * the other languages costs a map; the bytes are still only fetched for whatever actually plays.
 *
 * The map (object) form is used deliberately over the function-generator form: the engine's
 * generator path throws on an unresolved id, whereas a plain map returns null for a line with no
 * take - exactly what partial voicing needs.
 */
async function buildVoiceMapsByLocale(input: {
    voice: StoryVoiceRuntime;
    resolveAssetUrl: Required<CompileInput>["resolveAssetUrl"];
    assetUrlCache: AssetUrlCache;
    diagnostics: NlrStoryCompileDiagnostic[];
    /** Text owners in this story, for locating a failed voice clip. */
    voiceIndex: StoryVoiceIndex;
}): Promise<Record<string, Record<string, string>>> {
    const byLocale: Record<string, Record<string, string>> = {};
    // The voice tables are the project's, every story's lines in one. A take that does not resolve is
    // reported under the line that speaks it, and only for lines of this story: another story's line
    // is reported when that story is played, where the report can say which line it is.
    const rowByUnit = input.voiceIndex.rowByUnit;
    const languageName = (code: string): string =>
        authoredNameOrNull(input.voice.voicedLocales.find(entry => entry.code === code)?.displayName) ?? code;
    for (const [locale, table] of Object.entries(input.voice.tables)) {
        const map: Record<string, string> = {};
        for (const [unitId, assetId] of Object.entries(table)) {
            const row = rowByUnit.get(unitId);
            const url = await resolveAssetUrlCached({
                assetId,
                assetType: "audio",
                blockId: row ?? `voice:${locale}:${unitId}`,
                resolveAssetUrl: input.resolveAssetUrl,
                assetUrlCache: input.assetUrlCache,
                diagnostics: input.diagnostics,
                owner: say("story.compile.owner.voice", { language: languageName(locale) }),
                ...(row ? {} : { silent: true }),
            });
            if (url) {
                map[unitId] = url;
            }
        }
        byLocale[locale] = map;
    }
    return byLocale;
}

/**
 * Per voice language, the volume each take plays at when its gain turns it down, by unit id - the
 * take's gain through {@link clipVolume}, like every other clip's.
 *
 * Only takes turned down appear, so a project that never set a gain carries an empty table and every
 * scene's voice table stays the bare URLs it always was (see {@link buildSceneVoices}).
 */
function buildVoiceVolumesByLocale(
    voice: StoryVoiceRuntime,
    audioClips: Record<string, AudioClipRegion> | undefined,
): Record<string, Record<string, number>> {
    const byLocale: Record<string, Record<string, number>> = {};
    if (!audioClips) {
        return byLocale;
    }
    for (const [locale, table] of Object.entries(voice.tables)) {
        const volumes: Record<string, number> = {};
        for (const [unitId, assetId] of Object.entries(table)) {
            const volume = clipVolume(audioClips[assetId]);
            if (volume < 1) {
                volumes[unitId] = volume;
            }
        }
        byLocale[locale] = volumes;
    }
    return byLocale;
}

/**
 * Every unit id voiced in ANY language.
 *
 * This is what decides whether a line carries a `voiceId`, and it has to be the union rather than
 * the active language's set: a line recorded in Japanese but not in English must still carry its id
 * in an English-first build, or switching to Japanese mid-game would find nothing to play. A line
 * whose id resolves to nothing in the active language is exactly the case the map form handles -
 * `getVoice` returns null and the engine falls back to the inline `config.voice`.
 */
function collectVoicedUnitIds(byLocale: Record<string, Record<string, string>>): Set<string> {
    const ids = new Set<string>();
    for (const map of Object.values(byLocale)) {
        for (const unitId of Object.keys(map)) {
            ids.add(unitId);
        }
    }
    return ids;
}

/** Sentence voice config for a line: attach the engine `voiceId` when a take exists in any voice language. */
function voiceConfigForLine(ctx: SceneCompileContext, textId: string): { voiceId: string } | undefined {
    return ctx.voicedUnitIds?.has(textId) ? { voiceId: textId } : undefined;
}

/**
 * The engine's `Scene.voices` table, with each take routed to its speaker's bus.
 *
 * The voice *module* is the pipeline a voiced game actually uses - takes keyed by unit id, one set
 * per language - so per-character voice volume that only reached the per-line `voiceAssetId`
 * fallback would be a feature that works in the demo and not in the game.
 *
 * A take whose speaker sits on the plain `voice` bus stays a bare URL, which is exactly what the
 * table held before this existed: the engine wraps a string in `Sound.voice()` itself, so a project
 * with no per-character track produces the same table it always did, entry for entry. A take its
 * gain turns down is the one exception on that bus: the gain has to travel as the sound's volume.
 */
function buildSceneVoices(input: {
    voiceIdMap: Record<string, string>;
    busIdByUnit: ReadonlyMap<string, string>;
    audioTracks: readonly ProjectAudioTrack[];
    /** Only these units, or every unit in the map when absent. See {@link indexStoryVoiceUnits}. */
    unitIds?: ReadonlySet<string>;
    /** The volume of each take its gain turns down, by unit id. See {@link buildVoiceVolumesByLocale}. */
    volumeByUnit?: Readonly<Record<string, number>>;
}): Record<string, string | Sound> {
    const voices: Record<string, string | Sound> = {};
    // Driven by whichever side is smaller: a scene's own ids when it has been given a set, the whole
    // take table when it has not. Filtering the table per scene instead would walk every take once
    // per scene, which is the cost this split exists to remove.
    const add = (unitId: string, url: string | undefined): void => {
        if (!url) {
            return;
        }
        const busId = input.busIdByUnit.get(unitId) ?? AUDIO_TRACK_ID_VOICE;
        const volume = input.volumeByUnit?.[unitId];
        voices[unitId] = busId === AUDIO_TRACK_ID_VOICE && volume === undefined
            ? url
            : createBusSound(
                input.audioTracks,
                busId,
                AUDIO_TRACK_ID_VOICE,
                volume === undefined ? { src: url } : { src: url, volume },
            );
    };
    if (input.unitIds) {
        for (const unitId of input.unitIds) {
            add(unitId, input.voiceIdMap[unitId]);
        }
    } else {
        for (const [unitId, url] of Object.entries(input.voiceIdMap)) {
            add(unitId, url);
        }
    }
    return voices;
}

/**
 * Which bus each voice unit plays on - its speaker's, or the plain `voice` bus.
 *
 * Language-independent (the same character speaks the line in every dub), so it is computed once and
 * shared by every language's table and by the replay path.
 */
function voiceBusIdByUnit(input: {
    voiceIndex: StoryVoiceIndex;
    characters: ReadonlyMap<string, DevModeCharacterSummary>;
    audioTracks: readonly ProjectAudioTrack[];
}): Map<string, string> {
    const busIds = new Map<string, string>();
    for (const [unitId, characterId] of input.voiceIndex.speakerByUnit) {
        const requested = input.characters.get(characterId)?.voiceTrackId;
        busIds.set(unitId, resolveVoiceBusId(input.audioTracks, requested));
    }
    return busIds;
}

export type NlrStoryCompileDiagnostic = {
    level: "warning" | "error";
    blockId?: string;
    message: string;
};

export type NlrActionIdBinding = {
    action: Parameters<typeof DevTools.setActionId>[0];
    staticId: string;
    blockId: string;
    textId?: string;
    /**
     * The audio asset this action starts, for the actions that start one.
     *
     * Only a `/bgm` that names an asset and a `/sound` play carry it: stopping, seeking or
     * re-levelling a clip is not the player hearing it for the first time. A host that watches the
     * play head can therefore say which clip began without decoding the engine action.
     *
     * Deliberately absent from {@link stableActionId}: the static id is what a save anchors on, so
     * folding an asset id into it would invalidate every existing save the moment an author
     * re-pointed a row at a different file.
     */
    audioAssetId?: string;
    /**
     * Set on the action of a `/wait click` row: the story is stopped until the player clicks, with
     * no line on screen. A driver that reads on line by line (an agent's play-test) needs to know
     * that a click is what the game is waiting for, since nothing else on screen says so.
     */
    waitsForClick?: true;
    /**
     * Set on the actions of a row the story holds on by itself for a while, with no line on screen:
     * a timed `/wait` (`ms` long) or a `/video` play the story waits out. Read by the same driver as
     * {@link waitsForClick}, which otherwise sees nothing but "no line yet" and calls the game stuck.
     */
    pause?: { kind: "timed"; ms: number } | { kind: "video" };
};

type NlrAction = Parameters<typeof DevTools.setActionId>[0];
type NlrElement = Parameters<typeof DevTools.setElementId>[0];
type DevToolsWithStaticId = typeof DevTools & {
    setStaticId?: (action: NlrAction, id: string | null) => NlrAction;
    setElementStaticId?: (element: NlrElement, id: string | null) => void;
};

/**
 * Name an element from the document it came from.
 *
 * Without this the engine names elements by where they sit in a walk of the action tree, so writing
 * one line ahead of an element hands its name to a different one - and a save restoring by that name
 * then puts one element's state on another. Nothing reports it, because the name it asks for still
 * exists. Every name here is built from what the element *is* (its scene and the name the author
 * gave it, or a library id), so a row written elsewhere cannot reach it.
 *
 * Feature-detected for the same reason the action-id twin is: an engine without it still produces a
 * playable game, and refusing to compile against one would make the two repositories lock-step.
 */
function setStableElementId(sink: string[], element: unknown, staticId: string): void {
    (DevTools as DevToolsWithStaticId).setElementStaticId?.(element as NlrElement, staticId);
    // Recorded at the one place that stamps, so nothing can name an element without the record
    // seeing it. A second list built from the document would be a second copy of this naming rule,
    // and the failure it would hide - an element the compiler names and the record does not - is
    // silent by nature.
    sink.push(staticId);
}

/** Whether the engine in use keeps the names above. */
function engineKeepsElementNames(): boolean {
    return typeof (DevTools as DevToolsWithStaticId).setElementStaticId === "function";
}
type NlrStatement = unknown;
type NlrChainLike = {
    getActions: () => NlrAction[];
};
/**
 * `model` is the multi-file bundle a puppet draws — a manifest plus whatever it names. It resolves
 * to the bundle's *entry file* URL, and the engine resolves the siblings off it (`resolveSibling`),
 * so nothing here ever enumerates a bundle's members.
 */
export type StoryAssetKind = "image" | "audio" | "video" | "font" | "model" | "other";
type NlrCondition = Lambda<boolean> | ((ctx: ScriptCtx) => boolean);

/** Name-keyed NLR elements a compiled scene created; lets hosts look up live objects (e.g. a preview's transform target). */
export type CompiledSceneElements = {
    images: Map<string, Image>;
    texts: Map<string, Text>;
    layers: Map<string, Layer>;
    /** Puppet-kind characters, keyed by the same stage name their image-backed siblings use. */
    puppets: Map<string, Puppet>;
    /**
     * Named sounds this scene's compile built, keyed by the name the sound-control family addresses
     * them by - `bgm` for the music channel, the derived object name for a `/sound`.
     */
    sounds: Map<string, Sound>;
    /**
     * Clips this scene's compile built, keyed by the object name a `/video` row addresses.
     *
     * Published for the same reason the sounds are: the preload plan names a clip by ELEMENT and
     * not by url, because warming one means putting that element on the stage early and the element
     * that buffered has to be the one that plays. The warm order records urls, so this is the other
     * half of the lookup.
     */
    videos: Map<string, Video>;
};

export type CompiledNlrStory = {
    story: Story;
    scene: Scene;
    scenes: Record<string, Scene>;
    storyId: string;
    sceneId: string;
    actionIdBindings: NlrActionIdBinding[];
    /**
     * Every stable element id this compile stamped.
     *
     * Alongside the action ids because a save anchors on both, and the two fail in opposite ways: a
     * missing action id is refused at load, while a missing element id is not noticed at all - the
     * pre-resolution only asks whether an id exists, so the state that pointed at it is quietly
     * applied to nothing. Anything comparing two builds has to see both or it reports half the
     * damage.
     */
    elementIdBindings: string[];
    /**
     * Swap the dub language of this compile, in place, while the game is running. Returns false for a
     * language this compile has no take table for (and for a story compiled without voice).
     *
     * Every scene shares one voices object and the engine reads it per line, so the next spoken line
     * plays the new language - the same "applies from the next line" rule a text language switch
     * follows. Absent on the preview/empty compiles, which build no voice table.
     */
    setVoiceLocale?: (locale: string) => boolean;
    /**
     * The clip and bus for one voice unit in the CURRENT dub language, for replaying a line on
     * demand (a backlog replay button, a "listen again" control). Null when the line has no take in
     * that language. Absent on the preview/empty compiles.
     */
    getVoicePlayback?: (unitId: string) => VoicePlayback | null;
    /**
     * Storable namespace holding every "saved" (editor: Var) variable, resolved via
     * {@link DevTools.getNamespaceName} so hosts read live values without depending on the engine's
     * namespace-prefix convention. Empty when the compiled story has no saved namespace.
     */
    savedNamespaceName: string;
    /**
     * Every saved variable this compile knows, keyed by the id a blueprint node names, holding the
     * `storageKey` its value lives under and the default it opens at.
     *
     * Published because a Game UI screen reads these too (`game.getSavedVariable`), and it has to
     * resolve an id to a key by exactly the rule the story writes it with. The compiler already
     * merges the project registry with whatever `/save` rows a legacy document still carries, so
     * handing over that merged view is what keeps the reader and the writer talking about the same
     * variable - a second projection built from the registry alone would silently miss the rows.
     */
    savedVariables: Record<string, StorySavedVariableDefinition>;
    /**
     * Storable namespace holding the visited record (see `./storyVisited`), resolved the same way as
     * {@link CompiledNlrStory.savedNamespaceName}. Hosts read `Is Scene Visited` / `Is Option Picked`
     * out of it. Empty when the compile builds no visited namespace (the boot-time empty story).
     */
    visitedNamespaceName: string;
    /**
     * Per-scene Storable namespace holding that scene's "scene" (editor: Local) variables, keyed by
     * Studio scene id. A scene-local namespace only exists while its scene is the active one at
     * runtime (it is re-seeded on entry and removed on exit).
     */
    sceneLocalNamespaceNames: Record<string, string>;
    diagnostics: NlrStoryCompileDiagnostic[];
    /**
     * The live NLR `Character` per Studio characterId, as this compile built them. Instances are
     * valid only within this compile — a recompile mints new ones — so a host must resolve through
     * the current session's `compiled` and never capture them.
     */
    characters: Map<string, Character>;
    /**
     * Dialog-avatar URL → the asset id it came from.
     *
     * The engine resolves an avatar to a *URL* (that is what an `<img>` takes), but a blueprint pin
     * carries an `ImageAsset`, which is an asset id. This is the inverse of the resolution the
     * compiler just performed, and it is kept deliberately narrow: only avatar URLs are in it, so
     * it can never turn an arbitrary stage image back into an id.
     */
    avatarAssetIdByUrl: Map<string, string>;
    /**
     * The audio asset each scene's configured background music was built from, keyed by Studio
     * scene id. Only scenes that both declare music and resolved it are present.
     *
     * A scene's music is scene *config*, not a row, so it starts on mount with no action of its
     * own - which means the play head never reports it. A host that follows what the player is
     * hearing has to read it here and pair it with the scene mount instead.
     */
    sceneBackgroundMusicAssetIds?: Record<string, string>;
    /** Per-scene element registries, keyed by scene id (normalized object name → element). */
    sceneElements?: Record<string, CompiledSceneElements>;
    /**
     * What each scene's rows asked to have ready, in the order they asked - keyed by Studio scene id.
     *
     * Present only when the host set {@link CompileInput.collectWarmOrder}. This is what lets the
     * player be told what to warm rather than left to guess it from a static walk; see
     * {@link SceneWarmOrder}.
     */
    sceneWarmOrder?: Record<string, SceneWarmOrder>;
    /** Continuous stage previews only: why the compiled playback tail ends. */
    playbackStop?: StoryPlaybackStop;
};

/**
 * Input for {@link compileStagePreviewToNlr}: a Studio-computed stage snapshot (the settled state
 * at the target row) plus the target block whose own action plays live on the pre-posed stage.
 */
export type StagePreviewCompileInput = {
    document: StoryDocument;
    sceneId: string;
    /** The settled stage state immediately before the target block (see computeStoryStageSnapshot). */
    snapshot: StoryStageSnapshot;
    /** Block whose own action plays on the pre-posed stage; null previews the snapshot state only. */
    targetBlockId: string | null;
    characters?: readonly DevModeCharacterSummary[];
    animations?: Record<string, StoryAnimationAsset>;
    resolveAssetUrl?: CompileInput["resolveAssetUrl"];
    /** See {@link CompileInput.assetNames}. */
    assetNames?: CompileInput["assetNames"];
    /**
     * Optional here for the same reason it is optional on {@link CompileInput}, and usually absent.
     *
     * A stage preview is a still of a settled stage; an ambience overlay is a moving thing that has
     * to be produced first. A host that has a baker may pass one and get the overlay; one that does
     * not gets a preview without it, and a diagnostic saying so rather than a silent omission.
     */
    resolveWeatherClip?: CompileInput["resolveWeatherClip"];
    blueprintDocument?: BlueprintDocument;
    /** M-VAR: persistent variable registry table, baked into the bundle; replaces the old blueprint-doc field. */
    persistentVariables?: PersistentVariableRuntimeTable;
    /** M-VAR: saved variable registry table; see {@link CompileInput.savedVariables}. */
    savedVariables?: SavedVariableRuntimeTable;
    persistence?: StoryPersistenceBridge;
    /** Host debug stream for a story row's log lines; see {@link CompileInput.devtools}. */
    devtools?: StoryDevtoolsBridge;
    /** In/out points marked on audio assets; see {@link CompileInput.audioClips}. */
    audioClips?: Record<string, AudioClipRegion>;
    /** The project's audio tracks; see {@link CompileInput.audioTracks}. */
    audioTracks?: readonly ProjectAudioTrack[];
    /**
     * Fires synchronously once the pre-posed stage state has been fully applied (elements
     * registered, residual effects settled) - the first frame at which the stage is a faithful
     * still of the snapshot. Precedes the reveal gate.
     */
    onStagePosed?: () => void;
    /**
     * Reveal gate for double-buffered hosts: after `onStagePosed`, execution pauses until this
     * promise resolves, so the host can swap the posed (but hidden) stage in before the target's
     * own action plays. Superseded runs never need it resolved - disposing the game aborts the wait.
     */
    revealGate?: Promise<void>;
    /** Fires synchronously immediately before the target's own statements. */
    onBeforeTarget: () => void;
    /** Fires synchronously immediately after the target's own statements complete. */
    onAfterTarget: () => void;
    /**
     * Fires when an option of a menu target is picked, in place of that option's branch. The preview
     * holds one row; a pick there asks to see the branch, and the host answers by moving to it.
     * Absent, a pick plays the branch as the game does.
     */
    onChoiceTaken?: (optionBlockId: StoryBlockId) => void;
    /**
     * Compile lines without their pauses, for a host that shows each line in full as soon as it
     * starts (the story preview with typing skipped). The words are the same; only the timing of
     * their reveal is left out.
     */
    skipTyping?: boolean;
    /**
     * Continuous playback ("play from here"). Instead of playing the target's own action and
     * holding on the resulting frame, compile the whole execution tail from the target onwards —
     * the rest of its branch, then everything after it in the scene (see collectStoryPlaybackPlan).
     * The stage still *arrives* via the snapshot; only what happens next changes. Where the tail
     * ends (scene end, or a jump the single-scene preview cannot follow) comes back on the
     * compiled story's `playbackStop`.
     */
    continuous?: boolean;
};

type SceneCompileContext = {
    document: StoryDocument;
    nlrStory: Story;
    scene: StoryScene;
    nlrScene: Scene;
    allScenes: Record<string, Scene>;
    /** Compiling the single-scene preview, where a jump ends playback instead of being followed. */
    previewSingleScene?: boolean;
    /** First jump met while compiling a preview tail, so the pane can name where playback stopped. */
    previewEncounteredJump?: { blockId: StoryBlockId; targetSceneId: StorySceneId };
    /** Leave a line's pauses out of its sentence; see {@link StagePreviewCompileInput.skipTyping}. */
    dropTextPauses?: boolean;
    characters: Map<string, Character>;
    characterSummaries: Map<string, DevModeCharacterSummary>;
    /** Dialog-avatar lookups resolved to URLs, per character. Built on first portrait binding. */
    characterAvatars?: Map<string, CompiledCharacterAvatars>;
    /** Inverse of every avatar resolution this compile performed (url → asset id). */
    avatarAssetIdByUrl: Map<string, string>;
    /** Stage sprites already registered as portraits, so a second row does not register them twice. */
    boundPortraits?: WeakSet<Image>;
    /**
     * Characters whose dialog avatar this compile has already decided — a stage sprite's resolver, or
     * a puppet's flat url.
     *
     * Compile-wide, not per scene, and that is the whole point: `Character` instances are shared
     * across the scenes of one compile, so a character staged in scene 1 must not have its live
     * resolver overwritten by scene 2's "never appeared here, use the default" pass. Whoever gets
     * here first wins, and the fallback pass ({@link bindOffstageDefaultAvatars}) runs last.
     */
    avatarBoundCharacterIds: Set<string>;
    /** Single NLR Persistent (Storable-backed, per-save) holding all "saved" variables. */
    savedPersistent: Persistent<Record<string, StoryLiteralValue>>;
    /**
     * The visited record's Persistent (see `./storyVisited`). Compile-wide like `savedPersistent`,
     * because the record is: a scene entered from another scene must land in the same two sets.
     */
    visitedPersistent: Persistent<StoryVisitedContent>;
    /** Scene-scope declaration table of this scene (variableId → def), scanned once per compile. */
    sceneVariables: Record<string, StorySceneVariableDefinition>;
    /**
     * Every saved variable of this compile (variableId → def), built once: the project registry's
     * `saved` entries merged with the document's `/save` declaration rows. Resolvers index it
     * directly by `variableId`, which is why the merge has to happen before the table is built rather
     * than at each lookup.
     */
    savedVariables: Record<string, StorySavedVariableDefinition>;
    /** Every declared persistent storage key (story rows + registry), for reference validation. */
    persistentKeys: Set<string>;
    /** M-VAR registry table (id → def), baked into the bundle; used to compile blueprint persistent GET/SET. */
    persistentVariables: PersistentVariableRuntimeTable;
    /** App-level persistent bridge (shared with UI blueprints); absent outside Dev Mode host. */
    persistence?: StoryPersistenceBridge;
    /** Host debug stream for a story row's log lines; absent for a host with no debugger. */
    devtools?: StoryDevtoolsBridge;
    /** Host hook for an `/ending` row; see {@link CompileInput.onEndingReached}. */
    onEndingReached?: (ending: StoryEndingReach) => void;
    /** Host hook for a `/quit` row; see {@link CompileInput.onQuitToPage}. */
    onQuitToPage?: (surfaceId: string) => void;
    /** The player's hands, for the `input` rows; see {@link CompileInput.storyInput}. */
    storyInput?: StoryInputHost;
    /** The layer stack, for the `/page` rows; see {@link CompileInput.storyPages}. */
    storyPages?: StoryPageHost;
    /** Blueprint document for compiling story-action blueprints referenced by this scene. */
    blueprintDocument?: BlueprintDocument;
    /** Game localization resolver; absent when the project has no localization or the host passes none. */
    localization?: SceneLocalizationResolver;
    /** Unit ids voiced in any language; absent when the project has no voice or the host passes none. */
    voicedUnitIds?: ReadonlySet<string>;
    /** Asset id → marked in/out points, folded into every `Sound` this compile builds. */
    audioClips?: Record<string, AudioClipRegion>;
    /** The project's audio tracks; already defaulted to the built-ins by the caller. */
    audioTracks: readonly ProjectAudioTrack[];
    /**
     * The track each named sound handle was created on, keyed the same way `sounds` is.
     *
     * Two rows may address one handle - `/sound piano` then `/vol piano 0.4` - and only the first
     * creates it. Recording the track it was created on is what lets a later row resolve the SAME
     * bus instead of the built-in fallback, and what lets a second creating row that names a
     * *different* track be reported rather than silently ignored (see {@link getSound}).
     */
    soundTrackIds: Map<string, string>;
    /**
     * The audio asset each named sound handle was created from, keyed the same way `sounds` is.
     *
     * Same reason `soundTrackIds` exists: `/sound piano` after `/sound piano asset=x` addresses the
     * handle without naming a file, so the row that starts the clip again has no asset id of its
     * own. This is what lets the play head still report which file began.
     */
    soundAssetIds: Map<string, string>;
    /**
     * The clip each named sound handle plays - its markers and gain - keyed the same way.
     *
     * Kept per handle because the engine keeps one volume per sound: a `/vol` row writes it outright,
     * so the clip's gain has to be folded into that number too ({@link clipVolume}), or the clip jumps
     * back to its unbalanced level on the first volume change. The clip rather than a factor or a
     * volume, so the fold happens at the write and happens once.
     */
    soundClips: Map<string, AudioClipRegion | undefined>;
    /** Fn declarations shared across all story-action blueprints in this scene. */
    sceneFnCatalog: StoryActionFnCatalog;
    images: Map<string, Image>;
    texts: Map<string, Text>;
    /** Puppet-kind characters. A separate map because a `Puppet` is not an `Image` and shares no API with one. */
    puppets: Map<string, Puppet>;
    layers: Map<string, Layer>;
    videos: Map<string, Video>;
    vfx: Map<string, Vfx>;
    /**
     * The clip each named overlay was built from, keyed the same way {@link SceneCompileContext.vfx}
     * is, and scoped to the scene with it.
     *
     * Exists for the reason `soundTrackIds` does: two rows may name one overlay and only the first
     * creates it, so a later row naming a DIFFERENT clip has to be reported rather than silently
     * ignored.
     */
    vfxAssetIds: Map<string, string | undefined>;
    sounds: Map<string, Sound>;
    animations: Map<string, StoryAnimationAsset>;
    resolveAssetUrl: Required<CompileInput>["resolveAssetUrl"];
    /** Absent when the host compiles for something other than playback; see {@link CompileInput}. */
    resolveWeatherClip: CompileInput["resolveWeatherClip"];
    assetUrlCache: AssetUrlCache;
    diagnostics: NlrStoryCompileDiagnostic[];
    actionIdBindings: NlrActionIdBinding[];
    elementIdBindings: string[];
    /**
     * Set only while the opening scene of a row-precise launch compiles: the prefix every element
     * that scene builds is named under, in place of `nl:<kind>:<scene id>` (see
     * {@link launchSceneIdPrefix} and {@link sceneElementStaticId}).
     */
    launchElementIdPrefix?: string;
    nextActionIndex: (blockId: string) => number;
    /**
     * What a plugin compile pass attached around each row, keyed by block id.
     *
     * Set once per scene, before its rows compile, and **only on the game-compile path**. The stage
     * preview leaves it undefined, which is what keeps a preview snapshot free of injected actions:
     * a preview is asking "what does the stage look like at this row", and an answer that included a
     * plugin's darkens would show the author a stage the row does not describe.
     */
    pluginInjections?: Map<string, { before: NlrStatement[]; after: NlrStatement[] }>;
    /**
     * The cast's behaviours (`@shared/story/characterBehaviours`), when any character has one -
     * planned once per scene and read by {@link compileBlock} at every line and every entrance.
     * Undefined in a project where no character has a behaviour row, which costs one property read.
     */
    behaviourPlan?: CharacterBehaviourPlan;
    /**
     * Every media url this scene resolved, in the order the compiler reached it, with the row that
     * asked for it.
     *
     * Recorded so the player can be told what to warm and when instead of having to guess. The
     * engine's own answer is a static walk of the scene's action tree, which knows what a scene
     * uses *anywhere in it* and nothing about order - on a real project that is most of the library
     * for one painted background. This is the same question answered by the thing that already
     * walked the rows in order.
     *
     * Absent when the compile is not building a warm order (see {@link CompileInput.collectWarmOrder}):
     * every reference audit and save-anchor compile in the build pipeline goes through here too, and
     * none of them has a player to tell.
     */
    warmOrder?: SceneWarmOrder;
};

/**
 * What one scene wants warm, in the order its rows ask for it.
 *
 * Rows rather than a flat list of urls, because the point of recording the order is to be able to
 * say "the next few rows" at runtime - and the play head names a row, not a url. A row that
 * resolves nothing is still listed: dropping it would make the distance between two rows depend on
 * what they happened to show.
 */
export type SceneWarmOrder = {
    /** The scene as the author names it, for anything said about it at runtime. */
    sceneName: string;
    /**
     * The url the scene opens with, or null when it opens on a colour or on nothing.
     *
     * This is the only image the first painted frame cannot do without, and the only one worth
     * holding a loading screen for.
     */
    firstFrame: string | null;
    /**
     * Images the stage mounts the moment the scene is entered, whichever row first shows them.
     *
     * The engine initialises every image a scene uses at the top of the scene, hidden, with the
     * source it was built with - so a character whose first entrance is row fifty has her default
     * look fetched on entry regardless of what a plan says about row fifty. Planning those by their
     * row put them in idle time while the page was already loading them, which is how a scene entry
     * came to report its own characters as shown before they were warmed. For a layered character
     * this is the default selection of each layer, not every variant: the others are what later rows
     * switch to, and they stay with those rows.
     */
    onEntry: string[];
    /**
     * The blocks that asked for media, in compile order - which is row order within a scene, and a
     * tree walk across branches.
     */
    blockOrder: string[];
    /**
     * Where every compiled row falls in {@link blockOrder}: the index the next row that asks for
     * media takes - the row's own index when it is one of them.
     *
     * What lets a plan place the play head on a row that asks for nothing, which is most rows - every
     * line of dialogue. Without it such a row could only be read as the top of the scene, and the plan
     * then put back on the stage a clip the story had already played and taken away.
     */
    placeOf?: Record<string, number>;
    /** Media each block resolved, keyed by block id. Deduplicated within the block. */
    byBlock: Record<string, StoryWarmResource[]>;
    /**
     * Where each block in {@link byBlock} sits as the author counts it: the 1-based position of its
     * top-level row in the scene. A row nested in a branch counts as the row that holds it. Absent
     * for a block the scene cannot place.
     */
    rows: Record<string, number>;
};

/** One thing a row asked the player to have ready. */
export type StoryWarmResource = {
    /** Audio is here as well as images and video: the plan the player takes carries all three. */
    type: "image" | "video" | "audio";
    url: string;
    /**
     * The project's id for the asset the url was resolved from - after any asset set or variant was
     * resolved, so it names the file the url serves. For the performance timeline, whose entries
     * name the asset they spent time on: the url alone is opaque, and in Dev Mode it is a grant that
     * changes every session.
     */
    assetId?: string;
    /**
     * The clip this row built, for a video.
     *
     * A url is enough for an image, which the player fetches and caches under it. It is not enough
     * for a video: warming one means putting its element on the stage early, and the element that
     * buffered has to be the one that plays. The engine's plan therefore names `Video` objects, and
     * this is where the row that resolved the asset hands one over. Absent for images and audio,
     * and absent for a video whose element could not be built.
     */
    video?: Video;
};

type CompileInput = {
    document: StoryDocument;
    sceneId: string;
    characters?: readonly DevModeCharacterSummary[];
    animations?: Record<string, StoryAnimationAsset>;
    resolveAssetUrl?: (assetId: string, assetType?: StoryAssetKind) => Promise<string | null | undefined> | string | null | undefined;
    /**
     * The project's `assetId -> name` table (a Dev Mode bundle's `storyLibrary.assetNames`), for the
     * sentence a reference that did not resolve becomes.
     *
     * It is what tells "no longer in this project" from "could not be read", and what lets the second
     * name the asset - the same classification a widget's missing picture gets (`assetResolution`).
     * Absent (a packaged game ships without the table) every well-formed id that fails reads as no
     * longer in the project, which is the honest reading without it.
     */
    assetNames?: Readonly<Record<string, string>>;
    /**
     * The clip a weather seed describes, as a URL this host's engine can fetch.
     *
     * A seed is not an asset - there is no id to look up, and the file it names may not exist yet -
     * so producing one is the HOST's business: Dev Mode bakes and hands back a granted URL, a build
     * bakes and packages, and the hosts that only want the graph (save anchors, the shipped-content
     * audit) pass nothing and get a diagnostic instead of a clip. The compiler deliberately does not
     * know the size to bake at either; that follows the project's stage, which the host owns.
     */
    resolveWeatherClip?: (ref: WeatherSeedRef) => Promise<string | null | undefined> | string | null | undefined;
    /**
     * Record what each scene's rows ask to have ready, in the order they ask for it.
     *
     * Only a host with a player to tell should set this: it is what the player's preload strategy
     * plans from, and the reference audits and save-anchor compiles that share this compiler have
     * nobody to hand it to. See {@link SceneWarmOrder}.
     */
    collectWarmOrder?: boolean;
    /** Blueprint document; enables Story Action Blueprints and shared Persistent resolution. */
    blueprintDocument?: BlueprintDocument;
    /** M-VAR: persistent variable registry table, baked into the bundle; replaces the old blueprint-doc field. */
    persistentVariables?: PersistentVariableRuntimeTable;
    /**
     * M-VAR: saved variable registry table (bundle `ui.savedVariables`), keyed by variable id.
     *
     * Half of the saved-variable population; the story's own `/save` declaration rows are the other
     * half, and the compiler unions the two. Absent means "no project-level saved variables", which
     * compiles exactly as it did before the registry grew a saved scope.
     */
    savedVariables?: SavedVariableRuntimeTable;
    /** App-level persistent bridge (shared with UI blueprints); from the Dev Mode scope-store bridge. */
    persistence?: StoryPersistenceBridge;
    /**
     * Where a story row's log lines go, from the host's own debug stream.
     *
     * The same object a Surface blueprint's host API carries, so a `Log` node in a story row and one
     * on a page write to the same place. Absent for a host with no debugger, which leaves the
     * console line and nothing else.
     */
    devtools?: StoryDevtoolsBridge;
    /**
     * Called when an `/ending` row runs.
     *
     * The row itself does nothing else: recording the ending, telling the plugins and putting the
     * player on a page are all host acts, and the host is the only thing that can do them in one
     * order. So the compiler's whole contribution is a statement that says which ending was reached.
     *
     * Absent is a normal state, not a degraded one. The build sweeps compile the same document to
     * read what it references, and the scene preview compiles one scene to a settled stage; neither
     * is playing a story, so neither may be told that one ended. Their ending rows compile to
     * nothing.
     */
    onEndingReached?: (ending: StoryEndingReach) => void;
    /**
     * Called when a `/quit` row runs, with the id of the page to land on.
     *
     * The row's whole contribution is naming the page. Ending the run - tearing the session down,
     * putting the surface stack back on an app page, letting go of the stage - is the host's, and it
     * is the same act `Quit Game` and an ending page already go through, so the row hands it over
     * rather than growing a second path to it.
     *
     * Absent for the same callers `onEndingReached` is absent for, and with the same consequence:
     * a compile that is not playing a story may not be told one has stopped, so its quit rows
     * compile to nothing.
     */
    onQuitToPage?: (surfaceId: string) => void;
    /**
     * What an `input` row asks of the running game: shaking the pad, locking the player out, and
     * listening for an action (`/rumble`, `/input`, `/waitinput`, `/hold`, `/mash`).
     *
     * Absent for the same callers `onEndingReached` is absent for, and their input rows compile to
     * nothing: a build sweep has no pad to shake, and a scene preview that stopped at a wait would be a
     * preview that never settles.
     */
    storyInput?: StoryInputHost;
    /**
     * What a `/page` row asks of the running game: open a page over the stage and wait for it to
     * close.
     *
     * Absent for the same callers `storyInput` is absent for, and their `/page` rows compile to
     * nothing: a build sweep has no screen to draw a page on, and a scene preview that stopped on a
     * page would be a preview that never settles.
     */
    storyPages?: StoryPageHost;
    /** Game localization (bundle payload + current-locale getter); see {@link StoryLocalizationRuntime}. */
    localization?: StoryLocalizationRuntime;
    /** Game voice (bundle payload + current voice-language getter); see {@link StoryVoiceRuntime}. */
    voice?: StoryVoiceRuntime;
    /**
     * In/out points marked on audio assets, keyed by asset id (the bundle's `audio.clips`).
     *
     * Every `Sound` this compile builds folds the region of its own asset in, so a clip loops where
     * the author marked it rather than over the whole file. Absent means "no clip is marked", which
     * plays everything whole.
     */
    audioClips?: Record<string, AudioClipRegion>;
    /**
     * The project's audio tracks (`editor/audio-tracks.json`), which every audio row resolves against
     * for its bus, its gain multiplier and its fade/loop defaults.
     *
     * Optional so a host that has not been wired yet still compiles: absent means
     * {@link BUILTIN_AUDIO_TRACKS}, i.e. the three seeded tracks, which reproduce exactly what this
     * compiler hard-coded before tracks existed. A project that never opened the Audio surface has
     * those three and nothing else, so for it the two are the same list.
     */
    audioTracks?: readonly ProjectAudioTrack[];
    /**
     * Row-precise launch ("play from here" in Dev Mode). When set, the entry scene is replaced by a
     * one-shot pre-posed scene: the stage arrives at `targetBlockId`'s settled state (from the
     * snapshot) and then plays the real story forward from that row — following jumps into the other
     * (normally-compiled) scenes. The normal entry scene stays in the story so a later jump back to
     * it re-enters the full scene.
     */
    launch?: { targetBlockId: string | null; snapshot: StoryStageSnapshot };
};

const EMPTY_IMAGE_SRC = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='1' height='1'></svg>";
const SCENE_INITIAL_BACKGROUND_BLOCK_ID = "__scene_initial_background";
const SCENE_BACKGROUND_MUSIC_BLOCK_ID = "__scene_background_music";
/**
 * The reserved registry name the sound-control family addresses when no target is given
 * (`/vol 0.5` is the music channel).
 *
 * Bound to the shared constant rather than spelled again. It was a second literal `"bgm"` until the
 * project lint grew a third reader: whether this name is exempt from "that sound is not playing" is
 * a rule of the document, and a rule with three spellings is a rule waiting to be changed in two.
 */
const BGM_SOUND_NAME = BGM_STAGE_OBJECT_NAME;
const EMPTY_STORY_ID = "__nlr_empty_story__";
const EMPTY_SCENE_ID = "__nlr_empty_scene__";
const UNKNOWN_CHARACTER_ID = "__unknown_character__";

/**
 * Build a minimal, playable NLR story that mounts an empty scene. Used to boot the
 * NarraLeaf React environment (creating a live `Game`/`LiveGame` and firing the
 * `gameReady` blueprint event) when the project has no configured default scene to
 * preload.
 */
export function createEmptyCompiledNlrStory(): CompiledNlrStory {
    const nlrStory = new Story(EMPTY_STORY_ID);
    const nlrScene = new Scene(EMPTY_SCENE_ID);
    nlrScene.action([] as unknown as Parameters<Scene["action"]>[0]);
    nlrStory.entry(nlrScene);
    return {
        story: nlrStory,
        scene: nlrScene,
        scenes: { [EMPTY_SCENE_ID]: nlrScene },
        storyId: EMPTY_STORY_ID,
        sceneId: EMPTY_SCENE_ID,
        characters: new Map(),
        avatarAssetIdByUrl: new Map(),
        actionIdBindings: [],
        elementIdBindings: [],
        savedNamespaceName: "",
        savedVariables: {},
        visitedNamespaceName: "",
        sceneLocalNamespaceNames: {},
        diagnostics: [],
    };
}

export async function compileStudioStoryToNlr(input: CompileInput): Promise<CompiledNlrStory> {
    const entryScene = input.document.scenes[input.sceneId];
    if (!entryScene) {
        throw new Error(`Scene not found: ${input.sceneId}`);
    }

    const nlrStory = new Story(input.document.name || input.document.id);
    const diagnostics: NlrStoryCompileDiagnostic[] = [];
    if (!engineKeepsElementNames()) {
        // Said out loud rather than shrugged off. Without the engine's half, elements fall back to
        // being named by their position, and the failure that produces is a save quietly restoring
        // one element's state onto another - the one shape of breakage nothing else reports.
        pushDiagnostic(
            diagnostics,
            "warning",
            undefined,
            say("story.compile.positionalElementNames"),
        );
    }
    const actionIdBindings: NlrActionIdBinding[] = [];
    const elementIdBindings: string[] = [];
    // The story's one stage camera carries state into a save - every pan, zoom and darken - and the
    // engine would otherwise number it by where the walk of the action tree first meets it, which
    // moves with the scene the story is entered at and with every line added ahead of it.
    setStableElementId(elementIdBindings, nlrStory.camera, STORY_CAMERA_ELEMENT_ID);
    const sceneElements: Record<string, CompiledSceneElements> = {};
    const characters = new Map<string, Character>();
    const avatarAssetIdByUrl = new Map<string, string>();
    // Compile-wide, because `characters` is: see `SceneCompileContext.avatarBoundCharacterIds`.
    const avatarBoundCharacterIds = new Set<string>();
    const characterSummaries = new Map((input.characters ?? []).map(character => [character.id, character]));
    const animations = new Map(Object.entries(input.animations ?? {}));
    const assetUrlCache = new AssetUrlCache(input.assetNames);
    /**
     * How many actions a row has already produced.
     *
     * Per row, deliberately, and this is the whole of what makes a save survive an edit. The count
     * is part of every action's id, and a single counter for the compile put every later row's id
     * downstream of every earlier row: adding one line at the top of chapter one renamed every
     * action after it, and every save taken past that point stopped resolving. Counted per row, a
     * row's ids depend on that row alone.
     */
    const actionIndexByBlock = new Map<string, number>();
    const nextActionIndex = (blockId: string): number => {
        const next = actionIndexByBlock.get(blockId) ?? 0;
        actionIndexByBlock.set(blockId, next + 1);
        return next;
    };
    const resolveAssetUrl = input.resolveAssetUrl ?? ((assetId: string) => assetId);
    const voiceIndex = indexStoryVoiceUnits(input.document);
    const voiceUrlsByLocale = input.voice
        ? await buildVoiceMapsByLocale({ voice: input.voice, resolveAssetUrl, assetUrlCache, diagnostics, voiceIndex })
        : undefined;
    const voicedUnitIds = voiceUrlsByLocale ? collectVoicedUnitIds(voiceUrlsByLocale) : undefined;
    const voiceVolumesByLocale = input.voice ? buildVoiceVolumesByLocale(input.voice, input.audioClips) : undefined;
    // Built here rather than beside the variable tables further down: a scene's own background and
    // music are resolved while the scenes are created, and a set named there needs the same reader a
    // row's set reference uses.
    const localization = input.localization ? createSceneLocalizationResolver(input.localization) : undefined;
    const audioTracks = input.audioTracks ?? BUILTIN_AUDIO_TRACKS;
    const sceneBackgroundMusic = new Map<string, { sound: Sound; trackId: string; assetId: string; clip: AudioClipRegion | undefined }>();
    const scenesBuild = await createNlrScenes({
        elementIdBindings,
        document: input.document,
        resolveAssetUrl,
        assetUrlCache,
        diagnostics,
        localization,
        voiceIndex,
        voiceUrlsByLocale,
        voiceVolumesByLocale,
        activeVoiceLocale: input.voice?.getVoiceLocale() ?? "",
        audioClips: input.audioClips,
        audioTracks,
        characters: characterSummaries,
        backgroundMusic: sceneBackgroundMusic,
    });
    const allScenes = scenesBuild.scenes;
    // Built only for a host that has a player to tell. Every reference audit and save-anchor compile
    // in the build pipeline comes through here as well, and recording an order for those would be
    // work nobody reads.
    const sceneWarmOrder: Record<string, SceneWarmOrder> | null = input.collectWarmOrder ? {} : null;

    // Single Storable-backed namespace seeded with every saved variable's default. "Every" spans both
    // authoring surfaces since `saved` became a registry scope: the project registry's saved entries
    // and the document's `/save` rows land in one table, and a name declared on both is reported.
    const savedView = collectSavedVariableView(input.document, input.savedVariables);
    const savedVariables = savedVariableDefsFromView(savedView);
    pushSavedNameCollisionDiagnostics(diagnostics, savedView);
    const savedDefaults = collectSavedDefaults(savedVariables);
    // A launch starts the story mid-way, so the saved namespace opens at the snapshot's accumulated
    // values (defaults overlaid with everything set on the path to the target row). Applied AFTER the
    // defaults: the snapshot is the later state, and re-seeding a default over it would rewind it.
    if (input.launch) {
        Object.assign(savedDefaults, input.launch.snapshot.savedVariables);
    }
    const savedPersistent = nlrStory.createPersistent(SAVED_PERSISTENT_NAMESPACE, savedDefaults);
    // Deliberately NOT seeded from `input.launch`: a row-precise launch fabricates a starting state,
    // and pretending the player had already walked the scenes on the way there would put fake
    // entries in a record whose whole job is to say where the player has actually been.
    const visitedPersistent = createStoryVisitedPersistent(nlrStory);
    const persistentVariables = input.persistentVariables ?? {};
    const persistentView = collectPersistentView(input.document, persistentVariables);
    const persistentKeys = mergedPersistentStorageKeys(persistentView);
    pushPersistentNameCollisionDiagnostics(diagnostics, persistentView);

    // Document order, so the Problems panel reads down the story instead of down a UUID sort.
    for (const sourceScene of listScenesInDocumentOrder(input.document)) {
        const scene = restoreJumpChildren(sourceScene);
        reportUnreachableRows(diagnostics, scene);
        const nlrScene = allScenes[scene.id];
        const sceneMusic = sceneBackgroundMusic.get(scene.id);
        const sceneFnCatalog = collectSceneStoryActionFns({
            document: input.document,
            blueprintDocument: input.blueprintDocument,
            scene,
        });
        const ctx: SceneCompileContext = {
            document: input.document,
            nlrStory,
            scene,
            nlrScene,
            allScenes,
            characters,
            characterSummaries,
            avatarAssetIdByUrl,
            avatarBoundCharacterIds,
            savedPersistent,
            visitedPersistent,
            sceneVariables: sceneVariableDefs(scene),
            savedVariables,
            persistentKeys,
            persistentVariables,
            persistence: input.persistence,
            devtools: input.devtools,
            onEndingReached: input.onEndingReached,
            onQuitToPage: input.onQuitToPage,
            storyInput: input.storyInput,
            storyPages: input.storyPages,
            blueprintDocument: input.blueprintDocument,
            localization,
            voicedUnitIds,
            sceneFnCatalog,
            images: new Map(),
            texts: new Map(),
            puppets: new Map(),
            layers: new Map(),
            videos: new Map(),
            // Per scene, like every other stage object: an overlay leaves the stage with the scene
            // that started it, so a name another scene declares is not one this scene can address.
            vfx: new Map(),
            vfxAssetIds: new Map(),
            resolveWeatherClip: input.resolveWeatherClip,
            // Seeded with the scene's configured track under the name the sound-control family
            // defaults to, so `/vol 0.5` on a scene with music means what it looks like.
            sounds: sceneMusic ? new Map([[BGM_SOUND_NAME, sceneMusic.sound]]) : new Map(),
            soundTrackIds: sceneMusic ? new Map([[BGM_SOUND_NAME, sceneMusic.trackId]]) : new Map(),
            soundAssetIds: sceneMusic ? new Map([[BGM_SOUND_NAME, sceneMusic.assetId]]) : new Map(),
            soundClips: sceneMusic ? new Map([[BGM_SOUND_NAME, sceneMusic.clip]]) : new Map(),
            audioClips: input.audioClips,
            audioTracks,
            animations,
            resolveAssetUrl,
            assetUrlCache,
            diagnostics,
            actionIdBindings,
            elementIdBindings,
            nextActionIndex,
            ...(sceneWarmOrder ? {warmOrder: sceneWarmOrder[scene.id] = {
                sceneName: scene.name,
                firstFrame: scenesBuild.initialBackgroundUrls?.[scene.id] ?? null,
                onEntry: [],
                blockOrder: [],
                placeOf: {},
                byBlock: {},
                rows: {},
            }} : {}),
        };
        // Let the registered plugin compile passes read this scene and say what they attach around
        // each row. Before the seeds and before any row compiles, because `compileBlock` reads the
        // result. This call is what makes it the game-compile path: the two preview compilers below
        // never make it, so `ctx.pluginInjections` stays unset there and their snapshots stay free of
        // anything a plugin injected.
        runStoryCompilePasses(ctx);
        ctx.behaviourPlan = createCharacterBehaviourPlan(ctx);
        buildSceneLayers(ctx);
        // Seed declared scene-local defaults at the head of the scene's statement list. They must be
        // statements (not build-time sets): `Scene.local.init` resets the namespace on every scene
        // entry, so the seeds have to re-run each time the scene starts.
        //
        // The visit is recorded from the same position, and for the same reason: it belongs to the
        // moment the scene STARTS, and it must re-run on every entry (a re-entry after a load has to
        // put the id back). Nothing an author writes is involved - Ink's `visited`, Ren'Py's
        // `seen_label` and Yarn's `visited()` are all automatic, and a feature that needs a manual
        // marker row on every scene is a feature nobody turns on.
        const seeds: NlrStatement[] = [
            markStoryVisitedStatement(visitedPersistent, STORY_VISITED_SCENES_KEY, scene.id),
        ];
        for (const def of Object.values(ctx.sceneVariables)) {
            if (def.defaultValue !== undefined) {
                seeds.push(nlrScene.local.set(def.storageKey, def.defaultValue as any));
            }
        }
        const statements = await compileBlockList(ctx, scene.rootBlockIds);
        // The scene's last naming pass: the seeds above, and anything a row's own pass could not see.
        nlrScene.action(nameSceneActions(ctx, [...seeds, ...statements]) as unknown as Parameters<Scene["action"]>[0]);
        sceneElements[scene.id] = { images: ctx.images, texts: ctx.texts, layers: ctx.layers, puppets: ctx.puppets, sounds: ctx.sounds, videos: ctx.videos };
    }

    // Row-precise launch: the story enters through a one-shot pre-posed scene that arrives at the
    // target row's settled state and then plays the real story forward from there. The normal scene
    // stays in `allScenes`, so a later jump back to it re-enters the full scene from the top.
    const nlrEntryScene = input.launch
        ? await buildLaunchEntryScene({
            input,
            launch: input.launch,
            nlrStory,
            allScenes,
            actionIdBindings,
            elementIdBindings,
            diagnostics,
            characters,
            characterSummaries,
            avatarAssetIdByUrl,
            avatarBoundCharacterIds,
            savedPersistent,
            visitedPersistent,
            savedVariables,
            persistentKeys,
            persistentVariables,
            animations,
            resolveAssetUrl,
                assetUrlCache,
            localization,
            voicedUnitIds,
            constructSpeakingScene: scenesBuild.constructSpeakingScene,
            nextActionIndex,
        })
        : allScenes[input.sceneId];
    nlrStory.entry(nlrEntryScene);

    // Last, once every scene (and the launch tail) has had its say about who stood on stage.
    await bindOffstageDefaultAvatars({
        characters,
        characterSummaries,
        avatarBoundCharacterIds,
        avatarAssetIdByUrl,
        resolveAssetUrl,
        assetUrlCache,
        diagnostics,
        localization,
    });

    const sceneLocalNamespaceNames: Record<string, string> = {};
    for (const [sceneId, nlrScene] of Object.entries(allScenes)) {
        sceneLocalNamespaceNames[sceneId] = DevTools.getNamespaceName(nlrScene.local);
    }

    return {
        story: nlrStory,
        scene: nlrEntryScene,
        scenes: allScenes,
        storyId: input.document.id,
        sceneId: entryScene.id,
        actionIdBindings,
        elementIdBindings,
        savedNamespaceName: DevTools.getNamespaceName(savedPersistent),
        savedVariables,
        visitedNamespaceName: DevTools.getNamespaceName(visitedPersistent),
        sceneLocalNamespaceNames,
        ...(sceneWarmOrder ? { sceneWarmOrder } : {}),
        diagnostics,
        characters,
        avatarAssetIdByUrl,
        sceneBackgroundMusicAssetIds: Object.fromEntries(
            Array.from(sceneBackgroundMusic, ([sceneId, music]) => [sceneId, music.assetId] as const),
        ),
        sceneElements,
        setVoiceLocale: scenesBuild.setVoiceLocale,
        getVoicePlayback: scenesBuild.getVoicePlayback,
    };
}

/**
 * Build the row-precise launch entry scene (see {@link CompileInput.launch}). Mirrors the stage
 * preview's pre-pose - construct the snapshot's displayables pre-posed via constructor config and
 * register them in one synchronous step - then, instead of holding, compiles the real playback tail
 * from the target row onward with jumps followed (`previewSingleScene: false`), so control flows into
 * the other, normally-compiled scenes and the run continues as a real playthrough.
 */
async function buildLaunchEntryScene(params: {
    input: CompileInput;
    launch: NonNullable<CompileInput["launch"]>;
    nlrStory: Story;
    allScenes: Record<string, Scene>;
    actionIdBindings: NlrActionIdBinding[];
    elementIdBindings: string[];
    diagnostics: NlrStoryCompileDiagnostic[];
    characters: Map<string, Character>;
    characterSummaries: Map<string, DevModeCharacterSummary>;
    avatarAssetIdByUrl: Map<string, string>;
    avatarBoundCharacterIds: Set<string>;
    savedPersistent: Persistent<Record<string, StoryLiteralValue>>;
    visitedPersistent: Persistent<StoryVisitedContent>;
    savedVariables: Record<string, StorySavedVariableDefinition>;
    persistentKeys: Set<string>;
    persistentVariables: PersistentVariableRuntimeTable;
    animations: Map<string, StoryAnimationAsset>;
    resolveAssetUrl: Required<CompileInput>["resolveAssetUrl"];
    assetUrlCache: AssetUrlCache;
    localization?: SceneLocalizationResolver;
    voicedUnitIds?: ReadonlySet<string>;
    constructSpeakingScene: ExtraSceneVoices;
    nextActionIndex: (blockId: string) => number;
}): Promise<Scene> {
    const { input, launch, nlrStory, allScenes, diagnostics, resolveAssetUrl, assetUrlCache } = params;
    const snapshot = launch.snapshot;
    const scene = input.document.scenes[input.sceneId];
    if (!scene) {
        throw new Error(`Scene not found: ${input.sceneId}`);
    }

    // Snapshot background wins; otherwise the scene's default initial background.
    const backgroundSrc = snapshot.background?.assetId
        ? await resolveAssetUrlCached({
            assetId: snapshot.background.assetId,
            assetType: "image",
            blockId: SCENE_INITIAL_BACKGROUND_BLOCK_ID,
            resolveAssetUrl,
            assetUrlCache,
            diagnostics,
            owner: say("story.compile.owner.sceneBackground", { scene: sceneDisplayName(scene) }),
        })
        : snapshot.background?.color
            ?? await resolveSceneInitialBackground({
                scene,
                resolveAssetUrl,
                assetUrlCache,
                diagnostics,
                ...(params.localization ? { localization: params.localization } : {}),
            });
    // A row-precise launch replaces the scene, so it has to carry the scene's music too - otherwise
    // "play from here" is the one way to enter a scene silently. Which track that is at the target
    // row is the walk's answer (`snapshot.music`), and it is started below; the scene's own track is
    // resolved here because it is the answer until a `/bgm` row replaces it, and because its fade is
    // the one the scene's music leaves with.
    const audioTracks = input.audioTracks ?? BUILTIN_AUDIO_TRACKS;
    const sceneMusic = await resolveSceneBackgroundMusic({
        scene,
        audioClips: input.audioClips,
        audioTracks,
        resolveAssetUrl,
        assetUrlCache,
        diagnostics,
        ...(params.localization ? { localization: params.localization } : {}),
    });
    // It plays the rest of the scene's lines, so it carries the scene's takes as well: the engine
    // looks a line's take up in the scene playing it, and without the table every line from the
    // target row to the scene's end was silent here while the same lines spoke from the title.
    const launchScene = params.constructSpeakingScene(scene.id, voices => new Scene(
        sceneRuntimeName(scene),
        {
            ...(backgroundSrc ? { background: backgroundSrc } : {}),
            // The fade the engine stops the scene's music with when the story leaves the scene - the
            // scene's own, whichever track is playing by then, as in a playthrough. No track goes in
            // the config: the scene would start it in its init, before anything here could turn it
            // down, pause it or swap it for the one a `/bgm` row put on.
            ...(sceneMusic ? { backgroundMusicFade: sceneMusic.fadeMs } : {}),
            ...(voices ? { voices } : {}),
            ...sceneBackgroundLayerConfig(scene),
        } as any,
    ));
    const launchIdPrefix = launchSceneIdPrefix(scene.id, launch.targetBlockId ?? "");
    setSceneOwnElementIds(params.elementIdBindings, launchScene, `${launchIdPrefix}:scene`);

    const ctx: SceneCompileContext = {
        document: input.document,
        nlrStory,
        scene,
        nlrScene: launchScene,
        allScenes,
        previewSingleScene: false,
        characters: params.characters,
        characterSummaries: params.characterSummaries,
        avatarAssetIdByUrl: params.avatarAssetIdByUrl,
        avatarBoundCharacterIds: params.avatarBoundCharacterIds,
        savedPersistent: params.savedPersistent,
        visitedPersistent: params.visitedPersistent,
        sceneVariables: sceneVariableDefs(scene),
        savedVariables: params.savedVariables,
        persistentKeys: params.persistentKeys,
        persistentVariables: params.persistentVariables,
        persistence: input.persistence,
        devtools: input.devtools,
        onEndingReached: input.onEndingReached,
        onQuitToPage: input.onQuitToPage,
        storyInput: input.storyInput,
        storyPages: input.storyPages,
        blueprintDocument: input.blueprintDocument,
        localization: params.localization,
        voicedUnitIds: params.voicedUnitIds,
        sceneFnCatalog: collectSceneStoryActionFns({
            document: input.document,
            blueprintDocument: input.blueprintDocument,
            scene,
        }),
        images: new Map(),
        texts: new Map(),
        puppets: new Map(),
        layers: new Map(),
        videos: new Map(),
        vfx: new Map(),
        vfxAssetIds: new Map(),
        resolveWeatherClip: params.input.resolveWeatherClip,
        // Filled below, from the walk: the music on the channel at the target row and every handle
        // the scene's rows start - see `compileLaunchMusic` and `compileLaunchSounds`.
        sounds: new Map(),
        soundTrackIds: new Map(),
        soundAssetIds: new Map(),
        soundClips: new Map(),
        audioClips: input.audioClips,
        audioTracks,
        animations: params.animations,
        resolveAssetUrl,
        assetUrlCache,
        diagnostics,
        actionIdBindings: params.actionIdBindings,
        elementIdBindings: params.elementIdBindings,
        launchElementIdPrefix: launchIdPrefix,
        nextActionIndex: params.nextActionIndex,
    };

    ctx.behaviourPlan = createCharacterBehaviourPlan(ctx);

    // The stage as it stands at the target row, followed by everything the rest of the scene
    // declares that this path never reached. The second half is not stage state and arrives hidden:
    // it is here so the tail's rows find the objects a full compile of the scene would have
    // registered for them - see `StoryStageSnapshot.declarations`. The real state goes first, so a
    // name that IS on stage is always built from its own record.
    const preposed = [...snapshot.displayables, ...snapshot.declarations];

    // The scene's layers first so images/texts can bind to them, pre-posed as the target row left them.
    buildSceneLayers(ctx, preposed);
    const registrations = await prePoseSnapshotElements(ctx, preposed);
    // Registered by hand rather than reached by a row, so story construction never names these: an
    // element no action calls keeps whatever id it had. They take their own stable names now rather
    // than a counter's, which is both unique (the engine keys their React nodes by it) and the name
    // a save written in this launch carries for them.
    registrations.forEach(registration => {
        DevTools.setElementId(registration.element as any, sceneElementStaticId(ctx, registration.kind, registration.key));
    });

    const statements: NlrStatement[] = [];
    // Seed scene variables to the snapshot's accumulated values, so conditions and interpolations in
    // the tail read the state as it was on the path to the target row.
    for (const def of Object.values(ctx.sceneVariables)) {
        const value = snapshotSceneVariableValue(snapshot, def);
        statements.push(launchScene.local.set(def.storageKey, value as any));
    }
    // The names the walked path's `/rename` rows left, so the first line of the tail is spoken under
    // the name a playthrough shows there rather than the one the cast gives.
    statements.push(...compileSnapshotRenames(ctx, snapshot.renames));

    // One synchronous injection step: register the pre-posed elements and apply built-in-singleton props.
    const backgroundProps = snapshot.backgroundProps;
    const builtinLayerProps = snapshot.builtinLayerProps;
    // The stage camera is a story-level singleton pre-posed exactly like the built-in layers: its pan/
    // zoom/rotate settle instantly here so a launch that starts after a `/camera zoom` opens on the
    // real shot, not a neutral one. Its darkness rides the residual-effects pass below.
    const cameraProps = snapshot.camera?.props ?? {};
    statements.push(Script.execute(((scriptCtx: ScriptCtx) => {
        for (const registration of registrations) {
            DevTools.registerDisplayable(scriptCtx.gameState, registration.element as any, launchScene, registration.layer ?? null);
        }
        if (Object.keys(backgroundProps).length > 0) {
            DevTools.setDisplayableTransformProps(scriptCtx.gameState, launchScene.background as any, backgroundProps);
        }
        if (Object.keys(builtinLayerProps.backgroundLayer).length > 0) {
            DevTools.setDisplayableTransformProps(scriptCtx.gameState, launchScene.backgroundLayer as any, builtinLayerProps.backgroundLayer);
        }
        if (Object.keys(builtinLayerProps.displayableLayer).length > 0) {
            DevTools.setDisplayableTransformProps(scriptCtx.gameState, launchScene.displayableLayer as any, builtinLayerProps.displayableLayer);
        }
        if (Object.keys(cameraProps).length > 0) {
            DevTools.setDisplayableTransformProps(scriptCtx.gameState, nlrStory.camera as any, cameraProps);
        }
    }) as any));

    // Residual instant effects (mask/clip/filter/darken end states) re-applied at duration 0.
    for (const record of snapshot.displayables) {
        const element = record.kind === "image"
            ? ctx.images.get(normalizeObjectName(record.objectName))
            : record.kind === "text"
                ? ctx.texts.get(normalizeObjectName(record.objectName))
                : ctx.layers.get(normalizeObjectName(record.objectName));
        if (element) {
            statements.push(...await compileSnapshotEffects(ctx, element, record.effects));
        }
    }
    statements.push(...await compileSnapshotEffects(ctx, launchScene.background, snapshot.backgroundEffects));
    // Camera darkness settles through the same `darken(d, 0)` channel `/camera darken` uses.
    if (snapshot.camera) {
        statements.push(...await compileSnapshotEffects(ctx, nlrStory.camera, snapshot.camera.effects));
    }

    // A loop is state at the target row, not a pose, so it is replayed as its own call rather than
    // pre-posed. Without this a launch from a row after `/transform hero loop` would open on a
    // character who has stopped breathing - while a SAVE taken at the same row restores the motion,
    // which is the disagreement this closes.
    for (const record of snapshot.displayables) {
        if (!record.loop) {
            continue;
        }
        const element = record.kind === "image"
            ? ctx.images.get(normalizeObjectName(record.objectName))
            : record.kind === "text"
                ? ctx.texts.get(normalizeObjectName(record.objectName))
                : ctx.layers.get(normalizeObjectName(record.objectName));
        const statement = element && compileSnapshotLoop(ctx, element, record.loop, params.launch.targetBlockId ?? "");
        if (statement) {
            statements.push(statement);
        }
    }
    if (snapshot.camera?.loop) {
        const statement = compileSnapshotLoop(ctx, nlrStory.camera, snapshot.camera.loop, params.launch.targetBlockId ?? "");
        if (statement) {
            statements.push(statement);
        }
    }

    // Clips, the Actionable half of the same two lists: every clip the scene declares is built here
    // so the tail's rows find it in the registry a full compile would have given them, and the ones
    // the walked path left on the stage are put back on it - the engine refuses to pause, stop, seek
    // or hide a clip that is not there, so registering the name alone would turn the compile's
    // "not on stage" into a runtime error. A clip the tail itself declares is built here first and
    // handed back to that row by `getVideo`, which is the same object either way.
    for (const record of snapshot.videos) {
        if (!record.assetId) {
            // A declaring row with no clip is reported where the scene itself compiles.
            continue;
        }
        const video = await getVideo(ctx, record.objectName, record.assetId, record.muted, record.sourceBlockId);
        if (!video) {
            continue;
        }
        if (record.staged) {
            statements.push(video.preload());
        }
    }

    // Overlays, on the same terms as clips - every one the scene declares is built so the tail finds
    // it - with one difference: an overlay loops, so the one the walked path left showing can be shown
    // again faithfully, and is, at once. It is the target row's stage, not a reveal.
    for (const record of snapshot.vfx) {
        const source = scene.blocks[record.sourceBlockId];
        if (!source || source.kind !== "action" || source.payload.action !== "vfx") {
            continue;
        }
        const vfx = await getVfx(ctx, source.payload, record.sourceBlockId);
        if (!vfx) {
            continue;
        }
        if (!record.staged) {
            continue;
        }
        statements.push(vfx.preload());
        const shownBy = record.shownBy ? scene.blocks[record.shownBy] : undefined;
        if (shownBy && shownBy.kind === "action" && shownBy.payload.action === "vfx") {
            const shown = shownBy.payload;
            statements.push(vfx.show({
                ...(shown.opacity !== undefined ? { opacity: Math.min(1, Math.max(0, finiteOr(shown.opacity, 1))) } : {}),
                ...(shown.rate !== undefined ? { rate: Math.max(0, finiteOr(shown.rate, 1)) } : {}),
            } as any));
        }
        if (record.rate !== undefined) {
            statements.push(vfx.setPlaybackRate(Math.max(0, finiteOr(record.rate, 1))));
        }
        if (record.paused) {
            statements.push(vfx.pause());
        }
    }

    // Sound, last before the tail so it is heard with the first line rather than over the setup:
    // the track on the music channel at the target row, and every handle the scene's rows start -
    // built so the tail's `/vol` and `/stop` find them, and started again where the walk left them
    // playing.
    statements.push(...await compileLaunchMusic(ctx, snapshot.music, sceneMusic, `${launchIdPrefix}:scene`));
    statements.push(...await compileLaunchSounds(ctx, snapshot.sounds));

    statements.push(...seedCharacterBehaviourState(ctx, snapshot));

    // Play the real story forward from the target row, following jumps into the other scenes.
    const plan = collectStoryPlaybackPlan(scene, launch.targetBlockId, { followJumps: true });
    statements.push(...await compilePlaybackTail(ctx, plan));

    // Injected elements bypass NLR's preload prediction, so register every resolved image URL.
    for (const [cacheKey, url] of assetUrlCache) {
        if (cacheKey.startsWith("image:") && url) {
            launchScene.preloadImage(url);
        }
    }

    launchScene.action(nameSceneActions(ctx, statements) as unknown as Parameters<Scene["action"]>[0]);
    return launchScene;
}

/** A compiled statement that synchronously invokes a host callback when execution reaches it. */
function previewMarker(callback: () => void): NlrStatement {
    return Script.execute(() => {
        callback();
    });
}

function snapshotSceneVariableValue(snapshot: StoryStageSnapshot, def: StorySceneVariableDefinition): StoryLiteralValue {
    const assigned = snapshot.sceneVariables[def.storageKey];
    return assigned === undefined ? def.defaultValue ?? null : assigned;
}

/**
 * Compile a Studio-computed stage snapshot into a minimal "state player" story: one scene whose
 * elements are constructed pre-posed at their settled transform state (constructor config, so the
 * pose survives `newGame()`), registered in a single synchronous `Script` via
 * `DevTools.registerDisplayable`, followed by the target block's own action between the two
 * markers. No runtime fast-forwarding is involved - the compiled story IS the state, and looping
 * a replay is a plain `newGame()`.
 */
export async function compileStagePreviewToNlr(input: StagePreviewCompileInput): Promise<CompiledNlrStory> {
    const scene = input.document.scenes[input.sceneId];
    if (!scene) {
        throw new Error(`Scene not found: ${input.sceneId}`);
    }
    const snapshot = input.snapshot;
    const diagnostics: NlrStoryCompileDiagnostic[] = snapshot.diagnostics.map(entry => ({ ...entry }));
    const actionIdBindings: NlrActionIdBinding[] = [];
    const elementIdBindings: string[] = [];
    const characterSummaries = new Map((input.characters ?? []).map(character => [character.id, character]));
    const animations = new Map(Object.entries(input.animations ?? {}));
    const assetUrlCache = new AssetUrlCache(input.assetNames);
    const resolveAssetUrl = input.resolveAssetUrl ?? ((assetId: string) => assetId);
    /**
     * How many actions a row has already produced.
     *
     * Per row, deliberately, and this is the whole of what makes a save survive an edit. The count
     * is part of every action's id, and a single counter for the compile put every later row's id
     * downstream of every earlier row: adding one line at the top of chapter one renamed every
     * action after it, and every save taken past that point stopped resolving. Counted per row, a
     * row's ids depend on that row alone.
     */
    const actionIndexByBlock = new Map<string, number>();
    const nextActionIndex = (blockId: string): number => {
        const next = actionIndexByBlock.get(blockId) ?? 0;
        actionIndexByBlock.set(blockId, next + 1);
        return next;
    };

    const nlrStory = new Story(`${input.document.name || input.document.id} (preview)`);
    // Same merged saved table as a full compile - the preview must agree with the game about which
    // saved variables exist, or a registry-backed one would resolve here and not there.
    const savedView = collectSavedVariableView(input.document, input.savedVariables);
    const savedVariables = savedVariableDefsFromView(savedView);
    pushSavedNameCollisionDiagnostics(diagnostics, savedView);
    const savedDefaults = collectSavedDefaults(savedVariables);
    Object.assign(savedDefaults, snapshot.savedVariables);
    const savedPersistent = nlrStory.createPersistent(SAVED_PERSISTENT_NAMESPACE, savedDefaults);
    // The preview compiles a single row, not a playthrough, so nothing here ever records a visit -
    // the namespace exists only because `SceneCompileContext` requires one and a choice row inside
    // the previewed block still compiles its (never-taken) option branches.
    const visitedPersistent = createStoryVisitedPersistent(nlrStory);

    // Snapshot background wins; otherwise the scene's default initial background.
    const backgroundSrc = snapshot.background?.assetId
        ? await resolveAssetUrlCached({
            assetId: snapshot.background.assetId,
            assetType: "image",
            blockId: SCENE_INITIAL_BACKGROUND_BLOCK_ID,
            resolveAssetUrl,
            assetUrlCache,
            diagnostics,
            owner: say("story.compile.owner.sceneBackground", { scene: sceneDisplayName(scene) }),
        })
        : snapshot.background?.color
            ?? await resolveSceneInitialBackground({ scene, resolveAssetUrl, assetUrlCache, diagnostics });
    const previewSceneConfig = { ...(backgroundSrc ? { background: backgroundSrc } : {}), ...sceneBackgroundLayerConfig(scene) };
    const previewScene = new Scene(
        sceneRuntimeName(scene),
        Object.keys(previewSceneConfig).length > 0 ? previewSceneConfig as any : undefined,
    );

    const previewPersistentView = collectPersistentView(input.document, input.persistentVariables);
    pushPersistentNameCollisionDiagnostics(diagnostics, previewPersistentView);
    const ctx: SceneCompileContext = {
        document: input.document,
        nlrStory,
        scene,
        nlrScene: previewScene,
        allScenes: { [scene.id]: previewScene },
        previewSingleScene: true,
        dropTextPauses: input.skipTyping === true,
        characters: new Map(),
        characterSummaries,
        avatarAssetIdByUrl: new Map(),
        avatarBoundCharacterIds: new Set(),
        savedPersistent,
        visitedPersistent,
        sceneVariables: sceneVariableDefs(scene),
        savedVariables,
        persistentKeys: mergedPersistentStorageKeys(previewPersistentView),
        persistentVariables: input.persistentVariables ?? {},
        persistence: input.persistence,
        devtools: input.devtools,
        blueprintDocument: input.blueprintDocument,
        sceneFnCatalog: collectSceneStoryActionFns({
            document: input.document,
            blueprintDocument: input.blueprintDocument,
            scene,
        }),
        images: new Map(),
        texts: new Map(),
        puppets: new Map(),
        layers: new Map(),
        videos: new Map(),
        vfx: new Map(),
        vfxAssetIds: new Map(),
        sounds: new Map(),
        soundTrackIds: new Map(),
        soundAssetIds: new Map(),
        soundClips: new Map(),
        audioClips: input.audioClips,
        audioTracks: input.audioTracks ?? BUILTIN_AUDIO_TRACKS,
        animations,
        resolveAssetUrl,
        resolveWeatherClip: input.resolveWeatherClip,
        assetUrlCache,
        diagnostics,
        actionIdBindings,
        elementIdBindings,
        nextActionIndex,
    };

    // The scene's layers first so images/texts can bind to them, pre-posed as the row left them.
    // The row being previewed is a line the cast may react to, and the still under it already
    // carries what earlier lines' behaviours did (the walk applies them), so the line's own runs too.
    ctx.behaviourPlan = createCharacterBehaviourPlan(ctx);
    buildSceneLayers(ctx, snapshot.displayables);
    const registrations = await prePoseSnapshotElements(ctx, snapshot.displayables);
    // Injected elements sit outside the action tree, so story construction never assigns them
    // ids - give each a unique one or they collide as React keys on the stage.
    registrations.forEach((registration, index) => {
        DevTools.setElementId(registration.element as any, `preview-e-${index}`);
    });

    const statements: NlrStatement[] = [];
    // Seed scene variables (defaults overlaid with the snapshot's assignments) so conditions and
    // inline interpolations in the target line read the accumulated values.
    for (const def of Object.values(ctx.sceneVariables)) {
        const value = snapshotSceneVariableValue(snapshot, def);
        statements.push(previewScene.local.set(def.storageKey, value as any));
    }
    // And the speaker names the path left, so a previewed line shows the name it is played under.
    statements.push(...compileSnapshotRenames(ctx, snapshot.renames));

    // One synchronous injection step: register pre-posed elements into the render tree and apply
    // props accumulated against the built-in singletons (scene background / built-in layers).
    const backgroundProps = snapshot.backgroundProps;
    const builtinLayerProps = snapshot.builtinLayerProps;
    // The camera too, as a launch poses it: a still of a row after a pan is a still of the panned
    // shot - and of the layers at their distances inside it - not of a camera that never moved.
    const cameraProps = snapshot.camera?.props ?? {};
    statements.push(Script.execute(((scriptCtx: ScriptCtx) => {
        for (const registration of registrations) {
            DevTools.registerDisplayable(scriptCtx.gameState, registration.element as any, previewScene, registration.layer ?? null);
        }
        if (Object.keys(cameraProps).length > 0) {
            DevTools.setDisplayableTransformProps(scriptCtx.gameState, nlrStory.camera as any, cameraProps);
        }
        if (Object.keys(backgroundProps).length > 0) {
            DevTools.setDisplayableTransformProps(scriptCtx.gameState, previewScene.background as any, backgroundProps);
        }
        if (Object.keys(builtinLayerProps.backgroundLayer).length > 0) {
            DevTools.setDisplayableTransformProps(scriptCtx.gameState, previewScene.backgroundLayer as any, builtinLayerProps.backgroundLayer);
        }
        if (Object.keys(builtinLayerProps.displayableLayer).length > 0) {
            DevTools.setDisplayableTransformProps(scriptCtx.gameState, previewScene.displayableLayer as any, builtinLayerProps.displayableLayer);
        }
    }) as any));

    // Residual instant effects (mask/clip/filter/darken end states) re-applied at duration 0.
    for (const record of snapshot.displayables) {
        const element = record.kind === "image"
            ? ctx.images.get(normalizeObjectName(record.objectName))
            : record.kind === "text"
                ? ctx.texts.get(normalizeObjectName(record.objectName))
                : ctx.layers.get(normalizeObjectName(record.objectName));
        if (element) {
            statements.push(...await compileSnapshotEffects(ctx, element, record.effects));
        }
    }
    statements.push(...await compileSnapshotEffects(ctx, previewScene.background, snapshot.backgroundEffects));
    if (snapshot.camera) {
        statements.push(...await compileSnapshotEffects(ctx, nlrStory.camera, snapshot.camera.effects));
    }

    // The stage is now a faithful still of the snapshot; hold here until the host reveals the
    // buffer so the target's own action plays entirely on a visible stage.
    if (input.onStagePosed) {
        statements.push(previewMarker(input.onStagePosed));
    }
    if (input.revealGate) {
        statements.push(Control.sleep(input.revealGate));
    }

    statements.push(...seedCharacterBehaviourState(ctx, snapshot));
    statements.push(previewMarker(input.onBeforeTarget));
    let playbackStop: StoryPlaybackStop | undefined;
    if (input.continuous) {
        const plan = collectStoryPlaybackPlan(scene, input.targetBlockId);
        playbackStop = plan.stop;
        statements.push(...await compilePlaybackTail(ctx, plan));
        // A jump nested inside a container is invisible to the walk, so the plan reports the scene as
        // running to its end. If compiling the tail met one, that is the real stop.
        if (playbackStop.reason === "sceneEnd" && ctx.previewEncounteredJump) {
            playbackStop = { reason: "jump", ...ctx.previewEncounteredJump, followed: false };
        }
    } else {
        const targetBlock = input.targetBlockId ? scene.blocks[input.targetBlockId] : undefined;
        if (targetBlock) {
            let own = await compilePreviewTargetOwnStatements(ctx, targetBlock, input.onChoiceTaken);
            if (snapshot.nvl && own.length > 0) {
                own = [previewScene.nvl({ duration: 0 } as any, own as any)];
            }
            statements.push(...own);
        }
    }
    statements.push(previewMarker(input.onAfterTarget));

    // Before the preload sweep below, so a fallback avatar this resolves is warmed with the rest.
    await bindOffstageDefaultAvatars({
        characters: ctx.characters,
        characterSummaries,
        avatarBoundCharacterIds: ctx.avatarBoundCharacterIds,
        avatarAssetIdByUrl: ctx.avatarAssetIdByUrl,
        resolveAssetUrl,
        assetUrlCache,
        diagnostics,
        localization: ctx.localization,
    });

    // Register every image URL this compile resolved (snapshot poses AND the target's own
    // sources) with the scene's preloader - injected elements bypass NLR's usual preload
    // prediction, which would otherwise warn per image.
    for (const [cacheKey, url] of assetUrlCache) {
        if (cacheKey.startsWith("image:") && url) {
            previewScene.preloadImage(url);
        }
    }

    previewScene.action(nameSceneActions(ctx, statements) as unknown as Parameters<Scene["action"]>[0]);
    nlrStory.entry(previewScene);

    return {
        story: nlrStory,
        scene: previewScene,
        scenes: { [scene.id]: previewScene },
        storyId: input.document.id,
        sceneId: scene.id,
        actionIdBindings,
        elementIdBindings,
        savedNamespaceName: DevTools.getNamespaceName(savedPersistent),
        savedVariables,
        visitedNamespaceName: DevTools.getNamespaceName(visitedPersistent),
        sceneLocalNamespaceNames: { [scene.id]: DevTools.getNamespaceName(previewScene.local) },
        diagnostics,
        characters: ctx.characters,
        avatarAssetIdByUrl: ctx.avatarAssetIdByUrl,
        sceneElements: { [scene.id]: { images: ctx.images, texts: ctx.texts, layers: ctx.layers, puppets: ctx.puppets, sounds: ctx.sounds, videos: ctx.videos } },
        playbackStop,
    };
}

/**
 * Compile a continuous-playback tail: every block that runs from the start row onwards, in
 * execution order. Consecutive in-NVL steps share one `nvl` wrapper, so a run of NVL lines
 * accumulates in a single NVL screen instead of restarting the mode on every line.
 */
async function compilePlaybackTail(ctx: SceneCompileContext, plan: StoryPlaybackPlan): Promise<NlrStatement[]> {
    const statements: NlrStatement[] = [];
    for (const group of groupPlaybackStepsByNvl(plan.steps)) {
        const body: NlrStatement[] = [];
        for (const step of group.steps) {
            const block = ctx.scene.blocks[step.blockId];
            if (!block) {
                continue;
            }
            // A branch entry (menu option / condition branch) is a label, not an action: playback
            // was *entered* inside it, so its body is what plays — the container is already behind us.
            body.push(...step.bodyOnly
                ? await compileBlockList(ctx, block.childrenIds)
                : await compileBlock(ctx, block.id));
        }
        if (group.insideNvl && body.length > 0) {
            statements.push(ctx.nlrScene.nvl({ duration: 0 } as any, body as any));
        } else {
            statements.push(...body);
        }
    }
    // Only the preview holds at a jump. A launch emits it and control leaves for the target scene,
    // so there is nothing to report - the row did exactly what it says.
    if (plan.stop.reason === "jump" && !plan.stop.followed) {
        const targetScene = ctx.document.scenes[plan.stop.targetSceneId];
        diagnostic(
            ctx,
            "warning",
            plan.stop.blockId,
            `Playback ends here: the preview runs one scene, so it holds before the jump to ${targetScene?.name || plan.stop.targetSceneId || "(empty)"}.`,
        );
    }
    return statements;
}

/** One element a snapshot pre-poses, with the stage key and element kind its static id is built from. */
type PrePosedElement = {
    element: Image | Text | Puppet;
    layer: Layer | undefined;
    kind: "image" | "text" | "puppet";
    key: string;
};

/**
 * Build every image, text and puppet a stage snapshot records, at its settled pose.
 *
 * Shared by the row-precise launch and the stage preview, which differ only in the ids they give the
 * result. The caller builds the scene's layers first so each element can bind to its own.
 *
 * The snapshot files every character as an image record, but a puppet character is a different
 * element class. It is posed as its own box, so the rows after the target address it and no
 * stand-in image is drawn beside it.
 */
async function prePoseSnapshotElements(
    ctx: SceneCompileContext,
    records: readonly StageSnapshotDisplayable[],
): Promise<PrePosedElement[]> {
    const posed: PrePosedElement[] = [];
    for (const record of records) {
        if (record.kind === "layer") {
            continue;
        }
        const layer = resolveLayerForRef(ctx, record.layer);
        const key = normalizeObjectName(record.objectName);
        const source = record.kind === "image" && record.source?.type === "character" ? record.source : null;
        const appearance = source?.characterId ? ctx.characterSummaries.get(source.characterId)?.appearance : undefined;
        if (source && appearance?.kind === "puppet") {
            const puppet = await getPuppetElement(
                ctx,
                record.objectName,
                characterNameById(ctx, source.characterId),
                appearance,
                record.sourceBlockId ?? record.objectName,
                characterEntranceDefaults(ctx, source.characterId),
                snapshotPoseProps(record),
            );
            if (puppet) {
                if (layer) {
                    puppet.useLayer(layer);
                }
                posed.push({ element: puppet, layer, kind: "puppet", key });
            }
            continue;
        }
        if (record.kind === "image") {
            const src = await resolveSnapshotImageSource(ctx, record);
            const image = getImage(ctx, record.objectName, {
                autoFit: record.autoFit ?? false,
                layer,
                src: src ?? undefined,
                initialProps: snapshotPoseProps(record),
            });
            // A pre-posed character is on stage before any row of its own runs, so its portrait has
            // to be registered here too - otherwise the speaker shows no avatar until they next
            // enter or change expression.
            if (source) {
                await bindCharacterPortrait(ctx, source.characterId, image);
            }
            posed.push({ element: image, layer, kind: "image", key });
        } else {
            const text = getText(ctx, record.objectName, {
                text: record.text ?? "",
                fontSize: record.fontSize,
                fontColor: record.fontColor,
                layer,
                initialProps: snapshotPoseProps(record),
            });
            posed.push({ element: text, layer, kind: "text", key });
        }
    }
    return posed;
}

/** Constructor-config pose: settled props with visibility folded into opacity. */
function snapshotPoseProps(record: StageSnapshotDisplayable): Record<string, unknown> {
    const props = { ...record.props };
    if (props.opacity === undefined) {
        props.opacity = record.visible ? 1 : 0;
    }
    return props;
}

/**
 * The `src` a pre-posed snapshot element is CONSTRUCTED with.
 *
 * A layered character has to be rebuilt as its whole stack here, not as the single url a preset
 * character resolves to: an Image's src shape is fixed in its constructor, and every later row for
 * that character changes tags rather than the source. Handing it a url would leave the portrait
 * unable to accept a tag change at all - the engine rejects the whole story for it while registering
 * preloadable sources, so a mid-scene launch into a scene with a layered character crashed the
 * player instead of starting.
 */
async function resolveSnapshotImageSource(
    ctx: SceneCompileContext,
    record: StageSnapshotDisplayable,
): Promise<string | { layers: (string | null | Record<string, string | null>)[]; defaults: string[] } | null> {
    const source = record.source;
    const blockId = record.sourceBlockId ?? record.objectName;
    if (!source) {
        return null;
    }
    if (source.type === "asset") {
        return resolveAsset(ctx, source.assetId, "image", blockId);
    }
    if (source.type === "color") {
        return source.color;
    }
    // The snapshot accumulated the tag selection row by row, so the stack opens on the look the
    // character wore at the launch row rather than on its declared default.
    const layered = await resolveCharacterLayeredSrc(ctx, source.characterId, blockId, source.tags);
    if (layered) {
        return layered;
    }
    return resolveCharacterImageUrl(ctx, source.characterId, source.pose, blockId);
}

/** Re-apply a snapshot record's residual effects as instant statements (see `INSTANT_TRANSFORM_MS`). */
async function compileSnapshotEffects(ctx: SceneCompileContext, element: any, effects: StageSnapshotEffects): Promise<NlrStatement[]> {
    const statements: NlrStatement[] = [];
    const instant = instantTransformOptions();
    if (effects.mask === "clear" && typeof element.clearMask === "function") {
        statements.push(element.clearMask(instant));
    } else if (effects.mask && effects.mask !== "clear" && typeof element.mask === "function") {
        const src = await resolveAsset(ctx, effects.mask.assetId, "image", "__preview_effect");
        if (src) {
            statements.push(element.mask(src, instant));
        }
    }
    if (effects.clip === "clear" && typeof element.clearClip === "function") {
        statements.push(element.clearClip(instant));
    } else if (effects.clip && effects.clip !== "clear" && typeof element.clip === "function") {
        statements.push(element.clip(effects.clip.clipPath, instant));
    }
    if (effects.filter === "clear" && typeof element.clearFilter === "function") {
        statements.push(element.clearFilter(instant));
    } else if (effects.filter && effects.filter !== "clear" && typeof element.filter === "function") {
        statements.push(element.filter(effects.filter.filter, instant));
    }
    if (effects.darkness !== undefined && typeof element.darken === "function") {
        statements.push(element.darken(effects.darkness, 0));
    }
    return statements;
}

async function createNlrScenes(options: {
    voiceIndex?: StoryVoiceIndex;
    document: StoryDocument;
    /** For the sets a scene's own two asset fields may name. Absent in a project with no languages. */
    localization?: SceneLocalizationResolver;
    resolveAssetUrl: Required<CompileInput>["resolveAssetUrl"];
    assetUrlCache: AssetUrlCache;
    diagnostics: NlrStoryCompileDiagnostic[];
    /** Where the ids stamped on each scene's own elements are recorded. */
    elementIdBindings: string[];
    /** Every voice language's unit id → clip URL map. Voice ids are global, so one table serves every scene. */
    voiceUrlsByLocale?: Record<string, Record<string, string>>;
    /** Every voice language's unit id → volume, for the takes their gain turns down. */
    voiceVolumesByLocale?: Record<string, Record<string, number>>;
    /** Which language the scenes open on. */
    activeVoiceLocale?: string;
    /** Asset id → marked in/out points, so a scene's own track loops where the author marked it. */
    audioClips?: Record<string, AudioClipRegion>;
    /** The project's audio tracks, so a scene's music resolves its bus like every other row. */
    audioTracks: readonly ProjectAudioTrack[];
    /** Character summaries by id, so each voice take lands on its speaker's bus. */
    characters: ReadonlyMap<string, DevModeCharacterSummary>;
    /**
     * Filled with each scene's configured track, keyed by Studio scene id.
     *
     * The caller seeds it into that scene's sound registry under the reserved name `bgm`, which is
     * what makes `/vol 0.5` and `/seek bgm 30` address the scene's own music. Without it the control
     * family would answer "no background music is set" on precisely the scene that has some. The
     * audio track and the clip ride along for the same reason: a later `/vol` on that handle has to
     * reach the bus the scene's music was built on, not the built-in fallback's, and fold in the
     * same clip's gain.
     */
    backgroundMusic?: Map<string, { sound: Sound; trackId: string; assetId: string; clip: AudioClipRegion | undefined }>;
}): Promise<{
    scenes: Record<string, Scene>;
    setVoiceLocale: (locale: string) => boolean;
    getVoicePlayback: (unitId: string) => VoicePlayback | null;
    /** The image each scene opens on, by Studio scene id; absent for a scene opening on a colour. */
    initialBackgroundUrls: Record<string, string>;
    /** Construct one more scene that speaks a document scene's lines; see {@link ExtraSceneVoices}. */
    constructSpeakingScene: ExtraSceneVoices;
}> {
    const { voiceIndex: providedVoiceIndex, ...input } = options;
    const scenes: Record<string, Scene> = {};

    /**
     * The take tables, and the live objects the scenes actually read.
     *
     * `Scene.getVoice` reads `config.voices[id]` fresh on every line, so repopulating that object in
     * place is all it takes to change dub language mid-game - no recompile, no remount, no restart.
     *
     * The catch, and it is only visible in a running game: **`Scene` copies the config it is handed**,
     * so the object passed to the constructor is NOT the object the scene ends up reading. Mutating
     * the one we built here changed nothing and the switch silently did nothing - the same shape of
     * defect ("ships, never works") this whole change exists to remove. So each scene's own table is
     * collected after construction and they are all rewritten together.
     *
     * That copy is also why the tables are cut per scene rather than shared: see
     * {@link indexStoryVoiceUnits}. Each scene is handed only the units its own lines speak, so what
     * the engine copies is the script's takes once rather than once per scene.
     */
    const voiceIndex = providedVoiceIndex ?? indexStoryVoiceUnits(input.document);
    const busIdByUnit = voiceBusIdByUnit({
        voiceIndex,
        characters: input.characters,
        audioTracks: input.audioTracks,
    });
    const unitIdsByScene = voiceIndex.unitsByScene;
    const urlsByLocale = input.voiceUrlsByLocale ?? {};
    /**
     * Per language, per scene: only that scene's takes - built the first time that language is
     * asked for, and kept.
     *
     * Lazily, because a compile installs exactly one language and most projects never switch: doing
     * every language up front is work per language that the run will not read, and it is the same
     * per-scene work three times over.
     */
    const voicesByLocale: Record<string, Record<string, Record<string, string | Sound>>> = {};
    const sceneVoicesFor = (locale: string): Record<string, Record<string, string | Sound>> | null => {
        const urls = urlsByLocale[locale];
        if (!urls) {
            return null;
        }
        const cached = voicesByLocale[locale];
        if (cached) {
            return cached;
        }
        const byScene: Record<string, Record<string, string | Sound>> = {};
        for (const [sceneId, unitIds] of unitIdsByScene) {
            byScene[sceneId] = buildSceneVoices({
                voiceIdMap: urls,
                busIdByUnit,
                audioTracks: input.audioTracks,
                unitIds,
                volumeByUnit: input.voiceVolumesByLocale?.[locale],
            });
        }
        voicesByLocale[locale] = byScene;
        return byScene;
    };
    const anyVoices = Object.values(urlsByLocale).some(urls => Object.keys(urls).length > 0);
    /**
     * The table handed to each scene's constructor, by scene id.
     *
     * Present for every scene when the project has any takes at all, including the scenes that have
     * none of their own: a scene constructed without a `voices` config would answer `null` for a
     * line whose take arrives later with a dub switch, and the empty object costs nothing.
     */
    const voicesForScene = anyVoices
        ? new Map(Array.from(unitIdsByScene.keys(), sceneId => [sceneId, {} as Record<string, string | Sound>]))
        : null;
    /** Each scene's OWN copy of its table, paired with the scene it belongs to. */
    const liveTables: Array<{ sceneId: string; live: Record<string, string | Sound> }> = [];
    if (voicesForScene) {
        for (const [sceneId, table] of voicesForScene) {
            liveTables.push({ sceneId, live: table });
        }
    }
    let activeLocale = "";
    const applyLocale = (locale: string): boolean => {
        const byScene = sceneVoicesFor(locale);
        if (!voicesForScene || !byScene) {
            return false;
        }
        for (const { sceneId, live } of liveTables) {
            for (const key of Object.keys(live)) {
                delete live[key];
            }
            Object.assign(live, byScene[sceneId] ?? {});
        }
        activeLocale = locale;
        return true;
    };
    applyLocale(input.activeVoiceLocale ?? "");

    /**
     * What a replay of one line needs: the clip and the bus it belongs on.
     *
     * Deliberately NOT the `Sound` the scene table holds - that instance is the one the story itself
     * plays through, and the audio manager keys a playing token by instance, so replaying a backlog
     * line would collide with the line still on screen. The caller builds a fresh sound from this.
     */
    const getVoicePlayback = (unitId: string): VoicePlayback | null => {
        const src = input.voiceUrlsByLocale?.[activeLocale]?.[unitId];
        if (!src) {
            return null;
        }
        const volume = input.voiceVolumesByLocale?.[activeLocale]?.[unitId];
        return { src, busId: busIdByUnit.get(unitId) ?? AUDIO_TRACK_ID_VOICE, ...(volume !== undefined ? { volume } : {}) };
    };
    // Two scenes with the same runtime name share one `Scene.local` namespace, so their scene-local
    // variables would silently read and write each other's values. The name keys the namespace
    // (`DevTools.getNamespaceName`), so a collision is a real data hazard, not cosmetic.
    // Document order decides WHICH of the two colliding scenes gets blamed - the later one, as with
    // duplicate labels. Reading the record would hand that verdict to whichever id sorts lower.
    // The first scene with each runtime name, so a collision can name both scenes. The runtime name
    // is not shown anywhere an author looks, and a scene keeps it through a rename, so the two display
    // names are the only way to say which scenes are meant.
    //
    // Studio no longer makes a colliding pair - a scene's name is minted unique within its story
    // (`mintSceneRuntimeName`) - so what this finds is a document that already had one, or two
    // branches that each made the same scene and were merged. The sentence offers no remedy because
    // there is none that spares saves: moving either scene to a new name strands the variables every
    // save made inside it holds under the old one - loaded, the scene reads a namespace the save never
    // wrote, and the engine throws on the first read (`Namespace local:… is not initialized`).
    const namesSeen = new Map<string, StoryScene>();
    // The one image a scene's first painted frame cannot do without, per scene. Collected here
    // because this is where it is resolved, and needed by the warm order, which is built later.
    const initialBackgroundUrls: Record<string, string> = {};
    for (const scene of listScenesInDocumentOrder(input.document)) {
        const runtimeName = sceneRuntimeName(scene);
        const first = namesSeen.get(runtimeName);
        if (first) {
            const firstName = sceneDisplayName(first);
            const secondName = sceneDisplayName(scene);
            // Two scenes with one title - the commonest way to have made this pair - are named once:
            // "the scenes “Chapter 1” and “Chapter 1”" reads as a mistake in the sentence.
            pushDiagnostic(
                input.diagnostics,
                "error",
                undefined,
                firstName === secondName
                    ? say("story.compile.flow.sharedSceneVariablesSameName", { name: firstName })
                    : say("story.compile.flow.sharedSceneVariables", { first: firstName, second: secondName }),
            );
        } else {
            namesSeen.set(runtimeName, scene);
        }
        const background = await resolveSceneInitialBackground({
            scene,
            resolveAssetUrl: input.resolveAssetUrl,
            assetUrlCache: input.assetUrlCache,
            diagnostics: input.diagnostics,
            ...(input.localization ? { localization: input.localization } : {}),
        });
        const config: {
            background?: string;
            // `string | Sound` because a take on a per-character bus has to arrive as a built
            // `Sound` - the engine wraps a bare string with `Sound.voice()`, which would put every
            // take back on the plain `voice` bus.
            voices?: Record<string, string | Sound>;
            backgroundMusic?: Sound;
            backgroundMusicFade?: number;
            backgroundLayerParallax?: number;
        } = {};
        if (background) {
            config.background = background;
            initialBackgroundUrls[scene.id] = background;
        }
        const sceneVoices = voicesForScene?.get(scene.id);
        if (sceneVoices) {
            config.voices = sceneVoices;
        }
        const music = await resolveSceneBackgroundMusic({
            scene,
            audioClips: input.audioClips,
            audioTracks: input.audioTracks,
            resolveAssetUrl: input.resolveAssetUrl,
            assetUrlCache: input.assetUrlCache,
            diagnostics: input.diagnostics,
            ...(input.localization ? { localization: input.localization } : {}),
        });
        if (music) {
            config.backgroundMusic = music.sound;
            config.backgroundMusicFade = music.fadeMs;
            input.backgroundMusic?.set(scene.id, { sound: music.sound, trackId: music.trackId, assetId: music.assetId, clip: music.clip });
            // Owned by the scene like its background, and named under it for the same reason: a save
            // holds the music's place and the scene's pointer to it, and a number counted across the
            // whole story moved whenever another scene gained or lost music.
            setStableElementId(input.elementIdBindings, music.sound, sceneMusicElementId(`nl:scene:${scene.id}`));
        }
        Object.assign(config, sceneBackgroundLayerConfig(scene));
        const built = new Scene(
            runtimeName,
            Object.keys(config).length > 0 ? config as any : undefined,
        );
        setStableSceneElementIds(input.elementIdBindings, built, scene.id);
        scenes[scene.id] = built;
        // The scene's OWN table, which is a copy of the one just handed in - see the note above.
        const live = (built as unknown as { config?: { voices?: unknown } }).config?.voices;
        if (sceneVoices && live && live !== sceneVoices && typeof live === "object") {
            // The scene's own copy replaces the one handed in: it is what `getVoice` reads, so it is
            // what a dub switch has to rewrite.
            const slot = liveTables.find(entry => entry.sceneId === scene.id);
            if (slot) {
                slot.live = live as Record<string, string | Sound>;
            }
        }
    }
    const constructSpeakingScene: ExtraSceneVoices = (sceneId, construct) => {
        if (!voicesForScene?.has(sceneId)) {
            return construct(undefined);
        }
        // Filled for the language in force now, and registered below so a dub switch rewrites it
        // with every other scene's table.
        const table: Record<string, string | Sound> = { ...(sceneVoicesFor(activeLocale)?.[sceneId] ?? {}) };
        const built = construct(table);
        const live = (built as unknown as { config?: { voices?: unknown } }).config?.voices;
        liveTables.push({
            sceneId,
            live: live && typeof live === "object" ? live as Record<string, string | Sound> : table,
        });
        return built;
    };
    return { scenes, setVoiceLocale: applyLocale, getVoicePlayback, initialBackgroundUrls, constructSpeakingScene };
}

/**
 * Construct a scene that is not one of the document's but speaks one scene's lines - the opening
 * scene of a row-precise launch, which plays the rest of the scene it was launched in.
 *
 * The engine finds a line's take in the voices table of the scene playing it (`Scene.getVoice`), so a
 * scene built without the table plays every line of its own silently, while the same lines played
 * from the document's scene are heard. `construct` is handed the table to pass as the scene's
 * `voices` config - undefined when the project has no takes for that scene - and the scene's own
 * copy of it is kept with the others, so a dub switch reaches this scene as it reaches the rest.
 */
type ExtraSceneVoices = (
    sceneId: string,
    construct: (voices: Record<string, string | Sound> | undefined) => Scene,
) => Scene;

async function resolveSceneInitialBackground(input: {
    scene: StoryScene;
    resolveAssetUrl: Required<CompileInput>["resolveAssetUrl"];
    assetUrlCache: AssetUrlCache;
    diagnostics: NlrStoryCompileDiagnostic[];
    /** Present once the story has been assembled; a scene naming a set needs it to pick a member. */
    localization?: SceneLocalizationResolver;
}): Promise<string | null> {
    const assetId = input.scene.defaultBackgroundAssetId?.trim();
    if (!assetId) {
        return null;
    }
    return resolveAssetUrlCached({
        assetId: resolveVariantReference({
            variants: input.scene.assetVariants,
            assetId,
            blockId: SCENE_INITIAL_BACKGROUND_BLOCK_ID,
            localization: input.localization,
            diagnostics: input.diagnostics,
        }),
        assetType: "image",
        blockId: SCENE_INITIAL_BACKGROUND_BLOCK_ID,
        resolveAssetUrl: input.resolveAssetUrl,
        assetUrlCache: input.assetUrlCache,
        diagnostics: input.diagnostics,
        owner: say("story.compile.owner.sceneBackground", { scene: sceneDisplayName(input.scene) }),
    });
}

/**
 * The scene's own opening track, as engine scene config.
 *
 * Constructor config rather than a leading `setBackgroundMusic` statement, because the engine plays
 * `backgroundMusic` during the scene's *init* - so it is already going when the first row runs, and
 * it survives a load into the middle of the scene. A statement could do neither.
 *
 * The audio track supplies the bus and the loop default, resolved the same way an audio row resolves
 * them - the `bgm` built-in when the scene names no track. The fade is the scene's own field and
 * nothing else: a fade belongs to the moment, so an unstated one is a hard cut, which is what a
 * scene's music did before tracks existed.
 */
async function resolveSceneBackgroundMusic(input: {
    scene: StoryScene;
    audioClips?: Record<string, AudioClipRegion>;
    audioTracks: readonly ProjectAudioTrack[];
    resolveAssetUrl: Required<CompileInput>["resolveAssetUrl"];
    assetUrlCache: AssetUrlCache;
    diagnostics: NlrStoryCompileDiagnostic[];
    /** Present once the story has been assembled; a scene naming a set needs it to pick a member. */
    localization?: SceneLocalizationResolver;
}): Promise<{ sound: Sound; fadeMs: number; trackId: string; assetId: string; clip: AudioClipRegion | undefined } | null> {
    const bgm = input.scene.bgm;
    const assetId = bgm?.assetId?.trim();
    if (!bgm || !assetId) {
        return null;
    }
    const member = resolveVariantReference({
        variants: input.scene.assetVariants,
        assetId,
        blockId: SCENE_BACKGROUND_MUSIC_BLOCK_ID,
        localization: input.localization,
        diagnostics: input.diagnostics,
    });
    const url = await resolveAssetUrlCached({
        assetId: member,
        assetType: "audio",
        blockId: SCENE_BACKGROUND_MUSIC_BLOCK_ID,
        resolveAssetUrl: input.resolveAssetUrl,
        assetUrlCache: input.assetUrlCache,
        diagnostics: input.diagnostics,
        owner: say("story.compile.owner.sceneMusic", { scene: sceneDisplayName(input.scene) }),
    });
    if (!url) {
        return null;
    }
    const track = resolveAudioTrack(input.audioTracks, bgm.audioTrackId, "bgm");
    const playback = resolveAudioTrackPlayback(track, {
        volume: bgm.volume,
        loop: bgm.loop,
    });
    // The member, not the set: a clip region is authored against a file, and a set id would find
    // none - the scene would play the whole track where the author trimmed it.
    const clip = input.audioClips?.[member];
    return {
        sound: createBusSound(input.audioTracks, playback.busId, "bgm", {
            src: url,
            loop: playback.loop,
            ...clipSoundConfig(clip, playback),
        }),
        fadeMs: bgm.fadeMs ?? 0,
        trackId: track.id,
        assetId: member,
        clip,
    };
}

/**
 * Which of the three seeded buses a bus hangs beneath - the *root* of its chain, not its parent.
 *
 * The engine's two slot checks (a scene's `backgroundMusic`, a line's `voice`) are descendant tests
 * against `bgm` / `voice`, so `voice/party/alice` has to answer `voice` however deep it sits. The
 * chain is walked master-most-first here for exactly that reason: the seeded bus nearest the master
 * output is the one the engine's own walk arrives at last and the one that decides the slot.
 *
 * A bus whose chain reaches master without passing through any of the three - an author's own root,
 * `ambience` parented to null - answers the caller's own fallback instead. It is not an error: the
 * clip plays on its declared bus either way, and the fallback only picks the factory, i.e. which
 * slot the resulting `Sound` is allowed to occupy.
 */
function audioTrackSeededRoot(
    tracks: readonly ProjectAudioTrack[],
    busId: string,
    fallbackChannel: AudioTrackChannel,
): AudioTrackChannel {
    const chain = resolveAudioTrackChain(tracks, busId, fallbackChannel);
    for (let index = chain.length - 1; index >= 0; index -= 1) {
        const id = chain[index].id;
        if ((AUDIO_TRACK_CHANNELS as readonly string[]).includes(id)) {
            return id as AudioTrackChannel;
        }
    }
    return fallbackChannel;
}

/**
 * A `Sound` on a given bus.
 *
 * `type` **is** the track's id now. The three factories no longer name three fixed channels - they
 * default `type` and nothing else - so the bus travels in the config and the factory is chosen only
 * to satisfy the engine's slot checks (see {@link audioTrackSeededRoot}).
 *
 * The clip's `volume` is the author's own number, never pre-multiplied by the bus gains above it:
 * those live in the gain graph, where a player moving a slider reaches a clip that is already
 * playing. Folding them in here would apply them twice and freeze them where no slider can reach.
 *
 * One function rather than a ternary at each site, because "which bus, therefore which player
 * slider" is the entire mechanical content of the feature and three copies of it is three chances
 * for one of them to keep hard-coding `Sound.sound`.
 */
function createBusSound(
    tracks: readonly ProjectAudioTrack[],
    busId: string,
    fallbackChannel: AudioTrackChannel,
    config: Exclude<Parameters<typeof Sound.sound>[0], string>,
): Sound {
    const withBus = { ...config, type: busId };
    switch (audioTrackSeededRoot(tracks, busId, fallbackChannel)) {
        case "bgm":
            return Sound.bgm(withBus);
        case "voice":
            return Sound.voice(withBus);
        case "sound":
            return Sound.sound(withBus);
    }
}

async function compileBlockList(ctx: SceneCompileContext, blockIds: readonly string[]): Promise<NlrStatement[]> {
    const statements: NlrStatement[] = [];
    for (const blockId of blockIds) {
        statements.push(...await compileBlock(ctx, blockId));
        // An `/ending` or `/quit` row is where this list stops. Not an optimisation: the engine has
        // no primitive that halts a running story, so a row written after one would otherwise play
        // after it - with the stage already hidden, on its way to a page. Rows nested further out
        // are beyond what this can reach and are reported by `story/rows-after-ending` instead.
        if (endsPlayback(ctx.scene.blocks[blockId])) {
            break;
        }
    }
    return statements;
}

/**
 * Whether this row ends playback and is actually in the build (a disabled row is not).
 *
 * Both rows that leave the run qualify: an `/ending` says the story is over, a `/quit` says this run
 * is, and in either case what follows in the same list would be playing to a stage on its way out.
 */
function endsPlayback(block: StoryBlock | undefined): boolean {
    if (!block || block.disabled || block.kind !== "control") {
        return false;
    }
    return block.payload.control === "ending" || block.payload.control === "quit";
}

/** A runtime flag whose predicate the compiler reads back internally to build a guard. */
type InternalRuntimeFlag = RuntimeFlag & { __read(scriptCtx: ScriptCtx): boolean };

/**
 * Run every registered plugin compile pass over one scene and record what they inject.
 *
 * Called once per scene on the game-compile path, before the scene's rows compile. It flattens the
 * scene into the execution-ordered views a pass reads, builds the character roster, and hands each
 * pass a context whose methods turn its requests into engine actions. The `inject` calls land in
 * `ctx.pluginInjections`, which {@link compileBlock} splices around each row.
 *
 * With no pass registered it returns immediately and leaves `pluginInjections` unset - so a project
 * with no such plugin pays one array-length check per scene, and nothing else.
 */
function runStoryCompilePasses(ctx: SceneCompileContext): void {
    const passes = getStoryCompilePasses();
    if (passes.length === 0) {
        return;
    }

    // The roster is the stage object names the scene mentions, plus the characterId -> stage name
    // inversion a dialogue row needs: a line carries only `characterId`, while `getImage` and every
    // character row key on the stage object name, and the two have to line up or a pass would darken
    // a name nothing on stage answers to.
    const rosterSet = new Set<string>();
    const stageNameByCharacterId = new Map<string, string>();
    for (const block of Object.values(ctx.scene.blocks)) {
        if (block.disabled || block.kind !== "action" || block.payload.action !== "character") {
            continue;
        }
        const stageName = normalizeObjectName(getCharacterStageObjectName(block.payload));
        rosterSet.add(stageName);
        if (block.payload.characterId && !stageNameByCharacterId.has(block.payload.characterId)) {
            stageNameByCharacterId.set(block.payload.characterId, stageName);
        }
    }

    const speakerOf = (characterId: string | undefined): string | null => {
        if (!characterId) {
            return null;
        }
        return stageNameByCharacterId.get(characterId) ?? normalizeObjectName(characterId);
    };

    const classify = (block: StoryBlock): CompileBlockView => {
        if (block.kind === "nodeAction") {
            if (block.payload.action === "dialogue") {
                return { kind: "dialogue", id: block.id, speaker: speakerOf(block.payload.characterId) };
            }
            if (block.payload.action === "narration") {
                return { kind: "dialogue", id: block.id, speaker: null };
            }
            // A choice and its options are where the scene stops being a straight line, which is
            // exactly what a boundary means here.
            if (block.payload.action === "choice" || block.payload.action === "choiceOption") {
                return { kind: "boundary", id: block.id };
            }
            return { kind: "other", id: block.id };
        }
        if (block.kind === "action") {
            if (block.payload.action === "plugin") {
                return {
                    kind: "pluginAction",
                    id: block.id,
                    pluginId: block.payload.pluginId,
                    actionId: block.payload.actionId,
                    params: block.payload.params,
                };
            }
            return { kind: "other", id: block.id };
        }
        if (block.kind === "control" || block.kind === "jump") {
            return { kind: "boundary", id: block.id };
        }
        // A note, a declaration, an invalid draft: rows that say nothing about who speaks.
        return { kind: "other", id: block.id };
    };

    const views: CompileBlockView[] = [];
    const walk = (blockIds: readonly string[]): void => {
        for (const blockId of blockIds) {
            const block = ctx.scene.blocks[blockId];
            // Disabled rows are skipped with their subtree, exactly as `compileBlock` skips them: a
            // pass must see the order that will actually run, not the one on screen.
            if (!block || block.disabled) {
                continue;
            }
            views.push(classify(block));
            if (block.childrenIds.length > 0) {
                walk(block.childrenIds);
            }
        }
    };
    walk(ctx.scene.rootBlockIds);

    const injections = new Map<string, { before: NlrStatement[]; after: NlrStatement[] }>();
    const flags = new Map<string, InternalRuntimeFlag>();
    const namespaceName = DevTools.getNamespaceName(ctx.nlrScene.local);

    const makeFlag = (name: string): InternalRuntimeFlag => {
        const existing = flags.get(name);
        if (existing) {
            return existing;
        }
        const flag: InternalRuntimeFlag = {
            write: (value: boolean) => Script.execute((scriptCtx: ScriptCtx) => {
                const ns = scriptCtx.storable.getNamespace(namespaceName);
                const had = ns.has(name);
                const previous = ns.get(name);
                ns.set(name, value as never);
                // The cleaner is the whole reason this is a Script and not a plain set. Returning one
                // is what puts the write in the action history; without it a rewind past this row
                // leaves the flag at its new value and every guard after it takes the wrong branch -
                // a save that plays differently the second time, with nothing on screen to explain it.
                return () => { ns.set(name, (had ? previous : undefined) as never); };
            }) as unknown as EngineAction,
            __read: (scriptCtx: ScriptCtx) => Boolean(scriptCtx.storable.getNamespace(namespaceName).get(name)),
        };
        flags.set(name, flag);
        return flag;
    };

    const context: PluginSceneCompileContext = {
        blocks: views,
        roster: () => [...rosterSet],
        resolveCharacterImage: (objectName: string): StageImage | null => {
            const name = normalizeObjectName(objectName);
            if (!rosterSet.has(name)) {
                return null;
            }
            const image = getImage(ctx, name);
            return {
                darken: (darkness, durationMs, easing) => image.darken(
                    Math.min(1, Math.max(0, darkness)),
                    Math.max(0, durationMs),
                    parseStoryEasing(easing) as never,
                ) as unknown as EngineAction,
                bringToFront: () => image.bringToFront() as unknown as EngineAction,
            };
        },
        // `allAsync`, never `doAsync` - see the note in storyCompilePass.ts. This is the single place
        // that decision is made, which is the point of the method existing at all.
        parallel: (actions: EngineAction[]) => Control.allAsync(actions as never) as unknown as EngineAction,
        guarded: (flag: RuntimeFlag, actions: EngineAction[]) => Condition.If(
            (scriptCtx: ScriptCtx) => (flag as InternalRuntimeFlag).__read(scriptCtx),
            actions as never,
        ) as unknown as EngineAction,
        runtimeFlag: (name: string) => makeFlag(name),
        inject: (blockId: string, injection) => {
            if (!ctx.scene.blocks[blockId]) {
                // Silently ignoring it would make a pass's own bug look like the feature not working.
                diagnostic(ctx, "warning", undefined, say("story.compile.flow.pluginInjectionOutsideScene"));
                return;
            }
            const entry = injections.get(blockId) ?? { before: [], after: [] };
            if (injection.before) {
                entry.before.push(...(injection.before as unknown as NlrStatement[]));
            }
            if (injection.after) {
                entry.after.push(...(injection.after as unknown as NlrStatement[]));
            }
            injections.set(blockId, entry);
        },
    };

    for (const pass of passes) {
        try {
            pass.scene(context);
        } catch (error) {
            // One pass throwing must not take the compile down with it: the author's story is not at
            // fault, and a scene that compiles without a plugin's contribution is a far better
            // outcome than a project that cannot be built until the plugin is fixed.
            diagnostic(
                ctx,
                "warning",
                undefined,
                `Compile pass "${pass.id}" failed: ${error instanceof Error ? error.message : String(error)}`,
            );
        }
    }

    ctx.pluginInjections = injections;
}

/**
 * One row, with anything a plugin compile pass attached around it.
 *
 * The injection wraps the row's *whole* compiled output, children included. For the rows a pass
 * actually addresses - a line of dialogue, a marker - that is the same thing either way, since they
 * have no children; for a container it is the reading that matches what a pass asked for, which is
 * "before this happens" and "after this has happened".
 *
 * `pluginInjections` is undefined on the preview path and whenever no pass is registered, so the
 * common case costs one property read.
 */
async function compileBlock(ctx: SceneCompileContext, blockId: string): Promise<NlrStatement[]> {
    const own = await compileBlockCore(ctx, blockId);
    const injection = ctx.pluginInjections?.get(blockId);
    if (!injection || (injection.before.length === 0 && injection.after.length === 0)) {
        return withCharacterBehaviours(ctx, blockId, own);
    }
    // A row that compiled to nothing still gets its injection: a marker block IS that case, and it is
    // the one carrying the pass's own before/after.
    //
    // Named after the row it wraps, once the row itself has been: a plugin's actions take the row's
    // numbers after the row's own, so installing a plugin cannot rename what the row already had.
    // Not bound, so the play head does not step onto the row before the row has begun.
    const before = nameRowInternals(ctx, injection.before, blockId) as NlrStatement[];
    const after = nameRowInternals(ctx, injection.after, blockId) as NlrStatement[];
    // Behaviours are named after the plugin's injection, so adding one to a character never renames
    // what a plugin already attached to this row - the same rule that put the plugin after the row.
    const staged = await withCharacterBehaviours(ctx, blockId, own);
    return [...before, ...staged, ...after];
}

// ---------------------------------------------------------------------------------------------
// Character behaviours
// ---------------------------------------------------------------------------------------------
//
// What a character does on its own when it starts or stops speaking - see
// `@shared/story/characterBehaviours` for the authoring side. Here they become engine actions placed
// in front of each line, decided at runtime rather than at compile time, because what state each
// character is in is only known once play has chosen its branches: a line after a menu follows
// whichever option's lines the player heard.
//
// Each character is in one of two states, speaking or not, and every line moves every character on
// stage into the state it calls for: its speaker into speaking, everyone else into not speaking. A
// character's event runs only when its state actually changes, so a second line from the same speaker
// runs nothing, and a character who has not said a word yet - just brought on, say - is dimmed by the
// first line someone else speaks rather than staying lit until it has spoken once.
//
// Two pieces of state carry that, both in the scene's own local storage (reset on scene entry, which
// is also when the stage empties) and both written through a Script that returns its undo cleaner -
// the rule `storyCompilePass.ts` explains for plugin flags: without one a rewind leaves the value
// where play left it, and every guard after it takes the wrong branch.
//
//  - each character's state, written by the lines that change it and cleared by its entrance and
//    exit, so a character coming back on is put into the right state by the next line;
//  - whether each character with behaviours is on stage, written after its entrance and its exit,
//    because a behaviour stages a portrait and a character who is off stage has none.

type CharacterBehaviourPlan = {
    behaviours: ReadonlyMap<string, CharacterBehaviours>;
    namespace: string;
    /**
     * A portrait's stage key back to the character it belongs to, for `/show` and `/hide` rows that
     * address a character by the name its portrait is registered under.
     */
    characterByStageName: ReadonlyMap<string, string>;
    /**
     * The characters with behaviours this scene can put on stage - the only ones a line here needs
     * a guard for. A character the scene never brings on is never present, so a guard for it would be
     * dead code on every line.
     */
    cast: readonly string[];
};

type CharacterBehaviourState = "speaking" | "silent";

function behaviourPresenceKey(characterId: string): string {
    return `__nls_behaviour_onstage:${characterId}`;
}

function behaviourStateKey(characterId: string): string {
    return `__nls_behaviour_state:${characterId}`;
}

function createCharacterBehaviourPlan(ctx: SceneCompileContext): CharacterBehaviourPlan | undefined {
    const behaviours = new Map<string, CharacterBehaviours>();
    for (const [characterId, summary] of ctx.characterSummaries) {
        if (summary.behaviours && hasCharacterBehaviourRows(summary.behaviours)) {
            behaviours.set(characterId, summary.behaviours);
        }
    }
    if (behaviours.size === 0) {
        return undefined;
    }
    const characterByStageName = characterBehaviourStageNames(ctx.scene, behaviours.keys());
    const cast = new Set<string>();
    for (const block of Object.values(ctx.scene.blocks)) {
        const change = characterBehaviourPresenceChange(block, characterByStageName);
        if (change?.onStage) {
            cast.add(change.characterId);
        }
    }
    if (cast.size === 0) {
        return undefined;
    }
    return { behaviours, namespace: DevTools.getNamespaceName(ctx.nlrScene.local), characterByStageName, cast: [...cast] };
}

function writeBehaviourState(namespace: string, key: string, value: string | boolean | undefined): NlrStatement {
    return Script.execute((scriptCtx: ScriptCtx) => {
        const ns = scriptCtx.storable.getNamespace(namespace);
        const had = ns.has(key);
        const previous = ns.get(key);
        ns.set(key, value as never);
        return () => { ns.set(key, (had ? previous : undefined) as never); };
    }) as unknown as NlrStatement;
}

function readBehaviourState(scriptCtx: ScriptCtx, namespace: string, key: string): unknown {
    return scriptCtx.storable.getNamespace(namespace).get(key);
}

/**
 * The behaviour state a walked path leaves, put back in front of a launch's or a preview's first row.
 * Those compile the rows after the target only, so without this the target line would find nobody
 * on stage and nobody in either state, and decide its behaviours from a state play never had.
 */
function seedCharacterBehaviourState(ctx: SceneCompileContext, snapshot: StoryStageSnapshot): NlrStatement[] {
    const plan = ctx.behaviourPlan;
    if (!plan) {
        return [];
    }
    const statements: NlrStatement[] = [];
    for (const characterId of snapshot.behaviourPresence ?? []) {
        if (plan.behaviours.has(characterId)) {
            statements.push(writeBehaviourState(plan.namespace, behaviourPresenceKey(characterId), true));
        }
    }
    for (const [characterId, state] of Object.entries(snapshot.behaviourStates ?? {})) {
        if (plan.behaviours.has(characterId)) {
            statements.push(writeBehaviourState(plan.namespace, behaviourStateKey(characterId), state));
        }
    }
    return statements;
}

/**
 * A row's compiled output with the cast's behaviours attached: the presence write after an entrance
 * or an exit, the start/stop staging in front of a line.
 *
 * Everything here is named after the row it wraps and after the row's own actions, so giving a
 * character a behaviour never renames an action a save already points at.
 */
async function withCharacterBehaviours(ctx: SceneCompileContext, blockId: string, own: NlrStatement[]): Promise<NlrStatement[]> {
    const plan = ctx.behaviourPlan;
    const block = ctx.scene.blocks[blockId];
    // A row that compiled to nothing did not happen: no entrance to record, no line to accompany.
    if (!plan || !block || block.disabled || own.length === 0) {
        return own;
    }
    const presence = characterBehaviourPresenceChange(block, plan.characterByStageName);
    if (presence) {
        // Coming on or going off, the character is in neither state: whatever the portrait looked like
        // before is not what it looks like now, so the next line decides afresh.
        const writes = [
            writeBehaviourState(plan.namespace, behaviourPresenceKey(presence.characterId), presence.onStage),
            writeBehaviourState(plan.namespace, behaviourStateKey(presence.characterId), undefined),
        ];
        return [...own, ...nameRowInternals(ctx, writes as unknown as NlrStatement, blockId) as unknown as NlrStatement[]];
    }
    const speaker = speakingRowSpeaker(block);
    if (speaker === undefined || speakingRowSkipsBehaviours(block)) {
        return own;
    }
    return [...await compileLineBehaviours(ctx, plan, block, speaker), ...own];
}

/**
 * What runs in front of one line: every character on stage moved into the state the line calls for -
 * the speaker into speaking, the rest into not speaking - running its event wherever its state
 * changes. The others first, so a stop and a start that share a channel (the camera) land in the
 * order they are read.
 */
async function compileLineBehaviours(
    ctx: SceneCompileContext,
    plan: CharacterBehaviourPlan,
    line: StoryBlock,
    speaker: string | null,
): Promise<NlrStatement[]> {
    const namespace = plan.namespace;
    const written = handWrittenChannelsBeforeLine(ctx.scene, line.id);
    const order = [...plan.cast.filter(characterId => characterId !== speaker), ...plan.cast.filter(characterId => characterId === speaker)];
    const statements: NlrStatement[] = [];
    for (const characterId of order) {
        const desired: CharacterBehaviourState = characterId === speaker ? "speaking" : "silent";
        const event: CharacterBehaviourEvent = desired === "speaking" ? "startSpeaking" : "stopSpeaking";
        const rows = plan.behaviours.get(characterId)?.[event];
        const run = rows?.length ? await compileBehaviourRun(ctx, line, characterId, event, rows, written) : null;
        // The state is recorded even when this event has nothing to run: a character with only a
        // start has to be known as not speaking, or its next line would not count as starting.
        statements.push(Condition.If(
            ((scriptCtx: ScriptCtx) => readBehaviourState(scriptCtx, namespace, behaviourPresenceKey(characterId)) === true
                && readBehaviourState(scriptCtx, namespace, behaviourStateKey(characterId)) !== desired) as never,
            [...(run ? [run] : []), writeBehaviourState(namespace, behaviourStateKey(characterId), desired)] as never,
        ) as unknown as NlrStatement);
    }
    return nameRowInternals(ctx, statements as unknown as NlrStatement, line.id) as unknown as NlrStatement[];
}

/** Whether what a behaviour row addresses exists on this scene's stage by this point of the compile. */
function behaviourRowTargetStaged(ctx: SceneCompileContext, row: StoryBlock): boolean {
    if (row.kind !== "action") {
        return false;
    }
    const payload = row.payload;
    if (payload.action === "character") {
        return stagedCharacterElement(ctx, getCharacterStageObjectName(payload)) !== null;
    }
    if (payload.action === "displayable") {
        return Boolean(payload.target?.builtin) || resolveDisplayableActionTarget(ctx, payload.target) !== null;
    }
    return true;
}

/**
 * One character's rows for one event at one line, as a single statement that starts them and does
 * not wait: rows on the same stage element run one after another, since an element carries one
 * transform at a time (`compileParallelGroupBody` explains the hang two branches on one element
 * cause), and different elements run side by side.
 *
 * A row left out here is one of three things, none of them an error: overridden by a hand-written
 * row at this line, addressing something this scene never put on stage, or compiling to nothing.
 */
async function compileBehaviourRun(
    ctx: SceneCompileContext,
    line: StoryBlock,
    characterId: string,
    event: CharacterBehaviourEvent,
    rows: readonly StoryBlock[],
    written: ReadonlyMap<string, string>,
): Promise<NlrStatement | null> {
    const prefix = `${line.id}~${characterId}~${event}~`;
    const diagnosticsFrom = ctx.diagnostics.length;
    const bindingsFrom = ctx.actionIdBindings.length;
    const branches = new Map<string, NlrStatement[]>();
    for (const row of rows) {
        if (row.kind !== "action" || behaviourRowOverridden(row, written) || !behaviourRowTargetStaged(ctx, row)) {
            continue;
        }
        // A row of its own per line, so its actions are named `studio:<story>:<scene>:<line>~…` -
        // stable for as long as the line and the behaviour row are, whatever else changes.
        const synthetic = { ...row, id: `${prefix}${row.id}`, parentId: line.parentId, childrenIds: [] } as Extract<StoryBlock, { kind: "action" }>;
        const compiled = await compileStoryAction(ctx, synthetic);
        if (compiled.length === 0) {
            continue;
        }
        const element = [...storyRowStageChannels(row)][0]?.split("|")[0] ?? synthetic.id;
        const branch = branches.get(element);
        if (branch) {
            branch.push(...compiled);
        } else {
            branches.set(element, [...compiled]);
        }
    }
    // What the behaviour rows reported, and the play head's bindings, belong to the line an author
    // can open - not to a row id that exists nowhere in the scene.
    for (let index = diagnosticsFrom; index < ctx.diagnostics.length; index += 1) {
        if (ctx.diagnostics[index].blockId?.startsWith(prefix)) {
            ctx.diagnostics[index].blockId = line.id;
        }
    }
    for (let index = bindingsFrom; index < ctx.actionIdBindings.length; index += 1) {
        if (ctx.actionIdBindings[index].blockId.startsWith(prefix)) {
            ctx.actionIdBindings[index].blockId = line.id;
        }
    }
    if (branches.size === 0) {
        return null;
    }
    const parallel = [...branches.values()].map(branch => (branch.length === 1 ? branch[0] : Control.do(branch as any) as unknown as NlrStatement));
    return Control.allAsync(parallel as any) as unknown as NlrStatement;
}

/**
 * A call to one of the project's own commands: the rows hung beneath it, compiled in place. What they
 * report, and the play head's bindings, belong to the call - the row an author can open - not to an
 * expanded row (`<call id>~<row id>`) that exists nowhere in the editor's scene.
 */
async function compileCustomCommandCall(ctx: SceneCompileContext, block: Extract<StoryBlock, { kind: "action" }>): Promise<NlrStatement[]> {
    const prefix = `${block.id}${CUSTOM_COMMAND_ROW_SEPARATOR}`;
    const diagnosticsFrom = ctx.diagnostics.length;
    const bindingsFrom = ctx.actionIdBindings.length;
    const statements = [...await compileStoryAction(ctx, block), ...await compileBlockList(ctx, block.childrenIds)];
    for (let index = diagnosticsFrom; index < ctx.diagnostics.length; index += 1) {
        if (ctx.diagnostics[index].blockId?.startsWith(prefix)) {
            ctx.diagnostics[index].blockId = block.id;
        }
    }
    for (let index = bindingsFrom; index < ctx.actionIdBindings.length; index += 1) {
        if (ctx.actionIdBindings[index].blockId.startsWith(prefix)) {
            ctx.actionIdBindings[index].blockId = block.id;
        }
    }
    return statements;
}

async function compileBlockCore(ctx: SceneCompileContext, blockId: string): Promise<NlrStatement[]> {
    const block = ctx.scene.blocks[blockId];
    if (!block) {
        diagnostic(ctx, "warning", undefined, say("story.compile.flow.missingRow"));
        return [];
    }
    // Before the row compiles, so a row that asks for media is placed at its own entry.
    const placeOf = ctx.warmOrder?.placeOf;
    if (placeOf && !(blockId in placeOf)) {
        placeOf[blockId] = ctx.warmOrder!.blockOrder.length;
    }

    // A disabled row (schema v7) is compiled out — with its whole subtree, since returning here never
    // recurses into its children — and it is not an error (unlike `invalid`): the author chose to skip
    // it, so at runtime it simply does not exist.
    if (block.disabled) {
        return [];
    }

    if (block.kind === "nodeAction") {
        if (block.payload.action === "choice") {
            return compileChoice(ctx, block);
        }
        if (block.payload.action === "choiceOption") {
            diagnostic(ctx, "warning", block.id, say("story.compile.flow.optionOutsideMenu"));
            return compileBlockList(ctx, block.childrenIds);
        }
        const own = await compileNodeAction(ctx, block);
        return [...own, ...await compileBlockList(ctx, block.childrenIds)];
    }

    if (block.kind === "action") {
        if (block.payload.action === "nvl") {
            return compileNvl(ctx, block);
        }
        if (block.payload.action === "customCommand") {
            return compileCustomCommandCall(ctx, block);
        }
        const own = await compileStoryAction(ctx, block);
        return [...own, ...await compileBlockList(ctx, block.childrenIds)];
    }

    if (block.kind === "control") {
        if (block.payload.control === "condition") {
            return compileCondition(ctx, block);
        }
        if (block.payload.control === "conditionBranch") {
            diagnostic(ctx, "warning", block.id, say("story.compile.flow.branchOutsideCondition"));
            return compileBlockList(ctx, block.childrenIds);
        }
        if (block.payload.control === "label" || block.payload.control === "goto") {
            return compileLabelControl(ctx, block, block.payload);
        }
        if (block.payload.control === "break") {
            return compileBreak(ctx, block);
        }
        if (block.payload.control === "cut") {
            // Nothing to emit. This compiler serves the editor's preview and Dev Mode, both of which
            // play the story as the author sees it - the release edition, which no cut point ends.
            // Where a variant's package is assembled is where the rows after this one are dropped;
            // here the row is a marker and the scene carries on. Answered explicitly so it cannot
            // fall into the group arm below and compile as an empty container.
            return [];
        }
        if (block.payload.control === "ending") {
            return compileEnding(ctx, block, block.payload);
        }
        if (block.payload.control === "quit") {
            return compileQuit(ctx, block, block.payload);
        }
        return compileControlGroup(ctx, block);
    }

    if (block.kind === "jump") {
        enabledPlacedChildren(ctx, block, say("story.badge.jump"));
        if (ctx.previewSingleScene) {
            // The preview holds one scene, so a jump is where playback ends rather than something to
            // follow. The walk already truncates a jump it can see, but one nested inside a container
            // is only reached here - and taking it would either report the author's own scene as
            // "not found" or, when it points back at this scene, re-enter the preview with the reveal
            // gate already spent. Record the first one and stop emitting for it.
            ctx.previewEncounteredJump ??= { blockId: block.id, targetSceneId: block.payload.targetSceneId };
            return [];
        }
        const target = ctx.allScenes[block.payload.targetSceneId];
        if (!target) {
            diagnostic(ctx, "error", block.id, say(block.payload.targetSceneId
                ? "story.compile.flow.jumpTargetMissing"
                : "story.compile.flow.jumpTargetEmpty"));
            return [];
        }
        const transition = await createTransition(block.payload.transition, ctx, block.id);
        // A returnable jump takes the config object, because that is where the flag lives; a plain
        // one keeps handing the transition straight in, which is the call every existing row makes.
        const chain = block.payload.returnable
            ? ctx.nlrScene.jumpTo(target, { returnable: true, ...(transition ? { transition } : {}) } as any)
            : ctx.nlrScene.jumpTo(target, transition as any);
        return [recordStatement(ctx, chain, block)];
    }

    if (block.kind === "declaration") {
        // Authoring metadata, not a runtime action: the scanned variable tables carry its meaning,
        // and the scene-head seeds carry its default. Nothing to emit, nothing to warn about.
        return [];
    }

    if (block.kind === "invalid") {
        // A line that has not resolved yet: nothing to emit, and nothing said about it here.
        //
        // It used to raise an `error`, on the reasoning that a production build refuses on error
        // diagnostics. That was never true of this compiler - it runs inside the game at startup,
        // never in the packer, so what actually stops an unresolved line from shipping is
        // `BuildService`'s own gate (`collectInvalidStoryBlocks`), which refuses before a single
        // scene is compiled. The row is already reported in the two places an author can act on it:
        // drawn in the reject colour with the reason beside it, and listed by `story/invalid-command`
        // in the lint report. Repeating it here bought a fourth telling that fires once per compile
        // per row - twice for a row-precise launch, which compiles its scene both normally and as the
        // entry - so an author writing with Dev Mode open was told they had broken something on every
        // reload, about a line they were in the middle of typing.
        return [];
    }

    if (block.kind === "empty") {
        // A blank line: nothing to emit and nothing to say about it. Not a diagnostic of any level -
        // an author leaves these behind by clearing a line, which is editing, not a mistake.
        return [];
    }

    return [];
}

/**
 * Compile a preview target block's OWN statements (no trailing children): the action that plays
 * live on the pre-posed snapshot stage. Container targets (choice, condition, control, nvl) keep
 * their full body so the row previews as the real construct - e.g. a choice target renders its
 * menu and holds.
 */
async function compilePreviewTargetOwnStatements(
    ctx: SceneCompileContext,
    block: StoryBlock,
    onChoiceTaken?: (optionBlockId: StoryBlockId) => void,
): Promise<NlrStatement[]> {
    if (block.kind === "jump") {
        // Jumping would leave the previewed scene; hold at the pre-jump state instead.
        diagnostic(ctx, "warning", block.id, say("story.compile.flow.previewHoldsAtJump"));
        return [];
    }
    if (block.kind === "nodeAction") {
        if (block.payload.action === "choice") {
            return compileChoice(ctx, block, onChoiceTaken);
        }
        if (block.payload.action === "choiceOption") {
            // Normally normalized to the parent choice upstream; preview the option's branch state.
            return [];
        }
        return withCharacterBehaviours(ctx, block.id, await compileNodeAction(ctx, block));
    }
    if (block.kind === "action") {
        if (block.payload.action === "nvl") {
            return compileNvl(ctx, block);
        }
        if (block.payload.action === "customCommand") {
            // The call's own statements ARE its rows: previewing the call plays what it stands for.
            return compileCustomCommandCall(ctx, block);
        }
        if (block.payload.action === "vfx") {
            // The preview draws no overlay (the walk that poses its stage says the same), so it has
            // none registered: compiling the row looked the overlay up, found nothing, and reported
            // 「樱花」 as not on stage - a fault in the author's scene that is not there.
            diagnostic(ctx, "warning", block.id, say("story.preview.diagnostics.ambienceSkipped"));
            return [];
        }
        return compileStoryAction(ctx, block);
    }
    if (block.kind === "control") {
        if (block.payload.control === "condition") {
            return compileCondition(ctx, block);
        }
        if (block.payload.control === "conditionBranch") {
            return [];
        }
        if (block.payload.control === "break") {
            // The preview compiles this row on its own, without the loop it belongs to. Emitting
            // `breakLoop()` there is an engine error at play time, so the preview holds instead.
            diagnostic(ctx, "warning", block.id, say("story.compile.flow.previewHoldsAtBreak"));
            return [];
        }
        if (block.payload.control === "cut") {
            // A marker, not an action: no statement here and none in the walk above.
            return [];
        }
        if (block.payload.control === "ending") {
            // The preview settles one scene's stage. Ending the story is not a stage state, and this
            // path has no host to end it for - `onEndingReached` is absent here by construction.
            return [];
        }
        if (block.payload.control === "quit") {
            // Same as the ending above: there is no run for this path to end, and no page for it to
            // hand the screen to - the preview IS the screen.
            return [];
        }
        return compileControlGroup(ctx, block);
    }
    return [];
}

async function compileNodeAction(ctx: SceneCompileContext, block: Extract<StoryBlock, { kind: "nodeAction" }>): Promise<NlrStatement[]> {
    if (block.payload.action === "narration") {
        const segment = block.payload.text;
        if (isSilentStoryLine(segment)) {
            return [];
        }
        const voiceConfig = voiceConfigForLine(ctx, segment.textId);
        const [eventMap, imageMap] = await Promise.all([
            resolveSegmentEvents(ctx, segment, block.id),
            resolveSegmentImages(ctx, segment, block.id),
        ]);
        return [recordStatement(ctx, Narrator.say(buildLocalizedSentencePrompt(ctx, segment, block.id, eventMap, imageMap) as any, voiceConfig as any), block, segment.textId)];
    }

    if (block.payload.action === "dialogue") {
        if (isSilentStoryLine(block.payload.text)) {
            return [];
        }
        const character = getCharacter(ctx, block.payload.characterId, block.payload.speakerName);
        // Voice module (id-keyed take for the active language) wins; the legacy
        // per-line `voiceAssetId` stays as an inline fallback the engine tries
        // when the scene voice map has no entry (`scene.getVoice(id) || voice`).
        const voiceConfig = voiceConfigForLine(ctx, block.payload.text.textId);
        const voiceUrl = block.payload.voiceAssetId
            ? await resolveAsset(ctx, block.payload.voiceAssetId, "audio", block.id)
            : null;
        const config: Record<string, unknown> = {};
        if (voiceConfig) {
            config.voiceId = voiceConfig.voiceId;
        }
        if (voiceUrl) {
            // On the speaker's own bus, not the bare `voice` one. That is the whole per-character
            // voice feature: `voice/alice` gives the player a slider for Alice alone, and a
            // character with no track of its own resolves to `voice`, i.e. to what this always was.
            const volume = clipVolume(clipFor(ctx, block.payload.voiceAssetId, block.id));
            config.voice = createBusSound(
                ctx.audioTracks,
                characterVoiceBusId(ctx, block.payload.characterId),
                AUDIO_TRACK_ID_VOICE,
                volume < 1 ? { src: voiceUrl, volume } : { src: voiceUrl },
            );
        }
        const sayConfig = Object.keys(config).length > 0 ? (config as any) : undefined;
        const [eventMap, imageMap] = await Promise.all([
            resolveSegmentEvents(ctx, block.payload.text, block.id),
            resolveSegmentImages(ctx, block.payload.text, block.id),
        ]);
        return [recordStatement(ctx, character.say(buildLocalizedSentencePrompt(ctx, block.payload.text, block.id, eventMap, imageMap) as any, sayConfig), block, block.payload.text.textId)];
    }

    return [];
}

type ResolvedInlineImageMap = Map<StoryRichRun, InlineImageRenderData | null>;

/** Build an NLR sentence prompt from a text segment: a plain string, or Word/Pause tokens. */
function buildSentencePrompt(
    segment: StoryTextSegment,
    ctx: SceneCompileContext,
    blockId: string,
    eventMap?: Map<StoryRichRun, TextEvent>,
    imageMap?: ResolvedInlineImageMap,
): string | unknown[] {
    return buildSentenceParts(segment, ctx, blockId, eventMap, imageMap).prompt;
}

/**
 * Build the sentence prompt and, alongside it, the compiled interpolation Words in
 * segment order - the `{n}` placeholder targets when a translation renders instead.
 */
function buildSentenceParts(
    segment: StoryTextSegment,
    ctx: SceneCompileContext,
    blockId: string,
    eventMap?: Map<StoryRichRun, TextEvent>,
    imageMap?: ResolvedInlineImageMap,
): { prompt: string | unknown[]; interpolationWords: unknown[] } {
    if (!segment.rich || segment.rich.length === 0) {
        return { prompt: segment.value, interpolationWords: [] };
    }
    const prompt: unknown[] = [];
    const interpolationWords: unknown[] = [];
    for (const run of segment.rich) {
        if ("pause" in run) {
            if (!ctx.dropTextPauses) {
                prompt.push(run.pause === true ? new Pause() : Pause.wait(run.pause));
            }
            continue;
        }
        if ("event" in run) {
            // Reveal-time event token (zero-width, like Pause). It was resolved asynchronously by the
            // caller (asset URLs) into a TextEvent; an unresolvable event was already diagnosed and is
            // simply omitted here. It contributes no `{n}` placeholder, so interpolation indices stay
            // aligned.
            const event = eventMap?.get(run);
            if (event) {
                prompt.push(event);
            }
            continue;
        }
        if ("interpolation" in run) {
            const word = buildInterpolationWord(ctx, run.interpolation, blockId, run.marks);
            // Keep placeholder indices aligned with the source serialization even
            // when a broken interpolation compiles to nothing.
            interpolationWords.push(word ?? "");
            if (word != null) {
                prompt.push(word);
            }
            continue;
        }
        if ("image" in run) {
            const token = buildInlineImageToken(run, imageMap);
            if (token !== null) {
                prompt.push(token);
            }
            continue;
        }
        if (!run.text) {
            continue;
        }
        prompt.push(buildWord(run.text, run.marks));
    }
    const carriesImage = segment.rich.some(run => "image" in run);
    return { prompt: prompt.length > 0 ? prompt : carriesImage ? "" : segment.value, interpolationWords };
}

function buildInlineImageToken(
    run: { image: StoryInlineImage },
    imageMap?: ResolvedInlineImageMap,
): string | Word | null {
    const resolved = imageMap?.get(run);
    if (resolved) {
        return Word.custom(STORY_INLINE_IMAGE_WORD_TEXT, INLINE_IMAGE_RENDERER_ID, { data: resolved });
    }
    const alt = cleanStoryInlineImage(run.image)?.alt;
    return alt ?? null;
}

/**
 * Localization-aware variant of {@link buildSentencePrompt}. When the segment has
 * at least one translation, the whole line compiles to a single dynamic Word that
 * re-resolves per render: the current locale's translation, or the original
 * source-language prompt when no translation applies. Untranslated segments keep
 * their plain compiled form - zero overhead.
 *
 * A translation is rebuilt into the same three kinds of token the source line compiles to:
 *
 *  - `{n}` resolves to the source line's nth interpolation Word, which already carries whatever
 *    styling the author put on the value itself.
 *  - `‹i›…‹/i›` puts run i's marks on the characters the translator wrapped, so emphasis, colour,
 *    ruby and a size step survive into every language.
 *  - `‹i›` alone drops run i in where the translation asks for it, which is how an inline pause or a
 *    reveal-time event keeps its beat when the word order changes.
 *
 * A translation that names none of them renders exactly as it did before run tags existed: plain
 * text with its values in it.
 */
function buildLocalizedSentencePrompt(
    ctx: SceneCompileContext,
    segment: StoryTextSegment,
    blockId: string,
    eventMap?: Map<StoryRichRun, TextEvent>,
    imageMap?: ResolvedInlineImageMap,
): string | unknown[] {
    const { prompt, interpolationWords } = buildSentenceParts(segment, ctx, blockId, eventMap, imageMap);
    const localization = ctx.localization;
    if (!localization || !localization.hasTranslation(segment.textId)) {
        return prompt;
    }
    const textId = segment.textId;
    const sourceRuns = segment.rich ?? [];
    /**
     * The zero-width tokens a run tag can name, compiled once and re-used at every render.
     *
     * `Pause` is a value object and `TextEvent` carries its own fired-once guard keyed on the token
     * identity, so handing back the same instance is what makes a translated line replay the way the
     * source line does rather than re-firing on every re-render.
     */
    const tokensByRun = new Map<number, unknown>();
    for (let index = 0; index < sourceRuns.length; index += 1) {
        const run = sourceRuns[index];
        if ("pause" in run) {
            // A dropped pause has no token, and a translation placing it places nothing.
            if (!ctx.dropTextPauses) {
                tokensByRun.set(index, run.pause === true ? new Pause() : Pause.wait(run.pause));
            }
        } else if ("event" in run) {
            const event = eventMap?.get(run);
            if (event) {
                tokensByRun.set(index, event);
            }
        } else if ("image" in run) {
            const token = buildInlineImageToken(run, imageMap);
            if (token !== null) {
                tokensByRun.set(index, token);
            }
        }
    }
    const resolveDynamic = () => {
        const target = localization.resolve(textId);
        if (target === null) {
            return prompt as never;
        }
        const out: unknown[] = [];
        for (const part of parseTranslatedRuns(target, sourceRuns)) {
            if (part.kind === "placeholder") {
                out.push(interpolationWords[part.index] ?? "");
                continue;
            }
            if (part.kind === "run") {
                const token = tokensByRun.get(part.runIndex);
                if (token) {
                    out.push(token);
                }
                continue;
            }
            const marks = part.runIndex === undefined
                ? undefined
                : (sourceRuns[part.runIndex] as { marks?: StoryTextMarks } | undefined)?.marks;
            out.push(buildWord(part.text, marks));
        }
        return out as never;
    };
    return [new Word((resolveDynamic as unknown) as any)];
}

/**
 * True when a line of narration or dialogue compiles to nothing: no words, no interpolation and no
 * reveal-time event. Play never stops on such a row, so anything asking where play stops asks here.
 */
export function isSilentStoryLine(segment: StoryTextSegment): boolean {
    return !segment.value.trim() && !segmentHasInterpolation(segment) && !segmentHasEvent(segment) && !segmentHasImage(segment);
}

/** True when a segment carries an inline interpolation run (so an empty plain value is intentional). */
function segmentHasInterpolation(segment: StoryTextSegment): boolean {
    return Boolean(segment.rich?.some(run => "interpolation" in run));
}

/** True when a segment carries an inline reveal-time event run (so an empty plain value is intentional). */
function segmentHasEvent(segment: StoryTextSegment): boolean {
    return Boolean(segment.rich?.some(run => "event" in run));
}

/** True when a segment carries an inline image run (so an empty plain value is intentional). */
function segmentHasImage(segment: StoryTextSegment): boolean {
    return Boolean(segment.rich?.some(run => "image" in run && cleanStoryInlineImage(run.image) !== undefined));
}

/**
 * Resolve the asset URLs of every inline image in a segment. Like reveal-time events, image URLs
 * resolve asynchronously before the synchronous sentence builder runs. A missing asset is diagnosed
 * by the resolver and mapped to null so the builder can fall back to the image's alt text.
 */
async function resolveSegmentImages(
    ctx: SceneCompileContext,
    segment: StoryTextSegment,
    blockId: string,
): Promise<ResolvedInlineImageMap> {
    const map: ResolvedInlineImageMap = new Map();
    if (!segment.rich) {
        return map;
    }
    for (const run of segment.rich) {
        if (!("image" in run)) {
            continue;
        }
        const image = cleanStoryInlineImage(run.image);
        if (!image) {
            map.set(run, null);
            continue;
        }
        const src = await resolveAsset(ctx, image.assetId, "image", blockId, {
            owner: say("story.compile.owner.inlineImage"),
        });
        map.set(run, src ? {
            src,
            assetId: image.assetId,
            ...(image.alt ? { alt: image.alt } : {}),
            heightEm: clampInlineImageHeight(image.heightEm) ?? STORY_INLINE_IMAGE_DEFAULT_HEIGHT_EM,
        } : null);
    }
    return map;
}

/**
 * Pre-resolve every inline event run in a segment into an engine `TextEvent`. Asset URLs (the
 * expression's character image and the optional SE) resolve asynchronously, so this runs before the
 * synchronous {@link buildSentenceParts}. An event that cannot be resolved is diagnosed and omitted
 * (its run maps to nothing), leaving the surrounding text intact.
 */
async function resolveSegmentEvents(
    ctx: SceneCompileContext,
    segment: StoryTextSegment,
    blockId: string,
): Promise<Map<StoryRichRun, TextEvent>> {
    const map = new Map<StoryRichRun, TextEvent>();
    if (!segment.rich) {
        return map;
    }
    // An expression change that sets no fade takes the one in effect before it in the scene, so the
    // fade is worked out along the scene rather than read off the run (see `inlineExpressionFade`).
    const { fades } = foldInlineFades(segment.rich, inlineFadesAtBlockStart(ctx.scene).get(blockId) ?? 0);
    for (const run of segment.rich) {
        if (!("event" in run)) {
            continue;
        }
        const event = await compileEventRun(ctx, run.event, blockId, fades.get(run) ?? 0);
        if (event) {
            map.set(run, event);
        }
    }
    return map;
}

/** Compile one inline event descriptor into a `TextEvent`, or null when nothing usable resolves. */
async function compileEventRun(
    ctx: SceneCompileContext,
    event: StoryInlineEvent,
    blockId: string,
    fadeMs: number,
): Promise<TextEvent | null> {
    let sound: Sound | undefined;
    if (event.sound?.assetId) {
        // A sound that does not resolve is reported by the resolver, as the sound inside this line.
        const url = await resolveAsset(ctx, event.sound.assetId, "audio", blockId, {
            owner: say("story.compile.owner.inlineSound"),
        });
        if (url) {
            const volume = clipVolume(clipFor(ctx, event.sound.assetId, blockId));
            // The bare string is the form it always had; a config only when a gain has to ride along.
            sound = volume < 1 ? Sound.sound({ src: url, volume }) : Sound.sound(url);
        }
    }

    if (event.expression) {
        const { characterId, pose, tags } = event.expression;
        if (!characterId) {
            diagnostic(ctx, "warning", blockId, say("story.compile.character.inlineNoCharacter"));
        } else {
            // A layered character switches by tag, which `TextEventAppearance` accepts alongside a
            // src — and the tags stay partial here for the same reason a `/face` row's do.
            const layeredTags = ctx.characterSummaries.get(characterId)?.appearance.kind === "layered"
                ? Object.values(tags ?? {})
                : null;
            const src: string | string[] | null = layeredTags?.length
                ? layeredTags
                : await resolveCharacterImageUrl(ctx, characterId, pose, blockId);
            if (src) {
                // Address the portrait through the shared stage-name rule, exactly as the character's
                // `/show` does (see `characterStageName`). An expression run carries only a characterId,
                // so a character shown under a custom stage `objectName` is not reachable from here - and
                // must not silently swap a phantom off-stage image. Require the target to already be on
                // stage (a prior `/show` registered it) and warn with the family message otherwise, so a
                // missed swap is diagnosed rather than lost. Do NOT seed a src: the appearance only
                // switches when the token is revealed, not at line start.
                const name = characterStageName(characterId);
                const image = ctx.images.get(normalizeObjectName(name));
                if (image && Array.isArray(src) && !acceptsAppearanceTags(image)) {
                    // Same mismatch a `/face` row can hit, and the engine's answer is the same throw -
                    // here at reveal time rather than during construction. See {@link acceptsAppearanceTags}.
                    diagnostic(ctx, "warning", blockId, say("story.compile.character.inlineSingleImage", {
                        character: characterNameById(ctx, characterId),
                    }));
                } else if (image) {
                    // A cross-fade is a plain `Dissolve`, the same one a `/face` row's dissolve plays.
                    // The engine copies it per firing and plays it only when the typewriter reaches
                    // the token, so one instance serves every replay of the line.
                    const fade = fadeMs > 0
                        ? new Dissolve({ duration: fadeMs })
                        : undefined;
                    return TextEvent.expression(image, src, {
                        ...(sound ? { sound } : {}),
                        ...(fade ? { transition: fade } : {}),
                    });
                } else {
                    diagnostic(ctx, "warning", blockId, say("story.compile.character.inlineNotOnStage", {
                        character: characterNameById(ctx, characterId),
                    }));
                }
            } else {
                // An asset that did not come has been reported by the resolver already, naming the pose.
                const miss = characterImageMiss(ctx, characterId, pose);
                if (miss) {
                    diagnostic(ctx, "warning", blockId, miss);
                }
            }
        }
    }

    // No (usable) expression: fall back to a sound-only event when an SE resolved.
    return sound ? TextEvent.sound(sound) : null;
}

/**
 * Assemble the shared compile input for a scene's Story Action Blueprints - used by both block-level
 * actions (compiled to a `Script`) and inline interpolations (evaluated synchronously). Callers must
 * ensure `ctx.blueprintDocument` is present.
 */
function buildStoryActionScriptInput(
    ctx: SceneCompileContext,
    blueprintId: string,
    onDiagnostic: (message: string) => void,
): CompileStoryActionScriptInput {
    return {
        blueprintDocument: ctx.blueprintDocument as BlueprintDocument,
        persistentVariables: ctx.persistentVariables,
        blueprintId,
        nlrScene: ctx.nlrScene,
        sceneFnCatalog: ctx.sceneFnCatalog,
        sceneVariables: ctx.sceneVariables,
        savedVariables: ctx.savedVariables,
        // The name the engine registered the namespace under, which is not the one it was created
        // with: a `Persistent` prefixes its own. Read off the live object for the reason
        // `resolveVariableSlot` gives - the prefix is the engine's to change.
        savedNamespace: DevTools.getNamespaceName(ctx.savedPersistent),
        persistence: ctx.persistence,
        devtools: ctx.devtools,
        onDiagnostic,
    };
}

/**
 * Style an inline value's dynamic word: bold/italic/color apply to the rendered value text (matching
 * how the chip renders in the editor). `toWord` takes no config, so we compose the public Word helpers.
 */
function applyInterpolationWordMarks(word: unknown, marks: StoryTextMarks | undefined): unknown {
    const clean = marks;
    if (!clean || (!clean.bold && !clean.italic && !clean.color)) {
        return word;
    }
    let styled = word as Word;
    if (clean.color) styled = Word.color(styled, clean.color as never);
    if (clean.bold) styled = Word.bold(styled);
    if (clean.italic) styled = Word.italic(styled);
    return styled;
}

/** Compile an inline interpolation run to an NLR word (a dynamic value shown in dialogue). */
function buildInterpolationWord(
    ctx: SceneCompileContext,
    interp: StoryInterpolationRef,
    blockId: string,
    marks?: StoryTextMarks,
): unknown | null {
    if (interp.kind === "blueprint") {
        if (!ctx.blueprintDocument) {
            diagnostic(ctx, "warning", blockId, say("story.compile.blueprint.textNeedsBlueprints"));
            return null;
        }
        // Inline blueprints are restricted to synchronous nodes, so the "On Call" Return Value can be
        // evaluated in-line by a dynamic word. Any async node reached at runtime throws and renders empty.
        const input = buildStoryActionScriptInput(ctx, interp.blueprintId, message => diagnostic(ctx, "warning", blockId, message));
        return applyInterpolationWordMarks(new Word((((scriptCtx: ScriptCtx) => {
            try {
                const value = evaluateStoryActionBlueprintValueSync(input, scriptCtx);
                return value === null || value === undefined ? "" : String(value);
            } catch {
                return "";
            }
        }) as unknown) as any), marks);
    }
    if (interp.kind === "expression") {
        const { expression } = interp;
        if (!isStoryExpressionEvaluable(expression.ast)) {
            diagnostic(ctx, "warning", blockId, say("story.compile.expression.inTextUnresolved", { expression: expression.source }));
            return null;
        }
        const envFor = buildExpressionEnv(ctx, expression.ast, blockId);
        if (!envFor) {
            return null;
        }
        // `toDisplayString`, not `String(...)`: a null variable renders as nothing rather than as the
        // word "null" in the middle of a line of dialogue.
        return applyInterpolationWordMarks(new Word((((scriptCtx: ScriptCtx) =>
            toDisplayString(evaluateStoryExpression(expression.ast, envFor(scriptCtx)))) as unknown) as any), marks);
    }
    const target = interp.target;
    if (target.scope === "scene") {
        const def = ctx.sceneVariables[target.variableId];
        if (!def) {
            diagnostic(ctx, "error", blockId, say("story.compile.variable.sceneMissingInText"));
            return null;
        }
        return applyInterpolationWordMarks(ctx.nlrScene.local.toWord(def.storageKey as any), marks);
    }
    if (target.scope === "saved") {
        const def = ctx.savedVariables[target.variableId];
        if (!def) {
            diagnostic(ctx, "error", blockId, say("story.compile.variable.savedMissingInText"));
            return null;
        }
        return applyInterpolationWordMarks(ctx.savedPersistent.toWord(def.storageKey as any), marks);
    }
    // Persistent (app-level): a dynamic word reading the shared host snapshot synchronously, which
    // answers the declared default while nothing has stored a value.
    if (!ctx.persistentKeys.has(target.variableId)) {
        diagnostic(ctx, "error", blockId, say("story.compile.variable.persistentMissingInText"));
        return null;
    }
    const persistence = ctx.persistence;
    if (!persistence) {
        diagnostic(ctx, "warning", blockId, say("story.compile.variable.persistenceUnavailableInText"));
        return null;
    }
    const storageKey = target.variableId;
    return applyInterpolationWordMarks(new Word(((() => {
        const value = persistence.get(storageKey);
        return value === null || value === undefined ? "" : String(value);
    }) as unknown) as any), marks);
}

function buildWord(text: string, marks: StoryTextMarks | undefined): string | Word {
    if (!marks) {
        return text;
    }
    const config = storyMarksToWordConfig(marks);
    return Object.keys(config).length > 0 ? new Word(text, config as any) : text;
}

async function compileStoryAction(ctx: SceneCompileContext, block: Extract<StoryBlock, { kind: "action" }>): Promise<NlrStatement[]> {
    const payload = block.payload;
    if (payload.action === "customCommand") {
        // A call compiles to nothing of its own: the rows it stands for were hung beneath it before
        // the compile (`expandStoryCustomCommandsInScene`) and compile as its children. A call with
        // no rows beneath it is one that cannot play - its command is gone, an argument is missing,
        // or it calls itself - and the `story/custom-command-*` lint rules say which.
        if (block.childrenIds.length === 0) {
            diagnostic(ctx, "warning", block.id, say("story.compile.flow.customCommandNotExpanded"));
        }
        return [];
    }
    if (payload.action === "setBackground") {
        const src = payload.assetId
            ? await resolveAsset(ctx, payload.assetId, "image", block.id)
            : payload.color;
        if (!src) {
            // An image that did not resolve has been reported by the resolver; this is the row that
            // names neither an image nor a color.
            if (!payload.assetId) {
                diagnostic(ctx, "warning", block.id, say("story.compile.media.backgroundEmpty"));
            }
            return [];
        }
        return [recordStatement(ctx, ctx.nlrScene.setBackground(src as any, await createTransition(payload.transition, ctx, block.id) as any), block)];
    }

    if (payload.action === "character") {
        return compileCharacterStageAction(ctx, block, payload);
    }

    if (payload.action === "audio") {
        return compileAudioAction(ctx, block, payload);
    }

    if (payload.action === "setVariable") {
        const chain = setVariable(ctx, payload.target, payload.value, block.id, payload.expression);
        return chain ? [recordStatement(ctx, chain, block)] : [];
    }

    if (payload.action === "blueprint") {
        if (!ctx.blueprintDocument) {
            diagnostic(ctx, "warning", block.id, say("story.compile.blueprint.actionNeedsBlueprints"));
            return [];
        }
        const script = compileStoryActionBlueprintToScript(
            buildStoryActionScriptInput(ctx, payload.blueprintId, message => diagnostic(ctx, "warning", block.id, message)),
        );
        return script ? [recordStatement(ctx, script, block)] : [];
    }

    if (payload.action === "plugin") {
        // A row whose action the plugin's runtime entry answers (`app.game.storyActions`) runs that
        // answer, and the story waits on the row until it settles: see `storyAwaitedAction.ts`.
        //
        // Otherwise the row is a marker and emits nothing by itself. Its owner's compile pass has
        // already read it out of the scene prescan and attached whatever it wants around this block;
        // `withPluginInjections` splices that in for every block, so there is nothing to do here and
        // nothing to warn about. A row whose plugin is absent therefore compiles to exactly nothing -
        // the scene still plays, minus the behaviour, and `ProjectDependencyService` is what says so
        // out loud.
        const registered = getStoryPluginAction(payload.actionId);
        if (!registered || registered.owner !== payload.pluginId) {
            return [];
        }
        const { def, game } = registered;
        const params = payload.params;
        const action = createStoryAwaitedAction({
            run: async (_scriptCtx, signal) => {
                // A copy per run: the row runs again on rollback and on load, and a runner that
                // edited its params in place would otherwise see its own edits the second time.
                await def.run({ params: structuredClone(params), signal, game });
            },
            onError: error => {
                const message = error instanceof Error ? error.message : String(error);
                game.log("error", `story action ${payload.actionId} failed: ${message}`);
            },
        });
        return [recordStatement(ctx, action, block)];
    }

    if (payload.action === "wait") {
        const chain = payload.mode === "click"
            ? Control.waitForClick()
            : Control.sleep(Math.max(0, payload.durationMs ?? 0));
        const firstBinding = ctx.actionIdBindings.length;
        const recorded = recordStatement(ctx, chain, block);
        for (const binding of ctx.actionIdBindings.slice(firstBinding)) {
            if (payload.mode === "click") {
                binding.waitsForClick = true;
            } else {
                binding.pause = { kind: "timed", ms: Math.max(0, payload.durationMs ?? 0) };
            }
        }
        return [recorded];
    }

    if (payload.action === "image") {
        return compileImageAction(ctx, block, payload);
    }

    if (payload.action === "displayable") {
        const target = resolveDisplayableActionTarget(ctx, payload.target);
        if (!target) {
            const label = objectLabel(resolveDisplayableTargetRef(ctx.scene, payload.target).label);
            diagnostic(ctx, "error", block.id, say("story.compile.notOnStage.target", { name: label }));
            return [];
        }
        if (payload.operation === "bringToFront") {
            return [recordStatement(ctx, target.bringToFront(), block)];
        }
        const chain = await compileDisplayableOperation(target, payload.operation, payload.transform, ctx, block.id);
        return chain ? [recordStatement(ctx, chain, block)] : [];
    }

    if (payload.action === "text") {
        return compileTextAction(ctx, block, payload);
    }

    if (payload.action === "layer") {
        return compileLayerAction(ctx, block, payload);
    }

    if (payload.action === "video") {
        return compileVideoAction(ctx, block, payload);
    }

    if (payload.action === "vfx") {
        return compileVfxAction(ctx, block, payload);
    }

    if (payload.action === "camera") {
        return await compileCameraAction(ctx, block, payload);
    }

    if (payload.action === "input") {
        return compileInputAction(ctx, block, payload);
    }

    if (payload.action === "page") {
        return compilePageAction(ctx, block, payload);
    }

    return [];
}

/**
 * A `/page` row: open a page over the stage, hold the story until it closes, and write what it closed
 * with into the row's variable.
 *
 * An awaited action, so the story waits on the row exactly as it waits on a `/waitinput`: a skip
 * stops at it, and a save taken while the page is open replays the row on load - which opens the page
 * afresh, since layers are not part of a save. Rolling back past the row (or a load, which aborts it
 * the same way) takes the page down itself: the page is opened with no owning scope, so nothing else
 * would, and a page left standing over a story that has moved on is the orphan the layer stack exists
 * to prevent. The answer is written only when the row was not abandoned.
 *
 * With no host, or no page, the row compiles to nothing - as `/quit` does; a page that is missing is
 * `story/page-missing`'s to report, in the editor rather than on the player's screen.
 */
function compilePageAction(
    ctx: SceneCompileContext,
    block: Extract<StoryBlock, { kind: "action" }>,
    payload: Extract<StoryActionPayload, { action: "page" }>,
): NlrStatement[] {
    const host = ctx.storyPages;
    const surfaceId = payload.surfaceId.trim();
    if (!host || !surfaceId) {
        return [];
    }
    // Resolved now, so a deleted variable is the diagnostic every other write reports. The page still
    // opens: it is the row's point, and the write is what "skipped" means in that diagnostic.
    const target = payload.resultTarget;
    const slot = target ? resolveVariableSlot(ctx, target, block.id) : null;
    const valueType = target ? variableValueType(ctx, target) : null;
    const persistence = ctx.persistence;
    return [recordStatement(ctx, createStoryAwaitedAction({
        run: async (scriptCtx, signal) => {
            const handle = host.open(surfaceId);
            if (!handle) {
                return;
            }
            const onAbort = () => host.close(handle);
            signal.addEventListener("abort", onAbort, { once: true });
            let result: unknown;
            try {
                result = await host.wait(handle);
            } finally {
                signal.removeEventListener("abort", onAbort);
            }
            if (signal.aborted || !slot || !valueType) {
                return;
            }
            const value = coerceStoryPageResult(result, valueType);
            if (value === undefined) {
                return;
            }
            if (slot.kind === "host") {
                void persistence?.set(slot.key, value);
                return;
            }
            scriptCtx.storable.getNamespace(slot.namespace).set(slot.key, value as any);
        },
    }), block)];
}

/** The declared type of the variable a row writes, or `null` when no declaration answers to it. */
function variableValueType(ctx: SceneCompileContext, ref: StoryVariableRef): StoryVariableValueType | null {
    if (ref.scope === "scene") {
        return ctx.sceneVariables[ref.variableId]?.valueType ?? null;
    }
    if (ref.scope === "saved") {
        return ctx.savedVariables[ref.variableId]?.valueType ?? null;
    }
    // The persistent arm is keyed by storage key, the table by entry id (see `VariableRegistryEntry`).
    return Object.values(ctx.persistentVariables).find(entry => entry.storageKey === ref.variableId)?.valueType
        ?? ctx.persistentVariables[ref.variableId]?.valueType
        ?? null;
}


/**
 * An `input` row: the player's hands rather than the stage.
 *
 * Every operation is a call into {@link CompileInput.storyInput}, because none of them is something
 * the engine does: the engine has no pad, and the lock is the host's suspension of the engine's own
 * advance. With no host the row compiles to nothing - see the field for which compiles that is.
 *
 *  - **`rumble`** that does not wait is a `Script`, so it starts and the story moves on in the same
 *    step. Its cleaner stops the pad, so rolling back past the row does not leave it shaking. One that
 *    waits is an awaited action, so the story holds for the rumble's length and a rollback or a load
 *    cuts it off.
 *  - **`lock` / `unlock`** are `Script`s whose cleaners do the opposite, so rolling back past a lock
 *    gives the player the story back and rolling back past an unlock takes it away again.
 *  - **`wait` / `hold` / `mash`** are awaited actions: the story waits on the row exactly as it waits
 *    on a line of dialogue, a save taken meanwhile replays the row, and a skip stops at it. The
 *    outcome goes into the row's boolean variable, if it names one, only when the row was not
 *    abandoned - a rollback mid-wait must not leave behind an answer the player never gave.
 */
function compileInputAction(
    ctx: SceneCompileContext,
    block: Extract<StoryBlock, { kind: "action" }>,
    payload: StoryInputActionPayload,
): NlrStatement[] {
    const host = ctx.storyInput;
    if (!host) {
        return [];
    }
    if (payload.operation === "rumble") {
        const shape = resolveStoryRumble(payload);
        if (payload.wait) {
            return [recordStatement(ctx, createStoryAwaitedAction({
                run: async (_scriptCtx, signal) => {
                    await host.rumble(shape, { wait: true, signal });
                },
            }), block)];
        }
        return [recordStatement(ctx, Script.execute(() => {
            void host.rumble(shape, { wait: false });
            return () => host.stopRumble();
        }), block)];
    }
    if (payload.operation === "stopRumble") {
        return [recordStatement(ctx, Script.execute(() => {
            host.stopRumble();
        }), block)];
    }
    if (payload.operation === "lock" || payload.operation === "unlock") {
        const locked = payload.operation === "lock";
        return [recordStatement(ctx, Script.execute(() => {
            host.setAdvanceLocked(locked);
            return () => host.setAdvanceLocked(!locked);
        }), block)];
    }
    if (!isStoryInputWaitPayload(payload)) {
        return [];
    }
    // Resolved now, so a deleted variable is the diagnostic every other write reports. Only the write
    // goes with it: the wait is still the row's point, and dropping the row would let the player walk
    // straight past a gesture the scene was built around - the assignment is what "skipped" means in
    // that diagnostic, exactly as it is for a `/set`.
    const slot = payload.resultTarget ? resolveVariableSlot(ctx, payload.resultTarget, block.id) : null;
    const persistence = ctx.persistence;
    const request = {
        operation: payload.operation,
        ...(payload.actionId ? { actionId: payload.actionId } : {}),
        ...(payload.operation === "hold" ? { holdMs: payload.holdMs } : {}),
        ...(payload.operation === "mash" ? { count: payload.count } : {}),
        ...(typeof payload.timeoutMs === "number" ? { timeoutMs: payload.timeoutMs } : {}),
    };
    return [recordStatement(ctx, createStoryAwaitedAction({
        run: async (scriptCtx, signal) => {
            const passed = await host.waitForInput(request, signal);
            if (signal.aborted || !slot) {
                return;
            }
            if (slot.kind === "host") {
                void persistence?.set(slot.key, passed);
                return;
            }
            scriptCtx.storable.getNamespace(slot.namespace).set(slot.key, passed as any);
        },
    }), block)];
}


/**
 * Restart one looping transform on a pre-posed element - the launch scene's half of
 * {@link StageSnapshotDisplayable.loop}.
 *
 * The same two calls a `loop` row compiles to, so a launch and a normal play reach the same stage.
 * An engine without the feature reports it once per element rather than throwing, exactly as the row
 * itself does.
 */
function compileSnapshotLoop(
    ctx: SceneCompileContext,
    element: any,
    ref: StoryTransformRef,
    blockId: string,
): NlrStatement | null {
    if (!supportsLoop(element, ctx, blockId)) {
        return null;
    }
    const loop = buildLoopTransform(ref, ctx, blockId);
    return loop ? element.loop(loop, loopOptions(ref)) : null;
}

/** Lower bound on camera zoom: 0 or a negative scale is not a shot, it is a broken transform. */
const MIN_CAMERA_ZOOM = 0.05;

/** A finite number, or the neutral fallback - a NaN reaching a Transform prop silently kills the whole animation. */
function finiteOr(value: number | undefined, fallback: number): number {
    return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/**
 * `story.camera` - the one stage camera, addressed straight off the compile context's story.
 *
 * Since v19 there is almost nothing here, and that is the point: the camera is a `Displayable`, its
 * row states the same prop bag every other subject's does, and the ONE emitter decides per prop what
 * may be eased. What is left is the zoom clamp - the engine does not floor it, and a zoom of 0 is not
 * a shot but a broken transform - and `reset`, which is a different engine call rather than a bag.
 */
async function compileCameraAction(
    ctx: SceneCompileContext,
    block: StoryBlock,
    payload: Extract<StoryActionPayload, { action: "camera" }>,
): Promise<NlrStatement[]> {
    const camera = ctx.nlrStory.camera;
    if (payload.operation === "reset") {
        // Ending a grade used to walk the picture through the colour wheel - blue, cyan, green, olive
        // on the way out of the moonlight look - because `resetCamera` packed `filter: "none"` into the
        // same transform as the pose and eased the two together.
        //
        // **That is fixed in the engine, not here** (narraleaf-react 0.29.0: `resetCamera` now drops
        // the filter in a zero-duration sequence and eases only the pose). Studio tried to paper over
        // it from this side twice - a zero-duration `clearFilter` emitted first, and a hand-built pose
        // transform carrying no `filter` prop - and neither worked, because both statements land in one
        // tick and the renderer sees a single style diff either way.
        //
        // It is also why `reset` survived the fold into the prop bag: "put the camera back" is this
        // call, and a bag of neutral values would put the filter and the pose in one transform again.
        const duration = Math.max(0, finiteOr(payload.durationMs, 0));
        return [recordStatement(ctx, camera.resetCamera(duration, parseStoryEasing(payload.easing) as any), block)];
    }
    if (payload.operation === "loop" || payload.operation === "stopLoop") {
        // The camera is a Displayable like any other subject, so its half of the loop is the same
        // two calls - see the displayable arm for why one is awaited and the other is not.
        if (!supportsLoop(camera, ctx, block.id)) {
            return [];
        }
        if (payload.operation === "stopLoop") {
            return [recordStatement(ctx, camera.stopLoop(transformOptions(timingOf(payload.transform))), block)];
        }
        const loop = buildLoopTransform(clampCameraTransform(payload.transform) ?? {}, ctx, block.id);
        return loop ? [recordStatement(ctx, camera.loop(loop, loopOptions(payload.transform)), block)] : [];
    }
    const transform = payload.transform;
    if (!transform) {
        // Every authoring path writes a ref, even an empty one, so a row without one states nothing
        // this Studio can read - and a camera row that compiles to no statement is invisible on
        // stage: the scene plays straight past it and the shot the author asked for never happens.
        diagnostic(ctx, "warning", block.id, say("story.compile.camera.noTransform"));
        return [];
    }
    if (transform.mode === "animation") {
        // A whole keyframed shot rather than one settled pose, built by the same function `/transform`
        // uses - which also owns the missing-id / unknown-asset diagnostics. The ref's `durationMs` is
        // deliberately not read: the timing is in the keyframes, and honouring a `d=` beside them would
        // silently compete.
        const shot = createAnimationTransform(transform, ctx, block.id, "none");
        return shot ? [recordStatement(ctx, camera.transform(shot), block)] : [];
    }
    const chain = await emitTransformProps(camera, clampCameraTransform(transform), ctx, block.id);
    return chain === camera ? [] : [recordStatement(ctx, chain, block)];
}

/**
 * A named lens gesture, as the keyframes it plays.
 *
 * In, hold, out - and the last leg returns the channel to zero, so a gesture leaves no residue. A row
 * that wants the eyes to STAY shut writes `shutter=1`, which is a different instruction and reads
 * like one.
 *
 * The legs are handed to a `Transform` rather than chained as three calls because a browser
 * interpolates a keyframe list as one animation: three separate awaited statements would each settle
 * and restart, which is visible as a hitch at every joint.
 */
function cameraLensGesture(
    lens: NonNullable<StoryTransformProps["lens"]>,
    ctx: SceneCompileContext,
    blockId: string,
): Transform | null {
    const steps = resolveStoryCameraLensSteps(lens);
    if (!steps) {
        diagnostic(ctx, "warning", blockId, say("story.compile.camera.unknownLens", { preset: lens.preset }));
        return null;
    }
    const sequences = steps.map(step => ({
        // `as any` below for the same reason the sway's is, and it is NOT about the engine version:
        // a step's `easing` is a plain string here while `Sequence` wants `EasingDefinition`, and
        // `storyTransformPropsToNlr` answers `Record<string, unknown>` because it serves every
        // subject. Raising the pin does not remove it; narrowing those two types would.
        props: storyTransformPropsToNlr(step.props),
        options: { duration: step.durationMs, ease: step.easing },
    }));
    return new Transform(sequences as any);
}

/**
 * The camera's one clamp, applied here rather than trusted from the payload.
 *
 * The engine floors nothing: `zoom: 0` compiles to `scale(0)` and the stage disappears, and a negative
 * one flips it inside out. Every other channel of the bag is already safe on any subject, so this is
 * the whole of what the camera adds - the 0.16.1 `darkness` defect that made this rule now lives in
 * the `filter` record's own clamps.
 */
function clampCameraTransform(transform: StoryTransformRef | undefined): StoryTransformRef | undefined {
    if (!transform?.to || transform.to.zoom === undefined) {
        return transform;
    }
    return { ...transform, to: { ...transform.to, zoom: Math.max(MIN_CAMERA_ZOOM, finiteOr(transform.to.zoom, 1)) } };
}

async function compileCharacterStageAction(
    ctx: SceneCompileContext,
    block: StoryBlock,
    payload: Extract<StoryActionPayload, { action: "character" }>,
): Promise<NlrStatement[]> {
    const name = getCharacterStageObjectName(payload);
    const statements: NlrStatement[] = [];

    // The only operation that addresses the Character record rather than its portrait: it renames the
    // speaker label from this row on ("？？？" → the real name), so it needs no image and no transform.
    if (payload.operation === "setName") {
        const character = getCharacter(ctx, payload.characterId);
        return [recordStatement(ctx, character.setName(payload.displayName ?? ""), block)];
    }

    // A puppet character is a different element class, not a differently-sourced Image, so it
    // branches before anything reaches `getImage`.
    const characterAppearance = payload.characterId
        ? ctx.characterSummaries.get(payload.characterId)?.appearance
        : undefined;
    if (characterAppearance?.kind === "puppet") {
        return compileCharacterPuppetAction(ctx, block, payload, name, characterAppearance);
    }

    // Runtime state on a character Studio draws itself: there is no backend to ask, and the row was
    // authored against the wrong character rather than being a no-op worth swallowing.
    if (payload.operation === "setMotion" || payload.operation === "setSkin" || payload.operation === "setParams") {
        const key = payload.operation === "setMotion"
            ? "story.compile.character.noRuntimeMotion"
            : payload.operation === "setSkin"
                ? "story.compile.character.noRuntimeSkin"
                : "story.compile.character.noRuntimeParams";
        diagnostic(ctx, "warning", block.id, say(key, { character: characterDiagnosticName(ctx, payload) }));
        return statements;
    }

    // `enter` is the one character row that DECLARES the portrait; exit / move / expression address
    // the one an earlier row put on stage. Which is which is `declaresStageObject` - the single
    // table, read by project lint too, so a preview and a build cannot disagree about which rows may
    // build. Addressing a portrait nothing entered used to conjure a blank Image and then hide, move
    // or re-dress it, with nothing anywhere saying so; the character was the last kind still doing it.
    //
    // The lookup runs here, ahead of any appearance resolution, so a row with nothing to act on
    // reports that one fact rather than first complaining about a source it was never going to apply.
    const declares = declaresStageObject(payload);
    const staged = declares ? null : findStageCharacterImage(ctx, block.id, payload, name);
    if (!declares && !staged) {
        return statements;
    }

    // What an `enter` row falls back to on every channel it does not state. Read once here, so the
    // two appearance branches below cannot disagree about which character's defaults they used.
    const entranceDefaults = characterEntranceDefaults(ctx, payload.characterId);

    if (payload.operation === "exit" && staged) {
        await bindCharacterPortrait(ctx, payload.characterId, staged);
        const chain = await compileDisplayableOperation(staged, "hide", payload.transform ?? { to: { opacity: 0 }, durationMs: 250 }, ctx, block.id);
        if (chain) statements.push(recordStatement(ctx, chain, block));
        return statements;
    }

    if (payload.operation === "move" && staged) {
        await bindCharacterPortrait(ctx, payload.characterId, staged);
        const chain = await compileDisplayableOperation(staged, "transform", payload.transform, ctx, block.id);
        if (chain) statements.push(recordStatement(ctx, chain, block));
        return statements;
    }

    // A layered character is one Image built from its whole stack; what a row changes is the tags,
    // never the src. `enter` resolves the selection out to every axis because it has to pose the
    // whole character; `expression` sends only the axes the row touched, so switching the mood
    // leaves the outfit exactly as an earlier row put it.
    const layeredSrc = payload.assetId ? null : await resolveCharacterLayeredSrc(ctx, payload.characterId, block.id);
    if (layeredSrc) {
        const appearance = ctx.characterSummaries.get(payload.characterId!)?.appearance;
        const image = staged ?? getImage(ctx, name, {
            src: layeredSrc as never,
            initialProps: characterEntrancePose(entranceDefaults, ctx, block.id),
        });
        // An Image built from a single url has no tag groups, and the engine rejects the whole story
        // for a tag change aimed at one - during construction, so the player never starts and the row
        // that caused it is nowhere in the message. That mismatch means an earlier row put this
        // character on stage as a flat image (an `enter` with its own asset override, or an `/image`
        // row sharing the stage name), so the diagnostic names the row that cannot act.
        if (!acceptsAppearanceTags(image)) {
            diagnostic(ctx, "warning", block.id, say("story.compile.character.singleImage", {
                character: characterDiagnosticName(ctx, payload),
            }));
            return statements;
        }
        await bindCharacterPortrait(ctx, payload.characterId, image);
        const selection = payload.operation === "enter"
            ? resolveTagSelection(appearance, payload.tags)
            : payload.tags ?? {};
        const tags = Object.values(selection);
        if (payload.operation === "enter") {
            const entrance = withCharacterEntranceDefaults(entranceDefaults, payload.transform);
            const chain = image.char(tags as never).show(createShowTransform(entrance, ctx, block.id) as any);
            statements.push(recordStatement(ctx, chain, block));
            return statements;
        }
        if (tags.length === 0) {
            diagnostic(ctx, "warning", block.id, say("story.compile.character.noTagSelected", {
                character: characterDiagnosticName(ctx, payload),
            }));
            return statements;
        }
        const chain = image.char(tags as never, await createTransition(payload.transition, ctx, block.id) as any);
        statements.push(recordStatement(ctx, chain, block));
        return statements;
    }

    const src = payload.assetId
        ? await resolveAsset(ctx, payload.assetId, "image", block.id)
        : await resolveCharacterImageUrl(ctx, payload.characterId, payload.pose, block.id);
    if (!src) {
        // An asset that did not come - the row's own override, or the pose's - has been reported by
        // the resolver on this row already. What is left to say is why there was nothing to ask for.
        const miss = payload.assetId ? null : characterImageMiss(ctx, payload.characterId, payload.pose);
        if (miss) {
            diagnostic(ctx, "warning", block.id, miss);
        }
        return statements;
    }

    const image = staged ?? getImage(ctx, name, {
        src,
        initialProps: characterEntrancePose(entranceDefaults, ctx, block.id),
    });
    await bindCharacterPortrait(ctx, payload.characterId, image);
    if (payload.operation === "enter") {
        // An entering character has no prior image to transition from, so `enter` never uses a
        // transition - its entrance is driven entirely by the show transform. (A transition only
        // applies to `expression`, which swaps a visible character's source.)
        const entrance = withCharacterEntranceDefaults(entranceDefaults, payload.transform);
        const chain = image.char(src as any).show(createShowTransform(entrance, ctx, block.id) as any);
        statements.push(recordStatement(ctx, chain, block));
        return statements;
    }

    // expression: swap a visible character's appearance, optionally with an image transition.
    const sourceChain = image.char(src as any, await createTransition(payload.transition, ctx, block.id) as any);
    statements.push(recordStatement(ctx, sourceChain, block));
    return statements;
}

/**
 * Compile a stage row for a character the author's own runtime draws.
 *
 * A puppet is a box: the engine owns where it sits, its layer, its transform and its place in a
 * saved game, and hands the inside to a backend registered under `appearance.backend`. So the
 * operations that mean something here are exactly the ones that address the box - enter / exit /
 * move - and they are compiled through the same `compileDisplayableOperation` an Image row uses,
 * which is the point: a puppet character participates in a scene the way any other character does.
 *
 * The other four - `expression`, `setMotion`, `setSkin`, `setParams` - address the INSIDE of the box,
 * which no other character kind has. They are not a source swap: the row carries a name the backend
 * owns (`puppetName`), handed over verbatim, and the engine remembers it as persistent state that a
 * saved game restores. A row that names nothing clears that channel, which is the engine's own
 * `null`: "the absence of a request", not "leave whatever is there".
 *
 * `setParams` is the one that is not a single name. Its payload is a map and the engine's `setParam`
 * merges, so it compiles to one statement per entry - and a parameter has no `null`: an absent key
 * means "keep the model's own default", which is why nothing here clears one.
 */
async function compileCharacterPuppetAction(
    ctx: SceneCompileContext,
    block: StoryBlock,
    payload: Extract<StoryActionPayload, { action: "character" }>,
    name: string,
    appearance: Extract<DevModeCharacterSummary["appearance"], { kind: "puppet" }>,
): Promise<NlrStatement[]> {
    // The same split every other stage kind now makes, and here it is `enter` against everything
    // else: the box's own verbs (exit, move) and the four that reach INSIDE it alike address a box
    // an earlier row put on stage. Reaching inside one nothing entered built a puppet on the spot,
    // loaded its model and set a motion on an element that is never shown - a row that costs the
    // whole backend and produces no scene, reported by nothing.
    //
    // A row-precise launch pre-poses the box itself (see `buildLaunchEntryScene`), so the rows after
    // the target find it here like any other entered puppet.
    const entranceDefaults = characterEntranceDefaults(ctx, payload.characterId);
    const puppet = declaresStageObject(payload)
        ? await getPuppetElement(ctx, name, characterDiagnosticName(ctx, payload), appearance, block.id, entranceDefaults)
        : findStageCharacterPuppet(ctx, block.id, payload, name);
    if (!puppet) {
        return [];
    }
    await bindPuppetAvatar(ctx, payload.characterId);

    // Blank and absent both mean `null` - the row requests nothing on this channel, and the model
    // visibly drops back to whatever it looks like with none applied.
    const requested = payload.puppetName?.trim() || null;
    if (payload.operation === "expression") {
        return [recordStatement(ctx, puppet.setExpression(requested), block)];
    }
    if (payload.operation === "setMotion") {
        return [recordStatement(ctx, puppet.setMotion(requested), block)];
    }
    if (payload.operation === "setSkin") {
        return [recordStatement(ctx, puppet.setSkin(requested), block)];
    }
    if (payload.operation === "setParams") {
        // One statement per entry. `Puppet.setParam` merges - it sets one id and leaves the others
        // alone - so the row's whole map arrives as a run of calls with no read-modify-write in
        // between, and the order among them cannot matter. A row asking for nothing compiles to
        // nothing rather than to a no-op statement the timeline would then have to draw.
        return Object.entries(payload.params ?? {})
            .filter(([id, value]) => id.trim() !== "" && Number.isFinite(value))
            .map(([id, value]) => recordStatement(ctx, puppet.setParam(id.trim(), value), block));
    }

    const operation = payload.operation === "exit" ? "hide" : payload.operation === "move" ? "transform" : "show";
    const transform = payload.operation === "exit"
        ? payload.transform ?? { preset: "fadeOut" as const, durationMs: 250 }
        : payload.operation === "enter"
            ? withCharacterEntranceDefaults(entranceDefaults, payload.transform)
            : payload.transform;
    const chain = await compileDisplayableOperation(puppet, operation, transform, ctx, block.id);
    if (!chain) {
        return [];
    }
    if (payload.operation !== "enter") {
        return [recordStatement(ctx, chain, block)];
    }
    // The model has been loading since the scene put the box on stage; the entrance waits for it to
    // be drawn, or the box fades in empty and the character appears after the fade is over. See
    // `puppetEntranceWait.ts`.
    // Recorded after the entrance although it runs before it, so the entrance keeps the action id it
    // has always had: a save that names it still finds it.
    const shown = recordStatement(ctx, chain, block);
    const awaitModel = createStoryAwaitedAction({ run: (_scriptCtx, signal) => waitForPuppetModel(puppet, signal) });
    return [recordStatement(ctx, awaitModel, block), shown];
}

/**
 * The scene's `Puppet` for a stage name, built by the row that declares it.
 *
 * Get-or-create on the same terms as {@link getImage}, and reached only from the path entitled to
 * create: a character `enter`. A row that merely addresses the puppet goes through
 * {@link findStageCharacterPuppet} and reports a miss instead.
 *
 * Created once and never re-sourced, because a puppet **cannot** change its `src`: the backend's
 * instance lives as long as the element is on stage, and swapping the model underneath it would
 * tear that instance down while the engine's box, transform and saved state stayed put. Returns
 * null when the character names no model - the engine's `src` is required, and an empty one would
 * reach a backend as a resource descriptor pointing at nothing.
 */
async function getPuppetElement(
    ctx: SceneCompileContext,
    objectName: string,
    /** What the author calls the character, for the sentences below - `objectName` can be its id. */
    characterName: string,
    appearance: Extract<DevModeCharacterSummary["appearance"], { kind: "puppet" }>,
    blockId: string,
    entranceDefaults: StoryTransformProps | undefined,
    /** The pose a row-precise launch restores the box in, laid over the entrance defaults. */
    initialProps?: Record<string, unknown>,
): Promise<Puppet | null> {
    const key = normalizeObjectName(objectName);
    const existing = ctx.puppets.get(key);
    if (existing) {
        return existing;
    }
    if (!appearance.assetId) {
        diagnostic(ctx, "warning", blockId, say("story.compile.character.puppetNoModel", { character: characterName }));
        return null;
    }
    if (!appearance.backend) {
        diagnostic(ctx, "warning", blockId, say("story.compile.character.puppetNoRuntime", { character: characterName }));
        return null;
    }
    // The bundle's entry file. Studio resolves the asset and stops there: which siblings a model
    // pulls in is knowable only after parsing this one, and the engine does that arithmetic itself
    // (`PuppetMountContext.resolveSibling`) against exactly this URL.
    // A model that does not resolve is reported by the resolver, as this character's model.
    const bundleUrl = await resolveAsset(ctx, appearance.assetId, "model", blockId, {
        owner: say("story.compile.owner.model", { character: characterName }),
    });
    if (!bundleUrl) {
        return null;
    }
    const src = appearance.entry ? resolveBundleEntry(bundleUrl, appearance.entry) : bundleUrl;
    const puppet = new Puppet({
        backend: appearance.backend,
        src,
        options: appearance.options,
        // null is the engine's own default and means the stage size, so it is passed through
        // rather than substituted with a guess at what the stage happens to be.
        size: appearance.size,
        // The pose the author chose in the inspector. It has to be constructor config rather than a
        // first action: `IPuppetUserConfig` is what survives `reset()`, so a puppet restored from a
        // save or re-entered after `newGame()` comes back wearing it. Each channel is independently
        // optional, and `null` is a real value there - "nothing applied" - so an unset channel is
        // omitted rather than sent as null, which would overwrite the model's own default.
        ...(appearance.defaultState?.motion ? { motion: appearance.defaultState.motion } : {}),
        ...(appearance.defaultState?.expression ? { expression: appearance.defaultState.expression } : {}),
        ...(appearance.defaultState?.skin ? { skin: appearance.defaultState.skin } : {}),
        // The character's entrance defaults, baked in for the same reason the three channels above
        // are: `IPuppetUserConfig` extends the engine's transform props and is what survives
        // `reset()`. The box a backend draws into is scaled and placed exactly as an image is, so a
        // puppet character is her own size on the same terms.
        ...(characterEntrancePose(entranceDefaults, ctx, blockId) ?? {}),
        ...(initialProps ?? {}),
    });
    setStableElementId(ctx.elementIdBindings, puppet, sceneElementStaticId(ctx, "puppet", key));
    ctx.puppets.set(key, puppet);
    return puppet;
}

/**
 * Resolve an entry override against the bundle URL, by the same rule the engine's `resolveSibling`
 * applies: everything before the last `/` is the bundle root, `.` and `..` fold, an already-absolute
 * path wins outright, and a backslash reads as `/`.
 *
 * Written out rather than delegated because the engine only offers this arithmetic to a *mounted*
 * backend, and the entry has to be decided at compile time - and duplicated deliberately rather
 * than approximated, so the two never disagree about where a bundle's root is.
 */
export function resolveBundleEntry(bundleUrl: string, entry: string): string {
    const path = entry.replace(/\\/g, "/").trim();
    if (!path) {
        return bundleUrl;
    }
    if (/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(path) || path.startsWith("/")) {
        return path;
    }
    const base = bundleUrl.replace(/\\/g, "/");
    const cut = base.lastIndexOf("/");
    const root = cut === -1 ? "" : base.slice(0, cut + 1);
    const segments: string[] = [];
    for (const segment of `${root}${path}`.split("/")) {
        if (segment === ".") continue;
        if (segment === ".." && segments.length > 0 && segments[segments.length - 1] !== "..") {
            segments.pop();
            continue;
        }
        segments.push(segment);
    }
    return segments.join("/");
}

/**
 * Give a puppet character the dialog avatar its profile declares.
 *
 * Not `bindCharacterPortrait`: that one registers the *stage sprite* as a portrait so the engine
 * can report which differential is on screen, and a puppet has neither a sprite nor differentials.
 * What is left is the character-level default, which is set directly.
 */
async function bindPuppetAvatar(ctx: SceneCompileContext, characterId: string | undefined): Promise<void> {
    const summary = characterId ? ctx.characterSummaries.get(characterId) : undefined;
    const assetId = summary?.defaultAvatarAssetId?.trim();
    if (!summary || !assetId) {
        return;
    }
    if (ctx.avatarBoundCharacterIds.has(summary.id)) {
        return;
    }
    ctx.avatarBoundCharacterIds.add(summary.id);
    const url = await resolveAsset(ctx, assetId, "image", `avatar:${summary.id}`, {
        owner: say("story.compile.owner.avatar", { character: characterNameById(ctx, summary.id) }),
    });
    if (url) {
        ctx.avatarAssetIdByUrl.set(url, assetId);
        getCharacter(ctx, summary.id).setAvatar(url);
    }
}

/**
 * The bus an operation lands on when its row names no track.
 *
 * `setBgm` is music by construction, everything else is a sound effect - which is exactly the split
 * this compiler used to hard-code as `Sound.bgm` / `Sound.sound`. It survives as the *fallback*
 * rather than the rule, so a project with no tracks configured compiles to what it always did.
 * (Dialogue voice is not here: it is not an audio row, and its bus comes off the speaking character
 * - see {@link characterVoiceBusId}.)
 */
function audioActionFallbackChannel(
    operation: Extract<StoryActionPayload, { action: "audio" }>["operation"],
): AudioTrackChannel {
    return operation === "setBgm" ? "bgm" : "sound";
}

/**
 * The bus a voice clip may play on, given what a character asks for.
 *
 * Three ways to land back on plain `voice`, and all three are degradations rather than errors:
 *
 * - **Nothing asked for.** Every character until an author gives one a track, so a project that
 *   never opens Project → Audio compiles the bytes it always did.
 * - **A track that no longer exists.** `resolveAudioTrack`'s ordinary fallback. References are never
 *   rewritten, so restoring the track restores the routing; losing the separate slider is a far
 *   lesser harm than losing the line.
 * - **A track that is not beneath `voice`.** Only reachable by re-parenting a bus in Project → Audio
 *   after a character was pointed at it, since the character editor offers nothing else. It matters
 *   because the engine *throws* on a voice that is not on the voice subtree, and it throws while
 *   constructing the `Scene` - so honouring the stale id would not misroute one line, it would fail
 *   the whole compile on a project the author can no longer see the problem in.
 */
function resolveVoiceBusId(
    tracks: readonly ProjectAudioTrack[],
    requested: string | null | undefined,
): string {
    const track = resolveAudioTrack(tracks, requested, AUDIO_TRACK_ID_VOICE);
    const underVoice = resolveAudioTrackChain(tracks, track.id, AUDIO_TRACK_ID_VOICE)
        .some(entry => entry.id === AUDIO_TRACK_ID_VOICE);
    return underVoice ? track.id : AUDIO_TRACK_ID_VOICE;
}

/**
 * The bus this line's speaker's voice plays on.
 *
 * A temp speaker (a bare name with no character behind it) has no track to read and lands on
 * `voice` through the same path - `characterSummaries` simply does not have the id.
 */
function characterVoiceBusId(ctx: SceneCompileContext, characterId: string | undefined): string {
    const id = characterId?.trim();
    return resolveVoiceBusId(ctx.audioTracks, id ? ctx.characterSummaries.get(id)?.voiceTrackId : undefined);
}

/**
 * The track a row plays on, and the resolved playback that follows from it.
 *
 * `payload.audioTrackId` wins when the row names one. Otherwise the handle's OWN track is used when
 * it has one - the handle was built on that bus and there is only one of it, so a later row that
 * resolved to a different one would describe a routing the game cannot perform. Only when neither
 * exists does the operation's natural bus decide.
 */
function resolveRowPlayback(
    ctx: SceneCompileContext,
    payload: Extract<StoryActionPayload, { action: "audio" }>,
    soundName: string | null,
): { track: ProjectAudioTrack; playback: AudioTrackPlayback } {
    const trackId = payload.audioTrackId?.trim()
        || (soundName ? ctx.soundTrackIds.get(soundName) : undefined);
    const track = resolveAudioTrack(ctx.audioTracks, trackId, audioActionFallbackChannel(payload.operation));
    return {
        track,
        playback: resolveAudioTrackPlayback(track, {
            volume: payload.volume,
            loop: payload.loop,
        }),
    };
}

/**
 * The fade a row asks for, in ms. Absent is a hard cut.
 *
 * It comes from the row and only from the row. A track used to carry a fade pair and hand it over
 * whenever a row left the field empty, which invented a default that had never existed - the same
 * `/bgm theme` meant a cut before and an ease after, with nothing on screen saying so. Every verb
 * here already takes its own `fade`, so there was never anything for the track's to fill in.
 */
function rowFadeMs(payload: Extract<StoryActionPayload, { action: "audio" }>): number {
    return payload.fadeMs ?? 0;
}

/** A track on the music channel, and what the sound-control family needs to address it. */
type MusicHandle = { sound: Sound; trackId: string; assetId: string; clip: AudioClipRegion | undefined };

/**
 * The track a `/bgm` row with a file puts on the music channel.
 *
 * A `/bgm` with an asset builds a NEW handle and replaces whatever was under `bgm`, so it resolves
 * from its own row alone: inheriting the previous music's track would make the second `/bgm` in a
 * scene mean something different from the first, invisibly. For the same reason there is no conflict
 * check here - a re-point is not a dropped intent.
 *
 * Shared with a row-precise launch, which rebuilds the track the walk to its row left on the channel
 * from the row that put it there - through this, so the two cannot build it differently.
 */
async function buildRowMusic(
    ctx: SceneCompileContext,
    blockId: string,
    payload: Extract<StoryActionPayload, { action: "audio" }>,
    assetId: string,
): Promise<MusicHandle | null> {
    const { track, playback } = resolveRowPlayback(ctx, payload, null);
    const url = await resolveAsset(ctx, assetId, "audio", blockId);
    if (!url) {
        return null;
    }
    const clip = clipFor(ctx, assetId, blockId);
    const sound = createBusSound(ctx.audioTracks, playback.busId, "bgm", {
        src: url,
        loop: playback.loop,
        ...clipSoundConfig(clip, playback),
    });
    // Named by its row: every `/bgm` with an asset builds a track of its own, and the row is what
    // that track is.
    setStableElementId(ctx.elementIdBindings, sound, sceneElementStaticId(ctx, "bgm", blockId));
    return { sound, trackId: track.id, assetId, clip };
}

/**
 * Register the track on the music channel under the reserved name the sound-control family
 * defaults to: `/vol 0.5` addresses the music channel by finding the BGM handle under "bgm" (see
 * BGM_OBJECT_NAME in the editor).
 */
function registerMusicHandle(ctx: SceneCompileContext, music: MusicHandle): void {
    ctx.sounds.set(BGM_SOUND_NAME, music.sound);
    ctx.soundTrackIds.set(BGM_SOUND_NAME, music.trackId);
    ctx.soundAssetIds.set(BGM_SOUND_NAME, music.assetId);
    ctx.soundClips.set(BGM_SOUND_NAME, music.clip);
}

/**
 * The speaker names the walked path's `/rename` rows left, replayed from those rows.
 *
 * Each is the row's own call - `Character.setName` with the row's words, on the character the row
 * names - so the name a launch opens on is the one the row gives in a playthrough, and the words the
 * game looks its translation up by are the row's words too. A record whose row is no longer a
 * `/rename` (the document changed under a stored snapshot) replays nothing.
 */
function compileSnapshotRenames(ctx: SceneCompileContext, renames: readonly StageSnapshotRename[]): NlrStatement[] {
    const statements: NlrStatement[] = [];
    for (const rename of renames) {
        const row = ctx.scene.blocks[rename.setBy];
        if (row?.kind !== "action" || row.payload.action !== "character" || row.payload.operation !== "setName") {
            continue;
        }
        statements.push(getCharacter(ctx, row.payload.characterId).setName(row.payload.displayName ?? ""));
    }
    return statements;
}

/**
 * The music a row-precise launch opens with: the track on the channel at the target row, registered
 * so the tail's rows find it, and started the way the walk left it.
 *
 * The track is the scene's own until a `/bgm` row on the walked path replaces it - then it is that
 * row's, rebuilt through {@link buildRowMusic} under the name a playthrough gives it - and a `/bgm`
 * with no file leaves the channel empty. It arrives over the fade its source brings it in with: the
 * scene's own fade for the scene's music, which is how a launch has always opened, and the row's
 * for a row's. Unless the walk turned it down, paused or moved it: then it starts already settled,
 * because a fade towards the level it was built with would be heard climbing past the one it has.
 */
async function compileLaunchMusic(
    ctx: SceneCompileContext,
    state: StageSnapshotMusic | null,
    sceneMusic: (MusicHandle & { fadeMs: number }) | null,
    sceneElementId: string,
): Promise<NlrStatement[]> {
    if (!state) {
        return [];
    }
    let music: (MusicHandle & { fadeMs: number }) | null = null;
    if (state.setBy) {
        const row = ctx.scene.blocks[state.setBy];
        const payload = row?.kind === "action" && row.payload.action === "audio" && row.payload.operation === "setBgm"
            ? row.payload
            : null;
        const assetId = payload?.assetId?.trim();
        const built = payload && assetId ? await buildRowMusic(ctx, state.setBy, payload, assetId) : null;
        music = built && payload ? { ...built, fadeMs: rowFadeMs(payload) } : null;
    } else if (sceneMusic) {
        // Owned by the launch's scene and named under it, as a scene's music is under its scene.
        setStableElementId(ctx.elementIdBindings, sceneMusic.sound, sceneMusicElementId(sceneElementId));
        music = sceneMusic;
    }
    if (!music) {
        return [];
    }
    registerMusicHandle(ctx, music);
    if (!state.playing) {
        return compileSnapshotSoundIdle(music.sound, state);
    }
    const sound = music.sound;
    return compileSnapshotSoundStart(ctx, BGM_SOUND_NAME, sound, state, fadeMs => ctx.nlrScene.setBackgroundMusic(sound, fadeMs), music.fadeMs);
}

/**
 * Every sound handle a row-precise launch's scene starts, built from the row a full compile builds
 * it from, and the looping ones the walk left playing started again.
 *
 * Built whether playing or not, for the same reason a launch builds every clip and overlay the scene
 * declares: the tail's `/vol rain` and `/stop rain` look the handle up by name, and a launch that only
 * knew the handles its own tail starts reported every one started before the target row as not
 * playing. Built through {@link getSound}, under the name the launch gives everything it builds.
 *
 * Only a looping clip is started again. One that plays through ends by itself after a time nothing on
 * the walked path records, so at the target row it is most likely over - and a launch that played it
 * again would put a door slam under a line that was written after it. Whether the clip loops is read
 * from the row it is built from, through the same resolution the handle was built with.
 */
async function compileLaunchSounds(ctx: SceneCompileContext, records: readonly StageSnapshotSound[]): Promise<NlrStatement[]> {
    const statements: NlrStatement[] = [];
    for (const record of records) {
        const source = ctx.scene.blocks[record.sourceBlockId];
        if (source?.kind !== "action" || source.payload.action !== "audio" || source.payload.operation !== "playSound") {
            continue;
        }
        const sound = await getSound(ctx, record.objectName, source.payload.assetId, source.id, source.payload);
        if (!sound) {
            continue;
        }
        const loops = resolveRowPlayback(ctx, source.payload, null).playback.loop;
        if (!record.playing || !loops) {
            statements.push(...compileSnapshotSoundIdle(sound, record));
            continue;
        }
        statements.push(...compileSnapshotSoundStart(ctx, record.objectName, sound, record, fadeMs => sound.play(fadeMs), 0));
    }
    return statements;
}

/**
 * Start a sound where the walk left it.
 *
 * Every adjustment the engine makes only to a clip that is playing - a level, a rate, a play-head
 * position, a pause - goes on after the start, so the clip starts muted whenever one follows and is
 * unmuted once it has landed. Without that the clip would be heard for a moment at the level and
 * position it was built with, which on a `/vol rain 0` is a burst of rain the row was written to
 * silence. A clip the walk left muted starts muted and stays so.
 *
 * Every adjustment is instant: a fade a row asked for has finished long before the row the launch
 * stands on. `fadeMs` is only how the clip arrives when nothing follows.
 */
function compileSnapshotSoundStart(
    ctx: SceneCompileContext,
    name: string,
    sound: Sound,
    state: StageSnapshotSoundState,
    start: (fadeMs: number) => NlrStatement,
    fadeMs: number,
): NlrStatement[] {
    const volumeRow = state.volumeBy ? ctx.scene.blocks[state.volumeBy] : undefined;
    // The level exactly as the `/vol` row computes it, the clip's gain folded in once.
    const volume = volumeRow?.kind === "action" && volumeRow.payload.action === "audio"
        ? clipVolume(ctx.soundClips.get(name), resolveRowPlayback(ctx, volumeRow.payload, name).playback.volume)
        : undefined;
    const settles = volume !== undefined || state.rate !== undefined || state.seekMs !== undefined || state.paused;
    const startsMuted = settles || state.muted === true;
    const statements: NlrStatement[] = [];
    if (startsMuted) {
        statements.push(sound.mute(true));
    }
    statements.push(start(settles ? 0 : fadeMs));
    if (volume !== undefined) {
        statements.push(sound.setVolume(volume, 0));
    }
    if (state.rate !== undefined) {
        statements.push(sound.setRate(state.rate));
    }
    if (state.seekMs !== undefined) {
        // Seconds at the engine boundary, milliseconds in the record, as for the row itself.
        statements.push(sound.seek(state.seekMs / 1000));
    }
    if (state.paused) {
        statements.push(sound.pause(0));
    }
    if (startsMuted && state.muted !== true) {
        statements.push(sound.mute(false));
    }
    return statements;
}

/**
 * A sound the walk left silent, carrying the one thing the engine keeps on a clip that is not
 * playing: the mute flag, which its next start honours.
 */
function compileSnapshotSoundIdle(sound: Sound, state: StageSnapshotSoundState): NlrStatement[] {
    return state.muted === true ? [sound.mute(true)] : [];
}

async function compileAudioAction(
    ctx: SceneCompileContext,
    block: StoryBlock,
    payload: Extract<StoryActionPayload, { action: "audio" }>,
): Promise<NlrStatement[]> {
    if (payload.operation === "setBgm") {
        if (!payload.assetId) {
            // Clearing addresses the music that is PLAYING, so the handle goes with it. There is no
            // track to resolve: nothing is being routed, only stopped, over this row's own fade.
            ctx.sounds.delete(BGM_SOUND_NAME);
            ctx.soundTrackIds.delete(BGM_SOUND_NAME);
            ctx.soundAssetIds.delete(BGM_SOUND_NAME);
            ctx.soundClips.delete(BGM_SOUND_NAME);
            return [recordStatement(ctx, ctx.nlrScene.setBackgroundMusic(null, rowFadeMs(payload)), block)];
        }
        const music = await buildRowMusic(ctx, block.id, payload, payload.assetId);
        if (!music) {
            return [];
        }
        registerMusicHandle(ctx, music);
        return [recordStatement(
            ctx,
            ctx.nlrScene.setBackgroundMusic(music.sound, rowFadeMs(payload)),
            block,
            undefined,
            payload.assetId,
        )];
    }

    // `playSound` is the row that starts the handle and names it; the control family addresses one an
    // earlier row started, through the reference when the row carries one. The reserved music channel
    // resolves the same way - `{ builtin: "bgm" }` routes to the reserved key without a block to bind.
    //
    // `declaredName` is the key a `playSound` row registers under, and the binding a control row with
    // no reference falls back to. One shared rule, so no surface can key a sound differently.
    const declaredName = soundStageObjectName(payload);
    const declares = declaresStageObject(payload);
    const { name, label } = declares
        ? { name: declaredName, label: payload.objectName?.trim() || declaredName }
        : actionableActionTargetName(ctx, payload.target, "audio", declaredName);
    const sound = declares
        ? await getSound(ctx, name, payload.assetId, block.id, payload)
        : findPlayingSound(ctx, block.id, payload, name, label);
    if (!sound) {
        return [];
    }
    // Resolved AFTER `getSound`, so a row that just created the handle reads back the track it was
    // created on rather than the fallback - the two must agree or the row's diagnostic would name a
    // different bus from the one the handle actually holds.
    const { playback } = resolveRowPlayback(ctx, payload, name);
    const fadeMs = rowFadeMs(payload);

    switch (payload.operation) {
        case "playSound":
            // The only operation here that STARTS a clip, so the only one that binds an asset id.
            // Read back off the handle when the row named no file, which is the `/sound piano`
            // replay case.
            return [recordStatement(
                ctx,
                // Only a row that asked for it holds the script until the clip ends; see
                // `waitForEnd` on the payload.
                sound.play(fadeMs, { waitForEnd: payload.waitForEnd === true }),
                block,
                undefined,
                payload.assetId?.trim() || ctx.soundAssetIds.get(name),
            )];
        case "stopSound":
            return [recordStatement(ctx, sound.stop(fadeMs), block)];
        case "pauseSound":
            return [recordStatement(ctx, sound.pause(fadeMs), block)];
        case "resumeSound":
            return [recordStatement(ctx, sound.resume(fadeMs), block)];
        case "setVolume":
            // The clip's own level, not multiplied by the buses - they apply live in the gain graph,
            // so a `/vol piano 0.4` sets `piano` to 0.4 of whatever the player's sliders allow. The
            // clip's own gain IS folded in: it was part of the volume the handle started with, and
            // this row replaces that volume outright.
            return [recordStatement(ctx, sound.setVolume(clipVolume(ctx.soundClips.get(name), playback.volume), fadeMs), block)];
        case "setRate":
            return [recordStatement(ctx, sound.setRate(payload.rate ?? 1), block)];
        case "muteSound":
            return [recordStatement(ctx, sound.mute(payload.muted ?? true), block)];
        case "seekSound":
            // Seconds at the engine boundary, milliseconds in the payload - the same conversion
            // every other time in this compiler makes.
            return [recordStatement(ctx, sound.seek((payload.timeMs ?? 0) / 1000), block)];
        default:
            return [];
    }
}

/**
 * Report a row that names a track for a sound handle that already has a different one.
 *
 * The handle is created once, by whichever row reaches it first, and every later row addressing that
 * name inherits its bus - so a second `/sound piano track=Ambience` does nothing at all. That is two
 * expressed intents and only one outcome, which is a diagnostic rather than a silent win: the author
 * who typed the second track name would otherwise have no way to learn it was dropped.
 *
 * A row that names NO track is not a conflict. Inheriting is the normal case, and complaining about
 * it would put a mark on every `/vol` line in the story.
 */
function reportTrackConflict(
    ctx: SceneCompileContext,
    blockId: string,
    payload: Extract<StoryActionPayload, { action: "audio" }>,
    name: string,
): void {
    const requested = payload.audioTrackId?.trim();
    if (!requested) {
        return;
    }
    const existing = ctx.soundTrackIds.get(name);
    if (!existing || existing === requested) {
        return;
    }
    // A track id is not a name, and a track removed since the row was written has no name left.
    const nameOf = (id: string): string => {
        const track = ctx.audioTracks.find(entry => entry.id === id);
        return (track ? authoredNameOrNull(audioTrackDisplayName(track, translate)) : null) ?? say("story.compile.media.removedTrack");
    };
    diagnostic(ctx, "warning", blockId, say("story.compile.media.trackConflict", {
        name: objectLabel(name),
        existing: nameOf(existing),
        requested: nameOf(requested),
    }));
}

async function compileImageAction(
    ctx: SceneCompileContext,
    block: StoryBlock,
    payload: Extract<StoryActionPayload, { action: "image" }>,
): Promise<NlrStatement[]> {
    // `create` declares the image; every other op addresses one an earlier row declared, and a miss
    // is reported rather than filled in with a blank Image nothing on stage would show.
    const layer = resolveLayerForRef(ctx, payload.layer);
    const image = declaresStageObject(payload)
        ? getImage(ctx, payload.objectName, { autoFit: payload.autoFit, layer })
        : findStageImage(ctx, block.id, payload, layer);
    if (!image) {
        return [];
    }
    const statements: NlrStatement[] = [];
    const src = payload.assetId
        ? await resolveAsset(ctx, payload.assetId, "image", block.id)
        : payload.color;

    // A `show` that names an asset is a declaration too (`revealCreates`), so it sources the image it
    // is about to reveal - in that order, since the reveal is what the player sees and it must not
    // fade in on the picture the element was built with.
    const sources = payload.operation === "create" || payload.operation === "setSource" || revealCreates(payload);
    if (sources && src) {
        // A transition only on the swap. A create DECLARES - the object is mounted at opacity zero
        // and nothing is looking at it until a `/show` reveals it - so a transition here plays out
        // in full on an invisible element and changes nothing that reaches the player. The property
        // editor offers it on the swap alone for the same reason.
        const transition = payload.operation === "setSource"
            ? await createTransition(payload.transition, ctx, block.id)
            : undefined;
        statements.push(recordStatement(ctx, image.char(src as any, transition as any), block));
    } else if ((payload.operation === "create" || payload.operation === "setSource") && !src && !payload.assetId) {
        // An asset that did not resolve has been reported by the resolver; this is a row naming neither.
        diagnostic(ctx, "warning", block.id, say("story.compile.media.imageNoSource", { name: objectLabel(payload.objectName) }));
    }

    // A create row DECLARES: it names the object, gives it a source and puts it where it starts, and
    // nothing appears. `/show` is what reveals it. The pose still lands, so the object is already in
    // position when something shows it - a declaration says where a thing IS, not that it is seen.
    if (payload.operation === "show" || payload.operation === "hide" || payload.operation === "create") {
        const operation = payload.operation === "create" ? "transform" : payload.operation;
        const chain = await compileDisplayableOperation(image, operation, payload.transform, ctx, block.id);
        if (chain) statements.push(recordStatement(ctx, chain, block));
    }

    return statements;
}

async function compileTextAction(
    ctx: SceneCompileContext,
    block: StoryBlock,
    payload: Extract<StoryActionPayload, { action: "text" }>,
): Promise<NlrStatement[]> {
    // Same split as `/image`: `create` declares the text, the rest address one already on stage.
    const layer = resolveLayerForRef(ctx, payload.layer);
    const text = declaresStageObject(payload)
        ? getText(ctx, payload.objectName, {
            text: payload.text,
            fontSize: payload.fontSize,
            fontColor: payload.fontColor,
            layer,
        })
        : findStageText(ctx, block.id, payload, layer);
    if (!text) {
        return [];
    }
    const statements: NlrStatement[] = [];

    if ((payload.operation === "create" || payload.operation === "setText") && payload.text !== undefined) {
        statements.push(recordStatement(ctx, text.setText(payload.text), block));
    }
    // `setFont` sets whichever of the three it states, so one row can carry a size, a colour and an
    // outline together; the two single ops keep reading the one field they always did.
    const combined = payload.operation === "setFont";
    if (payload.operation === "setFontSize" || ((payload.operation === "create" || combined) && payload.fontSize !== undefined)) {
        statements.push(recordStatement(ctx, text.setFontSize(payload.fontSize ?? 16, payload.transform?.durationMs ?? 0, parseStoryEasing(payload.transform?.easing) as any), block));
    }
    if (payload.operation === "setFontColor" || ((payload.operation === "create" || combined) && payload.fontColor)) {
        statements.push(recordStatement(ctx, text.setFontColor((payload.fontColor ?? "#ffffff") as any, payload.transform?.durationMs ?? 0, parseStoryEasing(payload.transform?.easing) as any), block));
    }
    // The outline is drawn on the text's `filter` channel (see `storyTextOutlineFilter`), set as a
    // cut: there is no halfway between two outlines worth easing through.
    if ((payload.operation === "create" || combined) && payload.outline !== undefined) {
        statements.push(recordStatement(ctx, text.transform(buildTransform({ filter: storyTextOutlineFilter(payload.outline) }, undefined)) as any, block));
    }
    // Declares, like `/image` create: the words, the size, the colour and the pose, all without
    // showing anything. See there.
    if (payload.operation === "show" || payload.operation === "hide" || payload.operation === "create") {
        const operation = payload.operation === "create" ? "transform" : payload.operation;
        const chain = await compileDisplayableOperation(text, operation, payload.transform, ctx, block.id);
        if (chain) statements.push(recordStatement(ctx, chain, block));
    }

    return statements;
}

async function compileLayerAction(
    ctx: SceneCompileContext,
    block: StoryBlock,
    payload: Extract<StoryActionPayload, { action: "layer" }>,
): Promise<NlrStatement[]> {
    // Every op resolves one of the scene's layers - a built-in (background / displayable) or one of
    // its own - via the target ref, falling back to the default displayable layer. The scene built
    // them all when it was made (`buildSceneLayers`); no row declares one.
    const layer = findStageLayer(ctx, block.id, payload);
    if (!layer) {
        return [];
    }
    const statements: NlrStatement[] = [];
    if (payload.operation === "setZIndex") {
        statements.push(recordStatement(ctx, layer.setZIndex(payload.zIndex ?? 0), block));
    }
    if (payload.operation === "show" || payload.operation === "hide" || payload.operation === "transform") {
        const operation = payload.operation === "show" || payload.operation === "hide" ? payload.operation : "transform";
        const chain = await compileDisplayableOperation(layer, operation, payload.transform, ctx, block.id);
        if (chain) statements.push(recordStatement(ctx, chain, block));
    }
    return statements;
}

/**
 * The engine's fade options for a clip leaving over `durationMs`, or none for a cut - the call the
 * engine has always made instant.
 */
function videoFadeOptions(durationMs: number): { duration: number } | undefined {
    return durationMs > 0 ? { duration: durationMs } : undefined;
}

/**
 * Whether the player has auto-forward on, read when the clip starts rather than when the story is built.
 */
function autoForwardIsOn(scriptCtx: ScriptCtx): boolean {
    return scriptCtx.game.preference.getPreference("autoForward") === true;
}

/**
 * A `play` row: reveal the clip, run it, and take it away when it ends - as ONE statement, so the
 * three stay one run wherever the row sits. A parallel group hands the engine one branch per statement
 * of its body, and three statements there would reveal, run and hide the clip all at once.
 *
 * The reveal comes first because the engine's `play` only runs the clip: an element nothing revealed
 * is heard and not seen. It resolves once the clip can play, so `play` starts on a loaded clip; an
 * element that is still loading draws nothing, and the stage shows through it until the first frame.
 *
 * A row that clears its clip away hides it after: `play` settles when the clip ends (or is stopped),
 * so the hide runs then and fades out the frame the clip is on. Without it that frame stays above
 * every scene - the stage draws videos over the scene group and a jump does not remove them, while the
 * next scene has no name for the clip to hide it by.
 *
 * **A play that waits** is a `Control.do`, so the story holds on it, and the player can cut it short
 * - see {@link skippableVideoPlay}. **A play that does not wait** is the same chain in a
 * `Control.doAsync`: the story moves on at once, the chain runs on beside it and still hides the clip
 * when it ends, and a later `/stop` ends its `play` early so that hide runs then. Nothing in it listens
 * for the player, so the clicks that advance the lines written over the clip advance only the lines.
 */
function compileVideoPlay(
    ctx: SceneCompileContext,
    block: StoryBlock,
    payload: Extract<StoryActionPayload, { action: "video" }>,
    video: Video,
): NlrStatement {
    const waits = videoPlayWaits(payload);
    const record = (statement: NlrStatement): NlrStatement => {
        const firstBinding = ctx.actionIdBindings.length;
        const recorded = recordStatement(ctx, statement, block);
        if (waits) {
            // Every action of a play the story waits on - the race against a click included - is
            // the story holding on the clip, which is what a driver needs to hear.
            for (const binding of ctx.actionIdBindings.slice(firstBinding)) {
                binding.pause = { kind: "video" };
            }
        }
        return recorded;
    };
    const steps: NlrStatement[] = [record(video.show())];
    if (videoPlayWaits(payload)) {
        steps.push(skippableVideoPlay(record, video));
    } else {
        steps.push(record(video.play()));
    }
    const leaveFadeMs = videoLeaveFadeMs(payload);
    if (leaveFadeMs !== null) {
        steps.push(record(video.hide(videoFadeOptions(leaveFadeMs))));
    }
    return record(videoPlayWaits(payload) ? Control.do(steps as any) : Control.doAsync(steps as any));
}

/**
 * Run a clip the story waits on, ending it early when the player clicks the stage or presses skip.
 *
 * The engine has a switch for skipping clips (`allowSkipVideo`), and it is not this: it answers only
 * the skip key, not a click, and it cuts every clip mounted on the stage - a clip a non-waiting play
 * left running under the dialogue included - and winds it back to its first frame. So it stays off,
 * and the waiting play races the clip against `waitForClick`, which both a stage click and a skip
 * settle. Whichever finishes first ends the race; `stop` then pauses the clip on the frame it reached
 * (a clip that ran out is already paused there) and settles the engine's own wait on it, and the
 * row's hide fades that frame out.
 *
 * Two things around the race:
 *  - **A click that arrived just before it is drained first.** The engine keeps a stage click for
 *    200 ms so a `waitForClick` that starts a moment late still sees it - which here would be the very
 *    click that advanced the line before the clip, ending the clip as it began. The drain is a
 *    `waitForClick` raced against nothing at all: it takes a click that is waiting and lets go at once
 *    when there is none.
 *  - **Auto-forward plays the clip out.** `waitForClick` settles by itself after the auto-forward
 *    delay when auto-forward is on, which would cut every clip longer than a few seconds. So when it
 *    is on as the clip starts, the clip just runs to its end.
 */
function skippableVideoPlay(record: (statement: NlrStatement) => NlrStatement, video: Video): NlrStatement {
    const drain = record(Control.any([record(Control.waitForClick()), record(Control.sleep(0))] as any));
    const race = record(Control.any([record(video.play()), record(Control.waitForClick())] as any));
    const settle = record(video.stop());
    return record(Condition.If(
        autoForwardIsOn as never,
        [record(video.play())] as never,
    ).Else([drain, race, settle] as never));
}

async function compileVideoAction(
    ctx: SceneCompileContext,
    block: StoryBlock,
    payload: Extract<StoryActionPayload, { action: "video" }>,
): Promise<NlrStatement[]> {
    // `play` defines the clip it runs (`declaresStageObject`); every other verb addresses the clip a
    // play defined.
    //
    // Building through `getVideo` is also what warms a clip ahead of its row: the warm order records
    // the clip against this row, and the preload plan puts every clip ahead of the play head on the
    // stage hidden, so the element is buffering from the moment the scene starts rather than from the
    // moment this row is reached. A play that does not wait is built here exactly as one that does, so
    // it is warmed exactly as one is.
    const video = declaresStageObject(payload)
        ? await getVideo(ctx, payload.objectName, payload.assetId, payload.muted, block.id)
        : findStageVideo(ctx, block.id, payload);
    if (!video) {
        return [];
    }
    if (payload.operation === "play") {
        return [compileVideoPlay(ctx, block, payload, video)];
    }
    if (payload.operation === "hide") {
        return [recordStatement(ctx, video.hide(videoFadeOptions(videoLeaveFadeMs(payload) ?? 0)), block)];
    }
    if (payload.operation === "pause") {
        return [recordStatement(ctx, video.pause(), block)];
    }
    if (payload.operation === "resume") {
        return [recordStatement(ctx, video.resume(), block)];
    }
    if (payload.operation === "stop") {
        return [recordStatement(ctx, video.stop(), block)];
    }
    if (payload.operation === "seek") {
        // The engine seeks in SECONDS; the payload stores milliseconds like every other time in this
        // document. A negative position is not a frame, so it floors at the start of the clip.
        return [recordStatement(ctx, video.seek(Math.max(0, finiteOr(payload.timeMs, 0)) / 1000), block)];
    }
    return [];
}

/**
 * `vfx` - the full-screen ambience overlay. Shaped like `compileVideoAction`, not like the displayable
 * ops, because a `Vfx` is an `Actionable`: it has `preload`/`show`/`hide`/`pause`/`resume`/
 * `setPlaybackRate` and nothing else.
 *
 * `create` DECLARES the overlay: it builds it, registers the name every later row addresses, and
 * preloads the clip without showing anything. That is the whole shape of the feature - an overlay is
 * defined once and then shown, hidden and shown again from anywhere in the story, and the definition
 * is a place rather than a moment. `show` is the only row that puts it on screen, and it may carry an
 * opacity and a rate for that showing alone.
 */
async function compileVfxAction(
    ctx: SceneCompileContext,
    block: StoryBlock,
    payload: Extract<StoryActionPayload, { action: "vfx" }>,
): Promise<NlrStatement[]> {
    const vfx = declaresStageObject(payload)
        ? await getVfx(ctx, payload, block.id)
        : findStageVfx(ctx, block.id, payload);
    if (!vfx) {
        return [];
    }
    const fade = { duration: Math.max(0, finiteOr(payload.durationMs, 0)), ease: parseStoryEasing(payload.easing) as any };
    switch (payload.operation) {
        case "create":
            return [recordStatement(ctx, vfx.preload(), block)];
        case "show":
            // Opacity and rate on a SHOW row are that showing's own - the same rain reading faintly
            // behind a memory and at full strength in the storm - so they are passed as options and
            // never written into the overlay. On a create row the very same two fields ARE the
            // overlay's configuration, which is why only this arm reads them as overrides.
            return [recordStatement(ctx, vfx.show({
                ...fade,
                ...(payload.opacity !== undefined ? { opacity: Math.min(1, Math.max(0, finiteOr(payload.opacity, 1))) } : {}),
                ...(payload.rate !== undefined ? { rate: Math.max(0, finiteOr(payload.rate, 1)) } : {}),
            } as any), block)];
        case "hide":
            return [recordStatement(ctx, vfx.hide(fade as any), block)];
        case "pause":
            return [recordStatement(ctx, vfx.pause(), block)];
        case "resume":
            return [recordStatement(ctx, vfx.resume(), block)];
        case "setRate":
            // A rate of 0 freezes the loop, which is what `pause` is for; a negative one is not a speed.
            return [recordStatement(ctx, vfx.setPlaybackRate(Math.max(0, finiteOr(payload.rate, 1))), block)];
        default:
            return [];
    }
}

/** Builds the overlay a `/vfx create` row declares; every other verb looks up instead. */
async function getVfx(
    ctx: SceneCompileContext,
    payload: Extract<StoryActionPayload, { action: "vfx" }>,
    blockId: string,
): Promise<Vfx | null> {
    const name = normalizeObjectName(payload.objectName);
    const existing = ctx.vfx.get(name);
    // What this row asks to play, whichever kind of source it names. Both arms answer the same
    // question - "is this the same ambience as the row that made the overlay?" - so they share one
    // identity rather than two parallel checks that could disagree.
    const source = payload.seed ? `seed:${weatherRefIdentity(payload.seed)}` : payload.assetId;
    if (existing) {
        // A create row for a name that already has an overlay is the author setting the same
        // ambience up twice - fine, and it addresses the one overlay. Naming a DIFFERENT clip is
        // two answers to one question, and it is reported rather than resolved: silently keeping
        // the first would leave a row whose clip never plays and nothing to say why.
        if (payload.operation === "create" && source && ctx.vfxAssetIds.get(name) !== source) {
            diagnostic(ctx, "warning", blockId, say("story.compile.media.ambienceClipConflict", { name: objectLabel(name) }));
        }
        return existing;
    }
    if (!source) {
        diagnostic(ctx, "warning", blockId, say("story.compile.media.ambienceNoClip", { name: objectLabel(name) }));
        return null;
    }
    const url = payload.seed
        ? await resolveWeatherClip(ctx, payload.seed, name, blockId)
        : await resolveAsset(ctx, payload.assetId!, "video", blockId);
    if (!url) {
        return null;
    }
    const vfx = new Vfx({
        src: url,
        // A seed's clip is lit particles on black, and it has exactly one correct compositing route:
        // `screen`, which drops the black and keeps the light. It is not the author's choice because
        // there is no alternative to choose - WebKit discards a WebM's alpha, so the clip cannot be
        // transparent, and `normal` would cover the stage with a black rectangle. An imported clip
        // still declares its own route, because only the author knows how theirs was rendered.
        ...(payload.seed ? { blendMode: "screen" as const } : payload.blendMode ? { blendMode: payload.blendMode } : {}),
        ...(payload.opacity !== undefined ? { opacity: Math.min(1, Math.max(0, finiteOr(payload.opacity, 1))) } : {}),
        ...(payload.loop !== undefined ? { loop: payload.loop } : {}),
        ...(payload.fit ? { fit: payload.fit } : {}),
        ...(payload.zIndex !== undefined ? { zIndex: payload.zIndex } : {}),
        // A rate on the CREATE row is the loop's resting speed - and the only one that survives a save,
        // since the engine does not persist a runtime `setPlaybackRate`.
        ...(payload.rate !== undefined ? { playbackRate: Math.max(0, finiteOr(payload.rate, 1)) } : {}),
    });
    // Under its scene's namespace, like every other element: the overlay belongs to the scene that
    // declares it, and two scenes may each have rain of their own.
    setStableElementId(ctx.elementIdBindings, vfx, sceneElementStaticId(ctx, "vfx", name));
    ctx.vfx.set(name, vfx);
    ctx.vfxAssetIds.set(name, source);
    return vfx;
}

/**
 * One choice option's prompt, carrying its voice unit id when a take exists for it.
 *
 * The engine's menu never speaks an option, so the id travels as sentence metadata rather than as
 * `voiceId`: `Sentence.getMetadata()` is the one published read of it, and the choice slot surface
 * is what turns it into audible playback (`Play Choice Voice`). Metadata is runtime-only and is not
 * written to a save, which is the right lifetime - the id is recomputed by every compile.
 *
 * An unvoiced option stays a bare prompt, exactly as every option was before this existed, so the
 * `Sentence` wrapper only appears where it carries something.
 */
function choiceOptionPrompt(
    ctx: SceneCompileContext,
    segment: StoryTextSegment,
    blockId: string,
    imageMap?: ResolvedInlineImageMap,
): unknown {
    if (!segment.value && !segmentHasInterpolation(segment) && !segmentHasImage(segment)) {
        return playerWordsPrompt(ctx, "game.words.option");
    }
    const prompt = buildLocalizedSentencePrompt(ctx, segment, blockId, undefined, imageMap);
    const voiceConfig = voiceConfigForLine(ctx, segment.textId);
    return voiceConfig
        ? new Sentence(prompt as any, { metadata: { voiceId: voiceConfig.voiceId } })
        : prompt;
}

/**
 * The URL for a weather seed's clip, or null with a diagnostic saying why there is none.
 *
 * Refused rather than guessed at. A `Vfx` REQUIRES a source - the engine throws on one without -
 * so a compile that could not produce the clip has to leave the overlay out and say so, which is a
 * scene that plays without weather rather than a runtime that will not start.
 */
async function resolveWeatherClip(
    ctx: SceneCompileContext,
    ref: WeatherSeedRef,
    name: string,
    blockId: string,
): Promise<string | null> {
    if (!ctx.resolveWeatherClip) {
        // The host asked for a graph rather than something playable (save anchors, the content
        // audit). Said out loud so a compile that quietly lost an overlay is never mistaken for one
        // that never had it.
        diagnostic(ctx, "warning", blockId, say("story.compile.media.weatherUnavailable", { name: objectLabel(name) }));
        return null;
    }
    const url = await ctx.resolveWeatherClip(ref);
    if (!url) {
        diagnostic(ctx, "warning", blockId, say("story.compile.media.weatherFailed", { name: objectLabel(name) }));
        return null;
    }
    return url;
}

/** Report enabled rows skipped by jumps and by the arm selection of menus and conditions. */
function enabledPlacedChildren(ctx: SceneCompileContext, parent: StoryBlock, container: string): StoryBlock[] {
    const children: StoryBlock[] = [];
    for (const id of parent.childrenIds) {
        const child = ctx.scene.blocks[id];
        if (!child || child.disabled) {
            continue;
        }
        if (!canPlaceBlockUnder(parent, child)) {
            diagnostic(ctx, "error", id, `${container} · ${say("blueprint.runtimeError.cannotRunHere")}`);
            continue;
        }
        children.push(child);
    }
    return children;
}

/**
 * `onOptionTaken` is the stage preview's: an option it is handed answers with that callback instead
 * of playing its branch. The preview is a still of one row, so a pick there is a request to look at
 * the branch, which the host answers by moving to it.
 */
async function compileChoice(
    ctx: SceneCompileContext,
    block: Extract<StoryBlock, { kind: "nodeAction" }>,
    onOptionTaken?: (optionBlockId: StoryBlockId) => void,
): Promise<NlrStatement[]> {
    if (block.payload.action !== "choice") {
        return [];
    }
    const choiceBlocks = enabledPlacedChildren(ctx, block, say("story.containerHeader.menu"));

    if (choiceBlocks.length === 0) {
        diagnostic(ctx, "warning", block.id, say("story.compile.flow.menuEmpty"));
        return [];
    }

    const promptSegment = block.payload.prompt;
    const promptImages = promptSegment ? await resolveSegmentImages(ctx, promptSegment, block.id) : undefined;
    let chain: any = Menu.prompt(
        promptSegment ? (buildLocalizedSentencePrompt(ctx, promptSegment, block.id, undefined, promptImages) as any) : null,
    );
    for (const option of choiceBlocks) {
        if (option.kind !== "nodeAction" || option.payload.action !== "choiceOption") {
            continue;
        }
        const optionSegment = option.payload.text;
        const optionImages = await resolveSegmentImages(ctx, optionSegment, option.id);
        chain = chain.choose({
            prompt: choiceOptionPrompt(ctx, optionSegment, option.id, optionImages),
            // The pick is recorded at the head of the option's OWN branch, which is the one place
            // that runs if and only if the player chose this option. Recording anywhere else (with
            // the menu, or via the engine's text-read record) would count an option the player only
            // ever looked at - and "did they pick it" is the entire reason this record exists.
            // It goes ahead of the option's authored rows so a `goto` in the first row cannot skip
            // past it, and it survives an empty option (the branch is then just this one statement).
            //
            // Named after the option rather than left to the menu row's pass, so what an option
            // records does not depend on how many options come before it.
            action: (onOptionTaken
                ? [previewMarker(() => onOptionTaken(option.id))]
                : [
                    nameRowInternals(ctx, markStoryVisitedStatement(ctx.visitedPersistent, STORY_VISITED_OPTIONS_KEY, option.id), option.id),
                    ...await compileBlockList(ctx, option.childrenIds),
                ]) as any,
            config: {
                hidden: conditionToLambda(ctx, option.payload.hiddenWhen, option.id),
                disabled: conditionToLambda(ctx, option.payload.disabledWhen, option.id),
            },
        });
    }
    return [recordStatement(ctx, chain, block)];
}

async function compileCondition(ctx: SceneCompileContext, block: Extract<StoryBlock, { kind: "control" }>): Promise<NlrStatement[]> {
    const branches = enabledPlacedChildren(ctx, block, say("story.containerHeader.condition")).filter(branch => branch.kind === "control");
    const firstBranch = branches.find(branch => branch.payload.control === "conditionBranch" && branch.payload.branch !== "else");
    if (!firstBranch || firstBranch.payload.control !== "conditionBranch") {
        diagnostic(ctx, "warning", block.id, say("story.compile.flow.conditionEmpty"));
        return [];
    }

    let chain: any = Condition.If(
        conditionToLambda(ctx, firstBranch.payload.condition, firstBranch.id) ?? falseCondition,
        await compileBlockList(ctx, firstBranch.childrenIds) as any,
    );

    for (const branch of branches) {
        if (branch.id === firstBranch.id || branch.payload.control !== "conditionBranch") {
            continue;
        }
        if (branch.payload.branch === "else") {
            chain = chain.Else(await compileBlockList(ctx, branch.childrenIds) as any);
            continue;
        }
        chain = chain.ElseIf(
            conditionToLambda(ctx, branch.payload.condition, branch.id) ?? falseCondition,
            await compileBlockList(ctx, branch.childrenIds) as any,
        );
    }

    return [recordStatement(ctx, chain, block)];
}

/**
 * `label` and `goto` - the in-scene play head, and the two ways an author can break it.
 *
 * Both faults are diagnosed HERE rather than left to the engine, because both make the engine's own
 * `Story.build` throw: the author would get a build failure with no row to blame. `error` (not
 * `warning`) is deliberate - a production build refuses on error diagnostics, which is exactly the
 * outcome wanted, only reported against the row that caused it.
 *
 * Labels are matched by NAME, scene-scoped, so the same name may recur in another scene; the checks
 * read the one shared scan (`listSceneLabels`) the command line's completion reads, so a name the
 * editor offered can never be a name the compile then rejects.
 */
function compileLabelControl(
    ctx: SceneCompileContext,
    block: Extract<StoryBlock, { kind: "control" }>,
    payload: Extract<StoryControlPayload, { control: "label" | "goto" }>,
): NlrStatement[] {
    if (payload.control === "label") {
        const name = payload.name.trim();
        if (!name) {
            diagnostic(ctx, "error", block.id, say("story.compile.flow.labelUnnamed"));
            return [];
        }
        // The first declaration is the one that stands, so only the later rows are faulted.
        if (duplicateSceneLabels(ctx.scene).some(duplicate => duplicate.blockId === block.id)) {
            diagnostic(ctx, "error", block.id, say("story.compile.flow.labelDuplicate", { name }));
            return [];
        }
        return [recordStatement(ctx, Control.label(name), block)];
    }

    const target = payload.targetLabel.trim();
    if (!target) {
        diagnostic(ctx, "error", block.id, say("story.compile.flow.gotoEmpty"));
        return [];
    }
    // Exactly, case included - the engine matches a jump against a plain `Map` of declared names, so
    // a `/goto start` left behind by a label renamed `Start` IS a broken jump and has to be said so.
    if (!sceneLabelNames(ctx.scene).includes(target)) {
        diagnostic(ctx, "error", block.id, say("story.compile.flow.gotoMissing", { name: target }));
        return [];
    }
    return [recordStatement(ctx, Control.jump(target), block)];
}

/**
 * `/ending <name>` - the story reached one of its endings.
 *
 * One statement, and it only tells the host. What follows from an ending - recording it so a gallery
 * can ask, telling the plugins, and putting the player on a page - has to happen in one order and in
 * one place, and that place is the host: it owns the persistence that outlives the save, the plugin
 * event hub, and the session it is about to tear down.
 *
 * **Nothing here stops the engine, because the engine has no way to be stopped.** Its own ending is
 * the action stack running dry, and `Control.sleep` cannot stand in for one: a player who is
 * fast-forwarding skips straight through it (`ControlAction`'s sleep resolves immediately while
 * `isFastForwarding`). Three things cover the gap instead, in the order they apply: the rows written
 * after an ending in the SAME list are dropped at compile time (see {@link compileBlockList}), so
 * the ordinary shape - an ending as the last row of a branch - has nothing left to play; a host with
 * a page to show tears the session down; and rows further out, which neither of those reaches, are
 * reported by `story/ending-not-last` as the authoring mistake they are.
 */
function compileEnding(
    ctx: SceneCompileContext,
    block: Extract<StoryBlock, { kind: "control" }>,
    payload: Extract<StoryControlPayload, { control: "ending" }>,
): NlrStatement[] {
    const notify = ctx.onEndingReached;
    if (!notify) {
        return [];
    }
    // Built once, at compile time, and frozen into the closure: the row cannot change under a
    // running game, and reading it out here keeps the statement free of the document.
    const reached: StoryEndingReach = {
        endingId: block.id,
        name: payload.name.trim(),
        ...(payload.page ? { page: payload.page } : {}),
    };
    return [recordStatement(ctx, Script.execute(() => {
        notify(reached);
    }), block)];
}

/**
 * `/quit <page>` - this run is over; the player gets a page.
 *
 * The same shape as {@link compileEnding} and for the same reasons: one statement that only tells
 * the host, because tearing a session down and putting a page on screen is the host's job and has
 * exactly one implementation there. Nothing here stops the engine either - the rows after this one
 * in the same list are dropped by {@link compileBlockList}, and rows further out are reported by
 * `story/rows-after-ending`.
 *
 * A row with no page compiles to nothing rather than to a quit with nowhere to go: it is an
 * unfinished row, `story/quit-page-missing` says so in the editor, and running it would take the
 * story away and leave the player on a frame with nothing to touch.
 */
function compileQuit(
    ctx: SceneCompileContext,
    block: Extract<StoryBlock, { kind: "control" }>,
    payload: Extract<StoryControlPayload, { control: "quit" }>,
): NlrStatement[] {
    const notify = ctx.onQuitToPage;
    const surfaceId = payload.surfaceId.trim();
    if (!notify || !surfaceId) {
        return [];
    }
    return [recordStatement(ctx, Script.execute(() => {
        notify(surfaceId);
    }), block)];
}

/**
 * `/break` - leave the innermost `repeat`.
 *
 * Faulted here rather than left to the engine when there is no loop above it. NLR's `breakLoop`
 * outside a loop is a play-time error, which for a stray row means the author finds out on the
 * player's screen; an `error` diagnostic finds them in the editor and refuses the production build.
 */
function compileBreak(ctx: SceneCompileContext, block: Extract<StoryBlock, { kind: "control" }>): NlrStatement[] {
    let parentId = block.parentId;
    let insideLoop = false;
    while (parentId) {
        const parent = ctx.scene.blocks[parentId];
        if (!parent) {
            break;
        }
        if (parent.kind === "control" && parent.payload.control === "repeat") {
            insideLoop = true;
            break;
        }
        parentId = parent.parentId;
    }
    if (!insideLoop) {
        diagnostic(ctx, "error", block.id, say("story.compile.flow.breakOutsideLoop"));
        return [];
    }
    return [recordStatement(ctx, Control.breakLoop(), block)];
}

/**
 * The ceiling an `until` loop is allowed to reach before it is cut off.
 *
 * A conditional loop needs one, and this language in particular. The expression language has no side
 * effects a *condition* can produce, so a condition over variables the body never assigns is not a
 * slow loop - it is an exactly-never-terminating one, with no error, no frame, and no way for the
 * player to tell the game from a hang. Ten thousand iterations of a body that draws nothing costs
 * milliseconds, and any real loop that legitimately wants more of them is a script, not a scene.
 */
export const STORY_WHILE_LOOP_MAX_ITERATIONS = 10000;

/**
 * The engine-facing lambda for a `/repeat until` group.
 *
 * Two inversions live here and both are easy to read past:
 *
 *  1. **The negation.** `until` is a STOP condition ("go round again until the door opens"), and
 *     `Control.whileLoop` takes a CONTINUE condition. So the value handed to the engine is `!until`.
 *     Written as an explicit `=== false`-style negation rather than folded into the condition builder,
 *     because `conditionToLambda` is shared with `/if` and the branch there must NOT be inverted.
 *  2. **The counter resets on exit, not on entry.** There is no "loop entered" hook - the condition
 *     lambda is all we get - so the tally is cleared at the moment it answers "stop". A loop nested
 *     inside another therefore starts fresh on every outer pass, instead of spending one shared
 *     budget across all of them and cutting later passes short.
 */
function whileLoopCondition(until: (scriptCtx: ScriptCtx) => boolean, blockId: string): NlrCondition {
    let iterations = 0;
    return (scriptCtx: ScriptCtx) => {
        if (iterations >= STORY_WHILE_LOOP_MAX_ITERATIONS) {
            // Runtime, not compile time: the diagnostics array was handed back to the caller long ago,
            // and nothing about the document says this loop will spin. The console is where a Dev Mode
            // session reads it.
            console.warn(
                `[storyCompiler] Repeat-until loop (block ${blockId}) stopped after ${STORY_WHILE_LOOP_MAX_ITERATIONS} iterations; its condition never became true.`,
            );
            iterations = 0;
            return false;
        }
        if (until(scriptCtx)) {
            iterations = 0;
            return false;
        }
        iterations += 1;
        return true;
    };
}

/**
 * Whether this row is a `/jump <scene> return` that is actually in the build.
 *
 * The one row whose actions have to stay together, and {@link compileUnchainedGroupBody} is the only
 * reader. A disabled row compiles to nothing, so it is not one.
 */
function isReturnableJump(block: StoryBlock | undefined): block is Extract<StoryBlock, { kind: "jump" }> {
    return Boolean(block && !block.disabled && block.kind === "jump" && block.payload.returnable);
}

/**
 * Compile a group's rows for a body the engine stores UNCHAINED, folding a returnable jump into a
 * branch of its own.
 *
 * `Control.all`, `any`, `allAsync`, `repeat` and `whileLoop` hand the engine a flat array and start
 * one concurrent branch per action in it, where `Control.do` and `doAsync` link theirs into a single
 * run. The difference is invisible for a row that compiles to one action, and fatal for the one row
 * that does not. A returnable jump is three actions - the `control:do` that enters the target,
 * `scene:callTo`, and the `scene:resume` linked behind it that IS the call's return address - so
 * spread across three branches the call has nothing behind it and the engine stops the game with
 * "A scene call has no return address."
 *
 * Wrapping that row's actions in a `Control.do` puts the three back into one branch, which the call
 * can read its return address out of again. Only that row is wrapped: every other row that compiles
 * to several actions is *meant* to be several branches here, and stories written against that shape
 * would play differently if it changed. The wrapper carries no link of its own, which the engine
 * requires of anything it is handed as a branch (`ControlAction.checkActionChain`).
 *
 * A compile pass's injections around that row go inside the wrapper with it, because they are what
 * the pass asked for: "before this happens" and "after this has happened" is a run, not three things
 * racing. Injections around any other row are untouched.
 */
async function compileUnchainedGroupBody(ctx: SceneCompileContext, blockIds: readonly string[]): Promise<NlrStatement[]> {
    const statements: NlrStatement[] = [];
    for (const blockId of blockIds) {
        const block = ctx.scene.blocks[blockId];
        statements.push(...await compileUnchainedRow(ctx, blockId));
        // The same stop `compileBlockList` makes: nothing written after an `/ending` row plays.
        if (endsPlayback(block)) {
            break;
        }
    }
    return statements;
}

/** One row of an unchained body, a returnable jump wrapped as its own run - see above. */
async function compileUnchainedRow(ctx: SceneCompileContext, blockId: string): Promise<NlrStatement[]> {
    const block = ctx.scene.blocks[blockId];
    const compiled = await compileBlock(ctx, blockId);
    if (compiled.length > 0 && isReturnableJump(block)) {
        // Recorded against the jump's own row, after the actions that row already emitted. An
        // action id is numbered within its row alone, so the wrapper takes the next number in
        // that row's own run and no other row's ids move.
        return [recordStatement(ctx, Control.do(compiled as any), block)];
    }
    return compiled;
}

/**
 * The body of a parallel group or a race: one branch per row, except that rows animating the same
 * stage element share ONE branch and run in order inside it (`groupSameMotionTarget`).
 *
 * An element carries one transform and one transition at a time. Two branches handed to the engine
 * on one element do not both happen: the second takes the element over, and a transition taken over
 * that way never completes - so `Control.all` waits on it for ever. That was the story stopping dead
 * with the dialogue box gone and nothing in the console, for two `/char` rows with `t=` on one
 * layered character inside a `/parallel`. Running them in order is what the engine can do, and lint
 * tells the author (`story/parallel-same-target`).
 *
 * The shared branch is recorded against its first row, after that row's own actions, the way a
 * returnable jump's wrapper is - so no other row's action ids move.
 */
async function compileParallelGroupBody(ctx: SceneCompileContext, blockIds: readonly string[]): Promise<NlrStatement[]> {
    const live = blockIds.filter(id => ctx.scene.blocks[id]);
    const endIndex = live.findIndex(id => endsPlayback(ctx.scene.blocks[id]));
    const playable = endIndex >= 0 ? live.slice(0, endIndex + 1) : live;
    const statements: NlrStatement[] = [];
    for (const group of groupSameMotionTarget(ctx.scene, playable)) {
        if (group.length === 1) {
            statements.push(...await compileUnchainedRow(ctx, group[0]));
            continue;
        }
        const run: NlrStatement[] = [];
        for (const blockId of group) {
            run.push(...await compileUnchainedRow(ctx, blockId));
        }
        if (run.length > 0) {
            statements.push(recordStatement(ctx, Control.do(run as any), ctx.scene.blocks[group[0]]));
        }
    }
    return statements;
}

async function compileControlGroup(ctx: SceneCompileContext, block: Extract<StoryBlock, { kind: "control" }>): Promise<NlrStatement[]> {
    const payload = block.payload as Extract<StoryControlPayload, { control: "sequence" | "parallel" | "race" | "repeat" }>;
    const mode = resolveStoryGroupRunMode(payload);
    // Which of the two body shapes below this group hands the engine. `repeat` is decided by the row
    // and not by `mode`, in its counted form and in its `until` form alike, so it is tested first -
    // a stale `mode` on a repeat row never reaches the call.
    const unchainedBody = payload.control === "repeat" || mode === "all" || mode === "allAsync" || mode === "any";
    const children = payload.control === "repeat"
        ? await compileUnchainedGroupBody(ctx, block.childrenIds)
        : unchainedBody
            ? await compileParallelGroupBody(ctx, block.childrenIds)
            : await compileBlockList(ctx, block.childrenIds);
    // `until` selects the conditional form. A group that carries one is never a counted repeat, even
    // if a stale `times` rode along - the schema calls them mutually exclusive and this is where it
    // has to be true.
    if (payload.control === "repeat" && payload.until) {
        const until = conditionToLambda(ctx, payload.until, block.id);
        // `falseCondition` is the single value every unresolvable arm of `conditionToLambda` returns,
        // so the identity check is exact. It matters here far more than it does for `/if`: a branch
        // that tests false is a branch that does not run, while a STOP condition that can never
        // become true is a loop that never ends. Refusing to emit the group is the only answer that
        // is not "spin until the ceiling catches you".
        if (!until || until === falseCondition) {
            diagnostic(ctx, "error", block.id, say("story.compile.flow.repeatUntilUnusable"));
            return [];
        }
        // The `Lambda` arm of `NlrCondition` is an empty class - structurally `{}`, so it neither
        // narrows nor excludes anything - and no arm of `conditionToLambda` ever produces one. The
        // assertion says that, rather than letting the vestigial arm block the call.
        const untilFn = until as (scriptCtx: ScriptCtx) => boolean;
        return [recordStatement(ctx, Control.whileLoop(whileLoopCondition(untilFn, block.id) as any, children as any), block)];
    }
    const chain = payload.control === "repeat"
        ? Control.repeat(Math.max(0, payload.times ?? 1), children as any)
        : mode === "doAsync"
            ? Control.doAsync(children as any)
            : mode === "all"
                ? Control.all(children as any)
                : mode === "allAsync"
                    ? Control.allAsync(children as any)
                    : mode === "any"
                        ? Control.any(children as any)
                        : Control.do(children as any);
    return [recordStatement(ctx, chain, block)];
}

async function compileNvl(ctx: SceneCompileContext, block: Extract<StoryBlock, { kind: "action" }>): Promise<NlrStatement[]> {
    if (block.payload.action !== "nvl") {
        return [];
    }
    const children = await compileBlockList(ctx, block.childrenIds);
    const chain = ctx.nlrScene.nvl(transformOptions(timingOf(block.payload.transition)) as any, children as any);
    return [recordStatement(ctx, chain, block)];
}

function getCharacter(ctx: SceneCompileContext, characterId: string | undefined, speakerName?: string): Character {
    const id = characterId?.trim();
    const tempName = speakerName?.trim();
    // A temp speaker - a bare name with no Studio character behind it - is a valid line, not an
    // error: NLR's dialogue box only ever displays the name its Character carries. It also covers
    // the case where `characterId` no longer resolves (the character was deleted): falling back to
    // the name the author wrote beats collapsing the line to "Unknown".
    if (tempName && (!id || !ctx.characterSummaries.has(id))) {
        // Keyed on the name so every line by the same temp speaker shares one Character. ':' cannot
        // appear in a characterId UUID, so this can never collide with the real-character keys.
        const key = `name:${tempName}`;
        const cached = ctx.characters.get(key);
        if (cached) {
            return cached;
        }
        const created = new Character(tempName);
        setStableElementId(ctx.elementIdBindings, created, `nl:character:${key}`);
        ctx.characters.set(key, created);
        return created;
    }
    const normalizedId = id || UNKNOWN_CHARACTER_ID;
    const existing = ctx.characters.get(normalizedId);
    if (existing) {
        return existing;
    }
    // Two things this fallback must never produce. An empty name makes the Character
    // indistinguishable from NLR's Narrator (`Narrator = new Character(null)` collapses to
    // `state.name === ""`), so `useDialog` reports a real character as `isNarrator` and the avatar
    // silently disappears. `normalizedId` is a characterId UUID, which must never reach the UI.
    // Identity is keyed on `normalizedId` above, so this string is cosmetic only.
    const summary = ctx.characterSummaries.get(normalizedId);
    // The nametag for a character with no authored name: never empty and never a UUID, and in the
    // game's language rather than in English.
    const displayName = summary?.name?.trim() || playerWords(ctx, "game.words.unknownSpeaker");
    const character = new Character(displayName, characterNametagConfig(summary));
    setStableElementId(ctx.elementIdBindings, character, `nl:character:${normalizedId}`);
    ctx.characters.set(normalizedId, character);
    return character;
}

/** `#rgb` or `#rrggbb`; anything else is not a colour Studio wrote and is not forwarded. */
const CHARACTER_ACCENT_HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/**
 * The engine-side half of the character accent: `CharacterConfig.color`, which NLR's `Nametag`
 * applies as the CSS colour of the speaker's name. Absent config when the character has none, so the
 * dialogue box keeps whatever its own theme says.
 *
 * **Deliberately NOT filtered through `isReadableAccentColor`.** That band exists so an accent stays
 * legible on Studio's own two chrome surfaces, light and dark — it is a statement about the editor,
 * not about the game. The dialogue box is the author's artwork: a near-white name over a dark box is
 * an ordinary choice there, and Studio silently discarding it would ship a game that disagrees with
 * the colour the author picked, with nothing anywhere to explain why. The band still governs every
 * Studio surface (the story rows, the Dev Mode timeline), so the one place the two can differ is a
 * colour Studio declines to draw in its own chrome and forwards to the game exactly as authored.
 *
 * The summary carries the value exactly as the project stored it — `characterSummaries.ts` trims and
 * forwards, and it is right not to judge — so a `nlbrand:` link at the project palette arrives here
 * intact and is resolved against the live palette first. This module is compiled into both hosts and
 * each publishes its own palette (`BrandService` in the editor, the pack in the shipped game), so
 * the one summary yields the one colour on either side. Resolving before the test rather than
 * teaching the test about links is deliberate: `CHARACTER_ACCENT_HEX` answers "is this a hex a CSS
 * declaration can take", and that question has one answer.
 *
 * The hex is validated, though — a malformed value would land in a CSS declaration. So would a link
 * the palette cannot resolve, or one that lands on a translucent entry; both fail the test and leave
 * the nametag untinted, which is what every other unusable accent has always done.
 */
function characterNametagConfig(summary: DevModeCharacterSummary | undefined): { color: `#${string}` } | undefined {
    const hex = resolveBrandColorValue(summary?.color);
    return hex && CHARACTER_ACCENT_HEX.test(hex) ? { color: hex as `#${string}` } : undefined;
}

/**
 * `src` is either a url/colour or a layered definition — the engine takes both, and a layered
 * character's stack has to reach the constructor because an Image's src shape is fixed there. What
 * a later row changes is the tags, never the src.
 *
 * Get-or-create, and reached only by the paths that are entitled to create: an `/image create` row,
 * a character `enter` row, and the snapshot replay that seeds a mid-scene launch with the stage as
 * it already stood. A row that merely ADDRESSES an image goes through {@link findStageImage} - or
 * {@link findStageCharacterImage} for a portrait - and reports a miss instead.
 */
/**
 * `autoFit` is the background's rule, and only a row that asks for it gets it.
 *
 * It scales a displayable's WIDTH to the stage's, taking only the aspect ratio from the artwork - so
 * a full-width CG covers the stage whatever pixels it was drawn at, which is what it is for. A
 * character sprite is not a full-width picture, and applying it to one made the artwork's own size
 * meaningless: a 1600px sprite and a 3000px sprite came out identically stage-wide and both far too
 * big, so every entrance row had to carry a `zoom` computed from the artwork's pixel size against
 * the stage's - a number nothing in the interface states, copied down the whole script. Studio asked
 * for it on every character until now.
 *
 * Without it a sprite is drawn at its own pixels in design space: art drawn for a 1920x1080 game
 * lands at the size it was drawn, and a character that should be smaller says so once, on the
 * character (`entranceTransform`), rather than on every row that brings her on.
 */
function getImage(ctx: SceneCompileContext, objectName: string, options?: { layer?: Layer; autoFit?: boolean; src?: string | { layers: unknown[]; defaults: string[] }; initialProps?: Record<string, unknown> }): Image {
    const name = normalizeObjectName(objectName);
    const existing = ctx.images.get(name);
    if (existing) {
        if (options?.layer) {
            existing.useLayer(options.layer);
        }
        return existing;
    }
    const image = new Image({
        name,
        src: options?.src ?? EMPTY_IMAGE_SRC,
        autoFit: options?.autoFit ?? false,
        layer: options?.layer,
        // Initial transform-state pose baked into the constructor config (survives reset()).
        ...(options?.initialProps ?? {}),
    } as any);
    setStableElementId(ctx.elementIdBindings, image, sceneElementStaticId(ctx, "image", name));
    ctx.images.set(name, image);
    recordEntryImage(ctx, options?.src);
    return image;
}

/**
 * Whether an Image can take a tag change (`char([...])`) at all.
 *
 * The engine normalizes a tag or layered definition into a src object and leaves `config.src` null
 * for a plain url or colour, so this is the same question it asks - and it has to be asked before a
 * tag change is compiled, because the engine's own answer is thrown while the story is being
 * constructed, which takes the whole player down rather than reporting a row.
 */
function acceptsAppearanceTags(image: Image): boolean {
    return (image as unknown as { config?: { src?: unknown } }).config?.src != null;
}

/** Get-or-create, on the same terms as {@link getImage}: `/text create` rows and snapshot replay. */
function getText(ctx: SceneCompileContext, objectName: string, options: { text?: string; fontSize?: number; fontColor?: string; layer?: Layer; initialProps?: Record<string, unknown> }): Text {
    const name = normalizeObjectName(objectName);
    const existing = ctx.texts.get(name);
    if (existing) {
        if (options.layer) {
            existing.useLayer(options.layer);
        }
        return existing;
    }
    const text = new Text(options.text ?? "", {
        fontSize: options.fontSize ?? 32,
        fontColor: (options.fontColor ?? "#ffffff") as any,
        layer: options.layer,
        ...(options.initialProps ?? {}),
    } as any);
    setStableElementId(ctx.elementIdBindings, text, sceneElementStaticId(ctx, "text", name));
    ctx.texts.set(name, text);
    return text;
}

/**
 * Build every layer of the scene's own, as the scene starts - which is when the engine puts a scene's
 * layers up, whatever the story does afterwards.
 *
 * Each is built at the place its stack gives it (`sceneLayerZIndex`: the engine orders layers by
 * z-index and nothing else) and following the share of the camera's movement its stack gives it, the
 * engine's `parallax`. A layer that follows the camera exactly gets none, so a scene without depth
 * builds exactly as every scene always did.
 *
 * `records` is a launch's or a still's stage at its row: a layer it holds is built where the rows
 * before that row left it - its pose, and the z-index a `setZIndex` row may have moved it to.
 *
 * Registered under the name the stage knows the layer by, and with the id that name always had, so a
 * save that holds a layer finds it again.
 */
function buildSceneLayers(ctx: SceneCompileContext, records?: readonly StageSnapshotDisplayable[]): void {
    const stack = sceneLayerStack(ctx.scene);
    stack.forEach((entry, index) => {
        if (entry.kind !== "custom") {
            return;
        }
        const name = normalizeObjectName(entry.name);
        if (ctx.layers.has(name)) {
            // Two layers the stage knows by one name are one layer to every row that names it.
            return;
        }
        const record = records?.find(candidate => candidate.kind === "layer" && candidate.objectName === name);
        const parallax = sceneLayerFollow(entry);
        const layer = new Layer(name, {
            zIndex: record?.zIndex ?? sceneLayerZIndex(stack, index),
            ...(parallax !== 1 ? { parallax } : {}),
            ...(record ? snapshotPoseProps(record) : {}),
        } as any);
        setStableElementId(ctx.elementIdBindings, layer, sceneElementStaticId(ctx, "layer", name));
        ((ctx.nlrScene as unknown as { config: { layers: Layer[] } }).config.layers).push(layer);
        ctx.layers.set(name, layer);
    });
}

/**
 * The scene config that puts the scene's own background layer at the share of the camera's movement
 * its stack gives it. Empty when that is all of it, so a scene without depth builds exactly as it
 * always did.
 */
function sceneBackgroundLayerConfig(scene: StoryScene): { backgroundLayerParallax?: number } {
    const background = sceneLayerStack(scene).find(layer => layer.kind === "background");
    const parallax = background ? sceneLayerFollow(background) : 1;
    return parallax !== 1 ? { backgroundLayerParallax: parallax } : {};
}

/**
 * Resolve an image/text `layer` reference to a concrete NLR {@link Layer}, or `undefined` to leave
 * the displayable on the scene's default layer. Built-in refs map to NLR's `Scene.backgroundLayer`
 * / `Scene.displayableLayer`; a custom ref resolves through the scene's layers (by id, so it follows
 * renames) to the layer {@link buildSceneLayers} built for it. One the scene no longer has leaves the
 * displayable on the default layer - lint names the row.
 */
function resolveLayerForRef(ctx: SceneCompileContext, ref: StoryLayerRef | undefined): Layer | undefined {
    if (!ref) {
        return undefined;
    }
    if (ref.kind === "default") {
        return ref.layer === "background" ? ctx.nlrScene.backgroundLayer : ctx.nlrScene.displayableLayer;
    }
    const resolved = resolveStoryLayerRef(ctx.scene, ref);
    return resolved.kind === "custom" && resolved.resolved
        ? ctx.layers.get(normalizeObjectName(resolved.name))
        : undefined;
}

/** The url each clip was built from - the engine keeps its own copy out of reach. */
const videoUrls = new WeakMap<Video, string>();

/**
 * Builds the clip a `/play` row defines, and hands back the one already built when an earlier play
 * defined the name. That second case is how a clip is played again - the row names the same file -
 * and otherwise the same get-or-create every stage object follows: the first definition stands, a
 * later row's different file goes nowhere, and lint's `story/stage-object-duplicate` is what tells
 * the author. The other verbs look up instead.
 */
async function getVideo(ctx: SceneCompileContext, objectName: string, assetId: string | undefined, muted: boolean | undefined, blockId: string): Promise<Video | null> {
    const name = normalizeObjectName(objectName);
    const existing = ctx.videos.get(name);
    if (existing) {
        // Played again: this row asks for the clip as well, so a plan placed after the first play
        // still buffers it ahead of this one.
        const url = videoUrls.get(existing);
        if (url) {
            recordWarmedAsset(ctx, blockId, "video", url, assetId ?? "");
            recordWarmedVideoElement(ctx, blockId, url, existing);
        }
        return existing;
    }
    if (!assetId) {
        diagnostic(ctx, "warning", blockId, say("story.compile.media.videoNoAsset", { name: objectLabel(name) }));
        return null;
    }
    const url = await resolveAsset(ctx, assetId, "video", blockId);
    if (!url) {
        return null;
    }
    const video = new Video({ src: url, muted: muted ?? false });
    videoUrls.set(video, url);
    setStableElementId(ctx.elementIdBindings, video, sceneElementStaticId(ctx, "video", name));
    ctx.videos.set(name, video);
    // The warm order recorded the url a moment ago, when the asset resolved. Only here is there an
    // element to go with it, and the element is what a preload plan can actually warm.
    recordWarmedVideoElement(ctx, blockId, url, video);
    return video;
}

/**
 * The named sound handle a `playSound` row starts, reused when an earlier row already started one
 * under the same name. Only that operation reaches here - the control family looks up instead, see
 * {@link findPlayingSound} - so this is where a handle comes into existence and nowhere else.
 *
 * **The cache is keyed by NAME, and the bus rides on the handle.** A row that names an existing
 * sound and also names a different track cannot get its track - the handle it addresses was routed
 * to the first row's bus, and there is only one of it. So that case is reported rather than passed
 * over; see {@link reportTrackConflict}.
 */
async function getSound(
    ctx: SceneCompileContext,
    objectName: string,
    assetId: string | undefined,
    blockId: string,
    payload: Extract<StoryActionPayload, { action: "audio" }>,
): Promise<Sound | null> {
    const name = normalizeObjectName(objectName);
    const existing = ctx.sounds.get(name);
    if (existing) {
        reportTrackConflict(ctx, blockId, payload, name);
        return existing;
    }
    if (!assetId) {
        // The music channel's own "nothing to address yet" reading lives on the control path now,
        // where the rows that ask for it are; a `/sound` row with no clip is just a row with no clip.
        diagnostic(ctx, "warning", blockId, say("story.compile.media.soundNoAsset", { name: objectLabel(name) }));
        return null;
    }
    const url = await resolveAsset(ctx, assetId, "audio", blockId);
    if (!url) {
        return null;
    }
    const { track, playback } = resolveRowPlayback(ctx, payload, null);
    const clip = clipFor(ctx, assetId, blockId);
    const sound = createBusSound(ctx.audioTracks, playback.busId, audioActionFallbackChannel(payload.operation), {
        src: url,
        loop: playback.loop,
        rate: payload.rate ?? 1,
        ...clipSoundConfig(clip, playback),
    });
    setStableElementId(ctx.elementIdBindings, sound, sceneElementStaticId(ctx, "sound", name));
    ctx.sounds.set(name, sound);
    ctx.soundTrackIds.set(name, track.id);
    ctx.soundAssetIds.set(name, assetId);
    ctx.soundClips.set(name, clip);
    return sound;
}

/**
 * How the clip a row names is played - its marked points and its gain - read from the file the row
 * actually plays.
 *
 * Applied to the sounds rows start, not only background music: an out point trims a sound effect's
 * tail as usefully as it loops a track's body, and the author marked one region per asset - asking
 * them to mark it again per row would be a second source of truth.
 *
 * The member, not the id the row holds: an id that names a language set resolves to one file per
 * language, and the table is keyed by file. Looking the set id up found nothing, so a set's music
 * played the whole file where the author had marked a loop. Resolved without diagnostics, because
 * `resolveAsset` has already said anything there is to say about this same reference.
 */
function clipFor(ctx: SceneCompileContext, assetId: string | undefined, blockId: string): AudioClipRegion | undefined {
    if (!assetId || !ctx.audioClips) {
        return undefined;
    }
    const member = resolveVariantReference({
        variants: ctx.scene.blocks?.[blockId]?.assetVariants ?? ctx.scene.assetVariants,
        assetId,
        blockId,
        localization: ctx.localization,
        diagnostics: [],
    });
    return ctx.audioClips[member] ?? ctx.audioClips[assetId];
}

/**
 * Resolve a `displayable` action target to its concrete NLR object. Built-in singletons map to the
 * scene's `background` Image / built-in layers (always present); every other target resolves through
 * the stable creator-block ref to a named image / text / character / custom layer on stage.
 */
function resolveDisplayableActionTarget(ctx: SceneCompileContext, ref: StoryDisplayableTargetRef): any | null {
    if (ref.builtin === "background") return ctx.nlrScene.background;
    if (ref.builtin === "backgroundLayer") return ctx.nlrScene.backgroundLayer;
    if (ref.builtin === "displayableLayer") return ctx.nlrScene.displayableLayer;
    const resolved = resolveDisplayableTargetRef(ctx.scene, ref);
    return getDisplayable(ctx, resolved.name, resolved.kind);
}

function getDisplayable(ctx: SceneCompileContext, name: string, kind?: string): any | null {
    const normalized = normalizeObjectName(name);
    if (kind === "image" || !kind) return ctx.images.get(normalized) ?? (!kind ? ctx.texts.get(normalized) ?? ctx.layers.get(normalized) ?? null : null);
    if (kind === "text") return ctx.texts.get(normalized) ?? null;
    if (kind === "layer") return ctx.layers.get(normalized) ?? null;
    // A character is one element or the other, never both, so the lookup simply tries each - the same
    // one a character row makes, so `/show alice` and `/face alice` cannot find different answers.
    if (kind === "character") return stagedCharacterElement(ctx, normalized);
    return null;
}

// ---------------------------------------------------------------------------------------------
// Addressing an object that is already on stage
// ---------------------------------------------------------------------------------------------
//
// A row either DECLARES a stage object or ADDRESSES one. The declaring ops (`create`, `playSound`,
// a character `enter`) build through the `get*` constructors above; every other op resolves through
// this section, which only ever looks up. The two were one thing until now - `getImage`/`getText`/
// `getLayer` are get-or-create - so a `/show poster` with no `poster` anywhere in the scene built a
// blank Image, showed nothing, and reported nothing. It is the reference identity landing that makes
// the split possible: a row can now say WHICH row declared the object it means, so failing to find
// that object is a fact about the document rather than an artefact of how it was spelled.
//
// Which op falls on which side is `declaresStageObject`, and how a reference resolves to a key is
// `displayableStageRefName` / `actionableStageRefName` - all three in
// `@shared/types/story/stageObjects`, because project lint asks the same questions of the same rows
// and refuses a build on its answer. The dispatch below reads that table rather than restating it.

/**
 * The stage key + author-facing label a non-`create` displayable row addresses. `name` is the key to
 * look up and `label` the only half safe to print - a character's stage key is its `characterId`,
 * which is a UUID.
 *
 * The rule itself is `displayableStageRefName` in `@shared/types/story/stageObjects`, and this is a
 * caller rather than the owner. Project lint asks the same question of the same rows and its answer
 * stops a build, so a second copy of "what does this row address" is a copy that will one day let a
 * preview error through a release, or refuse a release a preview was happy with.
 */
function displayableActionTargetName(
    ctx: SceneCompileContext,
    target: StoryDisplayableTargetRef | undefined,
    objectName: string,
): { name: string; label: string } {
    return displayableStageRefName(ctx.scene, target, objectName);
}

/**
 * The `Actionable` counterpart of {@link displayableActionTargetName} - a clip, an ambience overlay,
 * a sound handle. Same rule, same shared home, and same reason for it; the `kind` is passed because
 * the reference does not carry one (the row's own `action` states it) and resolution checks it
 * rather than assuming.
 */
function actionableActionTargetName(
    ctx: SceneCompileContext,
    target: StoryActionableTargetRef | undefined,
    kind: StoryActionableKind,
    objectName: string,
): { name: string; label: string } {
    return actionableStageRefName(ctx.scene, target, kind, objectName);
}

/**
 * The one diagnostic for a row that acts on a stage object no earlier row put there.
 *
 * `error`, not `warning`: the row compiles to nothing at all and the stage is missing the thing the
 * author wrote the row to move, swap or hide, which is as far from the expected scene as a row can
 * land. The alternative was what stood here before - a blank object conjured on the spot, a scene
 * that plays through with an empty stage, and nothing anywhere saying why.
 *
 * The LABEL is printed, never the stage key: a character keys on its `characterId` and an unnamed
 * sound on its `assetId`, and neither is a word an author would recognise.
 *
 * A diagnostic does not stop a build - it reaches the Story console during a preview. The same miss
 * is reported again by the project lint's `story/stage-object-missing`, which does, and both read
 * the one judgement in `@shared/types/story/stageObjects`.
 *
 * Half the value of the sentence is the remedy, so the closing clause follows what the row acts on.
 * Nothing in Studio CREATES a character: an author brings one on stage, and a message telling them
 * to create it names a step they will not find. One shape with one varying clause, so the two
 * remedies cannot grow into two messages.
 */
/**
 * {@link reportMissingStageObject} for a character row, which has one more way to find nothing: the
 * character itself is gone from the project. It is the same judgement - the row acts on nothing on
 * stage, and lint's `story/stage-object-missing` names the same rows - but the sentence says why, since
 * "bring it on stage" is advice no entrance could follow, and the character has no name left to give.
 */
function reportMissingCharacter(
    ctx: SceneCompileContext,
    blockId: string,
    payload: Extract<StoryActionPayload, { action: "character" }>,
): void {
    if (payload.characterId && !ctx.characterSummaries.has(payload.characterId)) {
        diagnostic(ctx, "error", blockId, say("story.compile.notOnStage.characterGone"));
        return;
    }
    reportMissingStageObject(ctx, blockId, "character", characterDiagnosticName(ctx, payload));
}

function reportMissingStageObject(
    ctx: SceneCompileContext,
    blockId: string,
    kind: "image" | "text" | "layer" | "video" | "ambience" | "character",
    label: string,
): void {
    // A character's name comes from `characterDiagnosticName`, which is already author-facing; every
    // other label is a reference's, and can be the stage key.
    const name = kind === "character" ? label : objectLabel(label);
    diagnostic(ctx, "error", blockId, say(`story.compile.notOnStage.${kind}` as const, { name }));
}

/**
 * The image a non-`create` `/image` row acts on, or null with the miss already reported.
 *
 * A `layer` on such a row moves the object onto it, which is what passing the layer through
 * `getImage` did for an object it found rather than built.
 */
function findStageImage(
    ctx: SceneCompileContext,
    blockId: string,
    payload: Extract<StoryActionPayload, { action: "image" }>,
    layer: Layer | undefined,
): Image | null {
    const { name, label } = displayableActionTargetName(ctx, payload.target, payload.objectName);
    const existing = ctx.images.get(name);
    if (existing) {
        if (layer) {
            existing.useLayer(layer);
        }
        return existing;
    }
    reportMissingStageObject(ctx, blockId, "image", label);
    return null;
}

/**
 * Whatever already answers to a character's stage name, in either table.
 *
 * **Both**, because a character is an `Image` or a `Puppet` and never both, and which one it is
 * follows from the character's profile rather than from the row - exactly the reason
 * {@link getDisplayable} searches both on its `character` arm. A lookup that read only the image
 * table would report every row on an entered puppet character as addressing nothing.
 */
function stagedCharacterElement(ctx: SceneCompileContext, objectName: string): Image | Puppet | null {
    const name = normalizeObjectName(objectName);
    return ctx.images.get(name) ?? ctx.puppets.get(name) ?? null;
}

/**
 * The portrait a non-`enter` character row acts on, or null with the miss already reported.
 *
 * The LABEL is printed and never the stage key: a character with no stage name of its own keys on
 * its `characterId`, which is a UUID. {@link characterDiagnosticName} is the same ladder every other
 * character diagnostic climbs - the author's name for the character, then a stage name they typed.
 */
function findStageCharacterImage(
    ctx: SceneCompileContext,
    blockId: string,
    payload: Extract<StoryActionPayload, { action: "character" }>,
    objectName: string,
): Image | null {
    const existing = stagedCharacterElement(ctx, objectName);
    if (existing instanceof Image) {
        return existing;
    }
    reportMissingCharacter(ctx, blockId, payload);
    return null;
}

/** The puppet a non-`enter` row on a puppet character acts on. Same rule as {@link findStageCharacterImage}. */
function findStageCharacterPuppet(
    ctx: SceneCompileContext,
    blockId: string,
    payload: Extract<StoryActionPayload, { action: "character" }>,
    objectName: string,
): Puppet | null {
    const existing = stagedCharacterElement(ctx, objectName);
    if (existing instanceof Puppet) {
        return existing;
    }
    reportMissingCharacter(ctx, blockId, payload);
    return null;
}

/** The text a non-`create` `/text` row acts on. Same rule as {@link findStageImage}. */
function findStageText(
    ctx: SceneCompileContext,
    blockId: string,
    payload: Extract<StoryActionPayload, { action: "text" }>,
    layer: Layer | undefined,
): Text | null {
    const { name, label } = displayableActionTargetName(ctx, payload.target, payload.objectName);
    const existing = ctx.texts.get(name);
    if (existing) {
        if (layer) {
            existing.useLayer(layer);
        }
        return existing;
    }
    reportMissingStageObject(ctx, blockId, "text", label);
    return null;
}

/**
 * The layer a non-`create` `/layer` row acts on.
 *
 * The two built-in layers are in every scene, so a row addressing one - or a row naming no target at
 * all, which means the scene's default - always resolves. Only a custom layer can be missing, and it
 * is the one displayable kind the engine will not conjure from a mention, so a row that addresses
 * one no `create` row declared has never had anything to act on.
 */
function findStageLayer(
    ctx: SceneCompileContext,
    blockId: string,
    payload: Extract<StoryActionPayload, { action: "layer" }>,
): Layer | null {
    const resolved = resolveStoryLayerRef(ctx.scene, layerActionTargetRef(payload.target, payload.objectName));
    if (resolved.kind === "default") {
        return resolved.layer === "background" ? ctx.nlrScene.backgroundLayer : ctx.nlrScene.displayableLayer;
    }
    const name = normalizeObjectName(resolved.name);
    const existing = ctx.layers.get(name);
    if (existing) {
        return existing;
    }
    reportMissingStageObject(ctx, blockId, "layer", resolved.name || name);
    return null;
}

/** The clip a non-`create` `/video` row addresses. */
function findStageVideo(
    ctx: SceneCompileContext,
    blockId: string,
    payload: Extract<StoryActionPayload, { action: "video" }>,
): Video | null {
    const { name, label } = actionableActionTargetName(ctx, payload.target, "video", payload.objectName);
    const existing = ctx.videos.get(name);
    if (existing) {
        return existing;
    }
    reportMissingStageObject(ctx, blockId, "video", label);
    return null;
}

/** The ambience overlay a non-`create` `/vfx` row addresses. */
function findStageVfx(
    ctx: SceneCompileContext,
    blockId: string,
    payload: Extract<StoryActionPayload, { action: "vfx" }>,
): Vfx | null {
    const { name, label } = actionableActionTargetName(ctx, payload.target, "vfx", payload.objectName);
    const existing = ctx.vfx.get(name);
    if (existing) {
        return existing;
    }
    reportMissingStageObject(ctx, blockId, "ambience", label);
    return null;
}

/**
 * The sound handle a control row addresses (`/vol`, `/stop`, `/seek` and the rest of the family).
 *
 * The reserved music channel is deliberately NOT an error. It is the one handle that outlives the
 * scene that starts it - a `/bgm` in scene 1 is still playing in scene 2, and the launch compile
 * seeds it into this table for exactly that reason - so this compile genuinely cannot tell an
 * unreachable row from music set somewhere it cannot see. That is the long-standing warning, kept
 * word for word; every other name belongs to a `playSound` row in THIS scene, and its absence is a
 * fact rather than a guess.
 */
function findPlayingSound(
    ctx: SceneCompileContext,
    blockId: string,
    payload: Extract<StoryActionPayload, { action: "audio" }>,
    name: string,
    label: string,
): Sound | null {
    const existing = ctx.sounds.get(name);
    if (existing) {
        reportTrackConflict(ctx, blockId, payload, name);
        return existing;
    }
    if (name === BGM_SOUND_NAME) {
        diagnostic(ctx, "warning", blockId, say("story.compile.media.musicNotPlaying"));
        return null;
    }
    diagnostic(ctx, "error", blockId, say("story.compile.media.soundNotPlaying", { name: objectLabel(label) }));
    return null;
}

type DisplayablePayload = Extract<StoryActionPayload, { action: "displayable" }>;

/**
 * The timing vocabulary, whole. `CommonTransformProps` is duration / ease / delay / at and
 * `TransformConfig` adds repeat / repeatDelay; Studio passed the first two and nothing else for
 * years, though the engine has always taken all of them.
 */
type TransformTiming = {
    durationMs?: number;
    easing?: string;
    delayMs?: number;
    repeat?: number;
    repeatDelayMs?: number;
    repeatType?: StoryTransformRef["repeatType"];
};

function timingOf(ref: StoryTransformRef | undefined): TransformTiming {
    return {
        durationMs: ref?.durationMs,
        easing: ref?.easing,
        delayMs: ref?.delayMs,
        repeat: ref?.repeat,
        repeatDelayMs: ref?.repeatDelayMs,
        repeatType: ref?.repeatType,
    };
}

/**
 * The shortest duration Studio ever hands the engine for a transform: one millisecond, which no one
 * can see, instead of zero.
 *
 * **A zero-duration transform poisons the next one on the same channel.** The engine passes the
 * duration straight to `motion`, whose instant path writes the element's style but leaves its own
 * record of the channel at the value it held before. The next animated transform reads that stale
 * record as its starting point, and when its target is the value the channel had before the instant
 * row - the ordinary "dim her, then bring her back" pair, `opacity=0.3` then `opacity=1 d=0.5` - it
 * sees nothing to animate and settles without writing a frame. The element stays where the instant
 * row put it for the rest of the scene, and nothing reports anything. It is not about opacity: a
 * snap to `pos=0.2` followed by `pos=0.5 d=0.5` from centre is swallowed the same way, and so is a
 * zoom. Measured in Electron against the real engine (narraleaf-react 1.5.0, motion 11.18).
 *
 * Any positive duration takes `motion` through a real animation, which updates that record when it
 * finishes; one millisecond is the floor that does so while still landing on the next frame. So
 * every duration this compiler emits for a transform, a show and a hide goes through
 * {@link transformDurationMs} - including the literal "instant" ones, which are exactly the rows
 * that did the poisoning.
 */
export const INSTANT_TRANSFORM_MS = 1;

/** A row's duration as the engine is handed it - never zero, see {@link INSTANT_TRANSFORM_MS}. */
export function transformDurationMs(durationMs: number | undefined): number {
    const value = typeof durationMs === "number" && Number.isFinite(durationMs) ? durationMs : 0;
    return Math.max(INSTANT_TRANSFORM_MS, value);
}

/** The options of a transform that lands at once: as instant as the engine can be made to be. */
function instantTransformOptions(): { duration: number } {
    return { duration: INSTANT_TRANSFORM_MS };
}

/** The engine's `Partial<CommonTransformProps>` - what every chained call and every Transform takes. */
function transformOptions(timing: TransformTiming | undefined): Record<string, unknown> {
    const options: Record<string, unknown> = { duration: transformDurationMs(timing?.durationMs) };
    if (timing?.easing) {
        options.ease = parseStoryEasing(timing.easing);
    }
    if (timing?.delayMs !== undefined) {
        options.delay = Math.max(0, timing.delayMs);
    }
    return options;
}

/** A Transform over one prop bag, carrying repeat only when a row asked for it. */
function buildTransform(props: Record<string, unknown>, timing: TransformTiming | undefined): Transform {
    const options = transformOptions(timing);
    if (timing?.repeat === undefined && timing?.repeatDelayMs === undefined && timing?.repeatType === undefined) {
        return new Transform(props as any, options as any);
    }
    return new Transform([{ props, options }] as any, {
        repeat: timing.repeat,
        repeatDelay: timing.repeatDelayMs,
        repeatType: timing.repeatType,
    } as any);
}

/**
 * A looping transform: one Transform, and it must be ONE, because `Displayable.loop` takes a single
 * one rather than a chain.
 *
 * That is the whole difference from {@link emitTransformProps}, and it is what decides the loop's
 * vocabulary. The settled emitter may produce two statements - a discrete half that snaps and an
 * eased half that moves - plus separate calls for a mask (which registers a preload) and for the clip
 * generators. None of those can ride inside one Transform, so a loop carries the eased half and this
 * reports the rest rather than storing a channel that would never move.
 *
 * `from` becomes a zero-duration first step, which is exactly what a two-ended loop is: snap to the
 * trough, ease to the peak, repeat. With `repeatType: "mirror"` that is a breath.
 */
function buildLoopTransform(
    ref: StoryTransformRef,
    ctx: SceneCompileContext,
    blockId: string,
): Transform | null {
    if (ref.mode === "animation") {
        // A Story Motion is already a whole keyframed shot; looping one is the shot repeating, and
        // the engine takes any Transform. Its own timing lives in its keyframes.
        return createAnimationTransform(ref, ctx, blockId, "none");
    }
    if (ref.clipReveal) {
        diagnostic(ctx, "warning", blockId, say("story.compile.transform.loopNoReveal"));
    }
    const to = foldStoryTransformLook(ref.to, resolveStoryCameraLook, preset =>
        diagnostic(ctx, "warning", blockId, say("story.compile.camera.unknownLook", { preset })));
    const { cut, tween } = splitStoryTransformChange(ref.from, to);
    if (!isEmptyStoryTransformProps(cut)) {
        // Named, not swallowed: these are the channels that cannot be interpolated (a mask, a blend
        // mode, a raw filter chain), so inside a loop they would sit at one value for ever while the
        // author watched for a change that could never come.
        diagnostic(ctx, "warning", blockId, say("story.compile.transform.loopNotInterpolable"));
    }
    if (isEmptyStoryTransformProps(tween)) {
        diagnostic(ctx, "warning", blockId, say("story.compile.transform.loopEmpty"));
        return null;
    }
    // No repeat config on the Transform itself: `Displayable.loop` forces `repeat: Infinity` and reads
    // the direction and the gap from its own options, so stating them twice would only give the two
    // somewhere to disagree.
    const options = transformOptions(timingOf(ref));
    const steps: { props: Record<string, unknown>; options: Record<string, unknown> }[] = [];
    if (ref.from && !isEmptyStoryTransformProps(ref.from)) {
        steps.push({ props: storyTransformPropsToNlr(ref.from), options: { duration: 0 } });
    }
    steps.push({ props: storyTransformPropsToNlr(tween), options });
    return new Transform(steps as any);
}

/**
 * Whether the engine behind this build can play a looping transform at all.
 *
 * A feature detect rather than a version compare, for the reason the element-id one is: the engine is
 * a normal dependency an author's machine may have pinned older, and a missing method would surface
 * as `target.loop is not a function` from inside a compile - a stack trace about Studio, for a row
 * the author wrote. Asking the object is both simpler and exactly the question.
 */
/**
 * The engine's `LoopOptions` - how each round runs, not how many there are.
 *
 * The count is not here and cannot be: a loop repeats until something stops it, which is the whole
 * difference between this and `transform.repeat(n)`. The spec refuses a row that states both.
 */
function loopOptions(ref: StoryTransformRef | undefined): Record<string, unknown> {
    const options: Record<string, unknown> = {};
    if (ref?.repeatType) {
        options.repeatType = ref.repeatType;
    }
    if (ref?.repeatDelayMs !== undefined) {
        options.repeatDelay = Math.max(0, ref.repeatDelayMs);
    }
    return options;
}

function supportsLoop(target: any, ctx: SceneCompileContext, blockId: string): boolean {
    if (typeof target?.loop === "function" && typeof target?.stopLoop === "function") {
        return true;
    }
    diagnostic(ctx, "error", blockId, say("story.compile.transform.loopUnsupported"));
    return false;
}

/**
 * **The one emitter.** Every settled pose in the whole story model comes through here: a `/show`, a
 * `/move`, a `/fx`, a camera pan, a camera grade.
 *
 * Two statements at most, and which is which is not a preference. {@link splitStoryTransformChange}
 * decides per prop whether the change may be eased, and the half that may not lands FIRST in its own
 * zero-duration statement, leaving the eased half to animate on the row's own timing. That is the
 * shape `1e626400` arrived at for the camera, generalised: a grade snaps and the pan still moves.
 *
 * A mask is emitted through `Displayable.mask` rather than as a `maskImage` prop, because that call
 * also registers the source for preload - writing the URL straight into a Transform would leave the
 * first frame unmasked.
 */
async function emitTransformProps(
    chain: any,
    ref: StoryTransformRef | undefined,
    ctx: SceneCompileContext,
    blockId: string,
): Promise<any> {
    if (!ref) {
        return chain;
    }
    for (const conflict of storyTransformPropsConflicts(ref.to)) {
        if (conflict === "filterBoth") {
            diagnostic(ctx, "warning", blockId, say("story.compile.transform.filterConflict"));
        }
    }
    const timing = timingOf(ref);
    const grade = ref.to?.look ? cameraLookEmission(ref.to.look, ref) : null;
    // A SWAY never settles onto its grade until its last step, so the recipe's resting chain is the
    // sway statement's own business and must not also be written into the pose - a bag carrying both
    // would put the grade on at frame zero and then swing away from it.
    let bag = grade?.sway ? { ...ref.to, look: undefined } : ref.to;
    // A lens GESTURE is three keyframes rather than a destination, so it plays as its own statement
    // too. `lens: null` is the opposite instruction and IS a destination: put the glass back.
    const gesture = ref.to?.lens ? cameraLensGesture(ref.to.lens, ctx, blockId) : null;
    if (ref.to?.lens !== undefined) {
        bag = { ...bag, lens: undefined, ...(ref.to.lens === null ? neutralStoryCameraLensProps() : {}) };
    }
    const to = foldStoryTransformLook(bag, resolveStoryCameraLook, preset =>
        diagnostic(ctx, "warning", blockId, say("story.compile.camera.unknownLook", { preset })));
    const { cut, tween } = splitStoryTransformChange(ref.from, to);
    // **Getting to a grade is a separate problem from being on one, and only the library can say
    // which of its own routes is safe.** `filterRaw` is discrete to everyone else - a chain nothing
    // can read cannot be interpolated responsibly - but a recipe that turns no hue moves every term
    // monotonically toward its target, and easing it is the effect rather than decoration. So the one
    // caller that DID write the chain moves it into the eased half.
    if (grade?.tweens && cut.filterRaw !== undefined) {
        tween.filterRaw = cut.filterRaw;
        delete cut.filterRaw;
    }
    let next = chain;
    if (!isEmptyStoryTransformProps(cut)) {
        next = await emitCutProps(next, cut, ctx, blockId);
    }
    if (!isEmptyStoryTransformProps(tween)) {
        next = next.transform(buildTransform(storyTransformPropsToNlr(tween), timing));
    }
    if (grade?.sway) {
        // The sway, then the settle onto the resting grade. `repeat` covers the whole sequence list,
        // so the swing ends on its last step rather than at neutral, and the settle is what leaves
        // the stage in the state a still grade would have left it in.
        next = next.transform(grade.sway).filter(grade.css, { duration: grade.settleMs, ease: "easeOut" });
    }
    if (gesture) {
        next = next.transform(gesture);
    }
    if (ref.clipReveal) {
        next = emitClipReveal(next, ref.clipReveal, timing, ctx, blockId);
    }
    return next;
}

/**
 * What a named grade asks the emitter for: whether its route may be eased, and the sway it plays
 * first when it has one.
 *
 * **A filter animation eases every term of the chain at once**, so the default route into a grade is
 * the straight line between two parameter sets. For `moonlight` that line is the bare-hue-rotate trap
 * reached from the other side: `grayscale` ramps up WHILE the angle sweeps 185 degrees, so the
 * midpoint keeps most of the source's own hues and drags them half a turn. Measured frame by frame on
 * that grade - blue at full, cyan by 0.8, green through 0.6-0.4, olive at 0.2. A green face. So a
 * chain that turns a hue cuts, and `storyCameraLookTweens` asks the recipe rather than a hard-coded
 * list: a new grade that grows an angle stops tweening without anyone remembering to say so.
 *
 * **A sway is exempt by construction rather than by judgement.** Every keyframe names the same filter
 * functions in the same order as the grade it settles onto, holds the flatten terms fixed, and moves
 * the hue only a few degrees either side of neutral. Nothing crosses the wheel, so there is no
 * midpoint to land wrong on - which is also why the step list and the resting recipe must stay
 * function-for-function identical: a browser interpolates two filter lists only when they match, and
 * a mismatched pair snaps instead of animating.
 */
function cameraLookEmission(
    look: NonNullable<StoryTransformProps["look"]>,
    ref: StoryTransformRef,
): { css: string; tweens: boolean; sway: Transform | null; settleMs: number } | null {
    const css = resolveStoryCameraLook(look.preset, look.intensity);
    if (!css) {
        return null;
    }
    const duration = Math.max(0, ref.durationMs ?? 0);
    const oscillation = resolveStoryCameraLookOscillation(look.preset, look.intensity, duration);
    if (oscillation && oscillation.steps.length > 0) {
        const sequences = oscillation.steps.map(step => ({
            props: { filter: step },
            options: { duration: oscillation.stepMs, ease: ref.easing ?? "easeInOut" },
        }));
        return {
            css,
            tweens: false,
            sway: new Transform(sequences as any, { repeat: oscillation.cycles } as any),
            settleMs: oscillation.settleMs,
        };
    }
    return { css, tweens: duration > 0 && storyCameraLookTweens(look.preset, look.intensity), sway: null, settleMs: 0 };
}

/** The half that lands in one frame, through the engine's own effect entries where it has them. */
async function emitCutProps(
    chain: any,
    cut: StoryTransformProps,
    ctx: SceneCompileContext,
    blockId: string,
): Promise<any> {
    const instant = instantTransformOptions();
    let next = chain;
    if (cut.maskAssetId !== undefined) {
        if (cut.maskAssetId === null) {
            next = next.clearMask(instant);
        } else if (!cut.maskAssetId.trim()) {
            // A mask channel with no image is not "clear the mask" - `null` says that. It is a row the
            // author opened and did not finish, and silently doing nothing would look like a mask that
            // failed to load.
            diagnostic(ctx, "warning", blockId, say("story.compile.transform.maskNoImage"));
        } else {
            const src = await resolveAsset(ctx, cut.maskAssetId, "image", blockId);
            if (src) {
                next = next.mask(src, {
                    ...instant,
                    ...(cut.maskSize != null ? { maskSize: cut.maskSize } : {}),
                    ...(cut.maskPosition != null ? { maskPosition: cut.maskPosition } : {}),
                    ...(cut.maskRepeat != null ? { maskRepeat: cut.maskRepeat } : {}),
                    ...(cut.maskMode != null ? { maskMode: cut.maskMode } : {}),
                });
            }
        }
    }
    if (cut.clipPath !== undefined) {
        next = cut.clipPath === null ? next.clearClip(instant) : next.clip(cut.clipPath, instant);
    }
    if (cut.filterRaw !== undefined) {
        next = cut.filterRaw === null ? next.clearFilter(instant) : next.filter(cut.filterRaw, instant);
    } else if (cut.filter !== undefined) {
        next = cut.filter === null ? next.clearFilter(instant) : next.filter(composeStoryFilter(cut.filter), instant);
    }
    if (cut.backdropFilter !== undefined) {
        next = next.backdrop(cut.backdropFilter ?? "none", instant);
    }
    if (cut.mixBlendMode !== undefined) {
        next = next.blend(cut.mixBlendMode ?? "normal", instant);
    }
    // What is left has no dedicated entry - the three mask settings when no mask image came with them,
    // a text colour, and the camera lens's dressing - so it goes through a Transform that simply does
    // not animate.
    //
    // The four lens keys have to be listed here for the same reason the mask settings are: this bag is
    // a LITERAL, so a discrete channel missing from it is not emitted and nothing says so. That is
    // exactly what happened to them - `/transform camera vignetteInner=30 vignetteOuter=70` compiled
    // to no statement at all, and a row carrying a strength beside them (`vignette=0.6 vignetteInner=30`)
    // kept the strength, which tweens, and lost the geometry, which cuts.
    const rest = storyTransformPropsToNlr({
        ...(cut.maskAssetId === undefined ? {
            maskSize: cut.maskSize,
            maskPosition: cut.maskPosition,
            maskRepeat: cut.maskRepeat,
            maskMode: cut.maskMode,
        } : {}),
        fontColor: cut.fontColor,
        shutterColor: cut.shutterColor,
        vignetteColor: cut.vignetteColor,
        vignetteInner: cut.vignetteInner,
        vignetteOuter: cut.vignetteOuter,
    });
    if (Object.keys(rest).length > 0) {
        next = next.transform(buildTransform(rest, undefined));
    }
    return next;
}

/**
 * The three clip-path generators, which are verbs and not values.
 *
 * They synthesize a new `clip-path` every frame from an interpolated radius or edge, so there is no
 * prop that holds one - which is exactly why they were never foldable as transform presets and why
 * they did not follow the other twelve operations into the bag.
 */
function emitClipReveal(
    chain: any,
    reveal: NonNullable<StoryTransformRef["clipReveal"]>,
    timing: TransformTiming,
    ctx: SceneCompileContext,
    blockId: string,
): any {
    const base = transformOptions(timing);
    if (reveal.kind === "wipe") {
        if (typeof chain.wipe !== "function") {
            diagnostic(ctx, "warning", blockId, say("story.compile.transform.revealTargetOnly", {
                effect: translate("storyInspector.displayableOperation.wipe"),
            }));
            return chain;
        }
        return chain.wipe({
            ...base,
            direction: reveal.direction ?? "left",
            reverse: reveal.reverse ?? false,
        });
    }
    const call = reveal.kind === "circleReveal" ? chain.circleReveal : chain.circleClose;
    if (typeof call !== "function") {
        diagnostic(ctx, "warning", blockId, say("story.compile.transform.revealTargetOnly", {
            effect: translate(reveal.kind === "circleClose"
                ? "storyInspector.displayableOperation.circleClose"
                : "storyInspector.displayableOperation.circleReveal"),
        }));
        return chain;
    }
    return call.call(chain, {
        ...base,
        ...(reveal.center ? { center: reveal.center } : {}),
        ...(reveal.fromRadius !== undefined ? { from: reveal.fromRadius } : {}),
        ...(reveal.toRadius !== undefined ? { to: reveal.toRadius } : {}),
    });
}

async function compileDisplayableOperation(
    target: any,
    operation: "show" | "hide" | "transform" | "loop" | "stopLoop",
    transform: StoryTransformRef | undefined,
    ctx: SceneCompileContext,
    blockId: string,
): Promise<NlrStatement | null> {
    if (operation === "loop" || operation === "stopLoop") {
        if (!supportsLoop(target, ctx, blockId)) {
            return null;
        }
        if (operation === "stopLoop") {
            // The way back is finite even when it is instant, so this one IS awaited - unlike the
            // loop it ends.
            return target.stopLoop(transformOptions(timingOf(transform)));
        }
        const loop = buildLoopTransform(transform ?? {}, ctx, blockId);
        return loop ? target.loop(loop, loopOptions(transform)) : null;
    }
    if (transform?.mode === "animation") {
        const animationTransform = createAnimationTransform(transform, ctx, blockId, operation === "transform" ? "none" : operation);
        if (operation === "show") {
            return target.show(animationTransform ?? transformOptions(undefined));
        }
        if (operation === "hide") {
            return target.hide(animationTransform ?? transformOptions(undefined));
        }
        return animationTransform ? target.transform(animationTransform) : null;
    }
    const timing = timingOf(transform);
    if (operation === "show") {
        // The engine's own `show(options)` IS the fade, so a row that asks for nothing but full opacity
        // uses it. Anything else has to arrive visible first and then move, or the pose would play
        // against an element the fade is still bringing up.
        if (isOpacityOnly(transform, 1)) {
            return target.show(transformOptions(timing));
        }
        // A bag that states its own opacity (`/show sign opacity=0.5 in=fade`) is the reveal itself:
        // the eased half brings the element from hidden to that opacity together with the pose. Going
        // through the instant show first put it at full opacity for a frame and then faded it DOWN to
        // the value the row asked for - a flash on every half-visible reveal.
        if (transform?.to?.opacity !== undefined) {
            return await emitTransformProps(target, transform, ctx, blockId);
        }
        const visible = target.show({ ...instantTransformOptions(), ...(transform?.easing ? { ease: parseStoryEasing(transform.easing) } : {}) });
        return await emitTransformProps(visible, transform, ctx, blockId);
    }
    if (operation === "hide") {
        if (isOpacityOnly(transform, 0)) {
            return target.hide(transformOptions(timing));
        }
        const posed = await emitTransformProps(target, transform, ctx, blockId);
        return (posed ?? target).hide({ ...instantTransformOptions(), ...(transform?.easing ? { ease: parseStoryEasing(transform.easing) } : {}) });
    }
    const chain = await emitTransformProps(target, transform, ctx, blockId);
    return chain === target ? null : chain;
}

/**
 * True when the bag says nothing but "end up at this opacity", which is what `show()` and `hide()`
 * already do. A bag carrying an opacity the verb does not imply (a half-visible ghost) is NOT this
 * case: it has to be animated after the element is up, or the value would be overwritten.
 */
function isOpacityOnly(transform: StoryTransformRef | undefined, opacity: number): boolean {
    if (transform?.clipReveal) {
        return false;
    }
    const to = transform?.to;
    if (!to) {
        return true;
    }
    const keys = Object.entries(to).filter(([, value]) => value !== undefined).map(([key]) => key);
    if (keys.length === 0) {
        return true;
    }
    return keys.length === 1 && keys[0] === "opacity" && to.opacity === opacity;
}

/**
 * The entrance defaults an author set on a character, or `undefined` when they set none.
 *
 * A lookup rather than a field on the payload: a row names a character, and how that character is
 * drawn is the character's answer. Rewriting rows to carry it would put the same number back on
 * every line, which is the copying this exists to end.
 */
function characterEntranceDefaults(ctx: SceneCompileContext, characterId: string | undefined): StoryTransformProps | undefined {
    return characterId ? ctx.characterSummaries.get(characterId)?.entranceTransform : undefined;
}

/**
 * The same defaults as the pose baked into the element's constructor config.
 *
 * Belt and braces for the one entrance that cannot merge a bag: a Story Motion states its own
 * keyframes, so an entrance played as one has nothing to fold defaults into and would bring the
 * character on at the stage's own scale. Baking them into the config settles that before any
 * statement runs - and it survives `reset()`, so a character re-entered after `newGame()` is still
 * her own size.
 *
 * Only reached when the element is being created, which for a character row is only ever an
 * entrance: every other operation goes through `findStageCharacterImage` and reports a miss.
 */
function characterEntrancePose(
    defaults: StoryTransformProps | undefined,
    ctx: SceneCompileContext,
    blockId: string,
): Record<string, unknown> | undefined {
    if (!defaults) {
        return undefined;
    }
    const props = getInlineTransformProps({ mode: "props", to: defaults }, ctx, blockId);
    return Object.keys(props).length > 0 ? props : undefined;
}

function createShowTransform(transform: StoryTransformRef | undefined, ctx: SceneCompileContext, blockId: string): Transform {
    if (transform?.mode === "animation") {
        return createAnimationTransform(transform, ctx, blockId, "show")
            ?? new Transform({ opacity: 1 } as any, transformOptions(undefined) as any);
    }
    // A character's entrance folds its whole pose into the show, so the cut/tween split does not apply:
    // there is no previous state to cut away from. A mask asset cannot be resolved from here (this is
    // sync, and the entrance is one statement by construction), so a bag carrying one says so.
    if (transform?.to?.maskAssetId) {
        diagnostic(ctx, "warning", blockId, say("story.compile.transform.maskOnEntrance"));
    }
    return buildTransform({
        opacity: 1,
        ...getInlineTransformProps(transform, ctx, blockId),
    }, timingOf(transform));
}

function getInlineTransformProps(transform: StoryTransformRef | undefined, ctx: SceneCompileContext, blockId: string): Record<string, unknown> {
    return getInlineTransformPropsShared(transform, message => diagnostic(ctx, "warning", blockId, message));
}

type VisibilityTransformMode = "show" | "hide" | "none";

function createAnimationTransform(
    transform: StoryTransformRef,
    ctx: SceneCompileContext,
    blockId: string,
    visibility: VisibilityTransformMode,
): Transform | null {
    const animationId = transform.animationId?.trim();
    if (!animationId) {
        diagnostic(ctx, "warning", blockId, say("story.preview.diagnostics.animationIdMissing"));
        return null;
    }
    const asset = ctx.animations.get(animationId);
    if (!asset) {
        diagnostic(ctx, "error", blockId, say("story.preview.diagnostics.animationNotFound"));
        return null;
    }

    const sequences = asset.timeline?.tracks.length
        ? timelineToNlrTransformSequences(asset.timeline)
        : asset.sequences.length > 0
            ? asset.sequences.map(sequence => toNlrTransformSequence(sequence))
            : [{ props: {}, options: { duration: 0 } }];
    injectVisibilityDefault(sequences, visibility);
    return new Transform(sequences as any, {
        repeat: asset.config?.repeat,
        repeatDelay: asset.config?.repeatDelayMs,
    } as any);
}

async function createTransition(transition: StoryTransitionRef | undefined, ctx: SceneCompileContext, blockId: string): Promise<unknown | undefined> {
    // A ref that names no kind plays a cut, the same as one that says `none` - see
    // `storyTransitionKindOf`. Deliberately not reported: the row names no transition, so there is
    // none for this build to be missing, and the row an eaten `kind` leaves behind is
    // indistinguishable from one the author never gave a transition to.
    //
    // `kind === "none"` is stated here as well as asked through the helper, and has to be: the
    // literal comparison is what narrows `none` out of the union, without which `kind` is not
    // `never` at the bottom of the switch and the exhaustiveness gate there cannot compile.
    if (!transition || transition.kind === "none" || storyTransitionKindOf(transition) === "none") {
        return undefined;
    }
    const duration = Math.max(0, transition.durationMs ?? 300);
    const easing = parseStoryEasing(transition.easing) as any;
    const props = transition.props ?? {};

    switch (transition.kind) {
        case "dissolve":
            return new Dissolve({ duration, easing });
        case "fadeIn":
            return new FadeIn({ duration, offset: [numberProp(props, "x", 0), numberProp(props, "y", 0)], easing });
        case "slide":
            // NLR keeps `TransformDefinitions.WipeDirection` off its public surface, so the literal
            // union stands in for it - still a checked cast, unlike `as any`.
            return new Push({ duration, direction: stringProp(props, "direction", "left") as "left" | "right" | "top" | "bottom", easing });
        case "maskCircle":
            // Hard-edged iris (feather 0) is the 0.16.0 equivalent of the removed `MaskTransition.circle`.
            // The old partial from/to radii have no built-in equivalent; the `circle` word never set them.
            return new Reveal({ duration, easing, pattern: Mask.iris({ center: stringProp(props, "center", "50% 50%"), feather: 0 }) });
        case "maskWipe":
            return new Reveal({ duration, easing, pattern: Mask.wipe({ direction: stringProp(props, "direction", "left") as any, feather: 0 }) });
        case "softWipe":
            return new Reveal({ duration, easing, pattern: Mask.wipe({ direction: stringProp(props, "direction", "left") as any, feather: numberProp(props, "feather", 12) }) });
        case "blinds":
            return new Reveal({ duration, easing, pattern: Mask.blinds({ orientation: stringProp(props, "orientation", "horizontal") as any, slats: numberProp(props, "slats", 8), feather: numberProp(props, "feather", 0), stagger: numberProp(props, "stagger", 0) }) });
        case "softIris":
            return new Reveal({ duration, easing, pattern: Mask.iris({ center: stringProp(props, "center", "50% 50%"), feather: numberProp(props, "feather", 12), shape: stringProp(props, "shape", "circle") as any }) });
        case "barnDoor":
            return new Reveal({ duration, easing, pattern: Mask.barnDoor({ axis: stringProp(props, "axis", "horizontal") as any, feather: numberProp(props, "feather", 12) }) });
        case "clock":
            return new Reveal({ duration, easing, pattern: Mask.clock({ center: stringProp(props, "center", "50% 50%"), from: numberProp(props, "from", 0), feather: numberProp(props, "feather", 24), direction: stringProp(props, "direction", "clockwise") as any }) });
        case "fan":
            return new Reveal({ duration, easing, pattern: Mask.fan({ blades: numberProp(props, "blades", 4), center: stringProp(props, "center", "50% 50%"), from: numberProp(props, "from", 0), feather: numberProp(props, "feather", 10) }) });
        case "dots":
            return new Reveal({ duration, easing, pattern: Mask.dots({ rows: numberProp(props, "rows", 6), cols: numberProp(props, "cols", 10), feather: numberProp(props, "feather", 20), stagger: numberProp(props, "stagger", 0) }) });
        case "blurDissolve":
            return new BlurDissolve({ duration, blur: numberProp(props, "blur", 16), easing });
        case "throughColor":
            return new ThroughColor({
                duration,
                easing,
                color: stringProp(props, "color", "#000"),
                // Absent leaves the engine's own 30%-of-the-run default in place, which is what a row
                // that has never been given a hold has always played.
                ...(transition.holdMs === undefined ? {} : { holdMs: Math.max(0, transition.holdMs) }),
                ...throughColorPattern(props),
                ...throughColorUncover(props),
            });
        case "exposure":
            // Stops, not a multiplier: the gain is `2 ** ev`, so a linear-looking slider stays
            // perceptually even. Capped at 12 EV (a gain of 4096) because past the point where
            // every channel has clipped the extra stops buy nothing but a longer white hold.
            //
            // `lift` is clamped for the same reason `darkness` is: it lands inside a CSS
            // `brightness()`, and one out-of-range value makes the browser drop the whole filter
            // declaration - the transition would go silently inert rather than saturate.
            return new Exposure({
                duration,
                easing,
                ev: Math.min(12, Math.max(0, numberProp(props, "ev", 4.6))),
                lift: Math.min(1, Math.max(0, numberProp(props, "lift", 0.04))),
                holdMs: Math.max(0, transition.holdMs ?? 0),
            });
        case "ruleReveal": {
            // The only transition that reads an asset, which is why this factory is async. A rule
            // with no picture is a row the author has not finished: reported, and played as a cut,
            // rather than guessed at with some other engine that would look deliberate.
            if (!transition.ruleAssetId) {
                diagnostic(ctx, "warning", blockId, say("story.compile.transform.ruleNoImage"));
                return undefined;
            }
            const rule = await resolveAsset(ctx, transition.ruleAssetId, "image", blockId);
            if (!rule) {
                return undefined;
            }
            return new RuleReveal({
                duration,
                easing,
                rule,
                // Percent on the way in, like every other feather this file writes, and a fraction
                // on the way out because that is what the engine's tonal range is measured in.
                feather: numberProp(props, "feather", 12) / 100,
                inverted: props.inverted === true,
            });
        }
        case "darkness":
            // The incoming image is swapped in at `from` darkness and lifted to `to` - so the default
            // pair (1 → 0) reads as "the new frame emerges out of black". Clamped here because
            // `Darkness` does not clamp the way `Image.darken` does: darkness `d` renders as
            // `brightness(1 - d)`, so an out-of-range value emits invalid CSS that the browser drops
            // whole - the transition would silently become a no-op rather than saturate.
            return new Darkness({
                duration,
                easing,
                from: Math.min(1, Math.max(0, numberProp(props, "from", 1))),
                to: Math.min(1, Math.max(0, numberProp(props, "to", 0))),
                // Held at `from`, where the image swap happens - the window the swap hides in, which
                // is the same thing the other two transitions call a hold.
                holdMs: Math.max(0, transition.holdMs ?? 0),
            });
        case "custom":
            // The union's escape hatch: a transition that is nothing but its `props`, with no engine
            // behind it to build. Nothing in Studio writes one and no script can name one, but a
            // document is free to carry one, so it is routed here by hand rather than left to the
            // `default` below. It has to be: it is a member of the union, so leaving it to `default`
            // would narrow `kind` to `"custom"` there instead of `never`, and the exhaustiveness
            // check below could not be written at all.
            return reportUnplayableTransition(ctx, blockId, "custom");
        default: {
            // Exhaustiveness gate, and the reason this `default` is not just a runtime fallback.
            // Every member of `StoryTransitionRef["kind"]` is either built above or routed by the
            // `custom` case, so `kind` is `never` by the time it reaches here and this assignment
            // fails to compile the moment a kind is added to the union without a branch. Adding a
            // transition kind touches eleven places across the engine and Studio and this one had
            // no compile-time guard at all; a forgotten branch used to reach an author as a console
            // line nobody reads.
            //
            // The runtime path is still live, and is the only thing that reaches it: a `kind` the
            // union does not contain - a document written by a newer Studio, or one carrying a kind
            // that has since been retired. `unknownKind` holds that stored string.
            const unknownKind: never = transition.kind;
            return reportUnplayableTransition(ctx, blockId, unknownKind);
        }
    }
}

/**
 * Report a transition this build cannot play, and play the change as a cut.
 *
 * `error`, by the rule {@link diagnostic} states: the row names a transition, this compile can prove
 * it holds none by that name, and the part of the row that name governs does not happen - the change
 * still lands, but instantly, with nothing on stage saying why. That is the same shape as a Story
 * Motion the project no longer holds, which is already an error. It is not a row left unfinished
 * (the author picked something) and not state from outside this compile (the kind is right there in
 * the document), so neither warning clause fits.
 *
 * `story/transition-unavailable` is the half of this that refuses a build; this half is what an author
 * sees while writing.
 */
function reportUnplayableTransition(ctx: SceneCompileContext, blockId: string, kind: string): undefined {
    diagnostic(ctx, "error", blockId, say("story.compile.transform.transitionUnavailable", { kind }));
    return undefined;
}

/**
 * Map a stored `throughColor` pattern prop to the native `ThroughColor` `pattern`/`inverted` pair.
 *
 * The geometries are the {@link Mask} catalogue, the same one `Reveal` draws its kinds from - the
 * colour covers through a shape, and there is no shape it can cover through that a direct cut cannot
 * reveal through. Offering four of the seven made "cover the frame with a clock" unreachable while
 * "cut to the new frame with a clock" was one menu item away.
 *
 * `inverted` defaults to `true` for the iris and `false` for the rest, which is the orientation each
 * is asked for: an iris that closes rim-in is the classic iris-to-black, while a wipe or a clock
 * covering in reverse is the exception. A row that states `inverted` gets what it states.
 */
function throughColorPattern(props: Record<string, StoryLiteralValue>): { pattern?: MaskPattern; inverted?: boolean } {
    const kind = stringProp(props, "pattern", "plain");
    const center = () => stringProp(props, "center", "50% 50%");
    const inverted = (fallback: boolean) => ({ inverted: props.inverted === undefined ? fallback : props.inverted === true });
    switch (kind) {
        case "linear":
            return { pattern: Mask.wipe({ direction: stringProp(props, "direction", "left") as any, feather: numberProp(props, "feather", 12) }), ...inverted(false) };
        case "blinds":
            return { pattern: Mask.blinds({ orientation: stringProp(props, "orientation", "horizontal") as any, slats: numberProp(props, "slats", 8), feather: numberProp(props, "feather", 0), stagger: numberProp(props, "stagger", 0) }), ...inverted(false) };
        case "iris":
            // Rim-in by default: the colour closes over the frame, which is the iris-to-black every
            // document written before this option existed was getting.
            return { pattern: Mask.iris({ center: center(), feather: numberProp(props, "feather", 12), shape: stringProp(props, "shape", "circle") as any }), ...inverted(true) };
        case "barnDoor":
            return { pattern: Mask.barnDoor({ axis: stringProp(props, "axis", "horizontal") as any, feather: numberProp(props, "feather", 12) }), ...inverted(false) };
        case "clock":
            return { pattern: Mask.clock({ center: center(), from: numberProp(props, "from", 0), feather: numberProp(props, "feather", 24), direction: stringProp(props, "direction", "clockwise") as any }), ...inverted(false) };
        case "fan":
            return { pattern: Mask.fan({ blades: numberProp(props, "blades", 4), center: center(), from: numberProp(props, "from", 0), feather: numberProp(props, "feather", 10) }), ...inverted(false) };
        case "dots":
            return { pattern: Mask.dots({ rows: numberProp(props, "rows", 6), cols: numberProp(props, "cols", 10), feather: numberProp(props, "feather", 20), stagger: numberProp(props, "stagger", 0) }), ...inverted(false) };
        default:
            // "plain" → no pattern: the colour simply fades in and out (flash with no hold).
            return {};
    }
}

/**
 * How the colour comes back off the frame: `retreat` backs the pattern out the way it came,
 * `continue` keeps the edge travelling so the geometry passes through - a wipe exits out the far
 * side, a clock hand completes a second lap.
 *
 * Ignored by the engine without a pattern, and left unstated when the row says nothing, so a plain
 * fade's compiled options are unchanged.
 */
function throughColorUncover(props: Record<string, StoryLiteralValue>): { uncover?: "retreat" | "continue" } {
    const uncover = stringProp(props, "uncover", "retreat");
    return uncover === "continue" ? { uncover: "continue" } : {};
}

/**
 * Where a variable actually lives at runtime, resolved once at compile time.
 *
 * The two backings differ in more than their address. A `storable` slot is reached through the
 * `ScriptCtx` NLR hands every script and condition, so reads and writes are ordinary synchronous
 * calls inside the running game. A `host` slot is the app-level persistence bridge shared with UI
 * blueprints: reads come synchronously off its snapshot, writes are fire-and-forget async - which is
 * what lets a persistent variable be read inside an expression without making the row latent.
 */
type StoryVariableSlot =
    | { kind: "storable"; namespace: string; key: string }
    | { kind: "host"; key: string };

/**
 * Resolve a variable reference to its runtime slot, or emit a diagnostic and return null.
 *
 * The namespace is read off the live `Persistent` via `DevTools.getNamespaceName` rather than
 * reconstructed from NLR's prefix convention - the prefix is an implementation detail of the engine
 * and would silently desynchronize on an engine bump, whereas an accessor that disappears breaks the
 * build.
 */
function resolveVariableSlot(ctx: SceneCompileContext, ref: StoryVariableRef, blockId: string): StoryVariableSlot | null {
    if (ref.scope === "scene") {
        const def = ctx.sceneVariables[ref.variableId];
        if (!def) {
            diagnostic(ctx, "error", blockId, say("story.compile.variable.sceneMissingAssignment"));
            return null;
        }
        return { kind: "storable", namespace: DevTools.getNamespaceName(ctx.nlrScene.local), key: def.storageKey };
    }
    if (ref.scope === "saved") {
        const def = ctx.savedVariables[ref.variableId];
        if (!def) {
            diagnostic(ctx, "error", blockId, say("story.compile.variable.savedMissingAssignment"));
            return null;
        }
        return { kind: "storable", namespace: DevTools.getNamespaceName(ctx.savedPersistent), key: def.storageKey };
    }
    // Existence is checked before host availability: an undeclared persistent variable is a fault the
    // author must fix regardless of whether Dev Mode host persistence is up (same diagnostic
    // as a missing scene/saved variable).
    if (!ctx.persistentKeys.has(ref.variableId)) {
        diagnostic(ctx, "error", blockId, say("story.compile.variable.persistentMissingAssignment"));
        return null;
    }
    if (!ctx.persistence) {
        diagnostic(ctx, "warning", blockId, say("story.compile.variable.persistenceUnavailableAssignment"));
        return null;
    }
    return { kind: "host", key: ref.variableId };
}

/**
 * Build the environment an expression evaluates against, with everything it reaches outside its own
 * tree resolved up front: every referenced variable's slot, and every blueprint it calls.
 *
 * Returns null when any of them fails to resolve. That is the whole doctrine of this function - an
 * expression that silently treated a deleted variable as `0`, or a deleted blueprint as `null`, would
 * produce a plausible wrong number, which is worse than not running at all.
 *
 * The visited capability needs no resolution pass: the record is addressed by the very ids the
 * `visited` node carries, so there is nothing that can fail to bind. An id naming a scene the author
 * has since deleted simply never appears in the record, which is exactly "not visited".
 */
function buildExpressionEnv(
    ctx: SceneCompileContext,
    expr: StoryExpr,
    blockId: string,
): ((scriptCtx: ScriptCtx) => StoryExpressionEnv) | null {
    const slots = new Map<string, StoryVariableSlot>();
    for (const ref of collectStoryExpressionVariables(expr)) {
        const slot = resolveVariableSlot(ctx, ref, blockId);
        if (!slot) {
            return null;
        }
        slots.set(storyVariableRefKey(ref), slot);
    }

    // One compile input per callee, built here rather than per evaluation: `buildStoryActionScriptInput`
    // is pure assembly, but doing it inside the lambda would rebuild it on every branch test and every
    // dialogue repaint.
    const invocations = new Map<string, CompileStoryActionScriptInput>();
    for (const call of collectStoryExpressionInvocations(expr)) {
        if (!ctx.blueprintDocument) {
            diagnostic(ctx, "warning", blockId, say("story.compile.expression.callNeedsBlueprints", { name: call.name }));
            return null;
        }
        invocations.set(
            call.blueprintId,
            buildStoryActionScriptInput(ctx, call.blueprintId, message => diagnostic(ctx, "warning", blockId, message)),
        );
    }

    const persistence = ctx.persistence;
    // Resolved once at compile time like `savedNamespaceName`: the accessor is what keeps this in step
    // with the engine's own prefix convention instead of reconstructing it (see `storyVisited.ts`).
    const visitedNamespace = DevTools.getNamespaceName(ctx.visitedPersistent);

    return (scriptCtx: ScriptCtx) => ({
        read: ref => {
            const slot = slots.get(storyVariableRefKey(ref));
            if (!slot) {
                return undefined;
            }
            if (slot.kind === "host") {
                // A declared variable nothing has stored reads as its default - the host's answer.
                return persistence?.get(slot.key) as StoryLiteralValue | undefined;
            }
            return scriptCtx.storable.getNamespace(slot.namespace).get(slot.key) as StoryLiteralValue | undefined;
        },
        // Read live off the storable on every test, not captured: a `repeat until picked(…)` and a
        // choice option's `hiddenWhen` both have to see the record as it stands now.
        visited: ref => isStoryVisited(
            scriptCtx.storable,
            visitedNamespace,
            ref.kind === "scene" ? STORY_VISITED_SCENES_KEY : STORY_VISITED_OPTIONS_KEY,
            storyVisitedRefId(ref),
        ),
        invoke: blueprintId => {
            const input = invocations.get(blueprintId);
            // Unreachable: every callee in the tree was collected above or this function returned
            // null. Answering `undefined` rather than throwing keeps that true even if it stops being.
            return input
                ? evaluateStoryActionBlueprintValueSync(input, scriptCtx) as StoryLiteralValue | undefined
                : undefined;
        },
    });
}

function setVariable(
    ctx: SceneCompileContext,
    target: StoryVariableRef,
    value: StoryLiteralValue,
    blockId: string,
    expression?: StoryExpression,
): NlrStatement | null {
    if (expression) {
        return setVariableFromExpression(ctx, target, expression, blockId);
    }
    if (target.scope === "scene") {
        const def = ctx.sceneVariables[target.variableId];
        if (!def) {
            diagnostic(ctx, "error", blockId, say("story.compile.variable.sceneMissingAssignment"));
            return null;
        }
        return ctx.nlrScene.local.set(def.storageKey, value as any);
    }
    if (target.scope === "saved") {
        const def = ctx.savedVariables[target.variableId];
        if (!def) {
            diagnostic(ctx, "error", blockId, say("story.compile.variable.savedMissingAssignment"));
            return null;
        }
        return ctx.savedPersistent.set(def.storageKey, value as any);
    }
    // Persistent (app-level, host-managed, shared with UI blueprints). Existence is checked first, so
    // an undeclared persistent target faults regardless of host availability.
    if (!ctx.persistentKeys.has(target.variableId)) {
        diagnostic(ctx, "error", blockId, say("story.compile.variable.persistentMissingAssignment"));
        return null;
    }
    const persistence = ctx.persistence;
    if (!persistence) {
        diagnostic(ctx, "warning", blockId, say("story.compile.variable.persistenceUnavailableAssignment"));
        return null;
    }
    const storageKey = target.variableId;
    return Script.execute(() => {
        void persistence.set(storageKey, value);
    });
}

/**
 * `/set gold gold + 1` - one `Script` that reads its operands and writes the result.
 *
 * A single script for all three scopes, rather than routing through each backing's own chainable
 * `set`, because an expression's reads and its write need not share a scope: `/set gold saved.bonus +
 * 1` reads one namespace and writes another. Doing it in one script also makes the whole assignment
 * atomic with respect to the action queue, so a read can never observe a half-applied earlier row.
 */
function setVariableFromExpression(
    ctx: SceneCompileContext,
    target: StoryVariableRef,
    expression: StoryExpression,
    blockId: string,
): NlrStatement | null {
    if (!isStoryExpressionEvaluable(expression.ast)) {
        diagnostic(ctx, "warning", blockId, say("story.compile.expression.assignmentUnresolved", { expression: expression.source }));
        return null;
    }
    const envFor = buildExpressionEnv(ctx, expression.ast, blockId);
    const slot = resolveVariableSlot(ctx, target, blockId);
    if (!envFor || !slot) {
        return null;
    }
    const persistence = ctx.persistence;

    return Script.execute(scriptCtx => {
        const result = evaluateStoryExpression(expression.ast, envFor(scriptCtx));
        if (slot.kind === "host") {
            void persistence?.set(slot.key, result);
            return;
        }
        scriptCtx.storable.getNamespace(slot.namespace).set(slot.key, result as any);
    });
}

function conditionToLambda(ctx: SceneCompileContext, condition: StoryConditionRef | undefined, blockId: string): NlrCondition | undefined {
    if (!condition) {
        return undefined;
    }
    if (condition.kind === "expression") {
        const { expression } = condition;
        if (!isStoryExpressionEvaluable(expression.ast)) {
            diagnostic(ctx, "warning", blockId, say("story.compile.expression.conditionUnresolved", { expression: expression.source }));
            return falseCondition;
        }
        const envFor = buildExpressionEnv(ctx, expression.ast, blockId);
        if (!envFor) {
            return falseCondition;
        }
        // Re-read on every test, like the blueprint condition beside it: a branch inside a loop must
        // see the value as it stands now, not as it stood when the scene compiled.
        return (scriptCtx: ScriptCtx) => isTruthy(evaluateStoryExpression(expression.ast, envFor(scriptCtx)));
    }
    if (condition.kind === "blueprint") {
        if (!ctx.blueprintDocument) {
            diagnostic(ctx, "warning", blockId, say("story.compile.blueprint.conditionNeedsBlueprints"));
            return falseCondition;
        }
        // The condition blueprint's "On Call" graph is synchronous (async nodes disallowed while
        // authoring), so its boolean Return Value can be evaluated inline every time the branch is
        // tested. NLR hands the condition lambda a ScriptCtx (LambdaHandler), the same ctx the inline
        // interpolation words receive.
        const input = buildStoryActionScriptInput(ctx, condition.blueprintId, message => diagnostic(ctx, "warning", blockId, message));
        return (scriptCtx: ScriptCtx) => {
            try {
                return Boolean(evaluateStoryActionBlueprintValueSync(input, scriptCtx));
            } catch {
                return false;
            }
        };
    }
    const target = condition.target;
    if (target.scope === "persistent") {
        if (!ctx.persistentKeys.has(target.variableId)) {
            diagnostic(ctx, "error", blockId, say("story.compile.variable.persistentMissingCondition"));
            return falseCondition;
        }
        return persistentCondition(ctx, target.variableId, condition.operator, condition.value);
    }
    let persistent: Persistent<any>;
    let storageKey: string;
    if (target.scope === "scene") {
        const def = ctx.sceneVariables[target.variableId];
        if (!def) {
            diagnostic(ctx, "error", blockId, say("story.compile.variable.sceneMissingCondition"));
            return falseCondition;
        }
        persistent = ctx.nlrScene.local as Persistent<any>;
        storageKey = def.storageKey;
    } else {
        const def = ctx.savedVariables[target.variableId];
        if (!def) {
            diagnostic(ctx, "error", blockId, say("story.compile.variable.savedMissingCondition"));
            return falseCondition;
        }
        persistent = ctx.savedPersistent as Persistent<any>;
        storageKey = def.storageKey;
    }
    switch (condition.operator) {
        case "isTrue":
            return persistent.isTrue(storageKey);
        case "isFalse":
            return persistent.isFalse(storageKey);
        case "equals":
            return persistent.equals(storageKey, condition.value as any);
        case "notEquals":
            return persistent.notEquals(storageKey, condition.value as any);
        case "greaterThan":
        case "greaterOrEqual":
        case "lessThan":
        case "lessOrEqual": {
            // `evaluate` rather than a dedicated Persistent method: the engine has none for ordering,
            // and routing the four through the expression evaluator's own rule is what keeps a
            // dropdown threshold and a typed `gold >= 100` from disagreeing on the same values.
            const operator = condition.operator;
            const target = condition.value as StoryLiteralValue | undefined;
            return persistent.evaluate(storageKey, (current: any) =>
                compareStoryCondition(operator, current as StoryLiteralValue | undefined, target));
        }
        case "exists":
            return persistent.isNotNull(storageKey);
        default:
            return falseCondition;
    }
}


/** App-level persistent condition: a runtime closure reading the shared host snapshot. */
function persistentCondition(
    ctx: SceneCompileContext,
    storageKey: string,
    operator: Extract<StoryConditionRef, { kind: "variable" }>["operator"],
    value: StoryLiteralValue | undefined,
): NlrCondition {
    const persistence = ctx.persistence;
    if (!persistence) {
        return falseCondition;
    }
    // Structural equality (`strictEquals`), the same rule `/if` expressions use — so a json/array
    // persistent variable compares by shape, not by reference identity, matching scene/saved conditions
    // which go through NLR's `persistent.equals()`. The undefined guard keeps the old
    // "both absent" behaviour: a not-yet-stored, default-less variable equals only an undefined target.
    const equals = (a: StoryLiteralValue | undefined, b: StoryLiteralValue | undefined): boolean =>
        a === undefined || b === undefined ? a === b : strictEquals(a, b);
    return () => {
        // A declared variable nothing has stored tests against its default - the host's answer.
        const current = persistence.get(storageKey) as StoryLiteralValue | undefined;
        switch (operator) {
            case "isTrue":
                return current === true;
            case "isFalse":
                return current === false;
            case "equals":
                return equals(current, value);
            case "notEquals":
                return !equals(current, value);
            case "greaterThan":
            case "greaterOrEqual":
            case "lessThan":
            case "lessOrEqual":
                return compareStoryCondition(operator, current, value);
            case "exists":
                return current !== null && current !== undefined;
            default:
                return false;
        }
    };
}

function falseCondition(): boolean {
    return false;
}

/**
 * The single image a `preset` character's pose selection resolves to.
 *
 * Null when the pose names nothing — deliberately, and unlike the model this replaced, which fell
 * back to any image the character happened to own and so made a missing differential look like a
 * working one. Callers turn null into a diagnostic.
 *
 * A layered character has no single image; see {@link resolveCharacterLayeredSrc}.
 */
async function resolveCharacterImageUrl(
    ctx: SceneCompileContext,
    characterId: string | undefined,
    pose: string | undefined,
    blockId: string,
): Promise<string | null> {
    if (!characterId) {
        return null;
    }
    const appearance = ctx.characterSummaries.get(characterId)?.appearance;
    const entry = resolvePoseEntry(appearance, pose);
    if (entry?.sequence) {
        const frames = await Promise.all(entry.sequence.frameAssetIds.map(id => resolveAsset(ctx, id, "image", blockId)));
        if (frames.some(frame => !frame)) return null;
        const urls = frames as string[];
        for (const url of urls) ctx.nlrScene.preloadImage(url);
        const data = { id: `${characterId}:${entry.id}`, frames: urls, fps: entry.sequence.fps, loop: entry.sequence.loop };
        return `${urls[0]}#nls-sequence=${encodeURIComponent(JSON.stringify(data))}`;
    }
    return entry?.assetId
        ? resolveAsset(ctx, entry.assetId, "image", blockId, {
            variants: entry.assetVariants,
            owner: poseOwner(ctx, characterId, entry),
        })
        : null;
}

/**
 * A layered character's stack as the engine's `src`, or null when the character is not layered (or
 * has no layer that draws anything).
 *
 * Every layer bound to an axis becomes a variants map keyed by tag id. The engine identifies a tag
 * group by its tag *set*, so all the layers on one axis collapse onto that axis's single group —
 * which is exactly what makes one `char(["angry"])` move the brows and the mouth together, and why
 * the appearance model keeps each bound layer's option map complete.
 *
 * `tags` is the selection the stack opens on. A row leaves it out and gets the character's declared
 * default look; the snapshot pre-pose passes the selection accumulated up to the launch row, because
 * an Image's src shape is fixed in its constructor and so is the appearance it starts in.
 */
async function resolveCharacterLayeredSrc(
    ctx: SceneCompileContext,
    characterId: string | undefined,
    blockId: string,
    tags?: StoryCharacterTagSelection,
): Promise<{ layers: (string | null | Record<string, string | null>)[]; defaults: string[] } | null> {
    const appearance = characterId ? ctx.characterSummaries.get(characterId)?.appearance : undefined;
    if (appearance?.kind !== "layered") {
        return null;
    }

    const layers: (string | null | Record<string, string | null>)[] = [];
    for (const layer of appearance.layers) {
        if (layer.hidden) continue;
        if (!layer.axisId) {
            const url = layer.assetId
                ? await resolveAsset(ctx, layer.assetId, "image", blockId, {
                    variants: layer.assetVariants,
                    owner: say("story.compile.owner.layer", {
                        character: characterNameById(ctx, characterId),
                        layer: objectLabel(layer.name),
                    }),
                })
                : null;
            if (url) {
                layers.push(url);
            }
            continue;
        }
        const axis = appearance.axes.find(candidate => candidate.id === layer.axisId);
        if (!axis || axis.tags.length === 0) continue;
        const variants: Record<string, string | null> = {};
        for (const tag of axis.tags) {
            const assetId = layer.options?.[tag.id] ?? null;
            variants[tag.id] = assetId
                ? await resolveAsset(ctx, assetId, "image", blockId, {
                    variants: layer.assetVariants,
                    owner: say("story.compile.owner.layerTag", {
                        character: characterNameById(ctx, characterId),
                        layer: objectLabel(layer.name),
                        tag: objectLabel(tag.name),
                    }),
                })
                : null;
        }
        layers.push(variants);
    }
    if (layers.length === 0) {
        return null;
    }

    // A default naming a group no layer emitted is a tag the engine has never heard of, and it
    // rejects the whole image for it.
    const emitted = new Set(
        layers.flatMap(layer => (typeof layer === "object" && layer !== null ? Object.keys(layer) : [])),
    );
    const defaults = Object.values(resolveTagSelection(appearance, tags)).filter(tagId => emitted.has(tagId));
    return { layers, defaults };
}

/**
 * Everything the dialog-avatar resolver can possibly answer with, resolved to URLs up front.
 *
 * The resolver runs inside the dialog's own render and cannot await anything, so nothing may be
 * resolved lazily. Resolving it all here is also what makes the avatars preloadable — see
 * {@link bindCharacterPortrait}.
 */
type CompiledCharacterAvatars = {
    /** Avatar key → avatar image URL. */
    byKey: Map<string, string>;
    /** Pose sprite URL → pose id: how a preset character's current differential is read back. */
    poseByUrl: Map<string, string>;
    /** Shown when no differential resolves an avatar (off-stage, or nothing baked for this look). */
    fallback: string | null;
    /**
     * Shown while the character speaks with no portrait on stage: the profile's default avatar, or
     * when it has none, her default look's - the picture the backlog and `Get Character` show for the
     * same line ({@link resolveDefaultCharacterAvatarAssetId}). The box used to fall to the profile
     * field alone, and stay empty for every character who only ever had baked avatars.
     */
    offStage: string | null;
};

async function compileCharacterAvatars(
    ctx: SceneCompileContext,
    summary: DevModeCharacterSummary,
): Promise<CompiledCharacterAvatars> {
    // Not a block id: avatar assets belong to the character, not to any one row. Diagnostics about
    // them should point at the character, and `resolveSnapshotImageSource` already sets the
    // precedent of passing a non-block label here.
    const blockId = `avatar:${summary.id}`;
    const avatarOwner = say("story.compile.owner.avatar", { character: characterNameById(ctx, summary.id) });
    const byKey = new Map<string, string>();
    const poseByUrl = new Map<string, string>();

    // Only keys with an entry are worth resolving: a key with neither a bake nor an override
    // resolves to the character default, which `fallback` already holds.
    // A puppet carries no avatar table: it has no differentials to key one on (see
    // `bindPuppetAvatar`, which sets the character-level default instead).
    const avatarTable = summary.appearance.kind === "puppet" ? undefined : summary.appearance.avatars;
    // Concurrently, and this is the one place in the compile where that is worth doing: a baked
    // avatar is a derived project file rather than a library asset, so it is the one kind of id a
    // host cannot resolve ahead of time - and a character with a few differentials has hundreds of
    // keys, each of which was a full round trip to whatever answers for the host before the next
    // was sent. The keys are independent and both maps below are keyed by this loop's own values,
    // so the only thing the order decided was how long it took.
    const avatarKeys = Object.keys(avatarTable ?? {});
    const avatarUrls = await Promise.all(avatarKeys.map(async key => {
        const reference = resolveCharacterAvatarReference(summary, key);
        const url = reference
            ? await resolveAsset(ctx, reference.assetId, "image", blockId, {
                variants: reference.assetVariants,
                owner: avatarOwner,
            })
            : null;
        return {
            key,
            assetId: reference ? resolvedAssetReferenceId(ctx, reference) : null,
            url,
        };
    }));
    for (const { key, assetId, url } of avatarUrls) {
        if (url && assetId) {
            byKey.set(key, url);
            ctx.avatarAssetIdByUrl.set(url, assetId);
        }
    }

    if (summary.appearance.kind === "preset") {
        for (const pose of summary.appearance.poses) {
            const url = pose.sequence
                ? await resolveCharacterImageUrl(ctx, summary.id, pose.id, blockId)
                : pose.assetId
                ? await resolveAsset(ctx, pose.assetId, "image", blockId, {
                    variants: pose.assetVariants,
                    owner: poseOwner(ctx, summary.id, pose),
                })
                : null;
            // Two poses sharing one sprite are indistinguishable at runtime - the engine reports a
            // src, not a pose. First wins; their avatars would have to picture the same thing anyway.
            if (url && !poseByUrl.has(url)) {
                poseByUrl.set(url, pose.id);
            }
        }
    }

    const fallbackReference = summary.defaultAvatarAssetId
        ? {
            assetId: summary.defaultAvatarAssetId,
            ...(summary.assetVariants ? { assetVariants: summary.assetVariants } : {}),
        }
        : null;
    const fallback = fallbackReference
        ? await resolveAsset(ctx, fallbackReference.assetId, "image", blockId, {
            variants: fallbackReference.assetVariants,
            owner: avatarOwner,
        })
        : null;
    if (fallback && fallbackReference) {
        ctx.avatarAssetIdByUrl.set(fallback, resolvedAssetReferenceId(ctx, fallbackReference));
    }
    const defaultLookReference = fallback ? null : resolveDefaultCharacterAvatarReference(summary);
    const defaultLook = defaultLookReference
        ? await resolveAsset(ctx, defaultLookReference.assetId, "image", blockId, {
            variants: defaultLookReference.assetVariants,
            owner: avatarOwner,
        })
        : null;
    if (defaultLook && defaultLookReference) {
        ctx.avatarAssetIdByUrl.set(defaultLook, resolvedAssetReferenceId(ctx, defaultLookReference));
    }
    return { byKey, poseByUrl, fallback, offStage: fallback ?? defaultLook };
}

/**
 * Turn the engine's report of what the character is currently wearing into an avatar URL.
 *
 * The two kinds report differently, because they *are* different: a preset character has one src
 * and the engine hands back that URL; a layered one has no single src (`Image.getSrcURL` returns
 * null for it) and the engine hands back the active tags instead.
 */
function resolveCompiledAvatar(
    summary: DevModeCharacterSummary,
    avatars: CompiledCharacterAvatars,
    context: Pick<DialogAvatarResolverContext, "currentSrc" | "tags">,
): string | null {
    // No portrait on stage: the engine reports neither a src nor tags.
    if (!context.currentSrc && !(context.tags?.length)) {
        return avatars.offStage;
    }
    const key = summary.appearance.kind === "layered"
        ? characterAvatarKeyFromTags(summary.appearance, context.tags)
        : context.currentSrc
            ? avatars.poseByUrl.get(context.currentSrc) ?? null
            : null;
    return (key ? avatars.byKey.get(key) : undefined) ?? avatars.fallback;
}

/**
 * Register a character's stage sprite as an NLR portrait and install its dialog-avatar resolver.
 *
 * This is the whole of "which differential is the speaker wearing right now". The engine finds the
 * character's topmost *visible* portrait and hands the resolver that image's live state, so the
 * answer survives undo, load and skip — which a Studio-side mirror of the story's rows would not,
 * for exactly the reasons the Is Speaking plan documented about `onCharacterPrompt`.
 *
 * A character with no summary (an unnamed temp speaker) is skipped: it has no appearance to key an
 * avatar on, and `getCharacter` hands those a name-keyed instance that outlives no differential.
 */
async function bindCharacterPortrait(
    ctx: SceneCompileContext,
    characterId: string | undefined,
    image: Image,
): Promise<void> {
    const summary = characterId ? ctx.characterSummaries.get(characterId) : undefined;
    if (!summary) {
        return;
    }
    const bound = ctx.boundPortraits ?? (ctx.boundPortraits = new WeakSet());
    if (bound.has(image)) {
        return;
    }
    bound.add(image);

    const cache = ctx.characterAvatars ?? (ctx.characterAvatars = new Map());
    let avatars = cache.get(summary.id);
    if (!avatars) {
        avatars = await compileCharacterAvatars(ctx, summary);
        cache.set(summary.id, avatars);
    }
    const resolved = avatars;

    const character = getCharacter(ctx, summary.id);
    character.addPortrait(image);
    character.setAvatar(context => resolveCompiledAvatar(summary, resolved, context));
    // Claim the character so the off-stage fallback pass leaves this resolver alone. It must: the
    // resolver reads the engine's *live* Image (`currentSrc` / `tags`), which is what keeps the
    // avatar right through undo, load and skip, and a flat url would freeze it at compile time.
    ctx.avatarBoundCharacterIds.add(summary.id);

    // Deliberately NOT registered with `ctx.nlrScene.preloadImage`. That warms `ImageCacheManager`,
    // which stores a base64 re-encoding and decodes *that*, reachable only through
    // `cacheManager.get(url)` — which the engine's `<Image>` uses but its `<Avatar>` does not, and
    // a Studio Image widget certainly does not. Registering avatars there would buy a fetch, a
    // base64 blowup, a decode and a retained full-resolution bitmap that every consumer then
    // ignores. The warm that actually helps is keyed to the URL the widget renders and lives in
    // `characterAvatarAssets.warmAvatarDecode`, run when the session mounts this compile's table.
}

/**
 * Give every character that spoke but never stood on stage the dialog avatar its profile declares.
 *
 * `defaultAvatarAssetId` is documented as "shown when no differential resolves one — the character is
 * speaking from off-stage". That promise was only ever kept for characters who *had* been on stage:
 * the resolver holding the fallback is installed by {@link bindCharacterPortrait}, which only stage
 * rows call, so a preset or layered character who talks from off-stage for a whole scene got no
 * resolver and therefore no avatar at all — while a puppet, which never stages, got one
 * unconditionally ({@link bindPuppetAvatar}). Two paths, opposite answers to the same question.
 *
 * This closes it from the other end, and only from the other end: it runs after everything is
 * compiled and skips every character already claimed, so a staged character keeps the resolver that
 * reads the live `Image`. Studio never mirrors story state — it only fills in the case where there is
 * no story state to read.
 */
async function bindOffstageDefaultAvatars(params: {
    characters: Map<string, Character>;
    characterSummaries: Map<string, DevModeCharacterSummary>;
    avatarBoundCharacterIds: Set<string>;
    avatarAssetIdByUrl: Map<string, string>;
    resolveAssetUrl: Required<CompileInput>["resolveAssetUrl"];
    assetUrlCache: AssetUrlCache;
    diagnostics: NlrStoryCompileDiagnostic[];
    localization?: SceneLocalizationResolver;
}): Promise<void> {
    for (const [key, character] of params.characters) {
        // Temp speakers are keyed `name:<name>` and have no profile behind them; `UNKNOWN_CHARACTER_ID`
        // resolves to no summary either. Both fall out here.
        const summary = params.characterSummaries.get(key);
        // The profile's avatar, or her default look's when it has none: the picture the backlog and
        // `Get Character` show for the same line.
        const reference = resolveOffStageCharacterAvatarReference(summary);
        if (!summary || !reference || params.avatarBoundCharacterIds.has(summary.id)) {
            continue;
        }
        params.avatarBoundCharacterIds.add(summary.id);
        const assetId = resolvedAssetReferenceIdFromLocalization(params.localization, reference);
        const url = await resolveAssetUrlCached({
            assetId,
            assetType: "image",
            blockId: `avatar:${summary.id}`,
            resolveAssetUrl: params.resolveAssetUrl,
            assetUrlCache: params.assetUrlCache,
            diagnostics: params.diagnostics,
            owner: say("story.compile.owner.avatar", {
                character: authoredNameOrNull(summary.name) ?? say("story.compile.unnamedCharacter"),
            }),
        });
        if (url) {
            params.avatarAssetIdByUrl.set(url, assetId);
            character.setAvatar(url);
        }
    }
}

function resolvedAssetReferenceId(
    ctx: Pick<SceneCompileContext, "localization">,
    reference: { assetId: string; assetVariants?: StoryAssetVariants },
): string {
    return resolvedAssetReferenceIdFromLocalization(ctx.localization, reference);
}

function resolvedAssetReferenceIdFromLocalization(
    localization: SceneLocalizationResolver | undefined,
    reference: { assetId: string; assetVariants?: StoryAssetVariants },
): string {
    if (!reference.assetVariants) {
        return reference.assetId;
    }
    return localization?.variant(reference.assetVariants, reference.assetId)
        ?? Object.values(reference.assetVariants[reference.assetId] ?? {})[0]
        ?? reference.assetId;
}

/**
 * The asset a row means, following a materialised set reference when the row carries one.
 *
 * The single point where a set stops being a set. Everything downstream - the URL, the cache entry,
 * the preload registration - sees an ordinary asset id, which is why nothing else in this compiler
 * had to learn what a set is.
 *
 * **Resolution happens here, before the URL, and therefore before the preload sweep that runs on
 * the URLs this compile produced.** Deferring it to the moment the action runs would leave the
 * preloader warming either nothing or the wrong language's file, and the player would watch a frame
 * of blank stage while the right one loaded.
 */
function resolveSetReference(ctx: SceneCompileContext, assetId: string, blockId: string): string {
    // The row's own map, and the scene's for the two fields that belong to no row (its opening
    // background and its music). One lookup order, so a scene-level reference resolves by the same
    // rule as a row's.
    return resolveVariantReference({
        variants: ctx.scene.blocks?.[blockId]?.assetVariants ?? ctx.scene.assetVariants,
        assetId,
        blockId,
        localization: ctx.localization,
        diagnostics: ctx.diagnostics,
    });
}

/**
 * The same reading for a scene's own fields, which have no row and therefore no context.
 *
 * Split out rather than duplicated: a second copy of "which member does this locale get" is a second
 * place for the scene's background and its rows to disagree about what language they are in.
 */
function resolveVariantReference(input: {
    variants: StoryAssetVariants | undefined;
    assetId: string;
    blockId: string;
    localization: SceneLocalizationResolver | undefined;
    diagnostics: NlrStoryCompileDiagnostic[];
}): string {
    const { variants, assetId, blockId, localization, diagnostics } = input;
    const map = variants?.[assetId];
    if (!map) {
        return assetId;
    }
    const resolved = localization?.variant(variants, assetId);
    if (resolved) {
        return resolved;
    }
    // A materialised story reached a compile with no localization to resolve it against - a host
    // wiring fault, not an authoring one, because assembly only writes these maps for a project that
    // has languages. Any member draws the scene; the diagnostic is what keeps it from being silent.
    const [fallback] = Object.values(map);
    if (fallback) {
        pushDiagnostic(
            diagnostics,
            "warning",
            blockId,
            say("story.compile.media.assetSetWithoutLanguage"),
        );
        return fallback;
    }
    return assetId;
}

/**
 * `variants` is for a reference that is not a row: a character's pose, layer or avatar carries its
 * own answer on the record that names the set, so the caller hands that map in rather than this
 * looking in the row and scene maps, which have nothing to say about it.
 */
async function resolveAsset(
    ctx: SceneCompileContext,
    assetId: string,
    assetType: StoryAssetKind,
    blockId: string,
    options?: {
        variants?: StoryAssetVariants;
        /** What holds the reference, for the failure sentence; see {@link resolveAssetUrlCached}. */
        owner?: string;
    },
): Promise<string | null> {
    const variants = options?.variants;
    const resolvedAssetId = variants
        ? resolveVariantReference({
            variants,
            assetId,
            blockId,
            localization: ctx.localization,
            diagnostics: ctx.diagnostics,
        })
        : resolveSetReference(ctx, assetId, blockId);
    const url = await resolveAssetUrlCached({
        assetId: resolvedAssetId,
        assetType,
        blockId,
        resolveAssetUrl: ctx.resolveAssetUrl,
        assetUrlCache: ctx.assetUrlCache,
        diagnostics: ctx.diagnostics,
        ...(options?.owner ? { owner: options.owner } : {}),
    });
    recordWarmedAsset(ctx, blockId, assetType, url, resolvedAssetId);
    return url;
}

/**
 * Note that a row asked for a piece of media, so the player can be told to have it ready.
 *
 * Here rather than at the twenty-odd call sites because this is the one place every scene-scoped
 * asset reference passes through, which is also the reason the warm order can be trusted: a
 * reference that skipped this would be one the player is never told about, and the row that shows it
 * would fetch on demand with nothing to say why.
 *
 * Fonts and puppet models are not recorded. Neither is shown by an element the player's image cache
 * knows about - a font is loaded by the document and a model by its own backend - so naming them in
 * a plan would ask the cache to hold something it cannot show.
 */
function recordWarmedAsset(
    ctx: SceneCompileContext,
    blockId: string,
    assetType: StoryAssetKind,
    url: string | null,
    assetId: string,
): void {
    const order = ctx.warmOrder;
    if (!order || !url) {
        return;
    }
    if (assetType !== "image" && assetType !== "video" && assetType !== "audio") {
        return;
    }
    const existing = order.byBlock[blockId];
    if (!existing) {
        order.blockOrder.push(blockId);
        order.byBlock[blockId] = [{type: assetType, url, ...(assetId ? { assetId } : {})}];
        const row = topLevelRowNumber(ctx.scene, blockId);
        if (row !== null) {
            order.rows[blockId] = row;
        }
        return;
    }
    if (!existing.some(resource => resource.url === url)) {
        existing.push({type: assetType, url, ...(assetId ? { assetId } : {})});
    }
}

/**
 * The row an author would open to find a block: its top-level row's 1-based position in the scene.
 *
 * The same numbering the story editor's own messages use for a row, so a runtime report and an
 * editor notification point at the same place. A block inside a branch is found through the row
 * that holds it; null when the block is not in the scene at all.
 */
function topLevelRowNumber(scene: StoryScene, blockId: string): number | null {
    let current = scene.blocks[blockId];
    const visited = new Set<string>();
    while (current?.parentId && !visited.has(current.id)) {
        visited.add(current.id);
        current = scene.blocks[current.parentId];
    }
    const index = current ? scene.rootBlockIds.indexOf(current.id) : -1;
    return index < 0 ? null : index + 1;
}

/**
 * Note what the stage will mount for an image the moment its scene is entered.
 *
 * Called where an image element is built, because the source it is built with is the one the engine
 * initialises at the top of the scene (see {@link SceneWarmOrder.onEntry}). A layered source mounts
 * each layer's default selection; a layer with no default among the tags mounts nothing.
 */
function recordEntryImage(
    ctx: SceneCompileContext,
    src: string | { layers: unknown[]; defaults: string[] } | undefined,
): void {
    const order = ctx.warmOrder;
    if (!order || !src) {
        return;
    }
    const urls: string[] = [];
    if (typeof src === "string") {
        urls.push(src);
    } else {
        const defaults = new Set(src.defaults);
        for (const layer of src.layers) {
            if (typeof layer === "string") {
                urls.push(layer);
            } else if (layer && typeof layer === "object") {
                for (const [tag, url] of Object.entries(layer as Record<string, string | null>)) {
                    if (url && defaults.has(tag)) {
                        urls.push(url);
                    }
                }
            }
        }
    }
    for (const url of urls) {
        // The placeholder an image is built with when it has no source yet is inline data, not
        // something a cache could hold.
        if (url.startsWith("data:") || order.onEntry.includes(url)) {
            continue;
        }
        order.onEntry.push(url);
    }
}

/**
 * Attach the clip a row built to the url the same row resolved.
 *
 * Separate from {@link recordWarmedAsset} because the two know different halves at different
 * moments: the url is known when the asset resolves, and the element only exists once the row has
 * decided what to build with it. A row that resolves a video url and builds nothing - a diagnostic
 * path, a reference audit - leaves the entry url-only, which is exactly what it is.
 */
function recordWarmedVideoElement(
    ctx: SceneCompileContext,
    blockId: string,
    url: string,
    video: Video,
): void {
    const resources = ctx.warmOrder?.byBlock[blockId];
    if (!resources) {
        return;
    }
    for (const resource of resources) {
        if (resource.type === "video" && resource.url === url && !resource.video) {
            resource.video = video;
            return;
        }
    }
}

/**
 * Every answer the host's resolver gave this compile, keyed `type:assetId`, and what has been said
 * about the ones that failed.
 *
 * A `Map` so the places that walk the answers (the warm order, the avatar inverse) read it as they
 * always did. The two extra fields are compile-wide for the same reason the answers are: a character's
 * pose is asked for by its avatar table and by every row that shows it, across every scene.
 */
class AssetUrlCache extends Map<string, string | null> {
    /** `[block, type:assetId, owner]` of each failure already reported - see {@link resolveAssetUrlCached}. */
    public readonly reported = new Set<string>();

    public constructor(
        /** The project's asset names, which is what tells "gone" from "unreadable"; see `CompileInput.assetNames`. */
        public readonly assetNames: Readonly<Record<string, string>> | undefined,
    ) {
        super();
    }
}

/**
 * A reference that did not resolve, as the sentence an author reads.
 *
 * Classified the way a widget's missing picture is (`classifyAssetFailure`), so a pose and an image
 * widget pointing at the same deleted asset are described alike - and never with the id asked for,
 * which for a missing asset names nothing. `owner` says what holds the reference: a pose of a named
 * character rather than "this row" wherever the compiler knows it.
 */
function describeStoryAssetFailure(
    requested: string,
    owner: string,
    assetNames: Readonly<Record<string, string>> | undefined,
): string {
    const { kind, assetName } = classifyAssetFailure({ requested, stage: "resolve" }, assetNames);
    switch (kind) {
        case "missing":
            return translate("story.compile.asset.missing", { owner });
        case "notAsset":
            return translate("story.compile.asset.notAsset", { owner });
        case "unreadable":
            return assetName
                ? translate("story.compile.asset.unreadableNamed", { owner, asset: assetName })
                : translate("story.compile.asset.unreadable", { owner });
    }
}

/**
 * The URL an asset reference resolves to, asked of the host once per compile.
 *
 * A failure is reported once for each place that needed the asset - each row, and each character's
 * avatar table - even when the answer came out of the cache. The row is where the author reads the
 * failure (the Issues panel puts it under that line), and a report tied to whichever row happened to
 * ask first would leave every later row that shows the same missing pose blank with nothing under it.
 */
async function resolveAssetUrlCached(input: {
    assetId: string;
    assetType: StoryAssetKind;
    blockId: string;
    resolveAssetUrl: Required<CompileInput>["resolveAssetUrl"];
    assetUrlCache: AssetUrlCache;
    diagnostics: NlrStoryCompileDiagnostic[];
    /** What holds the reference, as a `story.compile.owner.*` phrase. The row when absent. */
    owner?: string;
    /** Resolve without reporting a failure - for a reference this compile cannot place for the author. */
    silent?: boolean;
}): Promise<string | null> {
    const { assetId, assetType, blockId, resolveAssetUrl, assetUrlCache, diagnostics } = input;
    const cacheKey = `${assetType}:${assetId}`;
    let url: string | null;
    if (assetUrlCache.has(cacheKey)) {
        url = assetUrlCache.get(cacheKey) ?? null;
    } else {
        try {
            const resolved = await resolveAssetUrl(assetId, assetType);
            url = typeof resolved === "string" && resolved.trim() ? resolved : null;
        } catch {
            // The host's own reason ("Asset not found: <id>") is for its log; what the author is told
            // is classified from the reference itself, below.
            url = null;
        }
        assetUrlCache.set(cacheKey, url);
    }
    if (!url && !input.silent) {
        const owner = input.owner ?? translate("story.compile.owner.row");
        const reportKey = JSON.stringify([blockId, cacheKey, owner]);
        if (!assetUrlCache.reported.has(reportKey)) {
            assetUrlCache.reported.add(reportKey);
            pushDiagnostic(diagnostics, "warning", blockId, describeStoryAssetFailure(assetId, owner, assetUrlCache.assetNames));
        }
    }
    return url;
}

/**
 * Name a row's actions from the row, and hand back the statement the scene should run.
 *
 * Two passes, and the order between them is load-bearing. The first names what a row's statement
 * lists as its own actions - `studio:<story>:<scene>:<row>:…`, the ids every save written so far
 * carries - and it is left exactly as it has always run, because changing which actions it counts
 * would rename the ones after them and strand those saves. The second names everything the first
 * never reached (see {@link nameRowInternals}), and the statement that comes back is the one whose
 * actions those names are on.
 */
function recordStatement(
    ctx: SceneCompileContext,
    statement: NlrStatement,
    block: StoryBlock,
    textId?: string,
    audioAssetId?: string,
): NlrStatement {
    for (const action of statementToActions(statement)) {
        const staticId = stableActionId(ctx.document.id, ctx.scene.id, block.id, textId, ctx.nextActionIndex(block.id));
        setStableActionId(action, staticId);
        ctx.actionIdBindings.push({
            action,
            staticId,
            blockId: block.id,
            textId,
            ...(audioAssetId ? { audioAssetId } : {}),
        });
    }
    return nameRowInternals(ctx, statement, block.id, { bind: true });
}

/**
 * The second naming pass: every action a statement reaches that nothing has named yet, named after
 * the row it belongs to.
 *
 * Three kinds of action escaped {@link statementToActions}, and each left the engine to number it by
 * its place in a walk of the whole story - the same failure stable ids exist to end, because a save
 * resuming by `a-31` resumes on whatever is thirty-first today:
 *
 *  - **What a container builds when it is taken.** A menu, a condition and a script hand the engine
 *    a chain that becomes its action only when a scene or a branch takes it in (`fromChained`). A
 *    menu waits for the player, so a save written while one is open names it; the action after any
 *    of them is where a branch returns to, so a save written inside the branch names that too.
 *  - **What the engine builds inside a row.** A jump's leaving and arriving - unmounting the scene,
 *    mounting the next one, its transition - runs inside a group the row's statement holds, and
 *    several of those steps wait (for a fade, for the next scene's first frame), which is exactly
 *    when an autosave can land.
 *  - **What the compiler adds around rows** - an option's pick being recorded, a plugin's injection,
 *    a scene's opening bookkeeping - which no row's statement lists at all.
 *
 * So the statement is first turned into the actions the engine would have made of it (the same
 * `fromChained` call, made once, here), and then walked the way the engine walks: anything unnamed is
 * named `nl:action:<scene>:<row>:<type>:<n>` and looked inside; anything already named belongs to a
 * row that named it and is left alone, unless the caller asks for everything (a scene's last pass).
 * `<n>` counts that row's unnamed actions of that type, so an edit anywhere else cannot move it.
 *
 * Ids in this shape were all positional before this pass existed. Reading a save written then
 * depends on that (see `legacyActionIds.ts`), so nothing named here may ever take a `studio:` id.
 */
function nameRowInternals(
    ctx: SceneCompileContext,
    statement: NlrStatement,
    anchorBlockId: string | null,
    options: { bind?: boolean; reachInsideNamed?: boolean } = {},
): NlrStatement {
    const settled = constructStatement(statement);
    const seen = new Set<NlrAction>();
    const queue: { action: NlrAction; top: boolean }[] = statementToActions(settled).map(action => ({ action, top: true }));
    while (queue.length > 0) {
        const { action, top } = queue.shift()!;
        if (seen.has(action)) {
            continue;
        }
        seen.add(action);
        if (DevTools.getStaticId(action) == null) {
            const staticId = lateActionId(ctx, anchorBlockId, action.type);
            setStableActionId(action, staticId);
            if (options.bind && anchorBlockId) {
                // No text and no clip: those say which line or which recording an action IS, and an
                // action found inside a row is neither, whatever row it was found in.
                ctx.actionIdBindings.push({ action, staticId, blockId: anchorBlockId });
            }
        } else if (!top && !options.reachInsideNamed) {
            continue;
        }
        for (const next of actionsInside(ctx, action)) {
            if (!seen.has(next)) {
                queue.push({ action: next, top: false });
            }
        }
    }
    return settled;
}

/**
 * A scene's statements, with every action in them named - the call made last, on what is about to
 * become the scene's action list.
 *
 * Rows have named their own by now. What is left is what no row owns: the bookkeeping a scene runs
 * on entry (its visit being recorded, its local variables seeded, a row launch's stage being put in
 * place), which is named under the scene with an empty row. Unlike a row's pass this one looks
 * inside everything, named or not, so nothing a row's pass could not see is left to the engine.
 */
function nameSceneActions(ctx: SceneCompileContext, statements: NlrStatement[]): NlrStatement[] {
    // One entry per statement still, each now the actions it stands for: the scene takes either.
    const constructed = statements.map(statement => constructStatement(statement));
    nameRowInternals(ctx, constructed, null, { reachInsideNamed: true });
    return constructed;
}

/** The prefix every id {@link nameRowInternals} gives carries, and no other action id does. */
export const LATE_ACTION_ID_PREFIX = "nl:action:";

/**
 * `nl:action:<scene>:<row>:<engine action type>:<n>`, with `<row>` empty for what a scene runs before
 * its first row. Counted on the compile's own per-row counter under a key no row id can take, so a
 * row compiled twice (a row launch compiles its tail again) still gets ids nothing else has.
 */
function lateActionId(ctx: SceneCompileContext, anchorBlockId: string | null, type: string): string {
    const name = `${LATE_ACTION_ID_PREFIX}${ctx.scene.id}:${anchorBlockId ?? ""}:${type}`;
    return `${name}:${ctx.nextActionIndex(name)}`;
}

/**
 * A statement as the engine will run it: every chain turned into its actions by the chain's own
 * `fromChained`, exactly as a scene or a branch does when it takes one in.
 *
 * Doing it here rather than leaving it to the engine changes nothing about what runs - it is the
 * same call, made once, on the same chain - but it makes the actions exist while there is still a
 * row to name them after. For most chains the call returns the actions the chain already listed;
 * for a menu, a condition and a script it is the only place their action is ever made.
 */
function constructStatement(statement: NlrStatement): NlrStatement {
    if (Array.isArray(statement)) {
        return statement.flatMap(item => {
            const constructed = constructStatement(item);
            return Array.isArray(constructed) ? constructed : [constructed];
        });
    }
    if (isChainLike(statement)) {
        const fromChained = (statement as NlrChainLike & { fromChained?: (chain: unknown) => unknown }).fromChained;
        if (typeof fromChained === "function") {
            return constructStatement(fromChained.call(statement, statement));
        }
    }
    return statement;
}

/**
 * What the engine's own walk of the story steps into from this action - `getFutureActions`, as
 * `Scene.assignActionId` calls it - except across a jump or a call.
 *
 * Those two lead into another scene, and asking for that would construct the scene's root in the
 * middle of a compile. Another scene's actions are named by that scene's own compile anyway, so the
 * walk takes only what comes after them in this one.
 */
function actionsInside(ctx: SceneCompileContext, action: NlrAction): NlrAction[] {
    const walkable = action as unknown as {
        type: string;
        contentNode?: { getChild(): { action?: NlrAction } | null };
        getFutureActions(story: unknown, options: { allowFutureScene: boolean }): NlrAction[];
    };
    if (walkable.type === "scene:jumpTo" || walkable.type === "scene:callTo") {
        const next = walkable.contentNode?.getChild()?.action;
        return next ? [next] : [];
    }
    return walkable.getFutureActions(ctx.nlrStory, { allowFutureScene: true }) ?? [];
}

function statementToActions(statement: NlrStatement): NlrAction[] {
    if (!statement) {
        return [];
    }
    if (Array.isArray(statement)) {
        return statement.flatMap(item => statementToActions(item));
    }
    if (isChainLike(statement)) {
        return DevTools.chainToActions(statement as any)
            .flat(Number.POSITIVE_INFINITY)
            .flatMap(item => statementToActions(item));
    }
    if (isActionLike(statement)) {
        return [statement as NlrAction];
    }
    return [];
}

function isChainLike(value: unknown): value is NlrChainLike {
    return Boolean(value && (typeof value === "object" || typeof value === "function") && typeof (value as NlrChainLike).getActions === "function");
}

function isActionLike(value: unknown): value is NlrAction {
    return Boolean(value &&
        typeof value === "object" &&
        "contentNode" in value &&
        "type" in value &&
        typeof (value as { setStaticId?: unknown }).setStaticId === "function");
}

function stableActionId(storyId: string, sceneId: string, blockId: string, textId: string | undefined, index: number): string {
    return `studio:${storyId}:${sceneId}:${blockId}:${textId ?? "action"}:${index}`;
}

/**
 * A scene, plus the three elements the engine gives every scene: its two default layers and its
 * background image.
 *
 * They are elements like any other and a save carries their state the same way, but nothing outside
 * the engine constructs them - so left alone they would keep positional names while everything
 * around them stopped moving, and a save would still put a layer's pose onto a background.
 */
function setStableSceneElementIds(sink: string[], scene: Scene, sceneId: string): void {
    setSceneOwnElementIds(sink, scene, `nl:scene:${sceneId}`);
    // The narrator is the engine's own `Character(null)`, shared by every narration line in every
    // scene, and nothing here constructs it - so like a scene's own three elements it would keep a
    // positional name. It began carrying state in engine 0.26.0, when `Character` started serialising its
    // name, and a positional name is only harmless while an element reaches no save. Naming a
    // singleton repeatedly is the same write each time.
    setStableElementId(sink, Narrator, "nl:character:narrator");
}

/** A scene and the three elements every scene owns, named under one id. */
function setSceneOwnElementIds(sink: string[], scene: Scene, sceneElementId: string): void {
    setStableElementId(sink, scene, sceneElementId);
    setStableElementId(sink, scene.backgroundLayer, `${sceneElementId}:layer:background`);
    setStableElementId(sink, scene.displayableLayer, `${sceneElementId}:layer:displayable`);
    setStableElementId(sink, scene.background, `${sceneElementId}:background`);
}

/**
 * Where everything the opening scene of a row-precise launch builds is named.
 *
 * That scene is not a scene of the document: it is built for one launch, from the stage the walk to
 * one row arrived at, and nothing outside a launch of that same row has it. So it and everything it
 * builds are named apart from the document's own elements, under the scene and row the launch is
 * for - and everything under the prefix is recognisably one launch's (see `isRowLaunchSave` in the
 * save loader, which is what reads it).
 *
 * Named apart, rather than reusing `nl:scene:<id>` and `nl:image:<id>:<name>`, for two reasons.
 * The scene the launch stands for is compiled as well, for anything that jumps back to it, so the
 * same names would put two different elements under one id and a save would restore one's state
 * onto the other. And before this the scene and its layers took positional names (`e-0`, `e-1`),
 * which a normal compile hands to unrelated elements - so a save written in a launch and loaded
 * anywhere else was checked against the wrong things entirely.
 */
function launchSceneIdPrefix(sceneId: string, targetBlockId: string): string {
    return `nl:launch:${sceneId}:${targetBlockId}`;
}

/** The id an element a scene builds is stamped with: its kind and name, under the scene's own namespace. */
function sceneElementStaticId(
    ctx: SceneCompileContext,
    kind: "image" | "text" | "layer" | "video" | "puppet" | "vfx" | "bgm" | "sound",
    name: string,
): string {
    return ctx.launchElementIdPrefix
        ? `${ctx.launchElementIdPrefix}:${kind}:${name}`
        : `nl:${kind}:${ctx.scene.id}:${name}`;
}

function setStableActionId(action: NlrAction, staticId: string): void {
    const tools = DevTools as DevToolsWithStaticId;
    if (tools.setStaticId) {
        tools.setStaticId(action, staticId);
        return;
    }
    DevTools.setActionId(action, staticId);
}

/**
 * Report something about a row. **The level is not a matter of taste** - it answers one question:
 * does what the author will see differ badly from what the row says?
 *
 * `error` - a reference names something the document is supposed to contain and does not, and this
 * compile can prove it: a stage object no row declares, a variable no row declares, a Story Motion
 * the project no longer holds, a scene or label that is gone. The row - or the part of it the
 * reference governs - does not happen, and nothing on stage says why. Whether a reference resolves
 * is a fact about the document, so it is stated as one.
 *
 * `warning` - everything this compile cannot settle by itself, and everything that is merely
 * unfinished:
 *  - state from outside this compile (music set in an earlier scene, Dev Mode host persistence, a
 *    character possibly on stage under a name an inline token cannot address),
 *  - a row the author has not finished (no clip picked yet, no `animationId` chosen yet) - dropping a
 *    row and then filling it in is ordinary authoring, not a fault,
 *  - an asset the host's resolver would not hand over, which is the project lint's `reference-missing`
 *    to gate rather than a second verdict from here,
 *  - a legal outcome the author can see, where two instructions met and one had to give.
 *
 * Neither level blocks a build. These reach the Story console during a preview; `BuildService`'s lint
 * gate is what stops a release.
 */
function diagnostic(ctx: SceneCompileContext, level: NlrStoryCompileDiagnostic["level"], blockId: string | undefined, message: string): void {
    pushDiagnostic(ctx.diagnostics, level, blockId, message);
}

/**
 * What to call a character inside a diagnostic an author will read.
 *
 * Never the id. `characterStageName` falls back to the character id when no explicit stage name was
 * given, so `payload.characterId || stageName` — which is what these messages used to interpolate —
 * printed a bare UUID either way. That was survivable while diagnostics only reached the console;
 * they are now shown in the Dev Mode error banner, where a UUID is exactly the thing an author
 * cannot match to anything they wrote.
 *
 * Order: the author's own name for the character, then a stage name they typed, then a generic —
 * every rung being something that appears somewhere in their project.
 */
function characterDiagnosticName(
    ctx: SceneCompileContext,
    payload: Extract<StoryActionPayload, { action: "character" }>,
): string {
    const summaryName = payload.characterId
        ? authoredNameOrNull(ctx.characterSummaries.get(payload.characterId)?.name)
        : null;
    if (summaryName) {
        return summaryName;
    }
    const explicitName = authoredNameOrNull(payload.objectName);
    if (explicitName && explicitName !== "character") {
        return explicitName;
    }
    return translate("story.compile.unnamedCharacter");
}

/** {@link characterDiagnosticName} for a place that has only the character's id. */
function characterNameById(ctx: SceneCompileContext, characterId: string | undefined): string {
    const name = characterId ? authoredNameOrNull(ctx.characterSummaries.get(characterId)?.name) : null;
    return name ?? translate("story.compile.unnamedCharacter");
}

/**
 * A stage object's name as the author wrote it, for a sentence.
 *
 * The label a reference resolves to falls back to the stage KEY when the declaring row typed no name,
 * and a key is an id for an unnamed sound (its asset) or character. So a label is checked before it is
 * quoted, and a generated id reads as "(unnamed)".
 */
function objectLabel(label: string | undefined): string {
    return authoredNameOrNull(label) ?? translate("story.compile.unnamed");
}

/** The scene's name for a sentence - never its id, which `runtimeName` falls back to. */
function sceneDisplayName(scene: Pick<StoryScene, "name" | "runtimeName">): string {
    return authoredNameOrNull(scene.name) ?? authoredNameOrNull(scene.runtimeName) ?? translate("story.compile.unnamed");
}

/** A catalog sentence for a diagnostic. Every message in this file is one. */
function say(key: TranslationKey, params?: InterpolationParams): string {
    return translate(key, params);
}

/**
 * Studio's words for the player, where the story leaves a place without words of its own - an option
 * the author left empty. Unlike {@link say}, which writes to the author, these are read in the game,
 * so they are in the game's language (`playerWords.ts`); and they are resolved as they are drawn,
 * the way a translated line is (`buildLocalizedSentencePrompt`).
 */
function playerWordsPrompt(ctx: SceneCompileContext, key: TranslationKey): unknown[] {
    const localization = ctx.localization;
    const resolveDynamic = () => translatePlayerWords(localization ? localization.playerWordsLocale() : null, key);
    return [new Word((resolveDynamic as unknown) as any)];
}

/**
 * {@link playerWordsPrompt}'s words as they read in the language this compile is for, for a place
 * that takes a plain string. A compile is per language (`compiledStoryCache` keys on it), so a
 * language change never reuses these.
 */
function playerWords(ctx: SceneCompileContext, key: TranslationKey): string {
    return translatePlayerWords(ctx.localization ? ctx.localization.playerWordsLocale() : null, key);
}

/**
 * Why a character row has no picture to draw, for the reasons that are not an asset failing to
 * resolve - that one is reported by the resolver itself, on the same row and naming the same pose.
 * Null when the answer is exactly that (the pose names an asset and it did not come).
 */
function characterImageMiss(
    ctx: SceneCompileContext,
    characterId: string | undefined,
    poseId: string | undefined,
): string | null {
    const summary = characterId ? ctx.characterSummaries.get(characterId) : undefined;
    if (!summary) {
        return say("story.compile.character.missing");
    }
    const character = characterNameById(ctx, characterId);
    const appearance = summary.appearance;
    if (appearance.kind !== "preset") {
        return say("story.compile.character.noImage", { character });
    }
    if (appearance.poses.length === 0) {
        return say("story.compile.character.noPoses", { character });
    }
    const pose = resolvePoseEntry(appearance, poseId);
    if (!pose) {
        return say("story.compile.character.poseMissing", { character });
    }
    if (!pose.assetId) {
        return say("story.compile.character.poseNoImage", { character, pose: poseDisplayName(appearance, pose) });
    }
    return null;
}

/** A pose's name, or the number the character editor gives an unnamed one. */
function poseDisplayName(
    appearance: Extract<CharacterAppearanceSummary, { kind: "preset" }>,
    pose: { id: string; name: string },
): string {
    return authoredNameOrNull(pose.name)
        ?? translate("characters.editor.defaultPoseName", { n: String(appearance.poses.indexOf(pose as never) + 1) });
}

/** "The pose “Smile” of “Alice”" - the subject of a sentence about what that pose refers to. */
function poseOwner(ctx: SceneCompileContext, characterId: string, pose: { id: string; name: string }): string {
    const appearance = ctx.characterSummaries.get(characterId)?.appearance;
    return say("story.compile.owner.pose", {
        character: characterNameById(ctx, characterId),
        pose: appearance?.kind === "preset" ? poseDisplayName(appearance, pose) : objectLabel(pose.name),
    });
}

/**
 * Rows no list in this scene contains. The compile walks the tree from the roots, so such a row is
 * never reached and never compiled: a parent that no longer lists its child drops the child's whole
 * subtree without a word. Say so and leave the tree alone - putting rows back is the author's call.
 */
function reportUnreachableRows(diagnostics: NlrStoryCompileDiagnostic[], scene: StoryScene): void {
    const reached = new Set<StoryBlockId>();
    const visit = (blockId: StoryBlockId): void => {
        if (reached.has(blockId)) {
            return;
        }
        const block = scene.blocks[blockId];
        if (!block) {
            return;
        }
        reached.add(blockId);
        for (const childId of block.childrenIds) {
            visit(childId);
        }
    };
    for (const blockId of scene.rootBlockIds) {
        visit(blockId);
    }
    for (const blockId of Object.keys(scene.blocks)) {
        if (!reached.has(blockId)) {
            pushDiagnostic(diagnostics, "warning", blockId, say("story.compile.flow.unreachableRow"));
        }
    }
}

function pushDiagnostic(
    diagnostics: NlrStoryCompileDiagnostic[],
    level: NlrStoryCompileDiagnostic["level"],
    blockId: string | undefined,
    message: string,
): void {
    diagnostics.push({ level, blockId, message });
}



function normalizePersistentNamespace(namespace: string | undefined): string {
    return namespace?.trim() || "story";
}




